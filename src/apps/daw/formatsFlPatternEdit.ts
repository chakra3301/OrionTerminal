import { colorBytes, same, type FlChanges, type FlRow } from './formatsFlLayout'
import { removePatterns } from './formatsFlRemovePattern'
import { newEventDestination } from './formatsFlNewAutomation'
import { appendEvents, eventData, eventTarget, type PatternDestination, type PatternRow } from './formatsPatternAutomation'
import { rackMode, rackPoints, rackValue } from './formatsRack'
import type { Automation, AutomationPlacement, Clip, Pattern, Project } from './model'

type Tick=(step:number)=>number

// Keep gaps and reserve even the invisible numbers in the source. Change
// pattern numbers only if their actual order changes. Every declaration and
// every reference (including muted clips in other arrangements) must move.
export function indexPatterns(plan:FlChanges,old:Project,next:Project) {
  const {layout,patternNumbers}=plan
  const prior=new Map(old.patterns.map(p=>[p.id,p]))
  const current=new Set(next.patterns.map(p=>p.id))
  const generated=(p:Pattern)=>prior.has(p.id)&&!layout.patternIds.has(p.id)
  if(current.size!==next.patterns.length) {
    plan.block('Pattern IDs must stay unique.')
    return
  }
  const {removed,refs}=removePatterns(plan,old,current)
  const generatedPositions=(p:Project)=>p.patterns.filter(q=>current.has(q.id)&&prior.has(q.id)).map(q=>generated(q)?q.id:undefined)
  if(!same(generatedPositions(old),generatedPositions(next))){
    plan.block('Generated audio and instrument patterns cannot be moved to a different pattern slot.')
    return
  }
  const ordered=next.patterns.filter(p=>!generated(p))
  const numbers=old.patterns.filter(p=>current.has(p.id)).flatMap(p=>layout.patternIds.get(p.id)?.number??[]).sort((a,b)=>a-b)
  const added=ordered.length-numbers.length
  const selected=layout.globals.get(67),active=selected?plan.data(selected)[0]!+256*plan.data(selected)[1]!:0
  let last=0
  for(const number of layout.patterns.keys())last=Math.max(last,number)
  for(let i=0;i<added;i++){
    if(++last===active)last++
    numbers.push(last)
  }
  const moves=new Map<number,number>()
  for(const [i,pattern] of ordered.entries()) {
    const previous=layout.patternIds.get(pattern.id),number=numbers[i]!
    patternNumbers.set(pattern.id,number)
    if(previous&&previous.number!==number)moves.set(previous.number,number)
  }
  if(!added&&!moves.size&&!removed.size)return
  if(removed.size&&!ordered.length){plan.block('Keep at least one native pattern in the source project.');return}
  if(selected&&removed.has(active))plan.numeric(selected,numbers[0]!)
  if(layout.version<10_008_000||numbers.some(n=>n<1||n>1024)||layout.duplicateGlobals.has(67)){
    plan.block('Adding or moving patterns requires modern FL Studio numbering with available pattern slots.')
    return
  }
  if(moves.size) {
    for(const [number,replacement] of moves){
      const pattern=layout.patterns.get(number)!
      if(!pattern.declarations.length||pattern.declarations.length>2||pattern.noteBlocks>1||pattern.controllerBlocks>1) {
        plan.block('Pattern reordering needs unambiguous original pattern numbers.')
        return
      }
      for(const declaration of pattern.declarations)plan.numeric(declaration,replacement)
    }
    if(selected&&moves.has(active))plan.numeric(selected,moves.get(active)!)
    plan.support('Pattern order')
  }
  if(added&&next.patterns.slice(0,ordered.length).some(generated))plan.support('Native patterns precede generated audio patterns')
  // Verify unknown or omitted references cannot accidentally acquire content.
  for(const row of layout.arrangements.values()){
    const field=row.fields.get(233)
    if(row.ambiguous||field&&(!row.width||field.size%row.width)){
      plan.block('Ambiguous Playlist records prevent changing pattern numbers.')
      return
    }
    if(!field)continue
    const data=plan.data(field),view=new DataView(data.buffer,data.byteOffset,data.byteLength)
    for(let at=0;at<data.length;at+=row.width) {
      const ref=view.getUint16(at+6,true)
      if(ref<0x5000)continue
      const n=ref-0x5000
      if(view.getUint16(at+4,true)!==0x5000||!layout.patterns.has(n)){
        plan.block('A Playlist reference cannot be matched to an original pattern.')
        return
      }
      if(removed.has(n)&&!refs.get(field)?.has(at)){
        plan.block('A hidden Playlist item still refers to a deleted pattern.')
        return
      }
      const nextNumber=moves.get(n)
      if(nextNumber!==undefined)plan.edit(field).setUint16(at+6,0x5000+nextNumber,true)
    }
  }
}

const destination=(lane:Automation)=>lane.insert+'|'+lane.target
export function destinations(plan:FlChanges,old:Project,next:Project) {
  const entries=new Map<string,PatternDestination|undefined>()
  for(const pattern of old.patterns)for(const lane of pattern.events??[]) {
    const entry=plan.layout.controllers.get(lane.id)
    const key=destination(lane)
    if(entries.has(key)&&entries.get(key)?.raw!==entry?.raw)entries.set(key,undefined)
    else entries.set(key,entry)
  }
  return (lane:Automation)=>{
    const key=destination(lane)
    return entries.has(key)?entries.get(key):newEventDestination(plan,next,lane)
  }
}

// FL serializes the score before channels, then metadata before arrangements.
// Do not duplicate a source pattern's hidden events when creating a new one.
export function insertPattern(plan:FlChanges,p:Pattern,bar:number,ticks:Tick,notes:Uint8Array,
  targets:ReturnType<typeof destinations>,remaining:number){
  const {firstChannel:score,firstPlaylist:meta}=plan.layout
  const number=plan.patternNumbers.get(p.id)
  if(!score||!meta||meta.start<=score.start||!number||plan.layout.version<10_008_000){
    plan.block('This project has no safe insertion points for new patterns.')
    return 0
  }
  if(p.notes.some(n=>n.start+n.length>p.length+1e-8)){
    plan.block('Extend the new pattern to contain all its notes.')
    return 0
  }
  const events:PatternRow[]=[]
  const seen=new Set<number>()
  for(const lane of p.events??[]) {
    const binding=targets(lane)
    if(!binding||!lane.points.length||seen.has(eventTarget(binding.raw))){
      plan.block('New pattern events need distinct, unambiguous FL controller destinations.');return 0
    }
    seen.add(eventTarget(binding.raw))
    appendEvents(events,lane,binding,ticks)
    if(events.length>remaining){plan.block('Too many FL pattern events.');return 0}
  }
  plan.numeric(undefined,number,score,65,true)
  if(events.length)plan.add(score,223,eventData(events),true)
  if(notes.length)plan.add(score,224,notes,true)
  plan.numeric(undefined,number,meta,65,true)
  plan.label(undefined,p.name,meta,193,true)
  plan.numeric(undefined,colorBytes(p.color),meta,150,true)
  if(p.rackLoop){
    if(plan.layout.version<20_005_000){plan.block('New pattern loops need FL Studio 20.5 or later.');return 0}
    for(const [id,point] of rackPoints(p)) {
      const channel=plan.layout.numbers.get(id)
      if(channel===undefined||!plan.layout.declared.has(channel)||plan.layout.duplicateChannels.has(channel)
        ||typeof point==='number'&&!Number.isInteger(point)){
        plan.block('Use original channels and whole step lengths for new pattern loops.')
        return 0
      }
      plan.numeric(undefined,channel,score,160,true)
      plan.numeric(undefined,rackValue(point),score,161,true)
    }
    plan.numeric(undefined,Number(p.rackLoop.enabled),meta,26,true)
    plan.numeric(undefined,rackMode(p.rackLoop),meta,162,true)
  }
  if(plan.layout.version>=12_009_001)plan.numeric(undefined,Math.max(1,ticks(p.length)),meta,164,true)
  else {
    // FL 10–12 templates infer pattern length from the last used bar.
    const end=p.notes.reduce((max,n)=>Math.max(max,n.start+n.length),bar)
    const last=events.reduce((tick,r)=>Math.max(tick,r.tick),-1)
    if(last>=ticks(p.length)||Math.max(Math.ceil(end/bar)*bar,(Math.floor(last/ticks(bar))+1)*bar)!==p.length)
      plan.block('This legacy FL project needs whole-bar scores ending in the final used bar.')
  }
  plan.support('New patterns')
  return events.length
}

// Removing a placement is safe only when every byte apart from its item ID
// is accounted for. Reject groups, takes, flags or gain/fade state which
// cannot be represented on a pattern or automation clip.
export function removeClips(plan:FlChanges,row:FlRow|undefined,removed:string[]) {
  if(!removed.length)return
  const field=row?.fields.get(233)
  if(!row||!field||row.ambiguous||plan.layout.version<10_008_000||![32,60,80,88].includes(row.width)){
    plan.block('This Playlist layout does not support deleting clips.')
    return
  }
  const {width}=row
  const bytes=plan.current(field)
  const offsets=new Set<number>()
  for(const id of removed){
    const clip=plan.layout.clips.get(id)
    if(!clip||clip.event!==field||clip.audio||clip.width!==width){
      plan.block('Only original pattern and automation Playlist clips can be removed.')
      return
    }
    const record=bytes.subarray(clip.offset,clip.offset+width)
    const expected=new Uint8Array(width)
    expected.set([120,0,64,record[19]!&32,64,100,128,128],16)
    const view=new DataView(expected.buffer)
    if(width>=60)view.setFloat32(52,1,true)
    if(width>=80)view.setFloat64(64,1,true)
    if(width===88)view.setInt32(76,-1,true)
    if(offsets.has(clip.offset)||record[4]!==0||record[5]!==80||
      expected.some((v,i)=>(i>=14&&i<24||i>=36)&&record[i]!==v)){
      plan.block('Grouped or extended Playlist clips cannot be deleted without losing native metadata.')
      return
    }
    offsets.add(clip.offset)
  }
  const out=new Uint8Array(bytes.length-offsets.size*width)
  let at=0
  for(let i=0;i<bytes.length;i+=width)if(!offsets.has(i)){
    out.set(bytes.subarray(i,i+width),at)
    at+=width
  }
  plan.replace(field,out)
  plan.placements-=offsets.size
  plan.support('Removed Playlist clips')
}

// New placements have no existing record to copy. Construct only standard
// pattern items and allocate fresh item IDs. Keep original items untouched,
// including 80- and 88-byte items with opaque trailing metadata.
export type NewAutomationClip=AutomationPlacement&{source:number;beat:number}
export function addPatternClips(plan:FlChanges,row:FlRow|undefined,clips:(Clip|NewAutomationClip)[],ticks:Tick) {
  if(!clips.length)return
  const field=row?.fields.get(233),anchor=row?.fields.get(241)??row?.fields.get(99)??row?.firstTrack
  if(!row||row.ambiguous||!field&&!anchor||![32,60,80,88].includes(row.width)||plan.layout.version<10_008_000){
    plan.block('The source Playlist cannot safely accept new clips.')
    return
  }
  const {width,top}=row
  const original=field?plan.current(field):new Uint8Array()
  if(original.length%width||original.length/width+clips.length>100_000||plan.placements+clips.length>500_000){
    plan.block('The source Playlist has too many items or an unknown layout.')
    return
  }
  plan.placements+=clips.length
  const data=new Uint8Array(original.length+clips.length*width)
  data.set(original)
  const view=new DataView(data.buffer)
  let id=0
  if(field&&width>=60){
    const old=plan.data(field),source=new DataView(old.buffer,old.byteOffset,old.length)
    for(let i=0;i<old.length;i+=width)id=Math.max(id,source.getUint32(i+32,true))
  }
  if(id+clips.length>=0xffffffff){plan.block('The Playlist has no available item numbers.');return}
  for(const [i,clip] of clips.entries()){
    const index='source' in clip?clip.source:plan.patternNumbers.get(clip.pattern)
    const length=Math.max(1,ticks(clip.length)),offset=ticks(clip.offset??0)
    if(index===undefined||plan.layout.clips.has(clip.id)||clip.track>top||clip.start+clip.length>1_000_000||length+offset>0x7fffffff||
      clip.group||('source' in clip?index>=0x5000:(!index||index>1024||clip.take||clip.takeLane!==undefined||
      clip.autoIn||clip.autoOut||clip.fadeIn||clip.fadeOut||clip.fadeInCurve||clip.fadeOutCurve||(clip.gain??1)!==1))){
      plan.block('Only simple, ungrouped pattern or automation clips fit the source Playlist.')
      return
    }
    const at=original.length+i*width
    view.setInt32(at,ticks(clip.start),true)
    view.setUint16(at+4,0x5000,true)
    view.setUint16(at+6,'source' in clip?index:0x5000+index,true)
    view.setInt32(at+8,length,true)
    view.setInt16(at+12,top-clip.track,true)
    data.set([120,0,64,clip.muted?32:0,64,100,128,128],at+16)
    if('source' in clip){
      view.setFloat32(at+24,(clip.offset??0)/clip.beat,true)
      view.setFloat32(at+28,((clip.offset??0)+clip.length)/clip.beat,true)
    } else {
      view.setInt32(at+24,offset,true)
      view.setInt32(at+28,length+offset,true)
    }
    if(width>=60){view.setUint32(at+32,++id,true);view.setFloat32(at+52,1,true)}
    if(width>=80)view.setFloat64(at+64,1,true)
    if(width===88)view.setInt32(at+76,-1,true)
  }
  if(field)plan.replace(field,data)
  else plan.add(anchor!,233,data,anchor===row.firstTrack)
  plan.support('New Playlist clips')
}
