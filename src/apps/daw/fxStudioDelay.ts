import type { StudioRun } from './fxStudioDsp'

// A sync step occupies 48 ticks. Free time follows a cubic taper. Fit to
// 24 impulse offsets, retaining continuous seconds at other sample rates.
export function echoSeconds(raw:number,sync:boolean,bpm:number){
  const ticks=Math.max(1,raw)
  if(sync)return ticks*60/(bpm*192)
  const x=ticks/768
  return (43.8+x*(427.2+x*(6889+x*36740)))/44100
}

export function delay3Scale(){
  const low=[270,480,1300,7000,22000],high=[20,90,400,1300,4200]
  // Modulation rate is close to exponential, with different curvatures
  // within each division. Interpolate the measured frequency in log space.
  const rates=[.11375,.13225,.158,.19716,.25874,.29957,.35106,.42314,.53355,.61796,.72536,.87519,
    1.102,1.29265,1.52713,1.86569,2.39522,2.88427,3.50596,4.46597,6.15333,7.67487,9.47347,12.37531,17.83776]
  const steps=[192.33,294.46,453.2,692.92,1033.594,1470.71,1960,2437.6,2863.64,3254.61,3663.6,4137.57,
    4767.57,5608.88,6784.68,8477.89,11025,14700,19700.65,26503.04,36769.4,37968.09,41727.33,43330.87,44100]
  const ceilings=[1,.7504,.55361,.407,.30112,.22571,.17228,.13449,.10798,.08986,.07861,.07444,.08277]
  const lookup=(values:number[],x:number)=>{
    const i=Math.min(values.length-2,Math.floor(x))
    return values[i]!*(values[i+1]!/values[i]!)**(x-i)
  }
  return {
    saturate(x:number,drive:number,ceiling:number,knee:number,asymmetry:number){
      const side=x<0?1-asymmetry:1+asymmetry
      const magnitude=Math.abs(x)*drive
      const width=(1-knee)*side,edge=knee*side
      if(magnitude>=edge+2*width)return Math.sign(x)*side*ceiling
      return Math.sign(x)*ceiling*(magnitude<=edge?magnitude:magnitude-(magnitude-edge)**2/(4*width))
    },
    speed:(v:number)=>lookup(rates,v/250),
    drive:(v:number)=>10**(1.425*v/6000),
    bits:(v:number)=>16-14*Math.sqrt(1-v/6000),
    crush:(v:number)=>lookup(steps,v/2500),
    ceiling:(v:number)=>lookup(ceilings,v/500),
    hz(position:number,filter:number){
      const x=Math.max(0,Math.min(1,position))*(filter===2?3.6:4)
      const i=Math.min(3,Math.floor(x))
      const curve=filter===1?high:low
      return curve[i]!+(curve[i+1]!-curve[i]!)*(x-i)
    },
  }
}

export function makeDelay3(rate:number,time:typeof echoSeconds,scales=delay3Scale):StudioRun{
  const scale=scales()
  const size=Math.ceil(rate*8)+2
  const l=new Float32Array(size),r=new Float32Array(size)
  const offsetSize=Math.ceil(size/2)+2
  const ol=new Float32Array(offsetSize),or=new Float32Array(offsetSize)
  let pos=0,offset=0,phase=0,delay=0,previous=0,fade=1
  const attack=1-Math.exp(-Math.LN10*100/rate),release=1-Math.exp(-Math.LN10*10/rate)
  const clip=(x:number)=>Math.max(-8,Math.min(8,x))
  const tap=(ring:Float32Array,d:number)=>{
    const x=pos+size-d,i=Math.floor(x)
    return ring[i%size]!+(ring[(i+1)%size]!-ring[i%size]!)*(x-i)
  }
  function channel(){
    const line=new Float32Array(Math.ceil(rate*.016)+2)
    let at=0,u=0,v=0,last=0,clock=1,tone=0,env=0
    return {
      // Single allpass disperser. Advance the first tap by the same
      // amount as the allpass period to keep the main echo on the grid.
      diffuse(x:number,early:number){
        const tail=line[(at+line.length-lagFrames)%line.length]!
        const y=x+diffusion*(early-tail)
        line[at]=y
        at=(at+1)%line.length
        return y
      },
      process(x:number){
        if(filter!==3){
          const y=b0*x+u
          u=b1*x-a1*y+v
          v=b2*x-a2*y
          x=y
        }
        if(!sat){
          const magnitude=Math.abs(x)/ceiling
          env+=(magnitude-env)*(magnitude>env?attack:release)
          if(env>1)x/=env
        }
        else x=scale.saturate(x,drive,ceiling,knee,asymmetry)
        if(clock>=1){
          last=resolution?Math.trunc(x*resolution)/resolution:x
          clock-=1
        }
        clock+=fraction
        return last
      },
      color(x:number){
        const lp=tone+(x-tone)*pole
        tone=2*lp-tone
        return brightness>0?x-lp:brightness<0?lp:x
      },
    }
  }
  let diffusion=0,lagFrames=1,filter=0,b0=0,b1=0,b2=0,a1=0,a2=0
  let drive=1,ceiling=1,sat=1,knee=0,asymmetry=0,resolution=0,fraction=1,pole=0,brightness=0
  const left=channel(),right=channel()
  function tune(x:number,res:number){
    // The feedback filter is a second-order resonator. At full cutoff
    // it sits just below Nyquist instead of bypassing.
    const hz=scale.hz(x,filter)
    const k=1/(filter===2?.107+1.15*res*res:.707+res*res)
    const g=Math.tan(Math.PI*Math.min(.49,hz/rate))
    const d=1/(1+g*k+g*g)
    a1=2*(g*g-1)*d
    a2=(1-k*g+g*g)*d
    b0=(filter===1?1:filter===2?k*g:g*g)*d
    b1=filter===2?0:filter===1?-2*b0:2*b0
    b2=filter===2?-b0:b0
  }
  return (input,output,p,bpm,beat)=>{
    const target=Math.max(1,Math.min(size-3,Math.floor(rate*time(p('time'),!!p('sync'),bpm))))
    const keep=p('keep'),smooth=1-Math.exp(-1/(rate*(.0003+.16*(p('smooth')/1000)**2)))
    const speed=scale.speed(p('rate')),inc=speed/rate
    if(!delay){
      delay=target
      phase=((beat*60/bpm+.0247)*speed)%1
    }
    if(keep&&delay!==target){previous=delay;delay=target;fade=0}
    const model=Math.round(p('model')),level=p('input')/6000,feedback=1.25*p('feedback')/6000
    const wet=p('wet')/6000,dry=p('dry')/6000,width=p('stereo')/6000
    const pan=p('offset')/3000-1,x=Math.abs(pan)
    const lag=model===0?.5*target*x:model===1?.25*target*x*x:0
    const lagL=(model===0?pan<0:pan>0)?Math.max(0,Math.floor(lag)-(model===1?1:0)):0
    const lagR=lagL?0:Math.max(0,Math.floor(lag)-(model===1?1:0))
    const wow=rate*(92.53/44100)*(p('wow')/3000)**2/Math.sqrt(speed),sweep=p('sweep')/6000
    diffusion=model===3?0:.499*p('diffusion')/6000
    lagFrames=Math.max(1,Math.floor(Math.min(target,Math.round(rate*.015))*.99*(.1+.9*p('spread')/6000)))
    filter=Math.round(p('filter'))
    sat=p('distortion')
    drive=scale.drive(p('level'))
    ceiling=scale.ceiling(p('level'))
    knee=p('knee')/6000
    asymmetry=p('asymmetry')/6000
    fraction=scale.crush(p('sampleRate'))/44100
    resolution=p('bits')>=6000?0:2**scale.bits(p('bits'))
    brightness=p('tone')/3000
    const toneHz=brightness>0?scale.hz(brightness,1):scale.hz(1+brightness,0)
    const g=Math.tan(Math.PI*Math.min(.49,toneHz/rate))
    pole=g/(1+g)
    const cutoff=p('cutoff')/6000,res=p('resonance')/6000
    tune(cutoff,res)
    for(let i=0;i<output[0]!.length;i++){
      const a=input[0]?.[i]??0,b=(input[1]??input[0])?.[i]??0
      let al=a*level,br=b*level
      if(model===0)al=br=(al+br)*.5
      if(model===2){
        const m=(al+br)*.5
        al+=x*(pan<0?m-al:-al)
        br+=x*(pan>0?m-br:-br)
      }
      ol[offset]=al
      or[offset]=br
      const il=ol[(offset+offsetSize-lagL)%offsetSize]!,ir=or[(offset+offsetSize-lagR)%offsetSize]!
      offset=(offset+1)%offsetSize
      if(!keep)delay+=(target-delay)*smooth
      const lfo=wow?Math.sin(2*Math.PI*phase):0
      const span=Math.max(1,Math.min(size-2,delay+wow*(2+lfo)))
      if(sweep&&!(i%16)){
        const at=phase-(model===3?0:inc*span)
        tune(cutoff+sweep*.25*(1+Math.sin(2*Math.PI*at)),res)
      }
      phase=(phase+inc)%1
      let yl=model===3?il:tap(l,span),yr=model===3?ir:tap(r,span)
      if(fade<1){
        yl=yl*fade+tap(l,previous)*(1-fade)
        yr=yr*fade+tap(r,previous)*(1-fade)
        fade=Math.min(1,fade+100/rate)
      }
      if(diffusion){
        const early=Math.max(1,span-lagFrames)
        yl=left.diffuse(yl,tap(l,early))
        yr=right.diffuse(yr,tap(r,early))
      }
      const a1=left.process(model===2?yr:yl),b1=right.process(model===2?yl:yr)
      l[pos]=model===3?0:clip(il+a1*feedback)
      r[pos]=model===3?0:clip(ir+b1*feedback)
      pos=(pos+1)%size
      const mid=(a1+b1)*.5
      output[0]![i]=a*dry+left.color(mid+width*(a1-mid))*wet
      output[1]![i]=b*dry+right.color(mid+width*(b1-mid))*wet
    }
  }
}
