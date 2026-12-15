import type { StudioRun } from './fxStudioDsp'

export function luxeGain(x:number){return 10**((Math.sqrt(Math.max(0,x+600)*75/28)-60)/20)}
export function luxeTime(x:number){return .5*(x/5000)**2}
export function luxeDecay(x:number){
  // Interpolate RT60 observations made on short, isolated synthetic sweeps.
  const knots=[.25,.31,.49,1.11,2.42,4.02,6.99,11.6]
  const i=Math.min(6,Math.floor(x/3000))
  return knots[i]!+(knots[i+1]!-knots[i]!)*(x/3000-i)
}

// Diffusion allpasses feed an eight-line orthogonal feedback network.
// A second, variable-speed read head adds pitch-shifted regeneration or
// two independently delayed harmonies without moving the dry signal.
export function makeLuxe(rate:number,gain:typeof luxeGain,time:typeof luxeTime,decay:typeof luxeDecay):StudioRun{
  const tau=2*Math.PI
  const safe=(x:number)=>Number.isFinite(x)?Math.max(-8,Math.min(8,x)):0
  const smooth=(seconds:number)=>1-Math.exp(-1/(rate*Math.max(.00001,seconds)))
  const filter=(hz:number)=>1-Math.exp(-tau*hz/rate)
  const cap=(seconds:number)=>Math.min(2*rate,Math.max(0,seconds*rate))
  const delaySize=Math.ceil(rate*.25)+8
  const delay=Array.from({length:8},()=>new Float32Array(delaySize))
  const taps=new Float64Array(8),tone=new Float64Array(8),lengths=new Float64Array(8)
  const mags=new Float64Array(8),rates=new Float64Array(8),phase=new Float64Array(8)
  const sizes=[.0291,.0337,.0379,.0413,.0437,.0491,.0527,.0579]
  const sample=(buffer:Float32Array,pos:number,dt:number,hq=false)=>{
    const size=buffer.length,x=(pos+size-dt)%size,i=Math.floor(x),t=x-i
    const a=buffer[i]!,b=buffer[(i+1)%size]!
    if(!hq)return a+t*(b-a)
    const l=buffer[(i+size-1)%size]!,r=buffer[(i+2)%size]!
    return a+.5*t*(b-l+t*(2*l-5*a+4*b-r+t*(3*(a-b)+r-l)))
  }
  const side=(ch:number)=>{
    const history=Math.ceil(2.1*rate)+8
    const pre=new Float32Array(history),pitch=new Float32Array(history)
    const ap=[.0019,.0037,.0059,.0093].map((s,i)=>new Float32Array(Math.round(rate*(s+.00031*(i+1)*ch))))
    const heads=new Int32Array(ap.length)
    let high=0,low=0,feedbackHigh=0,feedbackLow=0,fb=0,z1=0,z2=0,index=0
    function signal(x:number,hi:number,lo:number,predelay:number,diff:number){
      low+=hi*(x-low)
      high+=lo*(low-high)
      pre[index]=low-high
      let v=sample(pre,index,predelay)
      for(let i=0;i<ap.length;i++){
        const line=ap[i]!,j=heads[i]!,a=line[j]!,y=a+v*diff
        line[j]=v-y*diff
        heads[i]=(j+1)%line.length
        v=y
      }
      return safe(v+fb)
    }
    function voice(cents:number,stage:number,delaySamples:number){
      if(!cents)return sample(pitch,index,delaySamples)
      const t=stage<.5?stage+.5:stage-.5
      const w=.5-.5*Math.cos(tau*stage)
      return w*sample(pitch,index,delaySamples+stage*rate*.045)+(1-w)*sample(pitch,index,delaySamples+t*rate*.045)
    }
    function feedback(x:number,amount:number,delaySamples:number,semitones:number,stage:number,hi:number,lo:number){
      pitch[index]=x
      const a=voice(semitones,stage,delaySamples)
      feedbackHigh+=hi*(a-feedbackHigh)
      feedbackLow+=lo*(feedbackHigh-feedbackLow)
      fb=safe(amount*(feedbackHigh-feedbackLow))
    }
    function forward(x:number,direct:number,off1:number,off2:number,g1:number,g2:number,f1:number,f2:number,q1:number,q2:number){
      pitch[index]=x
      fb=0
      return direct*x+g1*voice(f1,q1,off1)+g2*voice(f2,q2,off2)
    }
    function peak(x:number,b0:number,b1:number,b2:number,a2:number){
      index=(index+1)%history
      const y=safe(b0*x+z1)
      z1=safe(b1*(x-y)+z2)
      z2=safe(b2*x-a2*y)
      return y
    }
    return {signal,feedback,forward,peak}
  }
  const left=side(0),right=side(1)
  let write=0,detL=0,detR=0,env=0,follower=0,stage=0,stage1=0,stage2=0
  return (input,output,p,bpm,_beat,_dry,key)=>{
    const wet=gain(p('wet')),dry=gain(p('dry')),inGain=gain(p('input'))
    const mode=Math.round(p('freeze')),lock=mode!==0
    const high=filter(p('high')),low=filter(p('low')),toneCoeff=filter(1580*10.5**(p('brightness')/1000))
    const stereo=p('width')/100,hq=!!p('hq')
    const sync=(key:string,tick:string,knob:string)=>cap(p(key)?p(tick)*60/(192*bpm):time(p(knob)))
    const pre=sync('preSync','preTime','pre'),diff=.985-p('diffusion')*.0049,character=p('character')/1000
    const depth=p('modDepth')*.000023*rate,freq=.04+5*(p('rate')/1000)**2
    const t60=decay(p('decay')),size=.45+p('size')*.0068
    // A larger tank has fewer reflections per second. Compensate the
    // return energy outside the feedback path so it cannot drive the loop.
    const density=Math.max(-.7,Math.min(4.75,(p('decay')-1870)*.00123))
    const returnGain=wet*10**((density+.051*(p('size')-50))/20)
    for(let j=0;j<8;j++){
      lengths[j]=Math.max(2,rate*size*sizes[j]!*(1+Math.sin(j*7)*character*.17))
      mags[j]=lock?1:Math.exp(-6.907755*lengths[j]!/(rate*t60))
      rates[j]=tau*freq*(.89+j*.039)/rate
    }
    const pitch=p('shift')/10,fbDelay=sync('feedbackSync','feedbackTime','delay')
    const fbGain=.82*p('feedback')/1000,fbMix=p('feedbackMix')/1000
    const fbHigh=filter(p('feedbackHigh')),fbLow=filter(p('feedbackLow'))
    const forward=p('pitchMode')===1,direct=p('direct')/1000
    const pitch1=p('pitch1'),pitch2=p('pitch2'),amp1=p('amp1')/1000,amp2=p('amp2')/1000
    const offset1=sync('sync1','time1','delay1'),offset2=sync('sync2','time2','delay2')
    const delta=(semitones:number)=>(1-2**(semitones/12))/(rate*.045)
    const d0=delta(pitch),d1=delta(pitch1),d2=delta(pitch2)
    const A=10**(p('peakGain')/4000),theta=tau*Math.min(.47,p('peakFreq')/rate)
    const alpha=Math.sin(theta)*.5/Math.max(.05,p('peakQ')/1000),k=1/(1+alpha/A)
    const b0=(1+alpha*A)*k,b1=-2*Math.cos(theta)*k,b2=(1-alpha*A)*k,a2=(1-alpha/A)*k
    const detector=p('detector'),threshold=10**(p('threshold')/2000)
    const mod=p('useKey')&&p('sidechain')&&key?.length?key:input
    const cut=filter(p('detectorLow')),rest=p('offset')*.01,scale=p('scale')/1000
    const attack=smooth(.2*(p('attack')/1000)**2),release=smooth(2*(p('release')/1000)**2)
    const glide=smooth(.1*(p('smooth')/1000)**2),limit=!!p('limiter')
    for(let i=0;i<output[0]!.length;i++){
      const a=input[0]?.[i]??0,b=input[1]?.[i]??a
      const ml=mod[0]?.[i]??0,mr=mod[1]?.[i]??ml
      detL+=cut*(ml-detL);detR+=cut*(mr-detR)
      const signal=Math.max(Math.abs(ml-detL),Math.abs(mr-detR))
      env+=(signal>env?attack:release)*(signal-env)
      follower+=glide*(env-follower)
      const depthScale=scale*(Math.max(0,1-threshold/Math.max(follower,1e-8))-rest)
      const change=detector?2**(depthScale*5):1
      const send=mode===1?0:inGain
      const x=left.signal(a*send,high,low,pre,diff),y=right.signal(b*send,high,low,pre,diff)
      for(let j=0;j<8;j++){
        phase[j]=(phase[j]!+rates[j]!)%tau
        const t=lengths[j]!+depth*Math.sin(phase[j]!+j)
        const delayed=sample(delay[j]!,write,t,hq)
        const damped=tone[j]=tone[j]!+(lock?1:toneCoeff)*(delayed-tone[j]!)
        const g=mags[j]!
        taps[j]=damped*(detector===2?g**(1/change):g)
      }
      // Normalized Walsh-Hadamard transform keeps the loop lossless at
      // unity feedback. Separate signed combinations feed the stereo return.
      const mid=(taps[0]!+taps[2]! - taps[4]! - taps[6]!)*.5
      const side=(taps[1]! - taps[3]!+taps[5]! - taps[7]!)*.5
      let l=.48*(mid+side),r=.48*(mid-side)
      for(let step=1;step<8;step*=2)for(let j=0;j<8;j+=2*step)for(let m=j;m<j+step;m++){
        const u=taps[m]!,v=taps[m+step]!
        taps[m]=u+v
        taps[m+step]=u-v
      }
      for(let j=0;j<8;j++){
        const injection=j%2?y:x
        const value=.3535533905932738*taps[j]!+injection*(j===2||j===5?-.5:.5)
        delay[j]![write]=safe(value)
      }
      if(forward){
        l=left.forward(l,direct,offset1,offset2,amp1,amp2,pitch1,pitch2,stage1,stage2)
        r=right.forward(r,direct,offset1,offset2,amp1,amp2,pitch1,pitch2,stage1,stage2)
      }else{
        left.feedback(x*(1-fbMix)+l*fbMix,fbGain,fbDelay,pitch,stage,fbHigh,fbLow)
        right.feedback(y*(1-fbMix)+r*fbMix,fbGain,fbDelay,pitch,stage,fbHigh,fbLow)
      }
      const sep=(l-r)*.5*(1-stereo),amp=returnGain*(detector===1?change:1)
      l=left.peak(l-sep,b0,b1,b2,a2)*amp
      r=right.peak(r+sep,b0,b1,b2,a2)*amp
      const attenuation=limit?1/Math.max(1,Math.abs(l),Math.abs(r)):1
      output[0]![i]=safe(a*dry+l*attenuation)
      output[1]![i]=safe(b*dry+r*attenuation)
      write=(write+1)%delaySize
      stage=(stage+d0+1)%1
      stage1=(stage1+d1+1)%1
      stage2=(stage2+d2+1)%1
    }
  }
}
