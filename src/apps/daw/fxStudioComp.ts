import type { StudioRun } from './fxStudioDsp'

// Frequency marks measured using the first sample of a fourth-order
// high-pass impulse. Interpolate the log frequency with a cubic tangent
// so slow sweeps have no corner at the measured marks.
export function compressorCutoff(value:number){
  const hz=[20,23.65,28.15,33.8,41.78,51.94,65.01,81.35,102.28,127.98,159.35,198,244.54,300.35,
    367.5,447.19,541.35,652.79,783.41,936.23,1114.3,1321.51,1561.42,1838.6,2157.95,2524.9,
    2945.72,3427.03,3976.48,4602.41,5313.8,6121.24,7035.77,8069.7,9237,10552.91,12033,
    13697.56,15565,17657.75,20000]
  if(value<=20)return 20
  if(value>=20000)return 20000
  const i=Math.floor(value/500),t=i?value/500-i:(value-20)/480
  if(t===0)return hz[i]!
  const a=Math.log(hz[i]!),b=Math.log(hz[i+1]!)
  const m=i?.5*(b-Math.log(hz[i-1]!)):b-a
  const n=i<39?.5*(Math.log(hz[i+2]!)-a):b-a
  return Math.exp(a+t*(m+t*(3*(b-a)-2*m-n+t*(m+n-2*(b-a)))))
}

export function makeMultiComp(rate:number,cutoff:typeof compressorCutoff,config?:{
  meter?:Float32Array;begin?:number;end?:number
}):StudioRun{
  const half=52,length=2*half+1
  // Symmetric Kaiser window with a wider transition at higher splits.
  const bessel=(x:number)=>{
    let sum=1,term=1
    for(let i=1;i<15;i++){term*=x*x/(4*i*i);sum+=term}
    return sum
  }
  const beta=5.104
  const window=Float64Array.from({length:half+1},(_,j)=>
    bessel(beta*Math.sqrt(1-(j/half)**2))/bessel(beta))
  const l=new Float32Array(length),r=new Float32Array(length)
  let pos=0
  function split(high:boolean){
    // Fourth-order Butterworth in two biquads, or a symmetric windowed
    // sinc. The same FIR kernel in opposing branches recombines to unity.
    const h=new Float64Array(half+1)
    let previous=-1,k=0,norm1=0,norm2=0,linear=false
    function tune(value:number,useFir:boolean){
      if(value===previous&&useFir===linear)return
      previous=value
      linear=useFir
      const u=Math.min(.49,cutoff(value)/rate)
      if(!useFir){
        k=Math.tan(Math.PI*u)
        norm1=1/(1+1.847759065*k+k*k)
        norm2=1/(1+.765366865*k+k*k)
        return
      }
      h[0]=2*u
      const angle=2*Math.PI*u,side=.17*angle
      const a=2*Math.cos(angle),b=2*Math.cos(side)
      let x=Math.sin(angle),y=Math.sin(side),s=0,t=0
      for(let j=1;j<=half;j++){
        h[j]=window[j]! *x*y/(Math.PI*side*j*j)
        const m=a*x-s,n=b*y-t
        s=x;t=y;x=m;y=n
      }
    }
    function fir(){
      let center=pos-half
      if(center<0)center+=length
      let plus=center,minus=center
      let left=l[center]! *h[0]!,right=r[center]! *h[0]!
      for(let j=1;j<=half;j++){
        if(++plus===length)plus=0
        if(--minus<0)minus=length-1
        left+=(l[plus]!+l[minus]!) *h[j]!
        right+=(r[plus]!+r[minus]!) *h[j]!
      }
      filter.left=high?l[center]! - left:left
      filter.right=high?r[center]! - right:right
    }
    function channel(){
      let s=0,t=0,u=0,v=0
      // Trapezoidal integration stores the low- and band-pass states.
      // A moving cutoff keeps those states even on a steep automation jump.
      return (x:number)=>{
        const band=(s+k*(x-t))*norm1,low=t+k*band
        s=2*band-s
        t=2*low-t
        const y=high?x-low-1.847759065*band:low
        const second=(u+k*(y-v))*norm2,last=v+k*second
        u=2*second-u
        v=2*last-v
        return high?y-last-.765366865*second:last
      }
    }
    const left=channel(),right=channel()
    const filter={tune,fir,left:0,right:0,iir(x:number,y:number){
      filter.left=left(x)
      filter.right=right(y)
    }}
    return filter
  }
  function pole(time:number){
    const w=Math.min(1.425,2*Math.PI*10000/(rate*time))
    return w*(1+w*(-.22906+w*(.23033+w*(-.21021+w*.11782))))
  }
  // 2.56 seconds of peak, output and gain reduction per column. Only
  // realtime instances collect history. Reading it never blocks processing.
  const meter=config?.meter,interval=Math.max(1,Math.round(rate/100))
  let samples=0,cursor=0
  function measure(index:number,x:number,y:number,reduction:number){
    const i=1+12*cursor+index
    meter![i]=Math.max(meter![i]!,x)
    meter![i+1]=Math.max(meter![i+1]!,y)
    meter![i+2]=Math.max(meter![i+2]!,reduction)
  }
  function band(key:string,index:number){
    let peak=0,env=0,gain=1,threshold=1,ratio=0,knee=0,attack=0,release=0,mode=0
    const a=key+'Attack',r=key+'Release',g=key+'Gain',t=key+'Threshold',m=key+'Mode',q=key+'Ratio',k=key+'Knee'
    return {
      tune(p:(k:string)=>number){
        mode=Math.round(p(m))
        gain=8**(p(g)/65536)-1
        threshold=10**(3*(p(t)/65536-1))
        ratio=p(q)/65536
        // The soft transition is quadratic in linear amplitude. A small
        // fixed floor is most apparent on quiet signals near -60 dB.
        knee=.995*(1-(p(k)/65536)**2)+.005/threshold
        // Peak hold decays ahead of the two-tap low-pass. Its pole can be
        // negative at sub-millisecond attacks. The fit is bounded outside
        // the measured range so automation stays stable at all rates.
        attack=pole(p(a))
        release=Math.exp(-10000/(rate*p(r)))
      },
      process(left:number,right:number){
        const x=Math.max(Math.abs(left),Math.abs(right))
        const last=peak
        peak=x>peak?x:peak*release
        env+=((peak+last)*.5-env)*attack
        const z=env/threshold-1
        const over=z<=-knee?0:z>=knee?z:(z+knee)**2/(4*knee)
        const scale=mode===0?1/(1+ratio*over):1
        const mult=mode===1?0:scale*gain
        if(meter)measure(index,x,x*mult,1-scale)
        return mult
      },
    }
  }
  // The optional final stage limits the two channels independently. Its
  // fast envelope starts reducing levels below unity, before hard clipping.
  const fast=pole(1),fall=Math.exp(-10000/(rate*150))
  function ceiling(){
    let peak=0,env=0
    return (x:number)=>{
      const last=peak,amp=Math.abs(x)
      peak=amp>peak?amp:peak*fall
      env+=((peak+last)*.5-env)*fast
      const z=env/.87096-1
      const over=z<=-.195?0:z>=.195?z:(z+.195)**2/.78
      return Math.max(-.99999,Math.min(.99999,x/(1+.75*over)))
    }
  }
  const limitL=ceiling(),limitR=ceiling()
  const low=band('low',0),mid=band('mid',3),high=band('high',6)
  const lp=split(false),hp=split(true),midBottom=split(true),midTop=split(false)
  return (input,output,p,_bpm,_beat,dry)=>{
    const fir=p('fir')!==0,limiter=p('limiter')!==0
    const gain=4**(p('output')/65536)-1
    const reuseLow=p('midLow')===p('lowCut'),reuseHigh=p('midHigh')===p('highCut')
    lp.tune(p('lowCut'),fir)
    hp.tune(p('highCut'),fir)
    if(!fir||!reuseLow)midBottom.tune(p('midLow'),fir)
    if(!fir||!reuseHigh)midTop.tune(p('midHigh'),fir)
    low.tune(p)
    mid.tune(p)
    high.tune(p)
    const from=config?.begin??0,end=config?.end??output[0]!.length
    for(let i=from;i<end;i++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      l[pos]=x
      r[pos]=y
      const index=(pos+half+1)%length
      if(dry){
        dry[0]![i]=fir?l[index]!:x
        dry[1]![i]=fir?r[index]!:y
      }
      let mx,my
      if(fir){
        lp.fir()
        hp.fir()
        if(!reuseLow)midBottom.fir()
        if(!reuseHigh)midTop.fir()
        mx=(reuseHigh?l[index]! - hp.left:midTop.left)-(reuseLow?lp.left:l[index]! - midBottom.left)
        my=(reuseHigh?r[index]! - hp.right:midTop.right)-(reuseLow?lp.right:r[index]! - midBottom.right)
      }else{
        lp.iir(x,y)
        hp.iir(x,y)
        midBottom.iir(x,y)
        midTop.iir(midBottom.left,midBottom.right)
        mx=midTop.left
        my=midTop.right
      }
      const a=low.process(lp.left,lp.right),b=mid.process(mx,my),c=high.process(hp.left,hp.right)
      const left=gain*(a*lp.left+b*mx+c*hp.left)
      const right=gain*(a*lp.right+b*my+c*hp.right)
      output[0]![i]=limiter?limitL(left):left
      output[1]![i]=limiter?limitR(right):right
      if(meter){
        const peak=Math.max(Math.abs(left),Math.abs(right))
        const out=Math.max(Math.abs(output[0]![i]!),Math.abs(output[1]![i]!))
        measure(9,Math.max(Math.abs(x),Math.abs(y)),out,peak&&limiter?1-out/peak:0)
        if(++samples===interval){
          cursor=(cursor+1)&255
          samples=0
          meter[0]=cursor
          meter.fill(0,1+12*cursor,13+12*cursor)
        }
      }
      if(++pos===length)pos=0
    }
  }
}
