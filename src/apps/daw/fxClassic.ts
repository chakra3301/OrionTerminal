type Process=(input:Float32Array[],output:Float32Array[],p:(key:string)=>number)=>void

// The older chorus uses three moving read heads on each delay line.
// Keep their phases independent across edits. Each right-side head is
// displaced by the same stereo angle, even with different sweep rates.
export function chorusShape(x:number,shape:number){
  const t=Math.floor((x-Math.floor(x))*2048)/2048
  const sine=(t:number)=>{
    const v=t-Math.floor(t)
    return (v<.5?1:-1)*(1-(4*(v%.5)-1)**2)
  }
  const y=sine(t)
  if(shape<342)return y
  if(shape<683)return y*y*y
  const a=2*Math.PI*t
  const multi=(3*Math.sin(a)+Math.sin(2*a)+Math.sin(3*a))/(1+Math.SQRT2*2)
  return shape<1024?multi:multi*multi*multi
}

export function makeChorus(rate:number,shape:typeof chorusShape):Process {
  const size=Math.ceil(.04*rate)+4
  const lines=[new Float32Array(size),new Float32Array(size)]
  const phases=[.0005,.001,.0015],deltas=[0,0,0],waves=[0,0,0]
  const z=[0,0]
  let head=0
  return (input,output,p)=>{
    const base=rate*(.00005+.02995*p('hDelay')/1024),depth=rate*p('hDepth')/2000000
    const stereo=p('hStereo')/2048
    const dry=p('hWet')>=512?0:.7
    const lowpass=p('hBand')>=512
    const k=Math.tan(Math.PI*Math.min(.244,8.1757989156*2**(127*p('hCut')/60000)/rate))
    const a=k/(1+k)
    for(let j=0;j<3;j++){
      // The sweep follows a 24-bit phase accumulator. Keeping the
      // fractional error small also matters at long delay times.
      deltas[j]=Math.floor(16777216*5*(p('hRate'+(j+1))/5000)**2/rate)/16777216
      waves[j]=p('hWave'+(j+1))
    }
    for(let i=0;i<output[0]!.length;i++){
      for(let c=0;c<2;c++){
        const x=(input[c]??input[0])?.[i]??0,line=lines[c]!
        line[head]=x
        let sum=0
        for(let j=0;j<3;j++){
          const d=base+depth*(1+shape(phases[j]!+stereo*c,waves[j]!))
          const lo=Math.floor(d),at=(head+size-lo)%size
          sum+=line[at]!+(line[at?at-1:size-1]!-line[at]!)*(d-lo)
        }
        const wet=.42*sum,lo=z[c]!+a*(wet-z[c]!)
        z[c]=2*lo-z[c]!
        output[c]![i]=dry*x+(lowpass?lo:wet-lo)
      }
      for(let j=0;j<3;j++)phases[j]=(phases[j]!+deltas[j]!)%1
      if(++head===size)head=0
    }
  }
}

export function makeSoftClipper():Process{
  return (input,output,p)=>{
    const threshold=Math.min(1,10**(p('threshold')/20)),room=1-threshold
    for(let c=0;c<2;c++){
      const read=input[c]??input[0],write=output[c]!
      for(let i=0;i<write.length;i++){
        const x=read?.[i]??0,a=Math.abs(x)
        write[i]=a<=threshold?x:Math.sign(x)*(room>0?threshold-room*Math.expm1(-(a-threshold)/room):1)
      }
    }
  }
}

// In the vintage mode the gain reduction tapers toward a plateau for
// signals far above threshold. Other modes use a quadratic soft knee.
export function classicReduction(over:number,ratio:number,style:number){
  const mode=style&3
  const width=mode===0?0:mode===1?12:mode===2?20:30
  const x=over+width*.5
  const compressed=x<=0?0:x>=width?over:x*x/(2*width)
  const knee=mode===2?compressed/Math.sqrt(1+(compressed/22)**2):compressed
  return Math.min(30,knee*(1/ratio-1))
}

export function makeCompressor(rate:number,reduce:typeof classicReduction,meter?:Float32Array):Process{
  // The detector sees the three-hertz high-pass output. Hold the
  // processed signal for 64 frames for the secondary peak guard.
  const k=Math.tan(Math.PI*3/rate),hp=k/(1+k)
  const l=new Float32Array(64),r=new Float32Array(64)
  const peaks=new Float32Array(66),dates=new Float64Array(66)
  const peakDecay=.95**(44100/rate),guardRelease=1-Math.exp(-1/(rate*.012))
  let dcL=0,dcR=0,env=0,gain=1,guard=1,start=0,end=0,cursor=0
  return (input,output,p)=>{
    const threshold=p('cThreshold')*.1,ratio=p('cRatio')*.1
    const style=Math.round(p('cStyle')),makeup=10**(p('cGain')/200)
    const attack=-Math.expm1(-Math.LN10*10000/(rate*Math.max(.001,p('cAttack'))))
    const release=-Math.expm1(-Math.LN10*1000/(rate*Math.max(1,p('cRelease'))))
    const a=input[0],b=input[1]??a,x=output[0]!,y=output[1]!
    let minimum=1
    for(let i=0;i<x.length;i++,cursor++){
      const u=(a?.[i]??0)*(1-hp)-dcL,v=(b?.[i]??0)*(1-hp)-dcR
      dcL+=2*hp*u;dcR+=2*hp*v
      const peak=Math.max(Math.abs(u),Math.abs(v))
      env=peak>=env?peak:peak+(env-peak)*peakDecay
      const dB=20*Math.log10(Math.max(env,1e-8))-threshold
      const target=10**(reduce(dB,ratio,style)/20)
      const recovery=style>=4?Math.min(1,release*(1+1.5*gain)):release
      gain+=(target-gain)*(target<gain?attack:recovery)
      minimum=Math.min(minimum,gain)
      const level=gain*makeup,ceiling=level*peak
      while(start<end&&dates[start%66]!<cursor-64)start++
      while(end>start&&peaks[(end-1)%66]!<=ceiling)end--
      dates[end%66]=cursor;peaks[end++%66]=ceiling
      const safe=.98/Math.max(.98,peaks[start%66]!)
      guard+= (safe-guard)*(safe<guard?1:guardRelease)
      const at=cursor&63
      x[i]=l[at]!*guard;y[i]=r[at]!*guard
      l[at]=u*level;r[at]=v*level
    }
    if(meter)meter[0]=Math.max(meter[0]!*.99,-20*Math.log10(Math.max(minimum,.0001)))
  }
}
