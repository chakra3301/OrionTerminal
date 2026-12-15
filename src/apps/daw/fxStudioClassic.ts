import type { StudioRun } from './fxStudioDsp'

export function makeBassBoost(rate:number):StudioRun{
  const a=[0,0],b=[0,0]
  return (input,output,p)=>{
    // Two cascaded low passes, summed back into the unaffected path.
    const k=2*Math.PI*(20+80*p('frequency')/1024)/rate
    const gain=.5*(11**(p('amount')/1024)-1)
    for(let c=0;c<2;c++){
      const source=input[c]??input[0],target=output[c]!
      let x=a[c]!,y=b[c]!
      for(let i=0;i<target.length;i++){
        const v=source?.[i]??0
        x+=k*(v-x)
        y+=k*(x-y)
        target[i]=v+gain*y
      }
      a[c]=x
      b[c]=y
    }
  }
}

// Changes to mute and send levels use a short ramp. The initial value
// applies on the first frame so imported mutes never leak a transient.
export function makeMute(rate:number):StudioRun{
  const levels=[-1,-1],step=1/Math.ceil(rate*.003)
  return (input,output,p)=>{
    const mute=p('mute')<512,which=p('channel')
    for(let c=0;c<2;c++){
      const source=input[c]??input[0],target=output[c]!
      const gain=mute&&(c?which>=342:which<683)?0:1
      let g=levels[c]!<0?gain:levels[c]!
      for(let i=0;i<target.length;i++){
        g+=Math.max(-step,Math.min(step,gain-g))
        target[i]=(source?.[i]??0)*g
      }
      levels[c]=g
    }
  }
}

export function makeSend(rate:number):StudioRun{
  const gain=(v:number)=>(11**(v/256)-1)/10
  const k=1-Math.exp(-1000/rate)
  let dry=-1,l=0,r=0
  return (input,output,p,_bpm,_beat,_dry,_mod,_carrier,send)=>{
    const level=gain(p('volume')),direct=gain(p('dry'))
    const pan=p('pan')/256
    const left=level*Math.min(1,1-pan),right=level*Math.min(1,1+pan)
    if(dry<0){dry=direct;l=left;r=right}
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      dry+=k*(direct-dry)
      l+=k*(left-l)
      r+=k*(right-r)
      output[0]![i]=x*dry
      output[1]![i]=y*dry
      if(send){send[0]![i]=x*l;send[1]![i]=y*r}
    }
  }
}

export function classicTempo(value:number,bpm:number){return value<1?bpm:Math.round(60+220*value/1024)}
export function makeClassicDelay(rate:number,tempo:typeof classicTempo):StudioRun{
  // Reserve up to eight seconds per side even with very slow tempo maps.
  const n=Math.ceil(rate*8)+1
  const left=new Float32Array(n),right=new Float32Array(n)
  let cursor=0,a=0,b=0
  return (input,output,p,bpm)=>{
    const period=rate*15/tempo(p('speed'),bpm)
    const step=period%1===.5?Math.round(period/2)*2:Math.round(period)
    const dt=Math.min(n-1,Math.max(1,step*Math.round(p('steps'))))
    const gain=p('input')/1024,feedback=.99*p('feedback')/1024
    const cut=(21**(p('cutoff')/1024)-1)/20,mode=p('mode')
    const swap=mode>=342,bounce=mode>=683
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      const j=(cursor+n-dt)%n
      a+=cut*(left[j]! - a)
      b+=cut*(right[j]! - b)
      output[0]![i]=x+a
      output[1]![i]=y+b
      left[cursor]=(swap?y:x)*gain+(bounce?b:a)*feedback
      right[cursor]=(swap?x:y)*gain+(bounce?a:b)*feedback
      cursor=(cursor+1)%n
    }
  }
}

export function phaserRate(value:number,range:number){return (55**(value/5000)-1)/27*(range>512?5:1)}
export function makePhase(rate:number,frequency:typeof phaserRate):StudioRun{
  const states=[new Float64Array(23),new Float64Array(23)],recur=[0,0]
  let phase=0
  return (input,output,p)=>{
    const increment=frequency(p('rate'),p('range'))/rate,shift=p('stereo')/1024
    const low=p('low')/1000,high=p('high')/1000
    const stages=Math.max(3,Math.round(p('stages'))+1),feedback=Math.min(.994,p('feedback')/1000)
    const wet=1-p('blend')/1024,volume=p('gain')/2500,normalize=Math.sqrt(1-feedback*feedback)
    for(let c=0;c<2;c++){
      const source=input[c]??input[0],target=output[c]!,state=states[c]!
      let last=recur[c]!,pos=phase+c*shift
      for(let i=0;i<target.length;i++){
        const x=source?.[i]??0
        const lfo=.5+.5*Math.sin(2*Math.PI*pos)
        const a=Math.min(.99995,low+(high-low)*lfo)
        let y=x+last*feedback
        for(let j=0;j<stages;j++){
          const z=state[j]! - a*y
          state[j]=y+a*z
          y=z
        }
        last=Math.max(-8,Math.min(8,y))
        target[i]=volume*(x+(y*normalize-x)*wet)
        pos+=increment
      }
      recur[c]=last
    }
    phase=(phase+increment*output[0]!.length)%1
  }
}

export function shiftHz(value:number,range:number,bpm:number){
  const x=Math.abs(value)/70000
  const hz=range===0?.1*200000**x:range===1?.1*2000**x:2**(7*x-5)*bpm/60
  return range===2&&value===0?hz:Math.sign(value)*hz
}

export function makeShift(rate:number,frequency:typeof shiftHz):StudioRun{
  // Alternating allpass poles form an analytic pair. Geometric spacing
  // makes the two phases track 90 degrees apart across the audible band.
  const count=14,r=1.95
  const a=Float64Array.from({length:count*2},(_,i)=>{
    const k=r**(i-count+.5)*(i===0?r/(1+r):i===2*count-1?1+1/r:1)
    return (1-k)/(1+k)
  })
  const channel=()=>{
    const state=new Float64Array(a.length),low=new Float64Array(4)
    let fb=0
    return (x:number,sin:number,cos:number,amount:number,mix:number,mode:number,carrier:number,k:number)=>{
      let u=x+fb*amount
      if(mode===1&&k<1){
        // Attenuate frequencies that would fold at the top of the band.
        for(let j=0;j<4;j++){
          low[j]=low[j]! + k*(u-low[j]!)
          u=low[j]!
        }
      }
      let y=u*carrier
      if(mode!==2){
        let v=u
        for(let i=0;i<a.length;i+=2){
          const z=state[i]! - a[i]!*u
          state[i]=u+a[i]!*z
          u=z
          const b=state[i+1]! - a[i+1]!*v
          state[i+1]=v+a[i+1]!*b
          v=b
        }
        y=v*cos-u*sin*mix
      }
      fb=Math.max(-4,Math.min(4,y))
      return y
    }
  }
  const left=channel(),right=channel()
  const tau=2*Math.PI
  let phase=0
  return (input,output,p,bpm,_beat,_dry,modulator)=>{
    const mode=Math.round(p('mode')),external=mode===2&&!!p('sidechain')
    const delta=frequency(p('frequency'),p('range'),bpm)/rate
    const offset=(p('offset')-5000)/10000,shift=(p('phase')-5000)/10000
    const l=p('left')/5000-1,r=p('link')?l:p('right')/5000-1
    const blend=p('blend')/5000,wet=Math.min(1,blend),dry=Math.min(1,2-blend)
    const width=p('stereo')/10000,feedback=.93*p('feedback')/10000
    const k=Math.min(1,Math.max(.002,1-Math.exp(-tau*(.5-Math.abs(delta)))+.049))
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      const theta=(phase+offset)*tau,other=theta+shift*tau
      const s=Math.sin(theta),t=Math.sin(other)
      const a=left(x,s,Math.cos(theta),feedback,l,mode,external?modulator?.[0]?.[i]??0:s,k)
      const b=right(y,t,Math.cos(other),feedback,r,mode,external?modulator?.[1]?.[i]??modulator?.[0]?.[i]??0:t,k)
      const mono=(a+b)*.5
      output[0]![i]=x*dry+(mono+width*(a-mono))*wet
      output[1]![i]=y*dry+(mono+width*(b-mono))*wet
      phase=(phase+delta)%1
    }
  }
}
