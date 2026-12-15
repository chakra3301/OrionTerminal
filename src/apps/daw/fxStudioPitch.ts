import type { StudioRun } from './fxStudioDsp'

// Common clock for read heads on both channels. The grain oscillator
// always runs on input time, so a pitch edit cannot offset a later echo.
export function makePitchShift(rate:number):StudioRun{
  const tau=Math.PI*2
  const size=Math.ceil(.4*rate)+16
  const echoSize=4*rate+8
  const l=new Float32Array(size),r=new Float32Array(size)
  const alignL=new Float32Array(4),alignR=new Float32Array(4)
  const echoL=new Float32Array(echoSize),echoR=new Float32Array(echoSize)
  const grains=Array.from({length:14},()=>({age:0,n:0,lag:0,speed:1}))
  let time=0,cursor=0,next=0,lastMode=-1,seed=19281
  let center=0,period=rate/200,target=period
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/2147483648-1
  const clamp=(x:number)=>Math.max(-3,Math.min(3,x))
  const read=(x:Float32Array,at:number)=>{
    const a=Math.floor(at),u=at-a
    const first=x[a%size]!,second=x[(a+1)%size]!
    const prev=x[(a+size-1)%size]!,after=x[(a+2)%size]!
    return first+.5*u*(second-prev+u*(2*prev-5*first+4*second-after+u*(3*(first-second)+after-prev)))
  }

  // Normalized correlation runs at ~10 kHz. Prefer the first sufficiently
  // strong period and refine between adjacent lags for stable voice pitch.
  const decimate=Math.max(1,Math.floor(rate/10000))
  const window=Math.ceil(rate/(55*decimate))
  const signal=new Float32Array(3*window),corr=new Float32Array(window+1)
  let down=0,mean=0,points=0,probe=0
  const detect=(quick:boolean)=>{
    const length=quick?Math.floor(window/2):window
    if(points<2*length)return 0
    let energy=0
    for(let i=0;i<length;i++)energy+=signal[(points+signal.length-i-1)%signal.length]!**2
    if(energy<1e-7)return 0
    const first=Math.max(2,Math.floor(rate/(decimate*1250)))
    let best=first
    for(let lag=first-1;lag<=length;lag++){
      let cross=0,power=0
      for(let k=0;k<length;k++){
        const a=points+signal.length-1-k
        const delayed=signal[(a-lag)%signal.length]!
        cross+=delayed*signal[a%signal.length]!
        power+=delayed*delayed
      }
      corr[lag]=2*cross/(energy+power)
      if(lag>first&&corr[lag-1]!>corr[lag]!&&corr[lag-1]!>.85){best=lag-1;break}
      if(lag>first&&lag<length&&corr[lag]!>corr[best]!)best=lag
    }
    if(corr[best]!<.53)return 0
    const a=corr[best-1]!,b=corr[best]!,c=corr[best+1]!
    return decimate*(best+Math.max(-.5,Math.min(.5,(a-c)/((a+c-2*b)*2||1))))
  }

  return (input,output,p,bpm,_beat,dry)=>{
    const granular=p('algorithm'),quick=!p('accurate'),channel=p('analysis')
    const pitch=2**(p('pitch')/1200),formant=2**(p('formant')/1200)
    const strength=p('correction')/65536,blend=p('blend')/2400
    const duration=Math.round(p('duration')*rate/100000),density=p('density')/100
    const jitter=p('jitter')/100,randomness=p('random')/100
    const mode=p('delayMode'),feedback=Math.min(.97,p('feedback')/100)
    const delay=Math.min(echoSize-1,Math.max(1,Math.round(rate*p('delay')*(p('sync')?60/(384*bpm):1/768))))
    const tune=Math.round(p('absolute'))
    if(lastMode!==granular){
      for(const g of grains)g.n=0
      lastMode=granular
      next=time
      center=time
    }
    for(let i=0;i<output[0]!.length;i++,time++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      const e=time%echoSize,head=(e+echoSize-delay)%echoSize
      const u=echoL[head]!,v=echoR[head]!
      const a=mode===2?u:mode===1?x+feedback*u:x
      const b=mode===2?v:mode===1?y+feedback*v:y
      l[time%size]=a;r[time%size]=b
      if(!granular){
        mean+=channel===1?a:channel===2?b:(a+b)*.5
        if(++down===decimate){
          signal[points++%signal.length]=mean/decimate
          down=0;mean=0
          if(--probe<=0){
            const detected=detect(quick)
            if(detected)target=detected
            probe=Math.round(.008*rate/decimate)
          }
        }
        period+=(target-period)*.003
      }
      if(time>=next){
        const g=grains[cursor++%grains.length]!
        g.age=time-next
        if(granular){
          g.n=duration
          g.speed=pitch
          g.lag=4+duration*Math.max(0,pitch-1)+duration*randomness*(1+random())*.5
          next+=duration/density*(1+jitter*random()*.72)
        }else{
          // Period-synchronous overlap-add. A voice grain's play rate
          // controls the formant envelope, its hop controls the output note.
          const ratio=tune?Math.min(3,Math.max(.4,pitch*period*261.625565*2**(tune-2)/rate)):pitch
          const hop=period/ratio
          g.n=hop*2
          g.speed=Math.min(2,Math.max(.5,formant*ratio**(1-strength)))
          const desired=next+hop-rate*(quick?.028:.056)
          center+=Math.round((desired-center)/period)*period
          g.lag=Math.max(4+g.n*Math.max(0,g.speed-1),next-center+g.speed*hop)
          next+=hop
        }
      }
      let left=0,right=0
      for(const g of grains){
        if(g.age>=g.n)continue
        // Music mode sums complete grains. Density 2 is unity at zero
        // pitch. Higher densities deliberately raise coherent signals.
        const w=.5-.5*Math.cos(tau*g.age/g.n)
        const at=time+size-g.lag+g.age*(g.speed-1)
        left+=w*read(l,at)
        right+=w*read(r,at)
        g.age++
      }
      if(mode===3){left+=feedback*u;right+=feedback*v}
      const regen=mode===3||!granular?1:Math.min(1,2/density)
      echoL[e]=clamp(mode===2?x+feedback*left*regen:left*regen)
      echoR[e]=clamp(mode===2?y+feedback*right*regen:right*regen)
      const idx=time&3
      const directL=alignL[idx]!,directR=alignR[idx]!
      alignL[idx]=x;alignR[idx]=y
      if(dry){dry[0]![i]=directL;dry[1]![i]=directR}
      output[0]![i]=directL+(left-directL)*blend
      output[1]![i]=directR+(right-directR)*blend
    }
  }
}
