import { MAX_EFFECT_SLOTS, isEffectSlot } from './slotCount'
import { maxActiveEffects, roomBudget, roomCost } from './fxCapacity'
import { sendTarget, sidechainSources } from './audioRouting'
import { differenceOutputs } from './mixerReturns'
import { patchControls } from './formatsPatchControls'
import { controllerLimit, decodeTarget, fxTarget, setController, updateTargets } from './automation'
import { isValidEffect } from './fx'
import { safeName } from './formatsBinary'
import { channelSettings } from './formatsFlChannel'
import { readEffect } from './formatsFlEffects'
import { readNativeHarmonic } from './formatsHarmonicEdit'
import { readOsc3 } from './formatsOsc3'
import { readMini } from './formatsMini'
import { readOgun } from './formatsOgun'
import { readClassic } from './formatsClassic'
import { readMorphine } from './formatsMorphine'
import { waspFallback } from './formatsLegacySteps'
import { readPercussion } from './formatsPercussion'
import { readTransistor } from './formatsTransistor'
import { readGms } from './formatsGms'
import { manualRoutes, routedInstruments, type VfxOutput } from './formatsVfx'
import { embeddedWave, linkWave, readDirectWave, waveReferences } from './formatsDirectWave'
import { readFlex } from './formatsFlex'
import { readFpc } from './formatsFpc'
import { readDx10 } from './formatsDx10'
import { readSytrus } from './formatsSytrus'
import { readKeys } from './keysSettings'
import { checkCableGain, patchInput, patchOutput, patchPaths, readPatcher, type PatchModule, type PatchConnection } from './formatsPatcher'
import { clamp, makeChannel, makeInsert, type Channel, type Effect, type Insert, type Project } from './model'
import { branch, branchLimit, emptyRack } from './routingLayers'

// Spend this budget on every attempted decode, including unsupported graphs.
// Nested generators and effects can contain packed maps and large spectra.
export const patchBudget=(embedded=0)=>({modules:1024,controls:1_000_000,zones:4096,audio:96*1024*1024-embedded})
type Options={index:number;name:string;id?:string;slot?:number;importing?:boolean;mix?:number;automated?:boolean;budget?:ReturnType<typeof patchBudget>}
type Group={root:number;name:string;strip:Insert;links:PatchConnection[];index:number}
type Plan={
  kind:'generator'|'effect';index:number;channels:Channel[];effects:Effect[];warnings:string[];surface?:{insert:number;slot:number}
  exposed:ReturnType<typeof patchControls>['exposed']
  apply:(draft:Project)=>void
}
const fader=(gain:number)=>Math.min(1.25,Math.log1p(gain*10)/Math.log(11))

// Never instantiate wrappers, hardware MIDI, scripts or nested Patcher.
// Each decoder sees a bounded subview of a known event-213 representation.
function instrument(m:PatchModule,bpm:number,warnings:Set<string>,budget:ReturnType<typeof patchBudget>) {
  const bytes=m.data,view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  const ch=makeChannel('keys',m.label||m.name,0)
  ch.attack=0
  ch.release=.01
  ch.source=m.name
  switch(m.name.toLowerCase()) {
    case 'wasp':case 'wasp xt':
      ch.voice='osc3'
      ch.osc3=waspFallback(m.name,warnings)
      break
    case '3x osc':
      ch.osc3=readOsc3(view,0)
      if(!ch.osc3)return
      ch.voice='osc3'
      if(bytes.length===460)channelSettings({
        channel:ch,type:2,plugin:m.name,file:'',embeddedModulation:view,
      },bpm,warnings)
      break
    case 'morphine':{
      const tone=readMorphine(bytes,warnings)
      if(!tone)return
      ch.voice=tone.noise?'sample':'additive'
      ch.additive=tone.additive
      ch.source=tone.noise??m.name
      ch.release=tone.release
      break
    }
    case 'harmor':
    case 'harmless':{
      const tone=readNativeHarmonic(m.name.toLowerCase()==='harmor'?'Harmor':'Harmless',view,bpm)
      if(!tone)return
      ch.voice='additive'
      ch.additive=tone.additive
      ch.release=tone.release
      ch.tune=tone.shift
      break
    }
    case 'sytrus':
    case 'fruity dx10':{
      const sy=m.name.toLowerCase()==='sytrus'
      const fm=sy?readSytrus(bytes,bpm):undefined
      const tone=sy?fm:readDx10(view)
      if(!tone)return
      ch.voice='fm'
      ch.fm=tone.fm
      ch.release=tone.release
      ch.tune=tone.shift
      if(fm){ch.modX=fm.modX;ch.modY=fm.modY}
      break
    }
    case 'fl keys':
      ch.piano=readKeys(bytes)
      if(!ch.piano)return
      ch.voice='flkeys'
      break
    case 'minisynth':
      ch.mini=readMini(view)
      if(!ch.mini)return
      ch.voice='mini'
      break
    case 'drumaxx':
    case 'bassdrum':
    case 'fruit kick':
    case 'fruity drumsynth live':
    case 'drumpad':
      ch.percussion=readPercussion(m.name,bytes,warnings)
      if(!ch.percussion)return
      ch.voice=ch.percussion.kind
      break
    case 'kepler exo':case 'plucked!':case 'simsynth':
    case 'boobass':case 'sakura':case 'toxic biohazard':case 'kepler':case 'sawer':case 'poizone':
      ch.classic=readClassic(m.name,bytes,warnings)
      if(!ch.classic)return
      ch.voice=ch.classic.kind
      break
    case 'transistor bass':
      ch.transistor=readTransistor(bytes,warnings)
      if(!ch.transistor)return
      ch.voice='transistor'
      break
    case 'gms':
      ch.gms=readGms(bytes,warnings)
      if(!ch.gms)return
      ch.voice='gms'
      break
    case 'autogun':
    case 'ogun':
      ch.ogun=readOgun(bytes,bpm,m.name.toLowerCase()==='autogun')
      if(!ch.ogun)return
      ch.voice='ogun'
      break
    case 'flex':
      ch.flex=readFlex(bytes)
      // One Patcher variant sets a single extra flag in the reference.
      // Normalize only this known byte, on a copy, then run the complete
      // FLEX reference validator including its byte-for-byte re-encode.
      if(!ch.flex&&bytes.length===2707&&bytes[2075]===1) {
        const reference=Uint8Array.from(bytes)
        reference[2075]=0
        ch.flex=readFlex(reference)
        if(ch.flex)warnings.add('A Patcher-specific FLEX flag was skipped.')
      }
      if(!ch.flex)return
      ch.voice='flex'
      warnings.add('FLEX parts use Orion sounds. FL Studio uses the original preset names and requires the matching packs.')
      break
    case 'directwave':{
      const result=readDirectWave(bytes)
      if(!result)return
      budget.zones-=result.patch.zones.length
      if(budget.zones<0)throw new Error('Too many Patcher DirectWave zones.')
      ch.voice='sample'
      ch.directWave=result.patch
      for(const [index,body] of result.embedded){
        budget.audio-=body.length
        if(budget.audio<0)throw new Error('Embedded Patcher audio exceeds 96 MiB.')
        const audio=embeddedWave(result.patch.zones[index]!,body)
        if(audio)linkWave(ch,index,audio)
      }
      if(waveReferences(ch).length)warnings.add('Relink DirectWave samples to hear all Patcher zones.')
      warnings.add('DirectWave uses program 1 with approximate envelopes and loops. Its internal effects and modulation are omitted.')
      break
    }
    case 'fpc':
      ch.drum=readFpc(bytes)
      if(!ch.drum)return
      ch.voice='sample'
      warnings.add('Relink FPC samples to hear the drum pads.')
      break
    default:return
  }
  return ch
}

function effect(m:PatchModule,bpm:number) {
  const view=new DataView(m.data.buffer,m.data.byteOffset,m.data.byteLength)
  const fx=readEffect(m.name,view,bpm)
  if(!fx||!isValidEffect(fx))return
  fx.mix*=m.mix
  return fx
}

// Collapse serial modules into one rack, preserving split and merge boundaries.
// A non-unity cable is a fader after the source, so it also ends a rack.
function racks(ordered:Set<number>,edges:Map<number,PatchConnection[]>,modules:Map<number,PatchModule>,
    fx:Map<number,Effect>,first:number,name:string) {
  const incoming=new Map<number,number>()
  for(const list of edges.values())for(const link of list)
    incoming.set(link.to,(incoming.get(link.to)??0)+1)
  const groups=new Map<number,Group>()
  const rows:Group[]=[]
  for(const id of ordered) {
    if(groups.has(id))continue
    const index=first+rows.length
    const member=modules.get(id)
    const strip=makeInsert(index)
    const row:Group={root:id,name:member?.label||member?.name||name,index,links:[],strip}
    rows.push(row)
    let j=id,slot=0
    for(;;) {
      groups.set(j,row)
      const item=fx.get(j)
      if(item)strip.effects[slot++]=item
      row.links=edges.get(j)!
      const next=row.links[0]!
      if(slot===MAX_EFFECT_SLOTS||row.links.length!==1||next.port||next.auxiliary||next.gain!==1||next.to<0||incoming.get(next.to)!>1)break
      j=next.to
    }
    strip.name=safeName(row.name,80)
  }
  return {groups,rows}
}

function outputs(row:Group,groups:Map<number,Group>,index:number,mix:number) {
  const gains=new Map<number,number>()
  for(const edge of row.links){
    const dest=edge.to===patchOutput?index:groups.get(edge.to)!.index
    gains.set(dest,(gains.get(dest)??0)+edge.gain*mix)
  }
  if(mix<1)gains.set(index,(gains.get(index)??0)+1-mix)
  if(!gains.size){row.strip.noOutput=true;return}
  const ordered=[...gains].sort((a,b)=>b[1]-a[1])
  const [main,top]=ordered[0]!
  row.strip.route=main
  row.strip.volume=fader(top)
  if(ordered.length>1)row.strip.sends=ordered.slice(1).map(([insert,v])=>({insert,amount:fader(v/top)}))
}

// Patcher's first auxiliary input may itself mix multiple gain-adjusted
// paths. Route those to a single bus and tap it without adding its dry
// signal to either Vocodex's ordinary input or the master.
function voiceInputs(rows:Group[],groups:Map<number,Group>,fx:Map<number,Effect>,project:Project){
  const taps=new Map<number,Group>()
  const first=project.inserts.length
  for(const row of rows)for(const edge of row.links){
    if(!edge.auxiliary)continue
    let tap=taps.get(edge.to)
    if(!tap){
      const dest=groups.get(edge.to)!,voice=fx.get(edge.to)
      const values=voice?.params
      if(voice?.type!=='vocodex'||!values||values.interlace||
        ((values.modBus??0)>0)===((values.carrierBus??0)>0))
        throw new Error('Ambiguous Vocodex auxiliary assignment in Patcher.')
      const index=first+rows.length
      const strip=makeInsert(index)
      strip.name=safeName(dest.name+' · '+((values.modBus??0)>0?'Modulator':'Carrier'),80)
      strip.noOutput=true
      strip.sends=[{insert:dest.index,amount:0}]
      tap={root:-3-taps.size,index,name:strip.name,strip,links:[]}
      taps.set(edge.to,tap)
      groups.set(tap.root,tap)
      rows.push(tap)
    }
    edge.to=tap.root
  }
  return ()=>{
    if(!taps.size)return
    // Mixer selectors include ordinary inputs and zero-level sends, sorted
    // by source insert. Compute them after all split buses have been made.
    const sources=sidechainSources([...project.inserts,...rows.map(r=>r.strip)])
    for(const [id,tap] of taps){
      const target=groups.get(id)!
      const selector=sources[target.index]!.indexOf(tap.index)+1
      if(!selector||selector>126)throw new Error('Too many Vocodex inputs in Patcher.')
      const params=fx.get(id)!.params!
      params[(params.modBus??0)>0?'modBus':'carrierBus']=selector
    }
  }
}

// Splitters and stereo difference taps run before the insert fader. Separate output buses
// keep that connection distinct from the main output and preserve any
// parallel paths to the same destination. The selectors are one-based
// positions in the sorted list of zero-gain sends, not insert numbers.
function splitOutputs(rows:Group[],groups:Map<number,Group>,fx:Map<number,Effect>,first:number,index:number,mix:number) {
  // Disconnected difference outputs must stay silent. A raw port number
  // would be interpreted as an ordinary mixer send (possibly to Master).
  for(const effect of fx.values())if(effect.type==='stereoshaper'&&effect.params)effect.params.diff=0
  const fields=['lowOut','midOut','highOut']
  for(const row of rows.slice()) {
    if(!row.links.length)continue
    const blend=row.root===patchInput?mix:1
    const aux=row.links.filter(edge=>edge.port)
    row.links=row.links.filter(edge=>!edge.port)
    outputs(row,groups,index,blend)
    if(!aux.length)continue
    const splitter=fx.get(aux[0]!.from)
    const difference=splitter?.type==='stereoshaper'
    if(!splitter?.params||(!difference&&splitter.type!=='splitter'))throw new Error('Unsupported Patcher split output.')
    const buses=new Map<number,number>()
    for(const port of (difference?[aux[0]!.port!]:[1,2,3])){
      const links=aux.filter(e=>e.port===port)
      if(!links.length||!difference&&!fields.some(key=>splitter.params![key]===port))continue
      const bus=first+rows.length,strip=makeInsert(bus)
      strip.name=safeName(row.name+' · Out '+port,80)
      const output={root:aux[0]!.from,index:bus,name:strip.name,strip,links:links.map(e=>({...e,gain:e.gain*blend}))}
      outputs(output,groups,index,1)
      rows.push(output)
      ;(row.strip.sends??=[]).push({insert:bus,amount:0})
      if(difference)splitter.params.diff=differenceOutputs(row.strip).indexOf(bus)+1
      buses.set(port,buses.size+1)
    }
    if(!difference)for(const key of fields)splitter.params[key]=buses.get(splitter.params[key]!)??0
    if(!buses.size&&!row.links.length)throw new Error('No supported Patcher band reaches the output.')
  }
}

// Build a complementary crossfade with editable stock controls. The wet
// signal and the dry input meet at the original insert, so mixer PDC can
// align them even if the patch contains a lookahead effect.
function parallelMix(rows:Group[],first:number,index:number,name:string,mix:number,automated:boolean){
  const bus=(suffix:string,route:number)=>{
    const id=first+rows.length,strip=makeInsert(id)
    strip.route=route
    strip.name=safeName(name+' · '+suffix,80)
    rows.push({root:patchInput,index:id,name:strip.name,strip,links:[]})
    return id
  }
  const wet=bus('Wet',index),dry=bus('Dry',index),input=bus('Input',rows[0]!.index)
  rows[input-first]!.strip.sends=[{insert:dry,amount:1}]
  for(const dest of [dry,wet]){
    const strip=rows[dest-first]!.strip
    strip.effects[0]={type:'balance',name:strip.name,enabled:true,amount:.5,mix:dest===dry?mix:1-mix,
      params:{pan:0,volume:0}}
  }
  return {wet,input,install(d:Project,slot:number){
    if(!automated)return
    const strip=d.inserts[index]!
    while(strip.effects.length<=slot)strip.effects.push(null)
    strip.effects[slot]={type:'formula',name:safeName(name+' · Mix',80),enabled:true,amount:.5,mix:1,
      formula:'a',formulaInfo:'A controls the dry and processed paths of the Patcher graph.',params:{a:mix}}
    for(const row of [...d.automation,...d.alternates?.flatMap(a=>a.automation)??[],...d.patterns.flatMap(p=>p.events??[])]){
      if(row.insert===index&&row.target===`slot:${slot}:mix`)row.target=fxTarget(slot,'formula','a')
    }
    for(const dest of [dry,wet])setController(d,{insert:dest,target:fxTarget(0,'balance','mix')},
      {source:index,slot,output:'formula',mapping:dest===dry?undefined:'1-Input'})
  }}
}

function moveInputs(d:Project,index:number,entrance:number,slot:number,original:number) {
  const output=d.inserts[index]!
  const input=d.inserts[entrance]!
  for(let i=0;i<slot;i++)if(output.effects[i]) {
    input.effects[i]=output.effects[i]??null
    output.effects[i]=null
  }
  if(slot<MAX_EFFECT_SLOTS)output.effects[slot]=null
  for(let i=1;i<original;i++){
    const strip=d.inserts[i]!
    if(!strip.noOutput&&(strip.route??0)===index)strip.route=entrance
    for(const send of strip.sends??[])if(send.insert===index)send.insert=entrance
  }
  for(const row of [d,...d.alternates??[]]) {
    for(const track of Object.values(row.tracks??{}))if(track.insert===index)track.insert=entrance
  }
  for(const c of d.channels)if(c.insert===index)c.insert=entrance
  for(const t of [...d.automation,...d.alternates?.flatMap(a=>a.automation)??[],...d.patterns.flatMap(p=>p.events??[]),...d.links??[],...d.controllers??[]]){
    // Entrance rewiring moves the cable itself. Keep its controller
    // assigned to the new endpoint before pruning disconnected targets.
    if(t.insert<original&&t.target===sendTarget(index))t.target=sendTarget(entrance)
    if(t.insert!==index)continue
    const target=decodeTarget(t.target)
    if(target?.kind==='effect'&&target.slot<slot)t.insert=entrance
  }
  for(const link of d.controllers??[])if(!link.channel&&link.source===index&&link.slot<slot)link.source=entrance
}

function attachRack(d:Project,channels:Channel[],id:string|undefined,routes:Map<Channel,VfxOutput>,thru:boolean) {
  const first=channels[0]!
  if(id) {
    d.channels[d.channels.findIndex(c=>c.id===id)]=first
    d.channels.push(...channels.slice(1))
    for(const row of [d,...d.alternates??[]])for(const track of Object.values(row.tracks??{}))
      if(track.channel===id&&track.mode==='instrument')track.insert=first.insert
  } else d.channels.push(...channels)
  if(channels.length>1) {
    const rack=emptyRack(first.id)
    rack.thru=thru
    rack.branches=channels.slice(1).map(c=>({...branch(c.id),...routes.get(c)}))
    ;(d.layers??=[]).push(rack)
  }
}

// A standalone routing preset can have no live upstream signal. Retain
// user-patchable entry points without feeding it unrelated mixer audio.
function standaloneInputs(g:ReturnType<typeof readPatcher>,warnings:Set<string>,allowManual:boolean){
  const modules=[...g.modules.values()]
  const single=modules[0]
  if(single&&modules.length===1&&!g.audio.length&&!g.control&&!g.midi.size&&!g.skipped&&
      single.name.toLowerCase()==='control surface'){
    // A surface is a passthrough effect in the Orion mixer. Place it in
    // a free slot and focus its editor, just like a populated surface.
    g.external=true
    g.audio.push({from:patchInput,to:single.id,gain:1},{from:single.id,to:patchOutput,gain:1})
    warnings.add('This Patcher template contains only a control surface. Add controls and connect mixer or channel parameters.')
    return
  }
  if(!allowManual)return
  if(g.midi.size&&g.external){
    const live=g.audio.filter(edge=>edge.from===patchInput)
    if(live.length===1&&live[0]!.to===patchOutput&&live[0]!.gain===1&&
        modules.some(m=>m.name.toLowerCase()==='midi out'&&g.midi.has(m.id))){
      // Leave the unity dry connection alone. Internal MIDI generators
      // become manually playable inputs feeding the same destination.
      g.external=false
      return
    }
  }
  if(g.external||g.midi.size||g.skipped||g.outputs?.size||modules.some(m=>m.generator))return
  const sinks=new Set(g.audio.map(edge=>edge.to))
  const roots=[...new Set(g.audio.map(edge=>edge.from))].filter(key=>key>=0&&!sinks.has(key))
  if(roots.length<2||roots.length>32)return
  g.external=true
  return roots
}

export function patcherPlan(bytes:Uint8Array,p:Project,options:Options):Plan {
  const {name,id,slot,importing}=options
  if(slot!==undefined&&!isEffectSlot(slot))throw new Error('Invalid Patcher effect slot.')
  const budget=options.budget??patchBudget()
  const mix=options.mix??1
  const g=readPatcher(bytes)
  const warnings=new Set<string>()
  const manualInputs=!importing&&!id?standaloneInputs(g,warnings,slot===undefined):undefined
  const kind=g.external?'effect':'generator'
  const generator=kind==='generator'
  const existing=id?p.channels.find(c=>c.id===id):undefined
  if(id&&!existing)throw new Error('The target channel is unavailable.')
  if(!generator&&id)throw new Error('Use this Patcher preset on a mixer insert.')
  if(generator&&slot!==undefined)throw new Error('Use this Patcher preset on the Channel Rack.')
  if(id&&p.layers?.some(r=>r.source===id||r.branches.some(b=>b.target===id)))
    throw new Error('Add Patcher as a new channel to keep existing layers.')
  const index=existing?.insert??options.index
  const target=p.inserts[index]
  if(!target)throw new Error('The target insert is unavailable.')
  const instruments=new Map<number,Channel>()
  const routes=new Map<Channel,VfxOutput>()
  const omitted=new Set<string>()
  const notes=generator?routedInstruments(g,warnings):new Map<number,VfxOutput>()
  const manual=generator&&!importing&&!g.audio.some(e=>notes.has(e.from))
    ?manualRoutes(g,warnings):new Map<number,VfxOutput>()
  if(generator) {
    for(const [key,route] of manual)notes.set(key,route)
    if(notes.size>32)throw new Error('Too many Patcher instrument inputs.')
    for(const [key,route] of notes) {
      const module=g.modules.get(key)!
      if(!g.audio.some(edge=>edge.from===key))continue
      if(--budget.modules<0)throw new Error('Too many Patcher modules in this project.')
      const c=instrument(module,p.bpm,warnings,budget)
      if(c){instruments.set(key,c);routes.set(c,route)}
      else omitted.add(module.name)
    }
    if(!instruments.size)throw new Error('No supported instrument is linked to Patcher notes.')
  }
  const paths=patchPaths(g,generator?[...instruments.keys()]:manualInputs??[patchInput])
  const fx=new Map<number,Effect>()
  const silent=new Set<number>()
  let controls=0,reverbs=0
  for(const key of paths.ordered) {
    if(key===patchInput||instruments.has(key)||g.outputs?.has(key))continue
    const m=g.modules.get(key)!
    if(!m.mix)continue
    if(--budget.modules<0)throw new Error('Too many Patcher modules in this project.')
    const item=effect(m,p.bpm)
    if(!item) {omitted.add(m.name);continue}
    if(item.enabled)reverbs+=roomCost(item)
    for(const map of Object.values(item.maps??{})){
      controls+=map.length
      budget.controls-=map.length
    }
    if(controls>200_000||budget.controls<0)throw new Error('Patcher has too many control points.')
    // Some switching graphs keep dozens of alternative paths at explicit
    // zero volume. Keep them editable without counting them as audible.
    if(item.enabled&&item.mix===1&&item.params?.volume===0&&
      (item.type==='balance'||item.type==='panomatic'&&(!item.params.depth||item.params.target===0)))silent.add(key)
    fx.set(key,item)
  }
  // The virtual edges are only traversal sentinels. Every real output is
  // checked separately and never contributes gain to the primary output.
  for(const key of g.outputs?.keys()??[])if(paths.edges.has(key))paths.edges.set(key,[])
  checkCableGain(paths,silent)
  if(!generator&&!fx.size)throw new Error('No supported Patcher effect reaches the output.')
  const parallel=!generator&&(mix<1||!!options.automated)
  if(options.automated&&(generator||slot===undefined||(p.controllers?.length??0)>controllerLimit-2))
    throw new Error('Not enough free Patcher controls.')
  const newReverbs=reverbs
  let processors=fx.size+(parallel?2:0)+(options.automated?1:0)
  for(const strip of p.inserts)for(const item of strip.effects)if(item?.enabled){
    processors++
    reverbs+=roomCost(item)
  }
  if(processors>maxActiveEffects||(newReverbs&&reverbs>roomBudget))throw new Error('Not enough processor capacity for this Patcher graph.')
  const {rows,groups}=racks(paths.ordered,paths.edges,g.modules,fx,p.inserts.length,name)
  const detached:number[]=[]
  for(const [key,label] of g.outputs??[]){
    const row=groups.get(key)
    if(!row)continue
    row.strip.noOutput=true
    row.strip.name=safeName(name+' · '+label,80)
    detached.push(row.index)
  }
  if(detached.length)warnings.add('Patcher outputs are on inserts '+detached.join(', ')+'. Assign their sidechain destinations in the mixer.')
  if(manualInputs){
    const roots=manualInputs.map(key=>groups.get(key)?.index).filter((i):i is number=>i!==undefined)
    if(roots.length<2)throw new Error('No supported parallel Patcher inputs.')
    warnings.add('This Patcher preset has unconnected audio inputs. Route audio to inserts '+roots.join(', ')+' to use them.')
  }
  const assignVoices=voiceInputs(rows,groups,fx,p)
  // Apply a wrapper's wet amount after its entire graph. Scaling the
  // input instead changes dynamics, saturators and existing delay tails.
  // A straight series may already be collapsed into a single insert.
  const blend=parallel?parallelMix(rows,p.inserts.length,index,name,mix,options.automated===true):undefined
  splitOutputs(rows,groups,fx,p.inserts.length,blend?.wet??index,1)
  assignVoices()
  // Output-only sockets carry no processors and cannot route farther.
  if(rows.length-detached.length>96||detached.length>16||rows.length+p.inserts.length>501)
    throw new Error('Not enough inserts for this Patcher graph.')
  const channels:Channel[]=[]
  // A remapped first voice needs a separate note input. Keep the original
  // channel ID on that input so pattern notes and key switches still target it.
  const active=[...instruments].filter(([key])=>groups.has(key))
  // Put a straight-through voice first. Never discard a mapped first
  // voice's key range when a later generator happens to use host MIDI.
  const direct=active.findIndex(([,c])=>!Object.keys(routes.get(c)!).length)
  if(direct>0)active.unshift(active.splice(direct,1)[0]!)
  const thru=!generator||direct>=0
  const trigger=(key:number)=>['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][key%12]!+Math.floor(key/12)
  if(manual.size){
    const keys=[...new Set(active.map(([key])=>manual.get(key)?.low).filter((n):n is number=>n!==undefined))]
    warnings.add('Play the internal instrument groups manually on '+keys.map(trigger).join(', ')+'. The original MIDI sequencer rhythm and external MIDI output are omitted.')
  }
  if(!thru){
    const input=makeChannel('sample',manual.size?safeName('Manual triggers · '+name):name,index)
    input.source='Patcher'
    if(existing) {
      input.id=existing.id
      input.color=existing.color
      input.icon=existing.icon
      input.muted=existing.muted
      input.solo=existing.solo
    }
    channels.push(input)
  }
  for(const [key,c] of active) {
    const row=groups.get(key)!
    c.insert=row.index
    const keyNumber=manual.get(key)?.low
    c.name=safeName(keyNumber!==undefined?trigger(keyNumber)+' · '+c.name+' · '+name:channels.length?name+' · '+c.name:name)
    if(existing) {
      c.color=existing.color
      c.volume=existing.volume
      c.pan=existing.pan
      c.tune=clamp(c.tune+existing.tune,-120,120)
      c.ignoreMasterPitch=existing.ignoreMasterPitch
      c.multiplier=existing.multiplier
      c.bend=existing.bend
      c.bendRange=existing.bendRange
      if(!channels.length){c.id=existing.id;c.icon=existing.icon;c.solo=existing.solo;c.muted=existing.muted}
    }
    channels.push(c)
  }
  if(channels.length>branchLimit+1||p.channels.length+channels.length-(existing?1:0)>512)
    throw new Error('Not enough channels for this Patcher instrument.')
  if(omitted.size)warnings.add('Skipped Patcher modules including '+[...omitted].slice(0,4).join(', ')+'.')
  const modulation=(first:number)=>patchControls(g,p,fx,instruments,notes,routes,channels,index,first,name,budget,512-processors,!!existing,warnings)
  if([...routes.values()].some(route=>Object.keys(route).length))
    warnings.add('VFX note routes are editable layer branches. Maps and gain compensation are approximate.')
  warnings.add('Patcher uses editable Orion instruments and mixer routes. Timbres, levels and effect behaviour may differ.')
  const pos=slot??MAX_EFFECT_SLOTS
  const linear=rows[0]!.strip
  if(!generator && rows.length===1 && linear.volume===1 && mix===1) {
    const chain=linear.effects.filter((item):item is Effect=>!!item)
    let offset=pos
    if(slot===undefined){
      offset=0
      for(let i=0;i<MAX_EFFECT_SLOTS;i++)if(target.effects[i])offset=i+1
    }
    const free=offset+chain.length<=MAX_EFFECT_SLOTS&&chain.every((_,i)=>!i||!target.effects[offset+i])
    if(free&&(!importing||chain.length===1)) {
      const controls=modulation(p.inserts.length)
      const surface=controls.surface??(chain[0]?.type==='surface'?{insert:index,slot:offset}:undefined)
      return {kind,index,channels,effects:chain.concat(controls.extra),surface,exposed:controls.exposed,warnings:[...warnings],
        apply(d) {
          const strip=d.inserts[index]!
          while(strip.effects.length<MAX_EFFECT_SLOTS)strip.effects.push(null)
          chain.forEach((item,i)=>strip.effects[offset+i]=item)
          controls.install(d)
          updateTargets(d)
        },
      }
    }
  }
  let entrance=blend?.input??rows[0]!.index
  if(!generator&&!manualInputs) {
    // Preserve all pre-slot effects on an input bus. The destination keeps
    // post-slot effects, faders, EQ and output sends at their original index.
    if(p.channels.some(c=>c.native?.outputs?.some(o=>o.insert===index))||target.effects.some(f=>f?.native))
      throw new Error('Use a separate mixer insert for Patcher and native plug-ins.')
    const head=rows[0]!
    if(!blend&&pos&&target.effects.slice(0,pos).some(Boolean)) {
      if(rows.length+p.inserts.length>=501)throw new Error('No free insert for the existing effects.')
      entrance=p.inserts.length+rows.length
      const input=makeInsert(entrance)
      input.name=safeName(name+' input')
      input.route=head.index
      // Keep insertion order ascending for all indices stored on cables.
      rows.push({root:patchInput,index:entrance,name:input.name,links:[],strip:input})
    }
    warnings.add('Patcher inputs feed new mixer buses before the selected insert. Check sidechains and send levels.')
  }
  const effects=rows.flatMap(row=>row.strip.effects.filter((fx):fx is Effect=>!!fx))
  const links=modulation(p.inserts.length+rows.length)
  return {kind,index,channels,effects:effects.concat(links.extra),surface:links.surface,exposed:links.exposed,warnings:[...warnings],apply(d){
    const original=d.inserts.length
    d.inserts.push(...rows.map(row=>row.strip))
    if(generator)attachRack(d,channels,id,routes,thru)
    else if(!manualInputs) {
      moveInputs(d,index,entrance,pos,original)
      blend?.install(d,pos)
    }
    links.install(d)
    updateTargets(d)
  }}
}
