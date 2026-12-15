import { writeSytrusFx } from './formatsSytrusFx'
import { except, same } from './formatsFlLayout'
import { compressedPreset } from './formatsFlPresetCompression'
import { readSytrus, type SytrusTrace } from './formatsSytrus'
import { writeSytrus } from './formatsSytrusWriter'
import { inflatePatch, patchLimit } from './formatsInflate'
import { routeFilter } from './fmRouting'
import { fmTarget, type FmDestination } from './fmMotion'
import type { FmSettings } from './fm'

const view=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.byteLength)
function bytesOf(fm:FmSettings) {
  const s=fm.origin?.state
  if(!s||s.length>Math.ceil(patchLimit/3)*4)return
  try{return Uint8Array.from(atob(s),c=>c.charCodeAt(0))}catch{return}
}

type Edits={tune?:number;x?:number;y?:number;strict?:boolean}
function curves(part:FmDestination,dest:number) {
  const m=part.maps?.[dest]
  if('input' in part){
    if(dest===2)return [part.cutoffX,part.cutoffY]
    if(dest===3)return [part.resonanceX,part.resonanceY]
  }else{
    if(dest===1)return [part.levelX,part.levelY]
    if(dest===2)return [part.modX,part.modY]
  }
  return [m?.x,m?.y]
}

// Preserve the original revision, comments, hidden controller curves,
// shaping parameters, ring modulation and effects. The rebuilt state is
// used solely to encode specific changed fields at traced locations.
export function patchSytrus(source:Uint8Array,bpm:number,b:FmSettings,options:Edits) {
  const trace:SytrusTrace={parts:[]}
  const initial=readSytrus(source,bpm,trace)
  if(!initial||!b.native)return
  const {fm:a,shift,modX,modY}=initial
  const tune=options.tune??shift,x=options.x??modX,y=options.y??modY
  if(tune===shift&&x===modX&&y===modY&&except(a,b,['origin']))return source
  if(trace.parts.length!==9||!same(a.routing?.primary,b.routing?.primary)||
    a.depth!==b.depth||a.sweep!==b.sweep||a.drive!==b.drive||a.fall!==b.fall||a.phaseRandom!==b.phaseRandom||
    !a.routing&&a.filter!==b.filter)return
  const compressed=compressedPreset('Sytrus',source)
  if(!compressed)return
  const data=compressed.data,old=view(data)
  const nextTrace:SytrusTrace={parts:[]}
  const canonical=writeSytrus(b,tune,x,y)
  const fresh=inflatePatch(canonical)
  if(!fresh||!readSytrus(canonical,bpm,nextTrace))return
  const replacement=new Uint8Array(fresh.buffer,fresh.byteOffset,fresh.byteLength)
  const replace=(offset:number,at:number,n=4)=>data.set(replacement.subarray(at,at+n),offset)
  const globals=[
    [0,a.volume,b.volume],[8,shift,tune],[692,a.unison,b.unison],[696,a.width,b.width],
    [700,a.unisonLevel,b.unisonLevel],[704,a.detune,b.detune],[712,a.unisonPhase,b.unisonPhase],
    [760,modX,x],[764,modY,y],
  ] as const
  for(const [offset,from,to] of globals)if(from!==to)replace(offset,offset)
  for(let i=0;i<8;i++)if(a.stages?.[i]!==b.stages?.[i])replace(660+4*i,660+4*i)
  const route=(row:number,col:number)=>{
    const offset=12+4*(9*row+col)
    replace(offset,offset)
  }
  if(a.fx&&b.fx&&!writeSytrusFx(trace.revision!,old,b.fx,a.fx))return
  if(a.fx&&!b.fx&&options.strict)return
  const blocks:{start:number;end:number;value:Uint8Array}[]=[]
  for(let i=0;i<9;i++){
    const before=trace.parts[i]!,after=nextTrace.parts[i]!
    const field=(at:number,n=4)=>replace(before.base+at,after.base+at,n)
    let p:FmDestination,q:FmDestination
    if(i<6) {
      p=a.operators[i]!;q=b.operators[i]!
      if(p.enabled!==q.enabled)return
      if(p.phase!==q.phase)field(0)
      if(p.level!==q.level||p.inverted!==q.inverted)field(4)
      if(p.pitchRange!==q.pitchRange)field(8)
      if(p.ratio!==q.ratio||p.fixed!==q.fixed||p.fine!==q.fine||p.frequency!==q.frequency||p.offsetHz!==q.offsetHz){
        if(options.strict&&(q.fixed&&q.frequency>9999.99||q.fixed!==p.fixed||q.fine!==p.fine))return
        field(40,8)
      }
      if(p.wave!==q.wave||p.shape!==q.shape||!same(p.points,q.points)||!same(p.partials,q.partials)){
        if((trace.revision??0)<17)return
        field(52,2048+4)
      }
      if(p.pan!==q.pan)route(i,6)
      for(let dest=0;dest<6;dest++)if(a.matrix[i]![dest]!==b.matrix[i]![dest])route(dest,i)
      for(let dest=0;dest<6;dest++)if((a.ring?.[i]?.[dest]??0)!==(b.ring?.[i]?.[dest]??0))route(9+dest,i)
      if(p.output!==q.output||a.routing?.direct[i]!==b.routing?.direct[i])route(i,8)
      if(p.output!==q.output||a.routing?.aux?.[i]!==b.routing?.aux?.[i])route(i,7)
    }else{
      if(!a.routing||!b.routing)continue
      const j=i-6
      p=routeFilter(a,j);q=routeFilter(b,j)
      if(p.filter!==q.filter||p.stages!==q.stages)field(0)
      if(p.cutoff!==q.cutoff)field(8)
      if(p.resonance!==q.resonance)field(12)
      if(p.filter!==q.filter||!same(p.bands,q.bands))field(16,12)
      if(p.next!==q.next)field(36)
      if(p.output!==q.output)route(i,8)
      if(p.aux!==q.aux)route(i,7)
      for(let k=0;k<6;k++)if(p.input[k]!==q.input[k]||a.operators[k]!.output!==b.operators[k]!.output)route(i,k)
    }
    for(let dest=0;dest<4;dest++){
      const env=fmTarget(p,dest),next=fmTarget(q,dest)
      const left=p.maps?.[dest],right=q.maps?.[dest]
      const adsr=dest===1&&'attack' in p&&'attack' in q&&
        (p.attack!==q.attack||p.sustain!==q.sustain||p.release!==q.release||p.decay!==q.decay)
      const from=[env,left?.lfo,left?.key,left?.velocity,...curves(p,dest),undefined,left?.unison]
      const to=[next,right?.lfo,right?.key,right?.velocity,...curves(q,dest),undefined,right?.unison]
      for(let kind=0;kind<from.length;kind++){
        if(!(kind===0&&adsr)&&same(from[kind],to[kind]))continue
        const t=before.tables[dest]![kind]!,u=after.tables[dest]![kind]!
        if(kind===0&&env&&next&&except(env,next,['knobs'])&&!adsr){
          replace(t.end+20,u.end+20,16)
          continue
        }
        if(kind===1&&left?.lfo&&right?.lfo&&except(left.lfo,right.lfo,['speed','shape','skew','pulse'])){
          const keys=['speed','shape','skew','pulse'] as const
          for(const [k,key] of keys.entries())if(left.lfo[key]!==right.lfo[key])replace(t.end+20+4*k,u.end+20+4*k)
          continue
        }
        // A source-preserving copy never replaces a complete articulator.
        // Exchange exports may replace only the curve explicitly edited.
        if(options.strict||t.rev!==3)return
        blocks.push({start:t.start,end:t.start+t.size,value:replacement.subarray(u.start,u.start+u.size)})
      }
    }
  }
  if(!blocks.length)return compressed.encode(data)
  const length=blocks.reduce((size,b)=>size+b.value.length-(b.end-b.start),data.length)
  if(length>patchLimit)return
  const edited=new Uint8Array(length)
  let src=0,dst=0
  for(const block of blocks){
    edited.set(data.subarray(src,block.start),dst);dst+=block.start-src
    edited.set(block.value,dst);dst+=block.value.length
    src=block.end
  }
  edited.set(data.subarray(src),dst)
  return compressed.encode(edited)
}

export function exportSytrus(fm:FmSettings|undefined,tune?:number,x?:number,y?:number){
  if(fm?.origin&&fm.native){
    const bytes=bytesOf(fm)
    if(bytes) {
      const updated=patchSytrus(bytes,fm.origin.bpm,fm,{tune,x,y})
      if(updated){
        const shift=readSytrus(updated,fm.origin.bpm,{parts:[]})?.shift
        if(shift!==undefined)return {bytes:updated,shift}
      }
    }
  }
  return {bytes:writeSytrus(fm,tune,x,y),shift:0}
}
