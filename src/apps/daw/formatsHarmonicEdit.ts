import { type AdditiveOrigin, type AdditivePart, type AdditiveSettings, type Channel } from './model'
import {
  harmonicRaw,harmonicSpecs,harmonicUnit,maxHarmonicState,validHarmonicOrigin,
  type HarmonicKey,type HarmonicSpec,
} from './harmonicParams'
import { packPlanes, type SpectralImage } from './spectralImage'
import { readHarmless } from './formatsAdditive'
import { readHarmor, type HarmorTrace } from './formatsHarmor'

type Kind=AdditiveOrigin['kind']
type Tone={additive:AdditiveSettings;shift:number;release:number;resonant?:boolean}
type Field={spec:HarmonicSpec;at:number;raw:number}
type Layout={
  kind:Kind;bpm:number;bytes:Uint8Array;trace:HarmorTrace;fields:Map<string,Field>;tone:Tone
}
const view=(bytes:Uint8Array)=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
function read(kind:Kind,data:DataView,bpm:number,trace:HarmorTrace,cached?:AdditivePart[]):Tone|undefined {
  return kind==='Harmor'?readHarmor(data,bpm,trace,cached):readHarmless(data)
}

// Keep the input event, including opaque options, sample paths, MIDI settings
// and custom partials. A project can contain several copies of one large image.
export function readNativeHarmonic(kind:Kind,data:DataView,bpm:number) {
  const tone=read(kind,data,bpm,{parts:[]})
  if(tone&&data.byteLength<=maxHarmonicState){
    const state=packPlanes(new Uint8Array(data.buffer,data.byteOffset,data.byteLength))
    tone.additive.origin={kind,state,bpm}
  }
  return tone
}

function locate(origin:AdditiveOrigin):Layout|undefined {
  if(!validHarmonicOrigin(origin))return
  const {kind,state,bpm}=origin
  const raw=atob(state)
  if(raw.length>maxHarmonicState)return
  const bytes=new Uint8Array(raw.length)
  for(let i=0;i<bytes.length;i++)bytes[i]=raw.charCodeAt(i)
  const base=view(bytes),trace:HarmorTrace={parts:[]}
  const tone=read(kind,base,bpm,trace)
  if(!tone)return
  const fields=new Map<string,Field>()
  for(const s of harmonicSpecs(kind).values()){
    const spec=kind==='Harmless'&&s.tag===104&&bytes.byteLength>=4628&&base.getInt32(432,true)===524?{...s,max:11}:s
    const {slot,tag,key,min,max}=spec
    let at:number
    if(kind==='Harmless') {
      if(tag===104&&base.getInt32(0,true)<9)continue
      at=4*(tag+1)
    }else if(slot===-1){
      if(trace.global===undefined)continue
      at=trace.global+4*(tag-772)
    }else{
      const index=trace.parts.findIndex(p=>p.slot===slot)
      const p=trace.parts[index]
      if(!p||spec.group==='Image'&&!tone.additive.parts[index]?.image)continue
      const n=tag-slot*386
      if(n>=103&&n<=106){
        const env=p.articulators[1]?.env
        if(!env||env.count===0||p.part.getInt32(env.end+4,true)!==-1)continue
        at=p.offset+env.end+20+4*(n-103)
      }else at=p.offset+4*n
    }
    if(at<0||at+4>bytes.length)continue
    const value=base.getInt32(at,true)
    if(value>=min&&value<=max)fields.set(key,{spec,at,raw:value})
  }
  return {kind,bpm,bytes,trace,fields,tone}
}

// Undo and temporary drafts create new objects. Key the small cache by the
// immutable original event so one drag only parses its curves and image once.
const layouts=new Map<string,Layout>()
const recent=new WeakMap<AdditiveOrigin,Layout>()
function original(s:AdditiveOrigin){
  const hit=recent.get(s)
  if(hit)return hit
  let layout=layouts.get(s.state)
  if(!layout||layout.bpm!==s.bpm||layout.kind!==s.kind) {
    layout=locate(s)
    if(!layout)return
    let bytes=layout.bytes.length
    for(const l of layouts.values())bytes+=l.bytes.length
    while(layouts.size&&(layouts.size>=8||bytes>24*1024*1024)){
      const [key,first]=layouts.entries().next().value!
      layouts.delete(key);bytes-=first.bytes.length
    }
    layouts.set(s.state,layout)
  }
  recent.set(s,layout)
  return layout
}
function values(layout:Layout,edits:AdditiveOrigin['edits']){
  if(!edits||!Object.keys(edits).length)return {bytes:layout.bytes,tone:layout.tone}
  const {kind,bpm,fields}=layout
  const bytes=layout.bytes.slice(),data=view(bytes)
  for(const [key,n] of Object.entries(edits)){
    const f=fields.get(key)
    if(!f||!Number.isInteger(n)||n<f.spec.min||n>f.spec.max)return
    data.setInt32(f.at,n,true)
  }
  const tone=read(kind,data,bpm,{parts:[]},layout.tone.additive.parts)
  if(tone)return {bytes,tone}
}

export function harmonicLayout(patch:AdditiveSettings|undefined){
  const src=patch?.origin
  return src?original(src):undefined
}
export function harmonicField(c:Channel|undefined,key:string){
  return c?.voice==='additive'?harmonicLayout(c.additive)?.fields.get(key):undefined
}
export function harmonicControl(c:Channel|undefined,key:HarmonicKey,reset=false){
  const f=harmonicField(c,key)
  if(!f)return 0
  const raw=reset?f.spec.initial:c?.additive?.origin?.edits?.[key]??f.raw
  return harmonicUnit(f.spec,raw)
}
export function harmonicWord(patch:AdditiveSettings,tag:number,otherwise=0){
  const k='hm'+tag
  return patch.origin?.edits?.[k]??harmonicLayout(patch)?.fields.get(k)?.raw??otherwise
}

function matchImage(a:SpectralImage|undefined,b:SpectralImage|undefined) {
  if(!a||!b)return a===b
  // Resolving the existing external file doesn't turn it into an embedded image.
  const linked=a.source&&a.source===b.source&&!a.pixels&&!!b.pixels
  for(const key of Object.keys(a) as (keyof SpectralImage)[]) {
    if(linked&&['width','height','duration','kind','pitch','pixels'].includes(key))continue
    if(a[key]!==b[key])return false
  }
  return !!linked||b.pixels===a.pixels&&b.source===a.source
}
function same(a:unknown,b:unknown):boolean{
  return a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((n,i)=>n===b[i])
}
function matches(expected:AdditiveSettings,actual:AdditiveSettings) {
  return expected.volume===actual.volume&&expected.parts.length===actual.parts.length&&expected.parts.every((a,i)=>{
    const b=actual.parts[i]!
    return matchImage(a.image,b.image)&&(Object.keys(a) as (keyof AdditivePart)[]).every(k=>k==='image'||same(a[k],b[k]))
  })
}

export function exportNativeHarmonic(patch?:AdditiveSettings) {
  const src=patch?.origin
  if(!patch||!src)return
  const layout=original(src)
  if(!layout)return
  const result=values(layout,src.edits)
  if(!result||!matches(result.tone.additive,patch))return
  // The channel's tune includes the generator pitch when it was imported.
  // Changes to that pitch are contained in the edited generator event.
  return {kind:src.kind,bytes:result.bytes,shift:layout.tone.shift,release:result.tone.release}
}

export function editNativeHarmonic(bytes:Uint8Array,a:AdditiveSettings,b:AdditiveSettings,name:string){
  if(!a.origin||a.origin.kind.toLowerCase()!==name.toLowerCase()||
    a.origin.state!==b.origin?.state||a.origin.kind!==b.origin.kind||a.origin.bpm!==b.origin.bpm)return
  const layout=original(a.origin)
  if(!layout||bytes.length!==layout.bytes.length||!layout.bytes.every((n,i)=>bytes[i]===n))return
  return exportNativeHarmonic(b)?.bytes
}

function updatePart<K extends keyof AdditivePart>(p:AdditivePart,key:K,v:AdditivePart[K]){
  p[key]=Array.isArray(v)?v.slice() as AdditivePart[K]:v
}
// Keep independent Orion edits. Only fields affected by this parameter are
// replaced. Native export checks the complete resulting sound for a match.
function merge(settings:AdditiveSettings,a:AdditiveSettings,b:AdditiveSettings){
  if(a.volume!==b.volume)settings.volume=b.volume
  for(const [i,part] of b.parts.entries()){
    const live=settings.parts[i],prior=a.parts[i]
    if(!live||!prior)continue
    for(const k of Object.keys(part) as (keyof AdditivePart)[])if(k!=='image'&&!same(part[k],prior[k]))updatePart(live,k,part[k])
    if(live.image&&part.image&&prior.image){
      for(const k of Object.keys(part.image) as (keyof SpectralImage)[])if(part.image[k]!==prior.image[k])
        Object.assign(live.image,{[k]:part.image[k]})
    }
  }
}
export function setHarmonicControl(c:Channel,key:HarmonicKey,amount:number){
  const patch=c.additive,src=patch?.origin
  if(!patch||!src||c.voice!=='additive'||!Number.isFinite(amount))return false
  const layout=original(src),field=layout?.fields.get(key)
  if(!layout||!field)return false
  const n=harmonicRaw(field.spec,amount)
  if(n===(src.edits?.[key]??field.raw))return true
  const edits={...src.edits}
  if(n===field.raw)delete edits[key]
  else edits[key]=n
  const a=values(layout,src.edits),b=values(layout,edits)
  if(!a||!b)return false
  merge(patch,a.tone.additive,b.tone.additive)
  patch.origin={...src,edits:Object.keys(edits).length?edits:undefined}
  if(c.release===a.tone.release)c.release=b.tone.release
  return true
}
