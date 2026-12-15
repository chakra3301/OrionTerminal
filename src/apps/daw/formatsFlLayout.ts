import { isEffectSlot } from './slotCount'
import { eventTarget, type PatternDestination } from './formatsPatternAutomation'
import type { Conversion } from './flControlScale'
import type { Channel } from './model'
import { safeName } from './formatsBinary'

// Drafts can add undefined optional properties. Compare values independently
// of property insertion order, without serializing embedded audio.
export function same(a:unknown,b:unknown):boolean {
  if(a===b)return true
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return false
  if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]))
  if(Array.isArray(b))return false
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>
  return Object.keys(x).every(k=>same(x[k],y[k]))&&Object.keys(y).every(k=>y[k]===undefined||Object.hasOwn(x,k))
}
export function except<T extends object>(a:T,b:T,keys:(keyof T)[]) {
  const x={...a},y={...b}
  for(const k of keys){delete x[k];delete y[k]}
  return same(x,y)
}
export function colorBytes(name:string){
  return parseInt(name.slice(5,7)+name.slice(3,5)+name.slice(1,3),16)
}

// All offsets address the original file, including the enclosing chunk's
// size field. Editing a later record never invalidates these coordinates.
export type Field={id:number;start:number;body:number;size:number;block:number}
export type Fields=Map<number,Field>
export type ClipRecord={event:Field;offset:number;width:number;top:number;audio:boolean}
export type CurveSource={source:number;field:Field;min:number;max:number;muted:boolean;control:Conversion}
export type FlRow={fields:Fields;tracks:Map<number,Fields>;width:number;top:number;firstTrack?:Field;ambiguous?:boolean}
type PatternWire={
  number:number;declarations:Field[]
  fields:Fields;noteBlocks:number;controllerBlocks:number;ids:string[]
  points:Map<number,{channel:Field;point:Field}>;unsafeLoop?:boolean
  records:Field[];opaque?:boolean
}

function group<K,V>(map:Map<K,V>,key:K,create:()=>V){
  let value=map.get(key)
  if(value===undefined){value=create();map.set(key,value)}
  return value
}

// The mapping survey can count destinations directly at import, before
// Patcher expands or relocates slots. No project or plug-in bytes escape.
export type FlAudit={
  generator:(index:number,plugin:string,kind:number,file:boolean,channel:Channel)=>void
  effect:(insert:number,slot:number,name:string,type?:string)=>void
  patch:(address:number,reason:'inactive'|'expanded'|'skipped')=>void
  link:(kind:'controller'|'clip'|'event'|'remote',source:number|string,target:number,mapped:boolean)=>void
}

// This optional trace is only collected when opening a source for edits.
// Unknown events, plug-in blobs, sample paths and extensions stay opaque.
export class FlLayout {
  readonly globals:Fields=new Map()
  readonly generators=new Map<string,Fields>()
  readonly ambiguous=new Set<string>()
  readonly controllers=new Map<string,PatternDestination>()
  readonly declared=new Set<number>()
  readonly duplicateChannels=new Set<number>()
  readonly duplicateGlobals=new Set<number>()
  readonly expandedGenerators=new Set<string>()
  readonly expandedInputs=new Set<number>()
  readonly mixerOutputs=new Map<number,Field>()
  readonly duplicateOutputs=new Set<number>()
  readonly mixerLinks=new Set<number>()
  readonly linkedDestinations=new Set<number>()
  automationUnsafe=false
  maxChannelRef=-1
  rackTail?:Field
  rackClosed=false
  extendedMixer=false
  generatedFrom=501
  firstChannel?:Field
  firstPlaylist?:Field
  eventCount=0
  placements=0
  readonly channels=new Map<string,Fields>()
  readonly layerChildren=new Map<string,Field[]>()
  readonly duplicateChannelFields=new Map<string,Set<number>>()
  readonly volumeEnvelopes=new Map<string,Field[]>()
  readonly groups:string[]=[]
  lastGroup?:Field
  maxGroupRef=-1
  readonly numbers=new Map<string,number>()
  readonly patterns=new Map<number,PatternWire>()
  private patternOwner?:PatternWire
  private loopChannel?:{owner:PatternWire;index:number;field:Field}
  readonly patternIds=new Map<string,PatternWire>()
  readonly inserts=new Map<number,Fields>()
  readonly slots=new Map<number,Fields>()
  readonly duplicateSlots=new Set<number>()
  private slot?:Fields
  private malformedSlot=false
  readonly arrangements=new Map<number,FlRow>()
  readonly rows=new Map<string,FlRow>()
  readonly clips=new Map<string,ClipRecord>()
  readonly markers=new Map<string,Fields[]>()
  private marker?:Fields
  readonly curves=new Map<string,CurveSource>()
  readonly lfoCurves=new Map<number,Partial<Record<'speedLink'|'amountLink',CurveSource&{references:number}>>>()
  readonly curveOwners=new Map<number,number>()
  readonly sourceLinks=new Map<number,number>()
  readonly sourceLinkFields=new Map<number,Field>()
  readonly playlistRefs=new Map<number,number>()
  private envelopes=new Map<number,Field>()
  version=0
  insertCount=0
  constructor(readonly bytes:Uint8Array,readonly audit?:FlAudit) {}
  private pattern(number:number) {
    return group(this.patterns,number,()=>({number,declarations:[],fields:new Map(),ids:[],records:[],noteBlocks:0,controllerBlocks:0,points:new Map()}))
  }
  private row(number:number):FlRow {
    return group(this.arrangements,number,()=>({fields:new Map(),tracks:new Map(),width:0,top:0}))
  }
  record(id:number,value:number,payload:Uint8Array,start:number,block:number,
      channel:string|undefined,pattern:number,insert:number,arrangement:number,track:number) {
    const field={id,start,body:payload.byteOffset-this.bytes.byteOffset,size:payload.length,block}
    // Deletion requires complete score and metadata runs. A foreign event
    // inside either run makes ownership uncertain, so leave that pattern.
    if(id===65)this.patternOwner=this.pattern(value)
    const owner=this.patternOwner
    if(owner){
      if(id===64||id===226||id===227||id===99||id===233||id===238)this.patternOwner=undefined
      else if(owner.records.length<1056&&(id===65||id===223||id===224||id===193||id===150||
        id===26||id===160||id===161||id===162||id===164||(id===157||id===158)&&value===0xffffffff))
        owner.records.push(field)
      else {
        owner.opaque=true
        this.patternOwner=undefined
      }
    }
    if(this.loopChannel&&id!==161){this.loopChannel.owner.unsafeLoop=true;this.loopChannel=undefined}
    if(id===64||id===227)this.firstChannel??=field
    if(id===103||id===104)this.extendedMixer=true
    if(id===64){
      // Native files can put the pattern-name bank after channel zero,
      // then continue the rack. The Playlist itself must still follow it.
      if(this.firstPlaylist||insert>0)this.automationUnsafe=true
      this.rackClosed=false
      this.rackTail=field
    }else if(this.rackTail&&!this.rackClosed){
      if(id===65||id===99||id===148||id===233||id===236)this.rackClosed=true
      else this.rackTail=field
    }
    if(id===94||id===160)this.maxChannelRef=Math.max(this.maxChannelRef,value)
    if(id===224||id===216){
      const stride=id===224?24:12
      if(payload.length%stride)this.automationUnsafe=true
      for(let i=6;i+1<payload.length;i+=stride){
        const n=payload[i]!+256*payload[i+1]!
        if(n<0x2000)this.maxChannelRef=Math.max(this.maxChannelRef,n)
      }
    }
    if(id===231)this.lastGroup=field
    if(id===145)this.maxGroupRef=Math.max(value,this.maxGroupRef)
    if(id===235&&insert>1&&insert<=501){
      if(this.mixerOutputs.has(insert-1))this.duplicateOutputs.add(insert-1)
      this.mixerOutputs.set(insert-1,field)
    }
    // Do not silently activate or disconnect hidden, automated sends.
    if(id===223||id===227){
      const v=new DataView(payload.buffer,payload.byteOffset,payload.length)
      if(id===223&&payload.length%12||id===227&&payload.length<12)this.automationUnsafe=true
      if(id===227&&payload.length>=12&&v.getUint16(2,true)<0x2000)
        this.maxChannelRef=Math.max(this.maxChannelRef,v.getUint16(2,true))
      for(let at=id===223?4:8;at+4<=payload.length;at+=id===223?12:payload.length){
        const addr=v.getUint16(at+2,true)
        if(addr<0x2000)this.maxChannelRef=Math.max(this.maxChannelRef,addr)
        if(this.linkedDestinations.size>=65536)this.automationUnsafe=true
        else {
          const raw=v.getUint32(at,true),param=raw&65535
          this.linkedDestinations.add(raw)
          if(id===223)this.linkedDestinations.add(eventTarget(raw))
          else if(addr<0x7000&&param>=0x2000&&param<=0x20ff)this.linkedDestinations.add(raw+0x6000)
          else if(addr>=0x2000&&addr<0x4000&&param<0x1f00&&this.version>=10_000_000&&this.version<11_005_005)
            this.linkedDestinations.add(raw+0x8000)
        }
        if(addr<0x2000||addr===0x4000)continue
        const param=v.getUint16(at,true)
        const target=param-(addr>=0x7000?0x2000:0x1f40)
        const normalized=(addr&0xffc0)*65536+param
        const send=target>=0&&target<=(addr>=0x7000?500:125)
        if(send)this.mixerLinks.add(normalized)
        if((send||param>=0x1fc0&&param<=0x1fe2)&&this.linkedDestinations.size<65536)
          this.linkedDestinations.add(normalized)
      }
    }
    if(id===227&&payload.length>=4&&!payload[0]&&!payload[1]){
      const target=payload[2]!+payload[3]!*256
      this.sourceLinks.set(target,(this.sourceLinks.get(target)??0)+1)
      this.sourceLinkFields.set(target,field)
    }
    if(id===234)this.envelopes.set(field.body,field)
    if(id===148)this.marker=this.markers.size<33_792?new Map([[id,field]]):undefined
    if(this.marker&&(id===33||id===34||id===205)){
      this.marker.set(id,field)
      if(id===205)this.marker=undefined
    }
    if(id===99||id===233)this.firstPlaylist??=field
    if(id===64) {
      if(this.declared.has(value))this.duplicateChannels.add(value)
      this.declared.add(value)
    }
    else if(id===199||id===159||id===11||id===18||id===30||id===66||id===67||id===80||id===93||id===156||id===194||id===216||id===225) {
      if(this.globals.has(id))this.duplicateGlobals.add(id)
      this.globals.set(id,field)
    }
    else if(id===160)this.loopChannel={owner:this.pattern(pattern),index:value,field}
    else if(id===161){
      const c=this.loopChannel,p=this.pattern(pattern)
      if(!c||c.owner!==p||c.field.body+4!==start||p.points.has(c.index))p.unsafeLoop=true
      else p.points.set(c.index,{channel:c.field,point:field})
      this.loopChannel=undefined
    }
    else if(id===26||id===65||id===162||id===193||id===150||id===164||id===223||id===224){
      const p=this.pattern(id===65?value:pattern)
      if(id===65)p.declarations.push(field)
      if((id===26||id===162)&&p.fields.has(id)||id===162&&value>2)p.unsafeLoop=true
      if(id===223){p.controllerBlocks++;this.eventCount+=field.size/12}
      if(id===224)p.noteBlocks++
      p.fields.set(id,field)
    } else if(id===204||id===149||id===95||id===236||id===27) {
      if(insert<=500)group(this.inserts,insert,()=>new Map()).set(id,field)
      if(id===236){this.slot=undefined;this.malformedSlot=false}
    } else if(!channel&&insert>0&&insert<=501&&(id===201||id===212||id===213||id===98||id===128||id===203)) {
      if(id===98) {
        const index=(insert-1)*64+value
        if(isEffectSlot(value)){
          if(this.malformedSlot||this.slots.has(index))this.duplicateSlots.add(index)
          this.slots.set(index,this.slot??new Map())
        }
        this.slot=undefined
        this.malformedSlot=false
      } else {
        const slot=this.slot??=new Map()
        if(slot.has(id))this.malformedSlot=true
        slot.set(id,field)
        // Before FL 12 no E98 slot-end record is written. The original
        // wrapper is the sole address, just as in the importer's legacy path.
        const wrapper=slot.get(212)
        if(id===213&&this.version<12_000_000&&wrapper&&wrapper.size>=8){
          const v=new DataView(this.bytes.buffer,this.bytes.byteOffset+wrapper.body,wrapper.size)
          const at=v.getUint32(4,true),key=(insert-1)*64+at
          if(isEffectSlot(at)&&v.getUint32(0,true)===insert-1) {
            if(this.malformedSlot||this.slots.has(key))this.duplicateSlots.add(key)
            this.slots.set(key,slot)
          }
          this.slot=undefined
          this.malformedSlot=false
        }
      }
    } else if(id===99||id===241||id===233) {
      const row=this.row(id===99?value:arrangement)
      if(row.fields.has(id))row.ambiguous=true
      row.fields.set(id,field)
    }
    else if(id===238||id===239){
      const key=id===238?value-1:track
      if(id===238&&key===0&&this.version>=10_008_000&&this.version<12_009_001){
        this.firstPlaylist??=field
        this.row(arrangement).firstTrack??=field
      }
      if(key>=0&&key<500)group(this.row(arrangement).tracks,key,()=>new Map()).set(id,field)
    } else if(channel&&(id===201||id===212||id===213)){
      const fields=group(this.generators,channel,()=>new Map())
      if(fields.has(id))this.ambiguous.add(channel)
      fields.set(id,field)
    } else if(channel&&id===94) {
      const refs=group(this.layerChildren,channel,()=>[] as Field[])
      if(refs.length<17)refs.push(field)
    } else if(channel&&id===218){
      const records=group(this.volumeEnvelopes,channel,()=>[] as Field[])
      if(records.length<6)records.push(field)
    } else if(channel&&(id===41||id===0||id===15||id===21||id===22||id===70||id===74||id===75||id===76||id===85||id===86||id===131||id===143||id===104||id===132||id===135||id===144||id===145||id===192||id===203||id===128||id===155||id===219||id===229||id===215)){
      const fields=group(this.channels,channel,()=>new Map())
      if(fields.has(id))group(this.duplicateChannelFields,channel,()=>new Set<number>()).add(id)
      fields.set(id,field)
    }
  }
  note(pattern:number,id:string) {this.pattern(pattern).ids.push(id)}
  bindMarker(id:string){if(this.marker)this.markers.set(id,[this.marker])}
  joinMarkers(main:string,part:string) {
    const fields=this.markers.get(part)
    if(fields)this.markers.get(main)?.push(...fields)
    else this.markers.delete(main)
  }
  bindPattern(number:number,id:string){this.patternIds.set(id,this.pattern(number))}
  bindEmptyPattern(id:string) {
    if(!this.patterns.size)this.bindPattern(1,id)
    else if(this.patterns.size===1)for(const [n,p] of this.patterns)
      if(n>0&&n<=1024&&p.fields.size===1&&p.fields.has(65))this.bindPattern(n,id)
  }
  bindRow(number:number,id:string,width:number,top:number) {
    const row=this.row(number)
    row.width=width
    row.top=top
    this.placements+=(row.fields.get(233)?.size??0)/width
    const field=row.fields.get(233)
    if(field&&width>=32){
      if(field.size%width||row.ambiguous)this.automationUnsafe=true
      for(let i=field.body+6;i+1<field.body+field.size;i+=width){
        const n=this.bytes[i]!+256*this.bytes[i+1]!
        if(n<0x5000){
          this.maxChannelRef=Math.max(this.maxChannelRef,n)
          this.playlistRefs.set(n,(this.playlistRefs.get(n)??0)+1)
        }
      }
    }
    this.rows.set(id,row)
  }
  clip(id:string,arrangement:number,offset:number,width:number,top:number,audio:boolean) {
    const event=this.row(arrangement).fields.get(233)
    if(event)this.clips.set(id,{event,offset,width,top,audio})
  }
  curve(id:string,source:number,muted:boolean,envelope:{wire:DataView;min:number;max:number},control:Conversion){
    const field=this.envelopes.get(envelope.wire.byteOffset-this.bytes.byteOffset)
    if(!field||field.size!==envelope.wire.byteLength)return
    const {min,max}=envelope
    this.curveOwners.set(source,(this.curveOwners.get(source)??0)+1)
    this.curves.set(id,{source,field,min,max,muted,control})
  }
  lfoCurve(parent:number,key:'speedLink'|'amountLink',source:number,envelope:{wire:DataView;min:number;max:number},references:number){
    const field=this.envelopes.get(envelope.wire.byteOffset-this.bytes.byteOffset)
    if(!field||field.size!==envelope.wire.byteLength)return
    this.curveOwners.set(source,(this.curveOwners.get(source)??0)+1)
    const controls=this.lfoCurves.get(parent)??{}
    const {min,max}=envelope
    controls[key]={source,field,min,max,muted:false,control:{scale:1},references}
    this.lfoCurves.set(parent,controls)
  }
}

export function valueBytes(size:number,value:number) {
  const bytes=new Uint8Array(size)
  for(let i=0;i<size;i++)bytes[i]=value>>>(i*8)
  return bytes
}

function record(id:number,data:Uint8Array) {
  if(id<192)return Uint8Array.from([id,...data])
  const prefix=[id]
  for(let n=data.length;;n>>>=7){
    prefix.push((n&127)|(n>127?128:0))
    if(n<=127)break
  }
  const out=new Uint8Array(prefix.length+data.length)
  out.set(prefix)
  out.set(data,prefix.length)
  return out
}

type Change={at:number;remove:number;data:Uint8Array;before?:boolean}
export class FlChanges {
  private modified=new Map<Field,Uint8Array>()
  private inserts:Change[]=[]
  private lengths=new Map<number,number>()
  readonly supported=new Set<string>()
  readonly blocked=new Set<string>()
  readonly patternNumbers=new Map<string,number>()
  readonly generatorEdits=new Set<number>()
  readonly routes=new Map<string,{from:number;to:number}>()
  readonly addedLinks=new Set<number>()
  readonly scoreHeaders=new Set<string>()
  removedEvents=0
  private initialControls?:Map<number,boolean>
  // Early E223 edits and new send links require exactly one original
  // time-zero control. A slot alias or a duplicate is ambiguous.
  hasMixerControl(raw:number) {
    if(!this.initialControls){
      const found=this.initialControls=new Map<number,boolean>()
      const field=this.layout.globals.get(225)
      if(!field||field.size%12||this.layout.duplicateGlobals.has(225))return false
      const data=this.data(field)
      const view=new DataView(data.buffer,data.byteOffset,data.length)
      for(let i=0;i<data.length;i+=12) {
        if(view.getUint32(i,true)!==0)continue
        const id=view.getUint32(i+4,true),param=id&65535,address=id>>>16
        const send=param-(address>=0x7000?0x2000:0x1f40)
        if(address>=0x2000&&(param>=0x1fc0&&param<=0x1fc2||send>=0&&send<=(address>=0x7000?500:125))){
          const key=(address&0xffc0)*65536+param
          found.set(key,key===id&&!found.has(key))
        }
      }
    }
    return this.initialControls.get(raw)===true
  }
  newChannels=0
  newPoints=0
  placements:number
  constructor(readonly layout:FlLayout){this.placements=layout.placements}
  block(reason:string){this.blocked.add(reason)}
  support(label:string){this.supported.add(label)}
  private resize(block:number,delta:number) {
    this.lengths.set(block,(this.lengths.get(block)??0)+delta)
  }
  data(f:Field){return this.layout.bytes.subarray(f.body,f.body+f.size)}
  current(f:Field){return this.modified.get(f)??this.data(f)}
  edit(f:Field) {
    const b=group(this.modified,f,()=>this.data(f).slice())
    return new DataView(b.buffer,b.byteOffset,b.byteLength)
  }
  replace(f:Field,data:Uint8Array) {this.modified.set(f,data)}
  remove(f:Field) {
    const remove=f.body+f.size-f.start
    this.resize(f.block,-remove)
    this.inserts.push({at:f.start,remove,data:new Uint8Array()})
  }
  add(f:Field,id:number,bytes:Uint8Array,before=false) {
    const data=record(id,bytes)
    this.resize(f.block,data.length)
    this.inserts.push({at:before?f.start:f.body+f.size,remove:0,data,before})
  }
  text(value:string,max=100) {
    if(!value||safeName(value,max)!==value) {
      this.block('Names must fit the original FL text fields.')
      return
    }
    if(this.layout.version<11_005_005){
      if(/[^\x20-\x7e]/.test(value)){
        this.block('This older project only supports plain English text edits.')
        return
      }
      return new TextEncoder().encode(value+'\0')
    }
    const bytes=new Uint8Array((value.length+1)*2)
    const view=new DataView(bytes.buffer)
    for(let i=0;i<value.length;i++)view.setUint16(i*2,value.charCodeAt(i),true)
    return bytes
  }
  label(f:Field|undefined,value:string,anchor?:Field,id?:number,before=false) {
    const tag=f?.id??id
    const bytes=this.text(value,tag===241?160:tag===205?128:100)
    if(!bytes)return
    if(f)this.replace(f,bytes)
    else if(anchor&&id)this.add(anchor,id,bytes,before)
    else this.block('The original file has no matching name field.')
  }
  numeric(f:Field|undefined,n:number,anchor?:Field,id?:number,before=false) {
    if(f)this.replace(f,valueBytes(f.size,n))
    else if(anchor&&id!==undefined)this.add(anchor,id,valueBytes(1<<(id>>>6),n),before)
    else this.block('The original file has no matching control field.')
  }
  finish() {
    const raw=this.layout.bytes
    const changes=this.inserts.slice()
    if(this.newChannels)changes.push({at:10,remove:2,data:valueBytes(2,this.layout.declared.size+this.newChannels)})
    for(const [f,payload] of this.modified){
      if(payload.length===f.size)changes.push({at:f.body,remove:f.size,data:payload})
      else {
        if(f.id<192)throw new Error('FL fixed-width field size mismatch.')
        const data=record(f.id,payload)
        const remove=f.body+f.size-f.start
        this.resize(f.block,data.length-remove)
        changes.push({at:f.start,remove,data})
      }
    }
    const view=new DataView(raw.buffer,raw.byteOffset,raw.byteLength)
    let total=raw.length
    for(const [at,delta] of this.lengths){
      if(!delta)continue
      total+=delta
      changes.push({at,remove:4,data:valueBytes(4,view.getUint32(at,true)+delta)})
    }
    if(total>128*1024*1024)throw new Error('The edited FLP would exceed 128 MiB.')
    const out=new Uint8Array(total)
    let src=0,dest=0
    // At the boundary of two fields, append to the previous owner before
    // beginning a new record group immediately before the next field.
    for(const change of changes.sort((a,b)=>a.at-b.at||a.remove-b.remove||Number(!!a.before)-Number(!!b.before))) {
      if(change.at<src)throw new Error('Overlapping FL edits cannot be saved.')
      out.set(raw.subarray(src,change.at),dest)
      dest+=change.at-src
      out.set(change.data,dest)
      dest+=change.data.length
      src=change.at+change.remove
    }
    if(dest+raw.length-src!==out.length)throw new Error('FL chunk length mismatch.')
    out.set(raw.subarray(src),dest)
    return out
  }
}
