import { generatorEntries, generatorEntry } from './formatsFlPresetSource'
import { wrapperRows } from './unitWrapperFile'
import { importFL } from './formatsFlReader'
import { mixerAddress } from './formatsFlAutomation'
import { EffectEdits } from './formatsFlEffectEdit'
import { RackEdits } from './formatsFlRackEdit'
import { editLayers } from './formatsFlLayerEdit'
import { editRoutes } from './formatsFlRoutingEdit'
import { editVoice, voiceFields } from './formatsFlVoiceEdit'
import { editGenerator } from './formatsFlGeneratorEdit'
import { channelScale } from './formatsMisc'
import { FlChanges, FlLayout, colorBytes, except, same, type Field } from './formatsFlLayout'
import { playlistEdits, scoreEdits, setColor } from './formatsFlScoreEdit'
import { defaultBands, eqPosition } from './insertEq'
import { type Channel, type Insert, type Project } from './model'
import { parseProject } from './persistence'

// Keep the untrusted source out of project files, history and the audio
// graph. The original bytes and baseline document are independent copies.
export type FlSource=Readonly<{filename:string;size:number}>
const sources=new WeakMap<FlSource,{layout:FlLayout;baseline:Project}>()
export function openFlSource(bytes:Uint8Array,filename:string) {
  if(bytes.length>128*1024*1024)throw new Error('FL Studio projects must be 128 MiB or smaller.')
  const layout=new FlLayout(new Uint8Array(bytes))
  const result=importFL(layout.bytes,filename,undefined,layout)
  const source:FlSource=Object.freeze({filename,size:bytes.length})
  sources.set(source,{layout,baseline:structuredClone(result.project)})
  return {...result,source}
}

export function listFlGenerators(source:FlSource) {
  const state=sources.get(source)
  return state?generatorEntries(state.layout,state.baseline):[]
}

// Explicit review in Native plugins only. Return detached, bounded records
// and the original channel number without handing out the source buffer.
export async function originalPluginRows(source:FlSource,channel:string) {
  const state=sources.get(source)
  if(!state)throw new Error('Open the original FL project again.')
  return {rows:await wrapperRows(state.layout.bytes),number:state.layout.numbers.get(channel)}
}

export function openFlGenerator(source:FlSource,channelId:string) {
  const state=sources.get(source)
  if(!state)throw new Error('Open the original FL project again.')
  return generatorEntry(state.layout,state.baseline,channelId,source.filename)
}

// Match only known time-zero controller addresses. Preserve the rest of the
// event streams, especially native plug-in controls and song automation.
class Controls {
  private wanted=new Map<number,{value:number;needed:boolean;old?:number}>()
  constructor(readonly plan:FlChanges){}
  init(address:number,param:number,value:number) {
    this.wanted.set(address*65536+param,{value:Math.round(value),needed:false})
  }
  mixer(index:number,param:number,value:number,old?:number) {
    this.wanted.set(-(index*65536+param),{value:Math.round(value),needed:true,old})
  }
  apply(){
    if(!this.wanted.size&&!this.plan.generatorEdits.size)return
    const {layout}=this.plan
    const matched=new Map<number,number>()
    for(const id of [225,216]){
      const field=layout.globals.get(id)
      if(field&&(field.size%12||layout.duplicateGlobals.has(id)))this.plan.block('The source has ambiguous initial control records.')
      if(!field||field.size%12)continue
      const bytes=this.plan.data(field)
      const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
      for(let at=0;at<bytes.length;at+=12){
        if(data.getUint32(at,true))continue
        const param=data.getUint16(at+4,true),address=data.getUint16(at+6,true)
        if(id===216&&param>=0x2000&&this.plan.generatorEdits.has(address))
          this.plan.block('This generator has separate song-start controls that could override its preset.')
        const strip=mixerAddress(address)
        const key=strip>=0?-(strip*65536+param):address*65536+param
        const change=this.wanted.get(key)
        if(!change||id===225&&strip<0)continue
        matched.set(key,data.getInt32(at+8,true))
        this.plan.edit(field).setInt32(at+8,change.value,true)
      }
    }
    for(const [key,change] of this.wanted){
      if(change.needed&&!matched.has(key))this.plan.block('The original mixer has no matching level or EQ entry.')
      else if(change.old!==undefined&&change.old!==matched.get(key))
        this.plan.block('A routed mixer gain cannot be separated from the source fader.')
    }
  }
}

function projectEdits(plan:FlChanges,p:Project,n:Project,controls:Controls) {
  const globals=plan.layout.globals
  if(n.name!==p.name){
    plan.label(globals.get(194),n.name,plan.layout.version>=12_009_001?globals.get(156)??globals.get(66):undefined,194)
    plan.support('Project title')
  }
  if(n.bpm!==p.bpm){
    const millibpm=Math.round(n.bpm*1000)
    if(globals.has(156))plan.numeric(globals.get(156),millibpm)
    else if(globals.has(66)&&(globals.has(93)||millibpm%1000===0)){
      plan.numeric(globals.get(66),Math.floor(millibpm/1000))
      if(globals.has(93))plan.numeric(globals.get(93),millibpm%1000)
    } else plan.block('This file cannot store the requested tempo precision.')
    controls.init(0x4000,5,millibpm)
    plan.support('Tempo')
  }
  if((n.masterPitch??0)!==(p.masterPitch??0)){
    const value=Math.round((n.masterPitch??0)*100)
    plan.numeric(globals.get(80),value,globals.get(11),80)
    controls.init(0x4000,2,value)
    plan.support('Master pitch')
  }
  if(n.swing!==p.swing){
    const value=Math.round(n.swing*128)
    plan.numeric(globals.get(11),value)
    controls.init(0x4000,1,value)
    plan.support('Swing')
  }
  if(!!n.playTruncated!==!!p.playTruncated){
    if(plan.layout.version<10_005_000)plan.block('This FL version predates truncated notes in clips.')
    else {
      plan.numeric(globals.get(30),Number(!!n.playTruncated),globals.get(18)??globals.get(11),30)
      plan.support('Play truncated notes')
    }
  }
  if(!same(p.layers,n.layers))editLayers(plan,p,n)
  if(!same(p.links,n.links))plan.block('Keep the original MIDI assignments.')
  if(!except(p,n,['bpm','masterPitch','swing','playTruncated','name','layers','links','channels','inserts','patterns','arrangement','alternates',
    'clips','tracks','markers','automation','mutedTracks']))plan.block('Project timing, playback options and notes must stay unchanged.')
}

function linkedDrums(old:Channel,next:Channel) {
  const a=old.drum,b=next.drum
  if(!a||!b||!except(a,b,['pads'])||a.pads.length!==b.pads.length)return false
  return a.pads.every((pad,i)=>{
    const n=b.pads[i]!
    return except(pad,n,['layers'])&&pad.layers.length===n.layers.length&&pad.layers.every((layer,j)=>{
      const changed=n.layers[j]!
      return same(layer,changed)||!!(layer.source&&!layer.sample&&changed.sample&&changed.voice==='sample'
        &&except(layer,changed,['voice','sample','peaks','duration']))
    })
  })
}

// Loading a matching local file is for playback only. Never write a resolved
// path, newly linked sample, or substituted generator into opaque source data.
function sameInstrument(plan:FlChanges,before:Channel,after:Channel) {
  const editable:(keyof Channel)[]=['name','color','icon','volume','pan','muted','multiplier','insert','zipped','rackGroup','ignoreMasterPitch',...voiceFields]
  if(except(before,after,editable))return true
  if(editGenerator(plan,before,after,editable))return true
  if(before.drum&&after.drum)return except(before,after,[...editable,'drum'])&&linkedDrums(before,after)
  const wave=before.directWave,next=after.directWave
  if(wave&&next&&after.font&&after.voice==='sample'){
    if(!except(before,after,[...editable,'font','voice','directWave'])||!except(wave,next,['zones'])||
      wave.zones.length!==next.zones.length)return false
    const old=before.font,newFont=after.font
    if(old&&(!except(old,newFont,['samples','zones'])||!same(old.samples,newFont.samples.slice(0,old.samples.length))||
      !same(old.zones,newFont.zones.slice(0,old.zones.length))))return false
    let count=0
    return wave.zones.every((z,i)=>{
      const n=next.zones[i]!
      if(z.linked===undefined&&n.linked!==undefined)count++
      return same(z,n)||z.linked===undefined&&except(z,n,['linked'])
    })&&count>0&&newFont.samples.length===(old?.samples.length??0)+count
  }
  if(before.sample||!after.sample||!before.source||after.voice!=='sample'||
    before.source.normalize('NFC').toLowerCase()!==after.source?.normalize('NFC').toLowerCase())return false
  if(before.granular&&after.granular&&!before.granular.regions&&
    except(before.granular,after.granular,['regions']))editable.push('granular')
  if(before.slices&&after.slices&&!before.slices.regions.length&&
    except(before.slices,after.slices,['regions','bpm','rate','beats']))editable.push('slices')
  return except(before,after,[...editable,'source','sample','voice','duration','peaks'])
}

function channelEdits(plan:FlChanges,p:Project,n:Project,controls:Controls) {
  if(p.channels.length!==n.channels.length||p.channels.some((c,i)=>c.id!==n.channels[i]?.id)){
    plan.block('Keep the original channel list and order.')
    return
  }
  const rack=new RackEdits(plan)
  for(const [i,c] of p.channels.entries()){
    const ch=n.channels[i]!
    if(!sameInstrument(plan,c,ch))plan.block('Keep the original instruments, samples and unsupported channel settings.')
    const voiceChanged=voiceFields.some(k=>!same(c[k],ch[k]))
    if(!voiceChanged&&c.name===ch.name&&ch.color===c.color&&ch.icon===c.icon&&ch.volume===c.volume&&ch.pan===c.pan&&
      ch.insert===c.insert&&!!ch.zipped===!!c.zipped&&ch.rackGroup===c.rackGroup&&!!ch.ignoreMasterPitch===!!c.ignoreMasterPitch&&
      ch.muted===c.muted&&(ch.multiplier??1)===(c.multiplier??1))continue
    const fields=plan.layout.channels.get(c.id),number=plan.layout.numbers.get(c.id)
    if(!fields||number===undefined||plan.layout.duplicateChannels.has(number)||plan.layout.expandedGenerators.has(c.id)){
      plan.block('Generated layer or Patcher channels cannot be edited in the source.')
      continue
    }
    rack.change(c,ch,fields)
    if(voiceChanged)editVoice(plan,c,ch,fields,number,n.bpm,controls)
    if(c.name!==ch.name||c.color!==ch.color||c.icon!==ch.icon){
      const anchor=fields.get(155)??fields.get(128)
      if(c.name!==ch.name){
        // FL 11 can write both a plug-in display name and a later rack
        // name. Match import precedence without changing the other field.
        const rack=fields.get(192),wrapper=fields.get(203)
        plan.label(rack&&rack.start>(wrapper?.start??-1)?rack:wrapper,ch.name,anchor,203,true)
      }
      if(c.icon!==ch.icon)plan.numeric(fields.get(155),ch.icon??0,fields.get(128),155,true)
      if(c.color!==ch.color) {
        const color=fields.get(128)
        if(color)setColor(plan,color,0,ch.color)
        else plan.block('The source channel has no color field.')
      }
      plan.support('Channel names and appearance')
    }
    if(ch.muted!==c.muted){
      plan.numeric(fields.get(0),ch.muted?0:1)
      plan.support('Channel mutes')
    }
    if(ch.pan!==c.pan||ch.volume!==c.volume){
      const field=fields.get(219)
      if(!field||field.size<8||ch.volume>1){
        plan.block('The source lacks the required channel level controls.')
        continue
      }
      const data=plan.edit(field)
      if(ch.pan!==c.pan){
        const pan=Math.round(6400*(ch.pan+1)/channelScale(plan.layout.version))
        data.setInt32(0,pan,true)
        controls.init(number,1,pan)
      }
      if(ch.volume!==c.volume){
        const gain=Math.round(12800*ch.volume/channelScale(plan.layout.version))
        data.setInt32(4,gain,true)
        controls.init(number,0,gain)
      }
      plan.support('Channel levels and pan')
    }
    if((ch.multiplier??1)!==(c.multiplier??1)){
      const field=fields.get(229)
      if(!field||field.size<8)plan.block('The source has no channel volume multiplier field.')
      else {
        const gain=Math.round((ch.multiplier??1)*12800/channelScale(plan.layout.version))
        plan.edit(field).setInt32(4,gain,true)
        controls.init(number,17,gain)
        plan.support('Channel multipliers')
      }
    }
  }
}

function flags(plan:FlChanges,f:Field|undefined,p:Insert,n:Insert) {
  const masks={muted:8,solo:4096,bypass:4,invert:1,swap:2,separator:1024}
  let changed=0,bits=0
  for(const key of Object.keys(masks) as (keyof typeof masks)[]){
    if(!!p[key]===!!n[key])continue
    changed|=masks[key]
    if(!!n[key]!==['muted','bypass'].includes(key))bits|=masks[key]
  }
  if(p.dock!==n.dock){changed|=192;bits|=n.dock==='left'?0:n.dock==='right'?128:64}
  if(!changed&&p.latency===n.latency)return
  if(!f||f.size<8){
    plan.block('The original mixer strip lacks the required flag record.')
    return
  }
  const data=plan.edit(f)
  if(changed)data.setUint32(4,(data.getUint32(4,true)&~changed)|bits,true)
  if(p.latency!==n.latency)data.setFloat32(0,n.latency??0,true)
  plan.support('Mixer states and latency')
}

// Only a missing impulse loaded from an identically named approved file
// is a playback relink. All native maps and non-peak controls are retained.
function editEffects(previous:Insert,next:Insert,index:number,edits:EffectEdits) {
  if(previous.effects.length!==next.effects.length)return false
  const key=(name:string)=>name.normalize('NFC').toLowerCase()
  return previous.effects.every((fx,slot)=>{
    const n=next.effects[slot]
    if(same(fx,n))return true
    if(!fx||!n||fx.type!==n.type)return false
    if(!same(fx.impulse,n.impulse)||fx.impulsePath!==n.impulsePath) {
      if((fx.type!=='convolver'&&fx.type!=='scratcher')||!fx.impulsePath||fx.impulse||n.impulsePath||!n.impulse||
        key(fx.impulsePath.split('/').at(-1)!)!==key(n.impulse.name)||
        !except(fx,n,['impulse','impulsePath','params','enabled','mix','name','color'])||!except(fx.params??{},n.params??{},['irPeak']))return false
      if(fx.enabled!==n.enabled||fx.mix!==n.mix||fx.name!==n.name||fx.color!==n.color)
        edits.change(index,slot,fx,{...fx,mix:n.mix,enabled:n.enabled,name:n.name,color:n.color})
      return true
    }
    edits.change(index,slot,fx,n)
    return true
  })
}

function mixerEdits(plan:FlChanges,p:Project,n:Project,controls:Controls) {
  if(p.inserts.length!==n.inserts.length){
    plan.block('Keep the original mixer insert count.')
    return
  }
  const effects=new EffectEdits(plan,p.bpm)
  for(const [i,old] of p.inserts.entries()){
    const strip=n.inserts[i]!
    if(!editEffects(old,strip,i,effects))plan.block('Effect slots cannot be inserted, replaced, reordered or removed.')
    if(except(old,strip,['effects','route','sends','noOutput']))continue
    if(old.dock!==strip.dock&&(!i||plan.layout.version<11_005_000))plan.block('This insert does not support docking.')
    if(i===0&&!!old.solo!==!!strip.solo)plan.block('The master insert cannot be soloed in the source.')
    if(!except(old,strip,['name','icon','color','muted','solo','bypass','invert','swap','separator','dock','group',
      'latency','volume','pan','separation','eq','effects','route','sends','noOutput'])){
      plan.block('Unsupported mixer strip settings must stay unchanged.')
    }
    const fields=plan.layout.inserts.get(i)
    if(!fields||i>=plan.layout.insertCount-1||i>=plan.layout.generatedFrom){
      plan.block('Generated mixer buses have no editable source insert.')
      continue
    }
    const status=fields.get(236)
    if(old.name!==strip.name||old.color!==strip.color||old.icon!==strip.icon){
      if(old.name!==strip.name)plan.label(fields.get(204),strip.name,status,204,true)
      if(old.icon!==strip.icon)plan.numeric(fields.get(95),strip.icon??0,status,95,true)
      if(old.color!==strip.color){
        const field=fields.get(149)
        if(!strip.color)plan.block('Removing a source mixer color requires a new project.')
        else if(field)setColor(plan,field,0,strip.color)
        else plan.numeric(undefined,colorBytes(strip.color),status,149,true)
      }
      plan.support('Mixer names and appearance')
    }
    flags(plan,status,old,strip)
    if(old.volume!==strip.volume||old.pan!==strip.pan||old.separation!==strip.separation){
      if(old.volume!==strip.volume)controls.mixer(i,0x1fc0,strip.volume*12800,Math.round(old.volume*12800))
      if(old.pan!==strip.pan)controls.mixer(i,0x1fc1,strip.pan*6400)
      if(old.separation!==strip.separation)controls.mixer(i,0x1fc2,(strip.separation??0)*64)
      plan.support('Mixer faders and balance')
    }
    if(!same(old.eq,strip.eq)) {
      const prior=old.eq??defaultBands()
      for(const [band,eq] of (strip.eq??defaultBands()).entries()){
        const saved=prior[band]!
        if(eq.gain!==saved.gain)controls.mixer(i,0x1fd0+band,eq.gain*100)
        if(eq.frequency!==saved.frequency)controls.mixer(i,0x1fd8+band,eqPosition(eq.frequency)*65536)
        if(eq.width!==saved.width)controls.mixer(i,0x1fe0+band,eq.width*65536)
      }
      plan.support('Mixer EQ')
    }
  }
  effects.apply()
}

function edits(source:FlSource,current:Project) {
  const state=sources.get(source)
  if(!state)throw new Error('Reopen the original FLP to continue editing it.')
  const {layout,baseline}=state
  const plan=new FlChanges(layout)
  const controls=new Controls(plan)
  parseProject(current)
  projectEdits(plan,baseline,current,controls)
  scoreEdits(plan,baseline,current)
  channelEdits(plan,baseline,current,controls)
  mixerEdits(plan,baseline,current,controls)
  playlistEdits(plan,baseline,current)
  controls.apply()
  editRoutes(plan,baseline,current)
  return plan
}
export function inspectFlEdits(source:FlSource,current:Project) {
  const plan=edits(source,current)
  return {supported:[...plan.supported],blocked:[...plan.blocked]}
}
export function exportFlEdits(source:FlSource,current:Project) {
  const plan=edits(source,current)
  if(plan.blocked.size)throw new Error([...plan.blocked].join(' '))
  return plan.finish()
}
