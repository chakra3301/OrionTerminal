import type { StudioRun } from './fxStudioDsp'

// Native control values are linear. The delay range and sweep speed
// use separate rational curves calibrated with isolated impulses.
export function flangeTime(x:number){return .02*x/(5-4*x)}
export function flangeRate(x:number){return 5*x/(10-9*x)}
export function makeFlanger(rate:number,time:typeof flangeTime,speed:typeof flangeRate):StudioRun{
  const size=Math.ceil(.041*rate)+8
  const left=new Float32Array(size),right=new Float32Array(size)
  const tau=2*Math.PI
  let phase=0,pos=0,l=0,r=0
  return (input,output,p)=>{
    const min=rate*time(p('delay')/1024),depth=rate*time(p('depth')/5000)
    const delta=speed(p('rate')/5000)/rate,offset=p('phase')/360,shape=p('shape')/1024
    const low=1-p('damp')/5000
    const wetSign=p('invertWet')>=512?-1:1
    const feedback=p('feed')*.0098*(p('invertFeed')>=512?-1:1)
    const wet=wetSign*p('wet')/5000,dry=p('dry')/5000,cross=wetSign*p('cross')/5000
    const sample=(line:Float32Array,x:number)=>{
      const sin=Math.sin(tau*x)
      const wave=sin+shape*(Math.asin(sin)*2/Math.PI-sin)
      const dt=min+depth*(1+wave)*.5
      const read=(pos+size-dt)%size
      const i=Math.floor(read)
      return line[i]!+(read-i)*(line[(i+1)%size]! - line[i]!)
    }
    for(let j=0;j<output[0]!.length;j++){
      const x=input[0]?.[j]??0,y=input[1]?.[j]??x
      left[pos]=x+feedback*l
      right[pos]=y+feedback*r
      l+=low*(sample(left,phase)-l)
      r+=low*(sample(right,phase+offset)-r)
      output[0]![j]=x*dry+l*wet+r*cross
      output[1]![j]=y*dry+r*wet+l*cross
      phase=(phase+delta)%1
      pos=(pos+1)%size
    }
  }
}

// Four and eight voices use independent, reproducible delay taps.
// Recur through each line only, keeping the feedback gain below unity
// even when all voices line up in the middle of a modulation sweep.
export function makeHyper(rate:number):StudioRun{
  const tau=Math.PI*2,size=Math.ceil(.04*rate)+8
  const left=new Float32Array(8*size),right=new Float32Array(8*size)
  let pos=0,loL=0,hiL=0,loR=0,hiR=0
  const phases=Float64Array.from({length:8},(_,i)=>(i*.618+.173)%1)
  const pans=Float64Array.from({length:8},(_,i)=>(i*.395+.053)%1)
  const lowpass=(hz:number)=>1-Math.exp(-tau*Math.min(rate*.49,hz)/rate)
  const sample=(line:Float32Array,offset:number,dt:number)=>{
    const index=pos+size-dt
    const j=Math.floor(index)
    const a=line[offset+j%size]!
    return a+(index-j)*(line[offset+(j+1)%size]! - a)
  }
  return (input,output,p)=>{
    const voices=p('lines')?8:4,depth=p('mod')/1000
    const wet=Math.sin(Math.PI*p('blend')/2000),dry=Math.cos(Math.PI*p('blend')/2000)
    const amount=.915*p('feedback')/1000,pan=p('pan')/1000
    const delay=.00174+.00398*p('delay')/1000
    const modulation=.04+3.2*(p('rate')/1000)**2
    const movement=.025+3.4*(p('panRate')/1000)**2
    const diff=p('phase')/1000
    const hp=lowpass(p('low')),lp=lowpass(p('high'))
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      let a=0,b=0
      for(let v=0;v<voices;v++){
        const offset=v*size
        const base=delay*(1+.479*v)
        const t=phases[v]!,panPhase=pans[v]!
        const swing=.00042+.00021*v+depth*.0012
        const dl=rate*Math.max(.0004,base+swing*Math.sin(t*tau))
        const dr=rate*Math.max(.0004,base+swing*Math.sin((t+diff*.5)*tau))
        const l=sample(left,offset,dl),r=sample(right,offset,dr)
        const f=pan*Math.sin(panPhase*tau)
        a+=l*(1+f)
        b+=r*(1-f)
        left[offset+pos]=x+l*amount
        right[offset+pos]=y+r*amount
        phases[v]=(t+modulation*(.77+.117*v)/rate)%1
        pans[v]=(panPhase+movement*(1-.033*v)/rate)%1
      }
      loL+=lp*(a-loL);loR+=lp*(b-loR)
      hiL+=hp*(loL-hiL);hiR+=hp*(loR-hiR)
      const mix=wet*2.4/voices
      output[0]![i]=x*dry+(loL-hiL)*mix
      output[1]![i]=y*dry+(loR-hiR)*mix
      pos=(pos+1)%size
    }
  }
}

export function vintageRate(x:number){return 10*(x/245760)**2}
export function vintageDelay(x:number){return .0002+.0098*x/6000}
export function makeVintage(rate:number,speed:typeof vintageRate,time:typeof vintageDelay):StudioRun{
  const size=Math.ceil(rate*.012)+8,tau=2*Math.PI
  let phase=0,pos=0,env=0,seed=1371
  function lpf(q:number){
    const k=Math.tan(Math.PI*Math.min(.4,6080/rate)),a=1/(1+k/q+k*k)
    const b0=k*k*a,a1=2*(k*k-1)*a,a2=(1-k/q+k*k)*a
    let z1=0,z2=0
    return (x:number)=>{
      const y=b0*x+z1
      z1=b0*2*x-a1*y+z2
      z2=b0*x-a2*y
      return y
    }
  }
  const side=()=>{
    const data=new Float32Array(size),low=lpf(.63),low2=lpf(.79)
    let prev=0,hp=0
    return (x:number,dt:number,feedback:number,noise:number,cut:number)=>{
      const t=(pos+size-dt)%size,j=Math.floor(t)
      const a=data[j]!
      let y=a+(data[(j+1)%size]! - a)*(t-j)
      seed=(Math.imul(1664525,seed)+1013904223)>>>0
      y=low2(low(y+(seed/2147483648-1)*noise))
      hp+=cut*(y-hp)
      prev=y-hp
      const v=x+prev*feedback
      data[pos]=v/(1+.08*Math.abs(v))
      return prev
    }
  }
  const left=side(),right=side()
  const fall=Math.exp(-1/(.094*rate))
  return (input,output,p,bpm,beat)=>{
    const mode=p('mode'),edit=mode===2
    const low=rate*time(edit?p('time1'):536),high=rate*time(edit?p('time2'):3081)
    const tempo=p('sync')&&edit
    const hz=tempo?bpm*384/(60*Math.max(1,p('speed'))):speed(edit?p('speed'):mode===1?60103:49095)
    const sine=edit&&p('wave')
    const shift=edit?p('phase')/6000:.5
    const mono=!!p('mono')
    const cut=1-Math.exp(-tau*(10+160*(edit?p('highpass')/6000:.5)**2)/rate)
    const feedback=edit?p('feedback')*.65/6000:0
    const level=10**(p('gain')/10000)
    const wet=level*Math.sin(Math.PI*p('blend')/12000)*(p('invert')?-1:1)
    const dry=level*Math.cos(Math.PI*p('blend')/12000)
    const hiss=.003*(p('noise')/6000)**2
    const gate=!!p('gate')
    const delay=(t:number)=>{
      const s=Math.sin(t*tau)
      const w=sine?s:Math.asin(s)*2/Math.PI
      return low+(high-low)*(.5+w*.5)
    }
    if(tempo)phase=beat*384/Math.max(1,p('speed'))+p('start')/6000
    for(let i=0;i<output[0]!.length;i++){
      const a=input[0]?.[i]??0,b=input[1]?.[i]??a
      const x=mono?.5*(a+b):a,y=mono?x:b
      env=Math.max(Math.abs(x),Math.abs(y),env*fall)
      const noise=hiss*(gate?Math.min(1,env*80):1)
      output[0]![i]=x*dry+wet*left(x,delay(phase),feedback,noise,cut)
      output[1]![i]=y*dry+wet*right(y,delay(phase+shift),feedback,noise,cut)
      phase=(phase+hz/rate)%1
      pos=(pos+1)%size
    }
  }
}
