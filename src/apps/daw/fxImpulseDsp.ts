import { impulseData, impulseFrames, impulseLength, impulseSide, storeImpulse } from './fxImpulse'
import { waveAt, type ShapePoint } from './fxShapeMath'
import type { Effect } from './model'

export const irWidth=(x:number)=>x<=0?x:(5**x-1)/4
export const irEqLevel=(y:number)=>(3**(2*y)-1)*.5
const axisRange=5.826
// Below the first octave of the EQ graph, frequency is linear down to DC.
const knee=Math.exp(1-axisRange)
export const irHz=(x:number)=>22050*(x*axisRange<1?x*axisRange*knee:Math.exp(axisRange*(x-1)))
const irPosition=(f:number)=>f<=knee?f/(axisRange*knee):1+Math.log(f)/axisRange

// Keep the innermost butterfly loop outside the cooperative scheduler.
// WebKit can optimize this hot path even during a long live edit.
function stage(r:Float64Array,i:Float64Array,half:number,start:number,end:number,inverse:boolean){
  const theta=(inverse?Math.PI: -Math.PI)/half
  const cs=Math.cos(theta),sn=Math.sin(theta)
  for(let begin=start;begin<end;begin+=2*half){
    let co=1,si=0
    for(let a=begin;a<begin+half;a++){
      const b=a+half
      const x=r[b]!*co-i[b]!*si,y=r[b]!*si+i[b]!*co
      const next=co*cs-si*sn
      si=co*sn+si*cs;co=next
      r[b]=r[a]! - x
      i[b]=i[a]! - y
      r[a]=r[a]!+x
      i[a]=i[a]!+y
    }
  }
}

// Interleaving a stereo pair into one complex transform keeps the maximum
// scratch allocation at 16 MiB, including double-length self convolution.
function* transform(r:Float64Array,i:Float64Array,inverse=false){
  const n=r.length
  for(let a=1,b=0;a<n;a++){
    let bit=n>>1
    while(b&bit){b^=bit;bit>>=1}
    b|=bit
    if(a<b){
      const x=r[a]!,y=i[a]!
      r[a]=r[b]!;i[a]=i[b]!
      r[b]=x;i[b]=y
    }
    if(!(a%131072))yield
  }
  for(let half=1;half<n;half*=2){
    const chunk=Math.max(2*half,262144)
    for(let begin=0;begin<n;begin+=chunk){
      stage(r,i,half,begin,Math.min(begin+chunk,n),inverse)
      if(n>32768)yield
    }
  }
}

function* selfConvolve(left:Float32Array,right:Float32Array,amount:number,energy:number){
  if(!amount||energy<1e-9)return
  const n=2**Math.ceil(Math.log2(2*left.length))
  const r=new Float64Array(n),i=new Float64Array(n)
  r.set(left);i.set(right)
  yield* transform(r,i)
  // Split positive and negative frequencies into L and R. Square each
  // spectrum independently, preserving stereo phase and channel isolation.
  for(let a=0;a<=n/2;a++){
    const b=(n-a)%n
    const lr=(r[a]!+r[b]!)*.5,li=(i[a]! - i[b]!)*.5
    const rr=(i[a]!+i[b]!)*.5,ri=(r[b]! - r[a]!)*.5
    const x=lr*lr-li*li,y=2*lr*li,u=rr*rr-ri*ri,v=2*rr*ri
    r[a]=x-v;i[a]=y+u
    r[b]=x+v;i[b]=u-y
    if(!(a%131072))yield
  }
  yield* transform(r,i,true)
  const original=1-.5*amount,wet=.5*amount/(energy*n)
  // The response editor keeps the original duration even at full self.
  for(let a=0;a<left.length;a++){
    left[a]=left[a]!*original+r[a]!*wet
    right[a]=right[a]!*original+i[a]!*wet
  }
}

// A zero-phase spectral envelope is applied to the IR, not to the live
// input. A centred unit pulse therefore remains a linear-phase FIR filter.
function* equalize(left:Float32Array,right:Float32Array,points:ShapePoint[],amount:number){
  if(points.every(q=>q.y===points[0]!.y)){
    const gain=irEqLevel(points[0]!.y)
    for(let a=0;a<left.length;a++){left[a]=left[a]!*gain;right[a]=right[a]!*gain}
    return
  }
  if(!amount)return
  const size=8192,half=size/2,margin=1024,hop=size-2*margin
  const target=new Float64Array(half+1),gain=new Float64Array(half+1)
  const taps=28,sigma=5.13
  let sum=0
  const window=Float64Array.from({length:2*taps+1},(_,k)=>{
    const w=Math.exp(-.5*((k-taps)/sigma)**2)
    sum+=w
    return w
  })
  for(let a=0;a<=half;a++){
    const x=irPosition(a/half)
    target[a]=(1+amount*(irEqLevel(waveAt(points,x))-1))/size
  }
  // The measured transition width stays constant in Hz, including
  // vertical drops at repeated x positions. Reflect both spectrum ends.
  for(let a=0;a<=half;a++){
    let v=0
    for(let k= -taps;k<=taps;k++){
      const b=Math.abs(a+k)
      v+=target[b>half?size-b:b]!*window[k+taps]!
    }
    gain[a]=v/sum
  }
  const r=new Float64Array(size),i=new Float64Array(size)
  // Sliding overlap-save. Keep the overlap from the original input before
  // writing any filtered samples back into the source arrays.
  const l=new Float32Array(margin),h=new Float32Array(margin)
  for(let offset=0;offset<left.length;offset+=hop){
    const end=Math.min(offset+size-margin,left.length)
    r.fill(0);i.fill(0)
    r.set(l);i.set(h)
    r.set(left.subarray(offset,end),margin)
    i.set(right.subarray(offset,end),margin)
    if(offset+hop<left.length){
      l.set(r.subarray(hop,hop+margin))
      h.set(i.subarray(hop,hop+margin))
    }
    yield* transform(r,i)
    for(let a=0;a<size;a++){
      const v=gain[Math.min(a,size-a)]!
      r[a]=r[a]!*v;i[a]=i[a]!*v
    }
    yield* transform(r,i,true)
    left.set(r.subarray(margin,margin+hop).subarray(0,left.length-offset),offset)
    right.set(i.subarray(margin,margin+hop).subarray(0,right.length-offset),offset)
    yield
  }
}

// Polyphase windowed-sinc conversion. Both channels use the same fractional
// sample position. Limit the filter cost on long or high-rate responses.
function* stretch(input:readonly Float32Array[],left:Float32Array,right:Float32Array,scale:number){
  const l=input[0]!,r=input[1]!
  if(scale===1){
    left.set(l.subarray(0,left.length));right.set(r.subarray(0,right.length))
    return
  }
  const phases=1024,radius=left.length<=32768?192:left.length<=131072?64:24
  const width=radius*2
  const step=1/scale,level=Math.min(1,scale)
  const table=new Float32Array((phases+1)*width)
  const filled=new Uint8Array(phases+1)
  for(let j=0;j<left.length;j++){
    const pos=j*step,center=Math.floor(pos),phase=Math.round((pos-center)*phases)
    const base=phase*width,start=center-radius+1
    if(!filled[phase]){
      for(let k=0;k<width;k++){
        const d=k-radius+1-phase/phases
        const t=Math.PI*d*level,c=Math.cos(Math.PI*d/radius)
        const w=.4541+.5098*c+.0381*(2*c*c-1)-.002*(4*c*c*c-3*c)
        table[base+k]=(t?Math.sin(t)/t:1)*level*Math.max(0,w)
      }
      filled[phase]=1
    }
    let x=0,y=0
    // Extend the end samples through the sinc footprint, including a
    // nonzero first tap. Zero padding would attenuate short cabinet IRs.
    for(let n=start;n<0;n++){
      const a=table[base+n-start]!
      x+=l[0]!*a
      y+=r[0]!*a
    }
    const stop=Math.min(l.length,start+width)
    for(let n=Math.max(0,start);n<stop;n++){
      const a=table[base+n-start]!
      x+=l[n]!*a
      y+=r[n]!*a
    }
    for(let n=stop;n<start+width;n++){
      const a=table[base+n-start]!
      x+=l[l.length-1]!*a
      y+=r[r.length-1]!*a
    }
    left[j]=x;right[j]=y
    if(!(j%4096))yield
  }
}

export function rawResponse(fx:Effect,space:number){
  if(fx.impulse)return impulseData(fx.impulse)
  const seconds=impulseLength(undefined,space,1)
  const side=(index:number)=>{
    const data=impulseSide(44100,seconds,[.28,.5,.97,.1][space]!,[.7,1,.95,.2][space]!,index)
    if(space===3){
      for(let j=0;j<data.length;j++)data[j]=data[j]!* .24
      data[0]=.82
      data[Math.floor(44100*.0012)]=-.32
    }
    return data
  }
  return [side(0),side(1)] as const
}

export function* prepareResponseSteps(fx:Effect,p:(key:string)=>number,left:Float32Array,right:Float32Array,rate:number){
  const input=rawResponse(fx,p('space'))
  const [l,r]=input
  if(l.length>impulseFrames)throw new Error('Impulse response exceeds eight seconds.')
  if(p('reverse')){l.reverse();r.reverse()}
  let a=0,b=0
  for(let j=0;j<l.length;j++){a+=l[j]!**2;b+=r[j]!**2}
  // Loudness is referenced to the original stereo energy before envelope,
  // self, stretch or EQ edits. The recorded peak survives embedded export.
  const norm=p('irNorm')
  const scale=norm===2?Math.sqrt(66.15/Math.max(1e-10,a+b)):norm===1?p('irPeak'):
    fx.impulse?.85/Math.sqrt(Math.max(1e-10,a,b)):1
  const pan=fx.maps?.irPan,level=fx.maps?.irLevel,width=fx.maps?.irWidth
  a=b=0
  for(let j=0;j<l.length;j++){
    const t=(j+1)/l.length
    const sep=width?irWidth(waveAt(width,t)*2-1)*.5:0
    const amp=scale*(level?waveAt(level,t)*2:1)
    const angle=pan?waveAt(pan,t)*Math.PI*.5:0
    const gl=pan?Math.SQRT2*Math.cos(angle):1,gr=pan?Math.SQRT2*Math.sin(angle):1
    const diff=l[j]! - r[j]!
    const x=(l[j]! - diff*(sep+.5*Math.max(0,1-gr)))*amp*gl
    const y=(r[j]!+diff*(sep+.5*Math.max(0,1-gl)))*amp*gr
    l[j]=x;r[j]=y
    a+=x*x;b+=y*y
    if(!(j%32768))yield
  }
  yield* selfConvolve(l,r,p('irSelf'),Math.sqrt(Math.max(a,b)))
  yield* stretch(input,left,right,p('time')*rate/44100)
  const eq=fx.maps?.irEqualizer
  if(eq)yield* equalize(left,right,eq,p('irEq'))
}

export function prepareResponse(...args:Parameters<typeof prepareResponseSteps>){
  const steps=prepareResponseSteps(...args)
  while(!steps.next().done){/* offline rendering requires the response synchronously */}
}

// Commit only the offline stages of the response. The mixer, separation,
// tone, pre-delay and any automation still act on the incoming signal.
export function bakeResponse(fx:Effect,p:(key:string)=>number):Partial<Effect>{
  if(fx.impulsePath)throw Error('Relink the missing impulse before applying edits.')
  const frames=Math.round(44100*impulseLength(fx.impulse,p('space'),p('time')))
  const left=new Float32Array(frames),right=new Float32Array(frames)
  prepareResponse(fx,p,left,right,44100)
  const base=(fx.impulse?.name??['Room','Plate','Hall','Cabinet'][p('space')]!).replace(/\.[^.]+$/,'').slice(0,164)
  let peak=0
  for(let i=0;i<frames;i++)peak=Math.max(peak,Math.abs(left[i]!),Math.abs(right[i]!))
  if(!Number.isFinite(peak)||peak>64)throw Error('Reduce the impulse gain before applying edits.')
  if(!peak)throw Error('The edited response is silent.')
  return {
    impulse:storeImpulse(base+' edit.wav',left,right),maps:undefined,
    params:{...fx.params,reverse:0,irPeak:peak,irNorm:1,irSelf:0,irEq:1,time:1,irDuration:frames/44100},
  }
}
