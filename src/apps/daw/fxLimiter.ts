// Component envelopes work on signal amplitude. Smoothing reduction in
// decibels produces a different attack, particularly on isolated peaks.
type ReadDial=(name:string)=>number

// AudioParams include exact offsets for jumps inside a render quantum.
// Preserve those and decimate only the interior of smooth ramps. Static
// controls leave a single segment, including on WebKit.
export function makeDynamicsSpans(names:string[]){
  let marks=new Uint8Array(128)
  return (values:Record<string,Float32Array>,n:number)=>{
    let varying=false
    for(const name of names){
      const v=values[name]!
      if(v.length<=1)continue
      if(!varying){
        if(n>marks.length)marks=new Uint8Array(n)
        marks.fill(0)
        varying=true
      }
      for(let i=1;i<n;i++)if(v[i]!==v[i-1]&&(
        i%8===0||i===1||v[i-2]===v[i-1]||v[i]===v[i+1]))marks[i]=1
    }
    return varying?marks:undefined
  }
}

// Signed knee applies opposing log and exponential curves, before ratio.
// Forty decibels of detector range and 24 dB of expansion bound the
// response even when an external key is much hotter than the program.
export function makeKnee(){
  let previous=NaN,inverse=1,coefficient=0,log=0
  return {
    set(ratio:number,knee:number){
      inverse=1/ratio
      if(knee===previous)return
      previous=knee
      const x=Math.expm1(Math.log(201)*Math.abs(knee))/(knee>0?200:1000)
      coefficient=x/(1+x)
      log=Math.log1p(x)
    },
    transfer(db:number){
      if(db<=0)return db
      const over=Math.min(40,db)
      const shaped=coefficient<1e-8?over:previous>0?Math.log1p(coefficient*over)/log:
        Math.expm1(over*log)/coefficient
      return db+Math.min(24,shaped*inverse-over)
    },
  }
}

export function makeLimiter(rate:number,knee:ReturnType<typeof makeKnee>,meter?:Float32Array){
  const gain=(v:number)=>v<=-80?0:10**(v*.05)
  const coefficient=(frames:number,stages=1,speed=1)=>
    frames<=0?1:-Math.expm1(-Math.LN10*speed*Math.sqrt(stages)/frames)
  const span=Math.ceil(rate)+2
  const rawL=new Float32Array(span),rawR=new Float32Array(span)
  // Cumulative sums let the RMS window vary during automation without
  // resizing or rescanning the history on the rendering thread.
  const squares=new Float64Array(span)
  const peaks=new Float32Array(span),times=new Uint32Array(span)
  const comp=new Float64Array(8),rising=new Float64Array(8).fill(1),falling=new Float64Array(8)
  let pos=0,frame=0,sum=0,head=0,end=0,gate=1
  let compOrder=1,riseOrder=1,fallOrder=1
  let stride=0,inputPeak=0,outputPeak=0,reduction=1,externalPeak=0
  const period=Math.max(1,Math.round(.01*rate))
  function order(next:number,prev:number,values:Float64Array){
    next=Math.max(1,Math.min(8,1+Math.round(next)))
    if(next>prev)values.fill(values[prev-1]!,prev,next)
    return next
  }
  function color(x:number,sat:number){
    const a=Math.abs(x)
    return sat>=1||a<=sat?x:Math.sign(x)*(sat-(1-sat)*Math.expm1((sat-a)/(1-sat)))
  }
  return (input:Float32Array[],output:Float32Array[],p:ReadDial,dry?:Float32Array[],key?:Float32Array[],
      start=0,stop=output[0]!.length)=>{
    const rateMs=.001*rate
    const pre=gain(p('limitGain')),sat=p('saturation')
    const hard=gain(p('limitCeiling'))
    const ceiling=hard*(p('safety')>=.5?1:.975)
    const latency=Math.round(rateMs*p('limitAttack'))
    const hold=Math.max(latency,Math.round(rateMs*p('hold')),1)
    const threshold=Math.max(.001,gain(p('compThreshold')))
    const ratio=p('compRatio'),amount=p('compKnee')
    knee.set(ratio,amount)
    const compress=ratio!==1||amount!==0
    const width=Math.max(1,Math.round(rateMs*p('compRms')))
    compOrder=order(p('compCurve'),compOrder,comp)
    riseOrder=order(p('attackCurve'),riseOrder,rising)
    fallOrder=order(p('releaseCurve'),fallOrder,falling)
    const cAttack=coefficient(rateMs*p('compAttack'),compOrder,2)
    const cRelease=coefficient(rateMs*p('compRelease'),compOrder)
    const attack=coefficient(latency,riseOrder,2.5)
    const release=coefficient(rateMs*p('limitRelease'),fallOrder)
    const gateClose=coefficient(Math.max(1,rateMs*p('gateRelease')))
    const gateFloor=p('gateGain'),gateLimit=gain(p('gateThreshold'))
    const source=p('sidechain')>=.5?key:input
    const detectorL=source?.[0],detectorR=source?.[1]??detectorL
    const left=input[0],right=input[1]??left
    for(let j=start;j<stop;j++){
      const l=rawL[pos]=left?.[j]??0,r=rawR[pos]=right?.[j]??0
      const u=detectorL?.[j]??0,v=detectorR?.[j]??0
      const power=.5*(u*u+v*v)
      sum+=power
      squares[pos]=sum
      const energy=width===1?power:(sum-squares[(pos+span-width)%span]!)/width
      let detector=Math.sqrt(Math.max(0,energy))
      for(let n=0;n<compOrder;n++){
        const prev=comp[n]!
        detector=comp[n]=prev+(detector-prev)*(detector>prev?cAttack:cRelease)
      }
      let compression=1
      if(compress&&detector>threshold){
        const db=20*Math.log10(detector/threshold)
        compression=10**(.05*(knee.transfer(db)-db))
      }
      const peak=Math.max(Math.abs(l),Math.abs(r))*pre

      // A descending deque retains the exact maximum of the hold window.
      // Unsigned differences handle a wrap during long monitor sessions.
      while(head!==end&&((frame-times[head]!)>>>0)>=hold)head=(head+1)%span
      while(head!==end){
        const prev=(end+span-1)%span
        if(peaks[prev]!>peak)break
        end=prev
      }
      peaks[end]=peak
      times[end]=frame
      end=(end+1)%span
      let held=peaks[head]!
      for(let n=0;n<fallOrder;n++){
        const prev=falling[n]!
        held=falling[n]=held>=prev?held:prev+(held-prev)*release
      }
      // The two detectors are parallel. They share one gain stage and
      // the lookahead smoother, even when the key comes from another bus.
      let attenuation=held*compression>ceiling?ceiling/held:compression
      gate=peak>=gateLimit?attenuation:gate+(attenuation*gateFloor-gate)*gateClose
      attenuation=gate
      for(let n=0;n<riseOrder;n++){
        const prev=rising[n]!
        attenuation=rising[n]=prev+(attenuation-prev)*attack
      }
      const at=(pos+span-latency)%span
      const a=output[0]![j]=color(Math.max(-hard,Math.min(hard,rawL[at]!*pre*attenuation)),sat)
      const b=output[1]![j]=color(Math.max(-hard,Math.min(hard,rawR[at]!*pre*attenuation)),sat)
      if(dry){dry[0]![j]=rawL[at]!;dry[1]![j]=rawR[at]!}
      if(meter){
        inputPeak=Math.max(inputPeak,Math.abs(l),Math.abs(r))
        externalPeak=Math.max(externalPeak,detector)
        outputPeak=Math.max(outputPeak,Math.abs(a),Math.abs(b))
        reduction=Math.min(reduction,attenuation)
        if(++stride>=period){
          const cursor=meter[0]!*4+1
          meter[cursor]=inputPeak
          meter[cursor+1]=outputPeak
          meter[cursor+2]=reduction
          meter[cursor+3]=externalPeak
          meter[0]=(meter[0]!+1)%((meter.length-1)/4)
          inputPeak=outputPeak=externalPeak=stride=0
          reduction=1
        }
      }
      pos=(pos+1)%span
      frame=(frame+1)>>>0
    }
  }
}
