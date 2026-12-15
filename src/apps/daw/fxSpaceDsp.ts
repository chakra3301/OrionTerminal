export type SpaceInput=(name:string)=>number
type Process=(input:Float32Array[],output:Float32Array[],p:SpaceInput,tempo:number)=>void

// Delay 2 treats offset as a separate stereo displacement. Applying it to
// the feedback lines would make each successive echo drift farther out.
export function makeStereoEcho(rate:number):Process{
  const total=Math.min(480000,Math.ceil(rate*8.5+8)),pad=Math.ceil(.5*rate)+2
  const length=total-pad
  const left=new Float32Array(length),right=new Float32Array(length)
  const shiftL=new Float32Array(pad),shiftR=new Float32Array(pad)
  let i=0,j=0,l=0,r=0,last=0,lastL=0,lastR=0
  const nearest=(n:number)=>n%2===.5?Math.floor(n):Math.round(n)
  const safe=(v:number)=>v>4?4:v < -4?-4:v
  return (input,output,p,bpm)=>{
    const offset=p('dOffset'),mode=Math.round(p('dMode')),pan=p('dPan')/128
    const displacement=nearest(.0005*rate*(1001**(Math.abs(offset)/512)-1))
    const delayL=offset<0?displacement:0,delayR=offset>0?displacement:0
    const len=Math.min(length-1,Math.max(1,nearest(rate*p('dTime')*60/(192*bpm))))
    const gain=(11**(p('wetLevel')/128)-1)*.1,dry=(11**(p('dryLevel')/128)-1)*.1
    const gl=gain*Math.min(1,1-pan),gr=gain*Math.min(1,1+pan)
    const feedback=p('dFeedback')/128
    const alpha=1-(1-(21**(p('dCut')/128)-1)*.05)**(44100/rate)
    const a=input[0],b=input[1]??a,x=output[0]!,y=output[1]!
    if(!last){last=len;lastL=delayL;lastR=delayR}
    const n=x.length
    for(let s=0;s<n;s++){
      const old=(i+length-last)%length,now=(i+length-len)%length
      const v=(s+1)/n
      const tl=left[old]!+v*(left[now]!-left[old]!)
      const tr=right[old]!+v*(right[now]!-right[old]!)
      l+=alpha*(tl-l)
      r+=alpha*(tr-r)
      const a0=a?.[s]??0,b0=b?.[s]??0
      left[i]=safe((mode?gr*b0:gl*a0)+feedback*(mode===2?r:l))
      right[i]=safe((mode?gl*a0:gr*b0)+feedback*(mode===2?l:r))
      shiftL[j]=l;shiftR[j]=r
      const la=shiftL[(j+pad-lastL)%pad]!,ra=shiftR[(j+pad-lastR)%pad]!
      x[s]=dry*a0+la+v*(shiftL[(j+pad-delayL)%pad]!-la)
      y[s]=dry*b0+ra+v*(shiftR[(j+pad-delayR)%pad]!-ra)
      if(++i===length)i=0
      if(++j===pad)j=0
    }
    last=len;lastL=delayL;lastR=delayR
  }
}

// The late field crosses between two unequal paths. In each half the first
// three reflections precede an all-pass, two come from inside its delay,
// and two follow it. Taking all seven from one delay loses the phase of the
// secondary arrivals even when the decay time sounds right.
export function makeChamber(rate:number):Process{
  const sr=rate/44100
  const pre=new Float32Array(Math.ceil(rate*2.5)+4)
  const early=new Float32Array(Math.ceil(rate*.05)+4)
  const earlyTimes=new Int32Array(2)
  const spreadLengths=[107,142,277,379,908,672,672,908,672,908]
  const spread=spreadLengths.map(n=>new Float32Array(Math.ceil(n*rate/20000)+4))
  const spans=new Int32Array(spread.length),heads=new Int32Array(spread.length)
  const scatter=(index:number,x:number,g:number)=>{
    const line=spread[index]!,i=heads[index]!
    const d=line[i]!-g*x
    line[i]=x+g*d
    heads[index]=i+1<spans[index]!?i+1:0
    return d
  }
  const history=Math.ceil(18500*sr)+8
  const path=()=>[new Float32Array(history),new Float32Array(history),new Float32Array(history)]
  const lines=[path(),path()]
  const inner=new Int32Array(2),lengths=new Int32Array(2)
  const dl=new Int32Array(7),dr=new Int32Array(7)
  const signL=[1,1,-1,1,-1,1,-1],signR=[1,-1,1,1,-1,1,-1]
  const section=[0,0,0,1,1,2,2],weight=[0,.4,.75,0,.3,.5,.8]
  const low=new Float64Array(2),damped=new Float64Array(2),gains=new Float64Array(7),feed=new Float64Array(2)
  const sweepLength=Math.ceil(200*sr)+2
  const sweep=[new Float32Array(sweepLength),new Float32Array(sweepLength)]
  let mid=0,bassRatio=1,w=0,sw=0
  let size=-1,decay=0,bass=0,phase=-1,amount=0,prePos=0,earlyPos=0
  let lowIn=0,highIn=0,dampIn=0,lastIn=0,preTime=-1,energy=0
  const lowPass=(hz:number)=>{
    if(hz>=22100)return 1
    const v=1-Math.cos(2*Math.PI*Math.min(rate*.5,hz)/rate)
    return Math.sqrt(v*(v+2))-v
  }
  const past=(n:number)=>w<n?w+history-n:w-n
  return (input,output,p,bpm)=>{
    const a=input[0],b=input[1]??a,x=output[0]!,y=output[1]!
    const nextSize=p('rSize'),nextDecay=p('rDecay'),nextBass=p('rBass')
    if(size!==nextSize){
      // Quantize the entire room first. Rounding individual paths directly
      // from seconds changes both inter-channel timing and recirculation.
      const room=Math.floor((nextSize+15)*rate/115)
      // Each timing unit is 50 microseconds at maximum size.
      const frames=(units:number)=>Math.floor(room*units/20000)
      for(let i=0;i<spread.length;i++){
        spans[i]=Math.max(1,frames(spreadLengths[i]!))
        heads[i]=heads[i]!%spans[i]!
      }
      const left=frames(4453),right=frames(4217)
      lengths[0]=left+frames(3720)-1
      lengths[1]=right+frames(3163)
      inner[0]=frames(1800)
      inner[1]=frames(2656)
      dl[0]=frames(266);dl[1]=frames(1690);dl[2]=frames(2974)
      dr[0]=frames(353);dr[1]=frames(1811);dr[2]=frames(3627)
      dl[3]=left+frames(187);dl[4]=right+frames(1913)
      dr[3]=right+frames(335);dr[4]=left+frames(1728)
      dl[5]=left+frames(1566);dl[6]=right+frames(2496)
      dr[5]=right+frames(621);dr[6]=left+frames(3173)
      earlyTimes[0]=Math.round((nextSize+3)*16.0485*sr)
      earlyTimes[1]=Math.round((nextSize+3)*12.18935*sr)

    }
    if(size!==nextSize||decay!==nextDecay||bass!==nextBass){
      size=nextSize;decay=nextDecay;bass=nextBass
      const stages=lengths[0]!+lengths[1]!+1
      mid=10**(-3*stages/(.4*rate*Math.max(1,decay)))
      bassRatio=mid**(100/Math.max(1,bass)-1)
      for(let j=0;j<7;j++)gains[j]=(j>=3?mid:1)*(1+(mid-1)*weight[j]!)
    }
    const width=p('rWidth')/64,cross=.5*(width>0?(5**width-1)/4:width)
    const diff=p('rDiffusion')*.01
    const g=diff>0?10**(-3*(spans[0]!+spans[1]!)/(.14*rate*diff)):0
    const h=diff>0?10**(-3*(spans[4]!+spans[5]!)/(.7*rate*diff)):0
    const m=diff>0?10**(-3*(inner[0]!+inner[1]!)/(1.02*rate*diff)):0
    const dark=lowPass(p('rDamp')*100),bright=lowPass(p('rHigh')*100)
    const hp=p('rLow')<=19?0:Math.tan(Math.PI*Math.min(rate*.49,p('rLow'))/rate)
    const shelf=Math.tan(Math.PI*Math.min(rate*.49,p('rCross'))/rate)
    const split=shelf/(Math.min(1,bassRatio)+shelf)

    const wet=(11**(p('wetLevel')/256)-1)*.2
    const er=(11**(p('earlyLevel')/256)-1)*.1
    const erL=er*earlyTimes[1]!/Math.max(1,earlyTimes[0]!)
    const dry=(11**(p('dryLevel')/128)-1)*.1
    const side=p('rInput')>.5?-1:1
    const delay=Math.max(0,Math.floor(rate*p('rPre')/(192*(p('rSync')>.5?bpm/60:2)))-1)
    const depth=100*sr*p('rMod')/2048
    const step=(.1+9.9*(p('rSpeed')/2048)**3)*2*Math.PI/rate
    const smoothing=1-.01**(10/rate)
    const target=Math.min(pre.length-2-200*sr,delay)
    // The native engine starts the LFO during a short variable pre-roll.
    // Use a fixed phase lead so different block sizes render identically.
    if(phase<0){
      phase=step*952*sr
      amount=depth*(1-.01**(9520/44100))
      preTime=target
    }
    const delta=(target-preTime)/Math.max(1,x.length)
    if(!a&&!b&&!energy){
      preTime=target
      phase=(phase+x.length*step)%(2*Math.PI)
      amount=depth+(amount-depth)*(1-smoothing)**x.length
      return
    }
    let peak=0
    for(let i=0;i<x.length;i++){
      const a0=a?.[i]??0,b0=b?.[i]??0
      const source=.5*(a0+side*b0)
      lowIn=((1-hp)*lowIn+source-lastIn)/(1+hp)
      lastIn=source
      highIn+=bright*(lowIn-highIn)
      const reflection=scatter(1,highIn,g)
      early[earlyPos]=reflection
      const earlyL=early[(earlyPos+early.length-earlyTimes[0]!)%early.length]!
      const earlyR=early[(earlyPos+early.length-earlyTimes[1]!)%early.length]!
      if(++earlyPos===early.length)earlyPos=0
      dampIn+=dark*(reflection-dampIn)
      const diffuse=scatter(3,scatter(2,scatter(0,dampIn,g),g),g)
      pre[prePos]=diffuse
      preTime+=delta
      const motion=amount?amount*(1+Math.sin(phase)):0
      const time=prePos+pre.length-preTime-motion
      amount+=smoothing*(depth-amount)
      phase+=step
      const t=Math.floor(time),t0=t%pre.length
      const delayed=pre[t0]!+(pre[(t0+1)%pre.length]!-pre[t0]!)*(time-t)
      if(++prePos===pre.length)prePos=0
      for(let k=0;k<2;k++){
        const lane=lines[k]!,raw=lane[0]!,inside=lane[1]!,out=lane[2]!
        // Apply the same modulation to every return. A pre-delay alone
        // shifts the attack but leaves a static, metallic late tail.
        const ring=sweep[k]!
        ring[sw]=feed[k]!
        const index=sw+sweepLength-motion,base=Math.floor(index)
        const prev=ring[base%sweepLength]!
        const v=delayed+prev+(ring[(base+1)%sweepLength]!-prev)*(index-base)
        const tail=inside[past(inner[k]!)]!
        raw[w]=v
        inside[w]=v+m*tail
        out[w]=tail-m*inside[w]!
      }
      let le=0,lo=0,re=0,ro=0
      for(let j=0;j<7;j++){
        const group=section[j]!,gain=gains[j]!*(group===1?1-m*m:1)
        const vl=lines[1-(j&1)]![group]![past(dl[j]!)]!*signL[j]!*gain
        const vr=lines[j&1]![group]![past(dr[j]!)]!*signR[j]!*gain
        if(j&1){lo+=vl;ro+=vr}else{le+=vl;re+=vr}
      }
      for(let k=0;k<2;k++){
        const out=lines[k]![2]![past(lengths[k]!-1)]!
        const d=damped[k]!+dark*(out-damped[k]!)
        damped[k]=d
        const delta=split*(d-low[k]!)
        const lp=low[k]!+delta
        low[k]=lp+delta
        const value=scatter(k+8,mid*mid*(d+(bassRatio-1)*lp),h)
        feed[1-k]=Number.isFinite(value)?Math.min(4,Math.max(-4,value)):0
      }
      if(++sw===sweepLength)sw=0
      if(++w===history)w=0

      const left=wet*(scatter(4,le,h)+scatter(5,lo,h))+erL*earlyL
      const right=wet*(scatter(6,re,h)+scatter(7,ro,h))+.72*er*earlyR
      const offset=(left-right)*cross
      x[i]=dry*a0+left-offset
      y[i]=dry*b0+side*(right+offset)
      peak=Math.max(peak,Math.abs(source),Math.abs(left),Math.abs(right))
    }
    preTime=target
    phase%=2*Math.PI
    if(peak>1e-8)energy=rate*4
    else energy=Math.max(0,energy-x.length)
  }
}
