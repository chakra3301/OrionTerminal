import type { StudioRun } from './fxStudioDsp'

export function splitGain(x:number){return 1+x*(x<0?1:6.943282347242816)/1800}
export function splitHz(x:number){return 30*(16000/30)**(x/65536)}
export function splitDelay(precision:number){return 384*2**precision}

// A complementary pair at each crossover. The lower split is applied
// to the upper band's output too, for matching phase in all three bands.
export function makeSplitter(rate:number,gain:typeof splitGain,hz:typeof splitHz,latency:typeof splitDelay):StudioRun{
  const orders=[1,2,3,4,6,8,12,16]
  const cutoff=(raw:number)=>Math.min(rate*.475,hz(raw))
  function filter(high:boolean){
    const a1=new Float64Array(8),a2=new Float64Array(8),b=new Float64Array(8)
    const z1=new Float64Array(16),z2=new Float64Array(16)
    let last=-1,old=-1,first=0,sections=0,sign=1
    const polarity=high?-1:1
    function tune(freq:number,slope:number){
      if(last===freq&&old===slope)return
      if(old!==slope){z1.fill(0);z2.fill(0)}
      old=slope
      last=freq
      const order=orders[slope]!,pair=!(order%2),poleCount=pair?order/2:order
      sign=high&&pair&&poleCount%2?-1:1
      const k=Math.tan(Math.PI*freq/rate),square=k*k
      // Two first-order stages can be combined into one biquad.
      const odd=poleCount%2
      first=!pair&&odd?1:0
      sections=odd
      if(odd){
        const d=1/(1+k),t=(k-1)*d
        b[0]=first?(high?d:k*d):(high?d:k*d)**2
        a1[0]=first?t:2*t
        a2[0]=first?0:t*t
      }
      for(let i=0;i<Math.floor(poleCount/2);i++){
        const q=2*Math.cos((2*i+1+odd)*Math.PI/(2*poleCount))
        const d=1/(1+k*q+square)
        for(let j=0;j<(pair?2:1);j++){
          b[sections]=(high?1:square)*d
          a1[sections]=2*(square-1)*d
          a2[sections]=(1-k*q+square)*d
          sections++
        }
      }
    }
    function run(value:number,channel:number){
      let x=value
      for(let i=0;i<sections;i++){
        const j=i+8*channel,u=x*b[i]!,y=u+z1[j]!
        z1[j]=u*polarity*(i<first?1:2)-a1[i]!*y+z2[j]!
        if(i>=first)z2[j]=u-a2[i]!*y
        x=y
      }
      return x*sign
    }
    return {tune,run}
  }
  const low=filter(false),up=filter(true),down=filter(false),high=filter(true)
  const phaseL=filter(false),phaseH=filter(true)

  // Stereo partitioned convolution. One channel occupies each complex
  // component, so one FFT supplies both channels of both crossovers.
  // Processing adds exactly one block to the symmetric kernel's centre.
  function linearPhase(){
    const hop=128,N=hop*2,maxSize=4096,parts=22
    const cs=new Float64Array(maxSize),sn=new Float64Array(maxSize)
    for(let i=0;i<maxSize;i++){
      cs[i]=Math.cos(2*Math.PI*i/maxSize)
      sn[i]=Math.sin(2*Math.PI*i/maxSize)
    }
    function fft(r:Float64Array,i:Float64Array,inverse=false){
      const n=r.length
      for(let p=1,q=0;p<n;p++){
        let bit=n>>1
        while(q&bit){q^=bit;bit>>=1}
        q|=bit
        if(p<q){
          const a=r[p]!,b=i[p]!
          r[p]=r[q]!;i[p]=i[q]!
          r[q]=a;i[q]=b
        }
      }
      for(let d=1;d<n;d*=2){
        const step=maxSize/(d*2)
        for(let p=0;p<n;p+=d*2)for(let a=p,j=0;a<p+d;a++,j+=step){
          const b=a+d,c=cs[j]!,s=inverse?sn[j]!: -sn[j]!
          const u=r[b]!*c-i[b]!*s,v=r[b]!*s+i[b]!*c
          r[b]=r[a]! - u;i[b]=i[a]! - v
          r[a]=r[a]!+u;i[a]=i[a]!+v
        }
      }
      if(inverse)for(let k=0;k<n;k++){r[k]=r[k]!/n;i[k]=i[k]!/n}
    }
    const plane=()=>Array.from({length:parts},()=>new Float64Array(N))
    const xs=plane(),ys=plane()
    const re=new Float64Array(maxSize),im=new Float64Array(maxSize)
    let head=0,offset=0
    function stage(){
      const kr=plane(),ki=plane(),r=new Float64Array(N),i=new Float64Array(N)
      const l=new Float64Array(hop),h=new Float64Array(hop)
      let old=-1,last=-1,len=0,wait=0
      function tune(freq:number,slope:number,delay:number,slew:number){
        if(wait>0){wait--;return}
        const centre=delay-hop,n=2*centre/hop
        if(slope===old&&Math.abs(freq-last)<.01&&len===n)return
        const order=orders[slope]!
        for(let j=0;j<maxSize;j++){
          const t=Math.min(j,maxSize-j)*rate/(freq*maxSize)
          re[j]=order%2?1/Math.sqrt(1+t**(2*order)):1/(1+t**order)
          im[j]=0
        }
        fft(re,im,true)
        let sum=0
        for(let k=0;k<n;k++){
          const a=kr[k]!,b=ki[k]!
          a.fill(0);b.fill(0)
          for(let j=0;j<hop;j++){
            const v=k*hop+j-centre
            const tail=Math.max(0,Math.abs(v)/centre*4-3)
            const value=re[(v+maxSize)%maxSize]!*(.5+.5*Math.cos(Math.PI*tail))
            a[j]=value
            sum+=value
          }
          fft(a,b)
        }
        for(let k=0;k<n;k++){
          const a=kr[k]!,b=ki[k]!
          for(let j=0;j<N;j++){a[j]=a[j]!/sum;b[j]=b[j]!/sum}
        }
        len=n;old=slope;last=freq
        wait=Math.floor(2+slew*22/65536)
      }
      function run(){
        for(let j=0;j<hop;j++){l[j]=r[hop+j]!;h[j]=i[hop+j]!}
        r.fill(0);i.fill(0)
        for(let k=0;k<len;k++){
          const p=(head-k+parts)%parts
          const a=kr[k]!,b=ki[k]!,x=xs[p]!,y=ys[p]!
          for(let j=0;j<N;j++){
            r[j]=r[j]!+x[j]!*a[j]! - y[j]!*b[j]!
            i[j]=i[j]!+x[j]!*b[j]!+y[j]!*a[j]!
          }
        }
        fft(r,i,true)
        for(let j=0;j<hop;j++){l[j]=l[j]!+r[j]!;h[j]=h[j]!+i[j]!}
      }
      return {l,h,tune,run}
    }
    const bass=stage(),top=stage()
    const a=new Float32Array(1536),b=new Float32Array(1536)
    let pos=0
    const bands=new Float64Array(6)
    function read(x:number,y:number,three:boolean,length:number){
      const j=(pos+1536-length)%1536
      const l=a[j]!,r=b[j]!
      a[pos]=x;b[pos]=y;pos=(pos+1)%1536
      const u=bass.l[offset]!,v=bass.h[offset]!
      const q=three?top.l[offset]!:u,s=three?top.h[offset]!:v
      bands[0]=u;bands[1]=q-u;bands[2]=l-q
      bands[3]=v;bands[4]=s-v;bands[5]=r-s
      const real=xs[head]!,imag=ys[head]!
      real[offset]=x;imag[offset]=y
      if(++offset===hop){
        real.fill(0,hop);imag.fill(0,hop)
        fft(real,imag)
        bass.run()
        if(three)top.run()
        head=(head+1)%parts
        offset=0
      }
      return bands
    }
    return {bass,top,read}
  }
  let linear:ReturnType<typeof linearPhase>|undefined
  const bands=new Float64Array(6)
  function normal(x:number,c:number,three:boolean){
    const base=c*3
    const lower=three?down.run(x,c):x
    const upper=three?high.run(x,c):0
    bands[base]=low.run(lower,c)
    const middle=up.run(lower,c)
    bands[base+1]=three?middle:0
    bands[base+2]=three?phaseL.run(upper,c)+phaseH.run(upper,c):middle
  }
  return (input,output,p,_bpm,_beat,dry,_mod,_car,send1,send2,send3)=>{
    const three=!!p('three'),fir=!!p('linear'),length=latency(p('precision'))
    const f1=cutoff(p('lowSplit')),f2=Math.max(f1,cutoff(p('highSplit')))
    const s1=Math.round(p('lowSlope')),s2=Math.round(p('highSlope'))
    const bits=p('flags')
    const level=(key:string,bit:number)=>bits&(1<<bit)?0:gain(p(key))
    const m1=level('lowGain',3),m2=level('midGain',4),m3=level('highGain',5)
    const a1=level('lowSend',0),a2=level('midSend',1),a3=level('highSend',2)
    if(fir){
      linear??=linearPhase()
      linear.bass.tune(f1,s1,length,p('speed'))
      if(three)linear.top.tune(f2,s2,length,p('speed'))
    }else{
      linear=undefined
      low.tune(f1,s1);up.tune(f1,s1)
      if(three){
        phaseL.tune(f1,s1);phaseH.tune(f1,s1)
        down.tune(f2,s2);high.tune(f2,s2)
      }
    }
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0,y=input[1]?.[i]??x
      let data=bands
      if(fir)data=linear!.read(x,y,three,length)
      else {normal(x,0,three);normal(y,1,three)}
      for(let ch=0;ch<2;ch++){
        const j=ch*3,a=data[j]!,b=data[j+1]!,c=data[j+2]!
        output[ch]![i]=a*m1+b*m2+c*m3
        if(dry)dry[ch]![i]=a+b+c
        if(send1?.[ch])send1[ch]![i]=a*a1
        if(send2?.[ch])send2[ch]![i]=b*a2
        if(send3?.[ch])send3[ch]![i]=c*a3
      }
    }
  }
}
