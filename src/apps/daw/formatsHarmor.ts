import { harmonicImage } from './formatsHarmonicImage'
import { faderGain } from './levels'
import { clamp, type AdditivePart, type AdditiveSettings } from './model'
import { fmOperator, fmPatch, type FmSettings } from './fm'
import { partialWave } from './formatsAdditive'

// Revisioned part and curve records follow the public Harmor event-213
// description. Image planes and external references are bounded by the part size.
export type HarmorCurve={start:number;count:number;end:number}
type Curve=HarmorCurve
export type Articulation={at:number;env:Curve;lfo:Curve;maps:Curve[]}
export type HarmorPartLayout={
  slot:number;offset:number;part:DataView;settings:number;imageOffset:number
  articulators:Articulation[];maps:Curve[]
}
export type HarmorTrace={parts:HarmorPartLayout[];global?:number}

function readCurves(view:DataView,start:number,version:number) {
  const word=(at:number)=>view.getInt32(at,true)
  let pos=start
  const curve=(kind:number)=>{
    const rev=word(pos+4),count=word(pos+8)
    if(word(pos)!==kind||(rev!==2&&rev!==3)||count<0||count>4096)throw new Error('Invalid additive curve')
    const start=pos+12,end=start+count*24
    pos=end+(kind===3?20:kind===2&&rev===3?40:36)
    return {start,count,end}
  }
  const envelopes:Curve[]=[],articulators:Articulation[]=[]
  for(let i=0;i<(version>=16?43:42);i++) {
    if(word(pos)!==3)throw new Error('Invalid additive controller')
    const at=pos
    pos+=16
    const env=curve(1),lfo=curve(2)
    envelopes.push(env)
    articulators.push({at,env,lfo,maps:Array.from({length:9},()=>curve(3))})
  }
  const maps=Array.from({length:26},()=>curve(3))
  if(pos>view.byteLength)throw new Error('Incomplete additive patch')
  return {envelopes,articulators,maps,end:pos}
}

function decimal(view:DataView,offset:number) {
  const v=view.getFloat64(offset,true)
  if(!Number.isFinite(v))throw new Error('Invalid additive point')
  return v
}

// Sample in ascending harmonic order. A repeating wave segment in the
// second timbre is used by Harmor to omit alternate partials.
export function mapping(view:DataView,c:Curve,frequency=false) {
  const points=Array.from({length:c.count},(_,i)=>{
    const p=c.start+24*i
    const tension=view.getFloat32(p+16,true)
    if(!Number.isFinite(tension))throw new Error('Invalid additive curve')
    return {delta:clamp(decimal(view,p),0,1),level:clamp(decimal(view,p+8),0,1),
      mode:view.getUint8(p+20),tension:clamp(tension,-1,1)}
  })
  let i=0,start=0
  return (h:number)=>{
    // Global EQ is logarithmic in frequency. Sample it for middle C since
    // the destination's harmonic amplitudes are shared across all keys.
    const x=frequency?clamp(Math.log2(261.6256*h/20)/10,0,1):(h-1)/515
    if(!points.length)return 0
    if(x===0)return points[0]!.level
    while(i+1<points.length&&start+points[i+1]!.delta<=x)start+=points[++i]!.delta
    const left=points[i]!,right=points[i+1]
    if(!right||right.mode===2)return left.level
    if(right.mode===6&&points.length===2)return h%2?left.level:right.level
    let t=clamp((x-start)/right.delta,0,1)
    if(right.mode===0&&Math.abs(right.tension)>.00001) {
      const k=Math.abs(right.tension)*Math.log1p(1e6)
      const y=Math.expm1(k*(right.tension>0?1-t:t))/Math.expm1(k)
      t=right.tension>0?1-y:y
    }
    return left.level+(right.level-left.level)*t
  }
}

function envelope(view:DataView,curve:Curve,bpm:number) {
  const word=(at:number)=>view.getInt32(at,true)
  const {start,end,count}=curve
  if(word(end+4)!==-1||!count)return {attack:.001,decay:.3,sustain:1,release:.02}
  const scale=word(end)&1?60/bpm:.5
  const hold=word(end+16)
  const held=hold<0?count-1:Math.min(count-1,hold)
  let elapsed=0,peak=0,peakAt=0,heldAt=0,level=0
  for(let i=0;i<count;i++) {
    const at=start+i*24
    elapsed+=clamp(decimal(view,at)*scale,0,30)
    const y=clamp(decimal(view,at+8),0,1)
    if(i<=held&&y>peak){peak=y;peakAt=elapsed}
    if(i===held){level=y;heldAt=elapsed}
  }
  return {
    attack:clamp(peakAt*word(end+20)/128,0,8),
    decay:clamp((heldAt-peakAt)*word(end+24)/128,.001,12),
    sustain:peak?clamp(level/peak,0,1):0,
    release:held<count-1?clamp((elapsed-heldAt)*word(end+32)/128,.001,8):.02,
  }
}

function readPart(view:DataView,v:number,bpm:number,slot:number,offset:number,trace?:HarmorTrace,cached?:AdditivePart[]) {
  const get=(n:number)=>view.getInt32(n*4,true)
  const setting=(v>=16?386:385)*4+48
  const option=(n:number)=>view.getInt32(setting+n*4,true)
  if(!view.getUint8(setting+68))return
  const {envelopes,articulators,maps,end}=readCurves(view,setting+75,v)
  const baseImage=cached?.[trace?.parts.length??0]?.image
  trace?.parts.push({slot,offset,part:view,settings:setting,imageOffset:end,articulators,maps})
  const getMap=(index:number)=>mapping(view,maps[index]!)
  const eq=getMap(0),phase=getMap(1),a=getMap(2),b=getMap(3),globalEq=mapping(view,maps[17]!,true)
  const amplitudes:number[]=[],phases:number[]=[]
  const mix=clamp(get(4)/1000,0,1)
  for(let h=1;h<=64;h++) {
    const x=a(h),y=b(h)
    let z=x+(y-x)*mix
    switch(option(0)) {
      case 1:z=Math.max(0,y-x*mix);break
      case 2:z=x*(1+mix*(y*4-1));break
      case 3:z=Math.max(x,y);break
      case 4:z=Math.min(x,y);break
    }
    amplitudes.push(clamp(64*z*eq(h)*globalEq(h)/h,0,1))
    phases.push((phase(h)+.5)%1)
  }
  if(get(41)<1||get(43)<1||get(34)<1||get(34)>9)throw new Error('Invalid additive part')
  const filterId=option(13)
  const types=['lowpass','bandpass','notch','highpass'] as const
  const mode=filterId<12?types[filterId%4]:undefined
  const cutoff=clamp(20*1500**(clamp(get(52),0,8192)/8192),20,20000)
  const pluck=clamp(get(75)/1000,0,1)
  const body=envelope(view,envelopes[1]!,bpm)
  const filter:FmSettings['filter']=pluck<1?'lowpass':cutoff===20000&&mode==='lowpass'?'off':mode??'off'
  const part:AdditivePart={
    ...body,amplitudes,phases,image:harmonicImage(view,end,get,baseImage),
    ratio:clamp(get(40)/10000/get(41),.1,8),
    spacing:clamp(get(42)/10000/get(43),.1,8),
    subs:[5,6,7].map(n=>clamp(get(n)/1024,0,2)),below:option(6)===1,
    pan:clamp(get(0)/500-1,-1,1),volume:clamp(Math.abs(get(11)*get(12))/1e6,0,2),
    unison:get(34),width:clamp(get(37)/256,0,1),
    detune:43.85*faderGain(clamp(get(38)/256,0,1)),phaseRandom:clamp(Math.abs(get(1))/1000,0,1),
    filter,cutoff:pluck<1?Math.min(cutoff,400):cutoff,resonance:.7+4*clamp(get(57)/1000,0,1)**2,
    sweep:pluck<1?clamp(Math.log2(cutoff/400),0,6):0,fall:pluck<1?.04*120**pluck:.3,
  }
  return part
}

export function readHarmor(data:DataView,bpm:number,trace?:HarmorTrace,cached?:AdditivePart[]) {
  if(data.byteLength<12)return
  const header=data.getUint32(0,true)
  const v=header>>>16||header
  if(![11,12,16,17,18,19].includes(v)||(header>65535&&(header&65535)!==3))return
  const flags=data.getUint32(4,true)
  if(!(flags&3)||flags>7)return
  let pos=8
  try {
    const parts=[]
    for(let i=0;i<2;i++) {
      if(!(flags&(1<<i)))continue
      const size=data.getUint32(pos,true)
      pos+=4
      if(size<1667||size>data.byteLength-pos)return
      const block=new DataView(data.buffer,data.byteOffset+pos,size)
      const part=readPart(block,v,clamp(bpm,10,522),i,pos,trace,cached)
      if(part)parts.push(part)
      pos+=size
    }
    if(!parts.length)return
    let volume=1,shift=0
    if(flags&4) {
      if(pos+297>data.byteLength)return
      if(trace)trace.global=pos
      const word=(i:number)=>data.getInt32(pos+4*i,true)
      const mix=clamp(word(10)/1000,0,1)
      if(parts.length===2) {
        parts[0]!.volume*=Math.min(1,2*(1-mix))
        parts[1]!.volume*=Math.min(1,2*mix)
      }
      volume=clamp(word(11)*word(12)/1e6,0,2)
      shift=clamp(word(14)/100,-24,24)
    }
    return {additive:{parts,volume},shift,release:Math.max(...parts.map(p=>p.release))}
  } catch {
    return
  }
}

// A fallback for six-operator exchange. Give each part a carrier and share
// the remaining operators among its strongest sub-harmonics.
export function additiveFm(patch:AdditiveSettings) {
  const primary=patch.parts.reduce((a,b)=>a.volume>=b.volume?a:b)
  const sub=[]
  const ops=[]
  for(const part of patch.parts) {
    const {attack,decay,sustain,release,pan}=part
    const amp={attack,decay,sustain,release,pan}
    const {cycle,peak}=partialWave(h=>[part.amplitudes[h-1]??0,part.phases[h-1]??0,Math.round(1+(h-1)*part.spacing)],64)
    // Compensate for normalizing the wave table. Preserve the relative
    // level of each carrier and its subs, even if a part is silent.
    ops.push(fmOperator(clamp(part.ratio,.125,32),part.volume*peak,{...cycle,...amp}))
    for(const [i,multiple] of (part.below?[.5,.25,.125]:[.5,1.5,2.5]).entries()) {
      const value=part.subs[i]??0
      if(value>0)sub.push(fmOperator(clamp(part.ratio*multiple,.125,32),part.volume*value/Math.max(1,multiple),amp))
    }
  }
  const operators=[...ops,...sub.sort((a,b)=>b.output-a.output)].slice(0,6)
  const scale=Math.max(1,...operators.map(o=>o.output))
  for(const op of operators)op.output/=scale
  return fmPatch(operators,[],{
    native:true,volume:clamp(patch.volume*.76*scale,0,1.905),unison:Math.min(3,primary.unison),
    width:primary.width,detune:primary.detune,phaseRandom:primary.phaseRandom,
    filter:primary.filter,cutoff:primary.cutoff,resonance:primary.resonance,sweep:primary.sweep,fall:primary.fall,
  })
}
