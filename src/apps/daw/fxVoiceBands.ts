import type { ReadDial,StudioConfig } from './fxStudioDsp'

// The mapping editor uses a log-frequency scale. The distribution map
// takes the band index, the remaining maps take frequency on this scale.
export const voiceHz=(x:number)=>x<=.100001?Math.max(20,610.6*x):32.58961*647.32215**x+.20282

export function makeVoiceBands(rate:number,config:StudioConfig,frequency=voiceHz) {
  const tau=2*Math.PI
  const unit=(x:number)=>Math.min(1,Math.max(0,x))
  const limit=(x:number)=>Math.max(-32,Math.min(32,x))||0
  const level=(x:number)=>(9**x-1)*.5
  const scale=(x:number)=>2**(6*(x-.5))
  const time=(raw:number)=>2*Math.expm1(Math.log(501)*raw/10000)
  const fall=(duration:number)=>duration<=.015?1:-Math.expm1(-1000/(rate*duration))
  function map(key:string,x:number,otherwise=.5){
    const table=config.tables[key]
    if(!table)return otherwise
    const index=unit(x)*(table.length-1)
    const i=index|0,a=table[i]!
    return a+((table[i+1]??a)-a)*(index-i)
  }
  const distribute=(x:number)=>map('distribution',x,.142937108874321+.848819270730019*x)

  // Isolated impulse sweeps show a transition where the upper skirt
  // crosses a quarter of the sample rate. The band runs at double rate with
  // a held input and complementary polyphase all-pass output branches.
  let high=new Float32Array(256)
  const pole=[.18514,.32303,.45925,.67633,.88345]
  function decimate(out:Float32Array,n:number,memory:Float64Array){
    let carry=memory[13]!
    for(let i=0;i<n;i++){
      let a=high[2*i]!,b=high[2*i+1]!
      for(let j=0;j<5;j++){
        const x=j%2?b:a,y=memory[8+j]!+pole[j]!*x
        memory[8+j]=x-pole[j]!*y
        if(j%2)b=y
        else a=y
      }
      out[i]=(a+carry)*.5
      carry=b
    }
    memory[13]=carry
  }
  // A stack can have two independent pairs of resonances. Spacing,
  // damping and normalization are fits to single-band impulse responses.
  function filter(){
    const coeff=new Float64Array(12)
    let centre=0,previous=0,flatness=-1,stages=0,gain=0,lastCount=0,double=false
    return {
      tune(hz:number,width:number,ord:number,flat:number,count:number){
        if(hz===centre&&width===previous&&flatness===flat&&stages===ord&&count===lastCount)return
        centre=hz;previous=width;flatness=flat;stages=ord;lastCount=count
        const skirt=2.5*ord+(ord===3?1-flat:0)
        double=hz*Math.exp(width*skirt)>rate*.25
        const fs=double?2*rate:rate
        const q=width*1.5/(1+.5*flat)
        const delta=q*flat
        const makeup=ord===1?1:ord===2?1-.5*flat:ord===3?.75-.5*flat:.5-.375*flat
        gain=4.0775/(count**.25*Math.sqrt(width)*makeup)
        for(let j=0;j<ord;j++){
          const outer=j<2
          const step=ord===1?0:ord===2?1:ord===3?outer?1.5:0:outer?2:.68
          const damp=ord===1?.75*width:ord===2?q:ord===3?q*(outer?.75:1.5):q*(outer?.73:2)
          const f=hz*Math.exp((j%2?1:-1)*delta*step)
          const w=tau*Math.max(12,Math.min(fs*.472,f))/fs
          const a=w*Math.sinh(Math.min(1.6,damp)),k=1/(1+a)
          coeff[3*j]=a*k
          coeff[3*j+1]=2*Math.cos(w)*k
          coeff[3*j+2]=(a-1)*k
        }
      },
      run(signal:Float32Array,out:Float32Array,n:number,memory:Float64Array){
        const count=double?n*2:n,stride=double?1:0
        if(memory[14]!==stride){memory.fill(0);memory[14]=stride}
        if(double&&count>high.length)high=new Float32Array(count)
        const dst=double?high:out
        for(let j=0;j<stages;j++){
          const g=coeff[j*3]!*(j===stages-1?gain:1),k=coeff[j*3+1]!,q=coeff[j*3+2]!
          const src=j===0?signal:dst,shift=j===0?stride:0
          let u=memory[2*j]!,v=memory[2*j+1]!
          for(let i=0;i<count;i++){
            const x=src[i>>shift]!*g,y=x+u
            u=v+k*y
            v=q*y-x
            dst[i]=y
          }
          memory[2*j]=limit(u);memory[2*j+1]=limit(v)
        }
        if(double)decimate(out,n,memory)
      },
    }
  }
  const memory=()=>new Float64Array(15)
  // Stereo order measured by sweeping the left detector across a
  // stationary right carrier. Unison panning and band pan are separate.
  const layout=[[0],[.5,-.5],[0,-.5,.5],[-1/6,.5,-.5,1/6],[.25,-.5,-.25,0,.5]]
  function detector(){
    return {shape:filter(),memory:memory(),peak:0,hold:0,env:0,avg:0,curve:0}
  }
  const states=Array.from({length:100},()=>({
    carrier:filter(),left:memory(),right:memory(),mod:[detector()],
  }))
  let a=new Float32Array(128),b=new Float32Array(128),m=new Float32Array(128)
  let previous=1
  return (l:Float32Array,r:Float32Array,mod:Float32Array,mono:boolean,
          L:Float32Array,R:Float32Array,p:ReadDial,wet:number)=>{
    const n=L.length
    if(n>a.length){a=new Float32Array(n);b=new Float32Array(n);m=new Float32Array(n)}
    const count=Math.max(5,Math.min(100,Math.round(p('bands'))))
    const order=Math.max(1,Math.min(4,Math.round(p('order'))))
    const flat=p('flat')*.01,positions=count-1
    const widthScale=(5**(p('width')*.001)-1)*2.15706
    const stretch=2**((p('stretch')-2000)*.001)
    const unison=Math.min(4,Math.max(0,Math.round(p('unison'))))
    // A two-voice sweep hits ±700 cents near 583 on the stored dial
    // and plateaus at ±1 octave from 1000 through the old end stop.
    const voices=unison+1,detune=1.2*Math.min(1000,p('detune')),spread=p('spread')/128
    const shift=p('shift'),peakMode=p('rms')<.5,minimum=p('minTime')>.5,freeze=p('freeze')>=.5
    const attack=time(p('attack')),release=time(p('release')),hold=time(p('holdTime'))*.25
    const curved=p('attackShape')>0||p('releaseShape')>0
    const attackCurve=p('attackShape')*.0001,releaseCurve=p('releaseShape')*.0001
    const meter=config.meter
    for(let j=0;j<count;j++){
      const state=states[j]!
      const pos=distribute(j/positions),hz=frequency(pos)
      const interval=Math.abs(distribute(Math.min(1,(j+1)/positions))-distribute(Math.max(0,(j-1)/positions)))
      const adjacent=interval*(j===0||j===positions?1:.5)
      const q=adjacent*widthScale*2**(4*(map('bandWidth',pos)-.5))
      const width=Math.min(.55,Math.max(.007704,q))
      const modWidth=Math.min(.55,Math.max(.007704,q*stretch))
      state.carrier.tune(hz,width,order,flat,count)
      state.carrier.run(l,a,n,state.left)
      if(!mono)state.carrier.run(r,b,n,state.right)
      const right=mono?a:b
      const pan=map('bandPan',pos)*2-1
      const gain=level(map('bandGain',pos))
      const off=map('bandOffset',pos)-.5
      const offset=Math.sign(off)*(1001**(2*Math.abs(off))-1)*.001
      // The analysis tap has an 18 dB pad relative to the envelope bus.
      const pass=.125*level(map('bandPass',pos,0))
      const floor=(1001**map('threshold',pos,0)-1)*.001
      const saturate=map('saturationMix',pos,0)
      const pitch=shift+(map('pitchMap',pos)-.5)*2400
      const minHold=minimum?Math.min(50,8800/hz):0
      const holdMs=Math.max(minHold,hold*scale(map('bandHold',pos)))
      const samples=Math.round(rate*holdMs*.001)
      const avg=fall(holdMs*.5)
      const atk=fall(Math.max(minimum?180/hz:0,attack*.21715*scale(map('bandAttack',pos))))
      const rel=fall(release*.4343*scale(map('bandRelease',pos)))
      let meterValue=0
      for(let v=0;v<voices;v++){
        const lane=state.mod[v]??(state.mod[v]=detector())
        if(v>=previous){lane.memory.fill(0);lane.env=lane.peak=lane.hold=lane.avg=lane.curve=0}
        const voice=unison?(2*v/unison-1):0
        const cents=pitch+detune*voice
        lane.shape.tune(hz*2**(-cents/1200),modWidth,order,flat,count)
        lane.shape.run(mod,m,n,lane.memory)
        const stereo=spread*layout[unison]![v]!
        const gl=unit(1-pan)**1.5*unit(1-stereo)*wet/voices,gr=unit(1+pan)**1.5*unit(1+stereo)*wet/voices
        let env=lane.env,peak=lane.peak,remaining=lane.hold,power=lane.avg,curve=lane.curve
        for(let i=0;i<n;i++){
          const s=m[i]!
          if(!freeze){
            if(peakMode){
              const x=Math.abs(s)
              if(x>=peak||remaining<=0){peak=x;remaining=samples}
              else remaining--
            }else{
              power+=avg*(s*s-power)
              peak=2.24*Math.sqrt(Math.max(0,power))
            }
            const goal=Math.max(0,peak-floor)
            const rising=goal>env,coefficient=rising?atk:rel
            env+=coefficient*(goal-env)
            if(curved){
              const amount=rising?attackCurve:releaseCurve
              curve+=(env-curve)*(amount?coefficient/(.5+amount):1)
            }
          }
          let value=Math.max(0,gain*(curved?curve:env)+offset)
          if(saturate)value+=saturate*(map('saturation',value,unit(value))-value)
          const through=pass*s
          L[i]=L[i]!+gl*(value*a[i]!+through)
          R[i]=R[i]!+gr*(value*right[i]!+through)
        }
        lane.env=limit(env);lane.peak=limit(peak);lane.hold=remaining
        lane.avg=Math.min(1024,power);lane.curve=limit(curve)
        meterValue=Math.max(meterValue,env)
      }
      if(meter)meter[5+j]=meterValue
    }
    previous=voices
  }
}
