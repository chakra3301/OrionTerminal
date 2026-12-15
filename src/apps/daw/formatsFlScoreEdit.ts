import { rawCurve } from './curve'
import { appendEvents, eventData, eventTarget, type PatternDestination, type PatternRow } from './formatsPatternAutomation'
import { modByte } from './formatsFlWriter'
import { writeHeight } from './formatsFlTrack'
import { editRack, noteLength } from './formatsRack'
import { addPatternClips, destinations, indexPatterns, insertPattern, removeClips } from './formatsFlPatternEdit'
import { automationEdits } from './formatsFlAutomationEdit'
import { newAutomation } from './formatsFlNewAutomation'
import { markerEdits } from './formatsFlMarkerEdit'
import { colorBytes, except, same, type Field, type FlChanges } from './formatsFlLayout'
import { stepsPerBar, stepsPerBeat, type Automation, type Arrangement, type Clip, type Note, type Pattern, type Project } from './model'

type Tick=(step:number)=>number
function timebase(plan:FlChanges,p:Project):Tick {
  const scale=(p.ppq??0)/stepsPerBeat(p)
  return (step:number)=>{
    const value=Math.round(step*scale)
    if(value<0||value>0x7fffffff||!Number.isInteger(value))plan.block('Note or clip timing is outside the source timebase.')
    return value
  }
}

// Only touch known controls. In particular, leave group IDs, undocumented
// status bits, sentinel lengths and expression bytes on surviving notes.
function writeNote(view:DataView,at:number,n:Note,before:Note|undefined,channel:number,ticks:Tick) {
  if(!before)view.setUint16(at+4,0x4000,true)
  if(before?.start!==n.start)view.setInt32(at,ticks(n.start),true)
  if(before?.channel!==n.channel)view.setUint16(at+6,channel,true)
  if(before?.length!==n.length||!!before?.rackStep!==!!n.rackStep)view.setInt32(at+8,noteLength(n,ticks),true)
  if(before?.pitch!==n.pitch)view.setInt16(at+12,n.pitch,true)
  if(!before||before.fine!==n.fine)view.setUint8(at+16,Math.round(120+(n.fine??0)/10))
  if(!before||before.release!==n.release)view.setUint8(at+18,Math.round((n.release??.5)*128))
  if(!before||before.pan!==n.pan)view.setUint8(at+20,Math.round(64+(n.pan??0)*64))
  if(before?.velocity!==n.velocity)view.setUint8(at+21,Math.round(n.velocity*128))
  if(!before||before.modX!==n.modX)view.setUint8(at+22,modByte(n.modX))
  if(!before||before.modY!==n.modY)view.setUint8(at+23,modByte(n.modY))
  if(before?.slide!==n.slide)view.setUint8(at+4,(view.getUint8(at+4)&~8)|(n.slide?8:0))
  if(before?.muted!==n.muted||before?.portamento!==n.portamento||before?.color!==n.color){
    const flags=(view.getUint8(at+19)&0xc0)|(n.color??0)|(n.portamento?16:0)|(n.muted?32:0)
    view.setUint8(at+19,flags)
  }
}

function encodeNotes(plan:FlChanges,old:Pattern,next:Pattern,ticks:Tick,field?:Field) {
  const layout=plan.layout
  const data=field?plan.data(field):new Uint8Array(),src=new DataView(data.buffer,data.byteOffset,data.length)
  const previous=new Map<string,number>()
  for(const [i,n] of old.notes.entries()){
    if(layout.numbers.get(n.channel)!==src.getUint16(i*24+6,true)){
      plan.block('Expanded FL Layer notes cannot be written back to one original trigger.')
      return
    }
    previous.set(n.id,i)
  }
  const order=next.notes.slice()
  // FL stores runs in onset order. For edits that leave timing alone, keep
  // original record order even when the editor has re-sorted the selection.
  const timing=order.some(n=>{
    const i=previous.get(n.id)
    return i===undefined||old.notes[i]!.start!==n.start
  })
  order.sort((a,b)=>(timing?a.start-b.start:0)||(previous.get(a.id)??Infinity)-(previous.get(b.id)??Infinity))
  const bytes=new Uint8Array(order.length*24)
  const view=new DataView(bytes.buffer)
  for(const [i,n] of order.entries()){
    const channel=layout.numbers.get(n.channel)
    if(channel===undefined||!layout.declared.has(channel)||layout.duplicateChannels.has(channel)||n.start+n.length>1_000_000){
      plan.block('All notes must reference original FL channels and fit the source timeline.')
      return
    }
    const j=previous.get(n.id),before=j===undefined?undefined:old.notes[j]
    if((n.group??'')!==(before?.group??'')){
      plan.block('New note groups cannot be written to the original piano roll.')
      return
    }
    if(j!==undefined)bytes.set(data.subarray(j*24,j*24+24),i*24)
    writeNote(view,i*24,n,before,channel,ticks)
  }
  return bytes
}

function notes(plan:FlChanges,old:Pattern,next:Pattern,ticks:Tick) {
  const layout=plan.layout,wire=layout.patternIds.get(old.id),field=wire?.fields.get(224)
  if(!wire||wire.noteBlocks!==(field?1:0)||layout.version<8_001_000||(field?.size??0)!==24*old.notes.length||
    old.notes.some((n,i)=>n.id!==wire.ids[i])){
    plan.block('Only original, single-block piano rolls with 24-byte notes support editing.')
    return
  }
  const bytes=encodeNotes(plan,old,next,ticks,field)
  if(!bytes)return
  if(field)plan.replace(field,bytes)
  else {
    const first=layout.firstChannel,number=plan.patternNumbers.get(old.id)
    if(!first||!(number&&number<=1024)||layout.version<10_008_000||wire.controllerBlocks>1){
      plan.block('This piano roll has no safe insertion point for notes.')
      return
    }
    const anchor=wire.fields.get(223)??wire.declarations.find(d=>d.start<first.start)
    if(anchor&&anchor.start<first.start)plan.add(anchor,224,bytes)
    else {
      if(!plan.scoreHeaders.has(old.id))plan.numeric(undefined,number,first,65,true)
      plan.add(first,224,bytes,true)
    }
  }
  plan.support('Piano roll notes')
}

// Preserve every untouched destination byte-for-byte, including aliases
// and unrelated native controllers in the same event. An added lane must
// refer to a distinct destination untouched by the original event table.
function events(plan:FlChanges,old:Pattern,next:Pattern,ticks:Tick,targets:ReturnType<typeof destinations>) {
  const wire=plan.layout.patternIds.get(old.id)
  const field=wire?.fields.get(223)
  if(!wire||wire.controllerBlocks!==(field?1:0)||!field&&old.events?.length){
    plan.block('Pattern event edits need a single, unambiguous controller block.')
    return 0
  }
  const changed=new Set<number>()
  const rows:PatternRow[]=[]
  const current=new Map(next.events?.map(e=>[e.id,e]))
  for(const before of old.events??[]){
    const after=current.get(before.id)
    current.delete(before.id)
    if(same(before,after))continue
    const binding=plan.layout.controllers.get(before.id)
    if(!binding||after&&!except(before,after,['points'])){
      plan.block('Keep the original destinations for pattern event edits.')
      return 0
    }
    changed.add(binding.raw)
    if(after)appendEvents(rows,after,binding,ticks)
  }
  const created=new Set<number>()
  const added:{lane:Automation;binding:PatternDestination}[]=[]
  for(const lane of current.values()){
    const binding=targets(lane)
    if(!binding||!lane.points.length||created.has(eventTarget(binding.raw))){
      plan.block('New pattern events need distinct, unambiguous FL controller destinations.')
      return 0
    }
    created.add(eventTarget(binding.raw))
    added.push({lane,binding})
  }
  if(!changed.size&&!created.size)return 0
  const bytes=field?plan.data(field):new Uint8Array()
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  let last=-Infinity
  for(let at=0;at<bytes.length;at+=12){
    const tick=data.getInt32(at,true),raw=data.getUint32(at+4,true)
    if(tick<last){plan.block('Unsorted controller blocks cannot be changed.');return 0}
    if(created.has(eventTarget(raw))){
      plan.block('New pattern events cannot replace an existing or hidden controller.')
      return 0
    }
    last=tick
    if(!changed.has(raw))rows.push({tick,raw,value:data.getInt32(at+8,true)})
  }
  // Retain the original order of simultaneous records before added lanes.
  for(const {lane,binding} of added)appendEvents(rows,lane,binding,ticks)
  if(!wire.fields.has(164)&&old.length===next.length&&rows.some(r=>created.has(eventTarget(r.raw))&&r.tick>=ticks(next.length))){
    plan.block('New pattern events must end inside a pattern with an inferred length.')
    return 0
  }
  if(field)plan.replace(field,eventData(rows))
  else {
    const {layout}=plan,first=layout.firstChannel,number=plan.patternNumbers.get(old.id)
    if(!first||!number||number>1024||layout.version<11_000_000){
      plan.block('This pattern has no safe insertion point for a controller block.')
      return 0
    }
    const notes=wire.fields.get(224)
    const declaration=wire.declarations.find(d=>d.start<first.start)
    const data=eventData(rows)
    if(notes&&notes.start<first.start)plan.add(notes,223,data,true)
    else if(declaration)plan.add(declaration,223,data)
    else {
      plan.numeric(undefined,number,first,65,true)
      plan.scoreHeaders.add(old.id)
      plan.add(first,223,data,true)
    }
  }
  plan.support('Pattern events')
  return rows.length-bytes.length/12
}

export function scoreEdits(plan:FlChanges,old:Project,next:Project) {
  const ticks=timebase(plan,old)
  indexPatterns(plan,old,next)
  let count=plan.layout.eventCount-plan.removedEvents
  const prior=new Map(old.patterns.map(p=>[p.id,p]))
  const targets=destinations(plan,old,next)
  for(const n of next.patterns){
    const p=prior.get(n.id)
    const fields=plan.layout.patternIds.get(n.id)?.fields
    if(!p||fields&&!fields.size&&!same(p,n)&&!p.notes.length&&!p.events?.length) {
      const data=encodeNotes(plan,{...n,notes:[]},n,ticks)
      if(data)count+=insertPattern(plan,n,stepsPerBar(old),ticks,data,targets,1_000_000-count)
      continue
    }
    if(!same(p.events,n.events))count+=events(plan,p,n,ticks,targets)
    if(count>1_000_000){plan.block('Too many pattern events to write to the source.');return}
    if(!except(p,n,['name','color','length','notes','events','rackLoop']))plan.block('Unsupported pattern settings must stay unchanged.')
    if(!same(p.rackLoop,n.rackLoop))editRack(plan,p,n)
    if(!same(p.notes,n.notes))notes(plan,p,n,ticks)
    if(p.name!==n.name) {
      plan.label(fields?.get(193),n.name,fields?.get(65),193)
      plan.support('Pattern names')
    }
    if(p.color!==n.color){
      const color=fields?.get(150)
      if(color)setColor(plan,color,0,n.color)
      else plan.numeric(undefined,colorBytes(n.color),fields?.get(65),150)
      plan.support('Pattern colors')
    }
    if(n.length!==p.length){
      const anchor=fields?.get(162)??fields?.get(26)??fields?.get(150)??fields?.get(193)??fields?.get(65)
      if(!fields?.has(164)&&(!anchor||plan.layout.version<12_009_001)||n.notes.some(note=>note.start+note.length>n.length+1e-8))
        plan.block('Use a pattern length containing all notes in an original pattern.')
      else {
        plan.numeric(fields?.get(164),Math.max(1,ticks(n.length)),anchor,164)
        plan.support('Pattern lengths')
      }
    }
  }
}

function clipEdits(plan:FlChanges,p:Clip,n:Clip,bpm:number,ticks:Tick) {
  const stored=plan.layout.clips.get(p.id)
  if(!stored||!except(p,n,['pattern','start','track','muted','length','offset','gain','fadeIn','fadeOut','fadeInCurve','fadeOutCurve'])){
    plan.block('Playlist edits must keep the original clip sources and groups.')
    return
  }
  const {offset:at,event,top,audio,width}=stored
  if(n.track>top||n.start+n.length>1_000_000) {
    plan.block('Clip position does not fit the source Playlist.')
    return
  }
  const view=plan.edit(event)
  if(p.pattern!==n.pattern){
    const number=plan.patternNumbers.get(n.pattern)
    if(audio||!number||number>1024||view.getUint16(at+4,true)!==0x5000)plan.block('Only original pattern clips can switch to another pattern.')
    else view.setUint16(at+6,0x5000+number,true)
  }
  if(p.start!==n.start)view.setInt32(at,ticks(n.start),true)
  if(p.track!==n.track)view.setInt16(at+12,top-n.track,true)
  if(!!p.muted!==!!n.muted)view.setUint8(at+19,(view.getUint8(at+19)&~32)|(n.muted?32:0))
  if(p.length!==n.length||(p.offset??0)!==(n.offset??0)){
    if(audio)plan.block('Audio clip length, sample offsets and stretching must stay unchanged.')
    else {
      const length=Math.max(1,ticks(n.length)),offset=ticks(n.offset??0)
      if(length+offset>0x7fffffff)plan.block('The clip end exceeds the FL timeline.')
      view.setInt32(at+8,length,true)
      view.setInt32(at+24,offset,true)
      view.setInt32(at+28,length+offset,true)
    }
  }
  if(p.gain!==n.gain||p.fadeIn!==n.fadeIn||p.fadeOut!==n.fadeOut||p.fadeInCurve!==n.fadeInCurve||p.fadeOutCurve!==n.fadeOutCurve){
    if(!audio||width<60)plan.block('Only modern audio placements support gain and fade edits.')
    else {
      if(p.fadeIn!==n.fadeIn)view.setFloat32(at+36,(n.fadeIn??0)*15000/bpm,true)
      if(p.fadeOut!==n.fadeOut)view.setFloat32(at+44,(n.fadeOut??0)*15000/bpm,true)
      if(p.fadeInCurve!==n.fadeInCurve)view.setFloat32(at+40,rawCurve(n.fadeInCurve),true)
      if(p.fadeOutCurve!==n.fadeOutCurve)view.setFloat32(at+48,rawCurve(n.fadeOutCurve),true)
      if(p.gain!==n.gain)view.setFloat32(at+52,n.gain??1,true)
    }
  }
  plan.support('Playlist clip settings')
}

function trackEdits(plan:FlChanges,p:Arrangement,n:Arrangement) {
  const fields=plan.layout.rows.get(p.id)
  const old=new Set(p.mutedTracks),current=new Set(n.mutedTracks)
  const tracks=new Set([...old,...current,...Object.keys(p.tracks??{}).map(Number),...Object.keys(n.tracks??{}).map(Number)])
  for(const index of tracks){
    const previous=p.tracks?.[index],next=n.tracks?.[index]
    if(old.has(index)===current.has(index)&&same(previous,next))continue
    const row=fields?.tracks.get(index),event=row?.get(238)
    if(!event||event.size<13) {
      plan.block('New track records cannot be inserted into the source Playlist.')
      continue
    }
    const view=plan.edit(event)
    if(old.has(index)!==current.has(index))view.setUint8(12,current.has(index)?0:1)
    if(!same(previous,next)) {
      const prior=previous??{name:'Track '+(index+1),color:'#485156'}
      if(!next||!except(prior,next,['name','color','icon','height','heightLock','muteLock','pattern','insert','grouped','collapsed'])){
        plan.block('Track links and assignments must stay unchanged.')
        continue
      }
      if(prior.insert!==next.insert){
        const route=next.channel&&plan.routes.get(next.channel)
        if(!route||event.size<61||route.from!==prior.insert||route.to!==next.insert)
          plan.block('A linked Playlist track must follow the same rack channel output.')
        else if(next.mode==='audio'&&view.getInt32(49,true)===1&&view.getInt32(53,true)===route.from)
          view.setInt32(53,route.to,true)
        else if(next.mode!=='instrument'||view.getInt32(49,true)!==3||
          view.getInt32(57,true)!==plan.layout.numbers.get(next.channel!))
          plan.block('The Playlist output link has no matching native channel.')
      }
      if(prior.name!==next.name)plan.label(row?.get(239),next.name,event,239)
      if(prior.color!==next.color)setColor(plan,event,4,next.color)
      if(prior.icon!==next.icon)view.setUint32(8,next.icon??0,true)
      if(prior.pattern!==next.pattern){
        const matching=n.clips.filter(c=>c.track===index)
        if(next.mode||event.size<22||next.pattern&&(!matching.length||matching.some(c=>c.pattern!==next.pattern)))
          plan.block('Content locks require one pattern source on an unassigned Playlist track.')
        else view.setUint8(21,next.pattern?1:0)
      }
      if(prior.height!==next.height||prior.heightLock!==next.heightLock){
        if(event.size<21)plan.block('This legacy Playlist cannot store track heights.')
        else writeHeight(view,next,prior)
      }
      for(const [key,at,active] of [['grouped',46,1],['muteLock',47,1],['collapsed',61,0]] as const){
        if(prior[key]===next[key])continue
        if(event.size<=at)plan.block('This legacy Playlist cannot store track layout changes.')
        else view.setUint8(at,next[key]?active:1-active)
      }
    }
    plan.support('Playlist tracks')
  }
}

export function setColor(plan:FlChanges,field:Field,at:number,name:string) {
  const view=plan.edit(field)
  const value=colorBytes(name)
  for(let i=0;i<3;i++)view.setUint8(at+i,value>>>(i*8))
}

function arrangements(p:Project) {
  const first:Arrangement={id:p.arrangement?.id??'',name:p.arrangement?.name??'',clips:p.clips,
    tracks:p.tracks,mutedTracks:p.mutedTracks,markers:p.markers,automation:p.automation}
  return [first,...p.alternates??[]]
}
export function playlistEdits(plan:FlChanges,old:Project,next:Project) {
  const ticks=timebase(plan,old)
  const rows=arrangements(old),current=arrangements(next)
  if(rows.length!==current.length||old.arrangement?.index!==next.arrangement?.index||
    rows.some((p,i)=>p.id!==current[i]?.id)){
    plan.block('Keep the original arrangements, order and active Playlist.')
    return
  }
  for(const [i,row] of rows.entries()){
    const target=current[i]!
    markerEdits(plan,row,target,ticks)
    const removed:string[]=[]
    const automation=automationEdits(plan,row.automation,target.automation,ticks,stepsPerBeat(old),removed)
    for(const item of newAutomation(plan,row,target,next))automation.push(item)
    const wire=plan.layout.rows.get(row.id)
    if(row.name!==target.name){
      plan.label(wire?.fields.get(241),target.name,wire?.fields.get(99),241)
      plan.support('Arrangement names')
    }
    trackEdits(plan,row,target)
    const clips=new Map(row.clips.map(c=>[c.id,c]))
    const added:Clip[]=[]
    for(const c of target.clips){
      const old=clips.get(c.id)
      if(!old)added.push(c)
      else if(!same(old,c))clipEdits(plan,old,c,next.bpm,ticks)
      clips.delete(c.id)
    }
    removeClips(plan,wire,removed.concat([...clips.keys()]))
    addPatternClips(plan,wire,[...added,...automation],ticks)
  }
}
