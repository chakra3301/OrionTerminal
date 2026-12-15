import type { StudioRun } from './fxStudioDsp'

// Two input paths feed a three-band state-variable filter. Clipping the
// combined input would lose the effect of each band saturating separately.
// The split, pre-emphasis and post-filter constants were measured at 44.1 kHz.
export function makeBlood(rate:number):StudioRun{
  const scale=44100/rate
  const emphasis=Math.min(1,.125*scale),split=Math.min(1,.25*scale)
  let frequency=0,amount=0,drive=0,alpha=0,gain=0
  const clip=(x:number)=>Math.max(-1,Math.min(1,x))
  const saturate=(x:number)=>Math.sin(clip(x*drive)*Math.PI*.5)
  function channel(){
    let colorLow=0,colorBand=0,boostLow=0,boostBand=0,low=0,band=0,a=0,b=0
    return (x:number)=>{
      colorLow+=frequency*colorBand
      colorBand+=frequency*(x-colorLow-colorBand)
      boostLow+=emphasis*boostBand
      const edge=x-boostLow-boostBand
      boostBand+=emphasis*edge
      const dry=x+.125*edge
      const pre=dry+(colorBand-dry)*amount
      low+=split*band
      const high=pre-low-band
      band+=split*high
      const z=clip(saturate(low)+saturate(band)+saturate(high))
      a+=alpha*(z-a)
      b+=alpha*(a-b)
      return b*gain
    }
  }
  const l=channel(),r=channel()
  return (input,output,p)=>{
    frequency=Math.min(1.1,scale*(p('color')/10000)**3)
    amount=p('preBand')/10000
    drive=1+(p('x100')>=.5?2500:25)*(p('preAmp')/10000)**3
    alpha=1-(.2+.7*p('postFilter')/10000)**scale
    gain=(p('postGain')/10000)**2
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0
      output[0]![i]=l(x)
      output[1]![i]=r(input[1]?.[i]??x)
    }
  }
}

// A stereo-linked fast detector and slower follower separate initial
// transients from sustained sound. Only the upper branch drives them.
export function makeTransient(rate:number):StudioRun{
  let left=0,right=0,peak=0,slow=0,tail=0
  const fall=Math.exp(-1/(.003*rate))
  return (input,output,p)=>{
    const hz=5+995*(p('split')/160)**2
    const k=Math.tan(Math.PI*hz/rate),alpha=k/(1+k)
    const dry=Math.min(1,2-p('balance')/80),wet=Math.min(1,p('balance')/80)
    const amount=p('attack')/80-1,attack=amount*amount,release=p('release')/80-1
    const gain=10**((p('gain')/80-1)*.45)
    const v=p('drive')/160,drive=.091+Math.min(1,4*v)*(.66*21**v-.091)
    const rise=1-Math.exp(-1/(rate*(.003*3**Math.round(p('attackShape')))))
    const decay=Math.exp(-1/(rate*(.011*2.2**Math.round(p('releaseShape')))))
    const active=p('on')>=.5
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      const loL=left+alpha*(x-left),loR=right+alpha*(y-right)
      left=2*loL-left
      right=2*loR-right
      const l=x-loL,r=y-loR
      peak=Math.max(Math.abs(l),Math.abs(r),peak*fall)
      tail=Math.max(peak,tail*decay)
      const delta=peak>1e-7?Math.max(0,1-slow/peak):0
      slow+=(peak-slow)*rise
      const onset=amount>0?1+attack*(.073+2.168*delta*delta):1/(1+attack*(.146+113*delta**3))
      const level=Math.min(8,Math.max(.915,(.31/Math.max(.001,tail))**.8))
      const sustain=release>0?1+release*release*(level-1):
        1-Math.min(1,Math.max(0,1-tail/.42)**.7)*release*release
      const z=wet*onset*sustain
      const hotL=l*z,hotR=r*z
      const hot=Math.max(Math.abs(hotL),Math.abs(hotR))
      const driveGain=hot>1e-8?Math.tanh(hot*drive)/(hot*drive):1
      output[0]![i]=active?gain*(dry*loL+hotL*driveGain):x
      output[1]![i]=active?gain*(dry*loR+hotR*driveGain):y
    }
  }
}

export function bypassHz(value:number){
  return value>500000?500+(value-500000)*.019:Math.max(10,value*.001)
}

export function makeSpreader(rate:number,bypass:typeof bypassHz):StudioRun{
  // A matched 24 dB/octave low and high split yields a flat all-pass
  // mono sum. Diffuse just the upper mids, feeding opposite polarities
  // to left and right. No delay or stereo width is added to the bass.
  let a=0,b=0,c=0,d=0
  function section(sign:number){
    let u=0,v=0
    return (x:number)=>{
      const k=sign>0?c:d
      const y=k*x+u
      u=2*sign*k*x+a*y+v
      v=k*x+b*y
      return y
    }
  }
  function split(sign:number){
    const one=section(sign),two=section(sign)
    return (x:number)=>two(one(x))
  }
  function allpass(seconds:number,k:number){
    const buffer=new Float32Array(Math.max(1,Math.round(rate*seconds)))
    let i=0
    return (x:number)=>{
      const y=buffer[i]! - k*x
      buffer[i]=x+k*y
      if(++i===buffer.length)i=0
      return y
    }
  }
  const loL=split(1),loR=split(1),hiL=split(-1),hiR=split(-1)
  const first=allpass(.00043,.68),second=allpass(.00143,-.71)
  const third=allpass(.00238,.56),last=allpass(.00496,-.34)
  return (input,output,p)=>{
    const k=Math.tan(Math.PI*Math.min(.47,bypass(p('lowBypass'))/rate))
    const norm=1/(1+Math.SQRT2*k+k*k)
    a=2*(1-k*k)*norm
    b=(Math.SQRT2*k-1-k*k)*norm
    c=k*k*norm
    d=norm
    const spread=p('spread')/10000,width=p('separation')/10000
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      const l=hiL(x),r=hiR(y)
      const smeared=last(third(second(first(.5*(l+r)))))
      const side=(.5*(l-r)+smeared*spread)*(1+width)
      output[0]![i]=loL(x)+.5*(l+r)+side
      output[1]![i]=loR(y)+.5*(l+r)-side
    }
  }
}
