import { except, same, type Field, type FlChanges } from './formatsFlLayout'
import { flMarkerLabel, flMarkerName } from './formatsMarkers'
import type { Arrangement, TimeMarker } from './model'

type Tick=(step:number)=>number

function label(plan:FlChanges,marker:TimeMarker) {
  const text=flMarkerLabel(marker)
  const test={...marker,key:undefined}
  flMarkerName(test,text)
  if(test.name!==marker.name||!same(test.key,marker.key))
    plan.block('Use a marker name that can be distinguished from an FL key label.')
  return text
}
function update(plan:FlChanges,prior:TimeMarker,m:TimeMarker,ticks:Tick) {
  const fields=plan.layout.markers.get(prior.id)
  const tick=ticks(m.step)
  if(!fields?.length||tick>0xffffff||!except(prior,m,['name','step','key','signature'])||
    !!prior.signature!==!!m.signature||!m.pattern&&prior.signature&&(!m.step||!prior.step)&&
    (prior.step!==m.step||!same(prior.signature,m.signature))){
    plan.block('Keep the original marker kind, track and initial meter when editing a marker.')
    return
  }
  for(const record of fields) {
    const position=record.get(148)!,name=record.get(205)
    const kind=plan.data(position)[3]!
    if(prior.step!==m.step)plan.numeric(position,tick+kind*0x1000000)
    if(prior.name!==m.name||!same(prior.key,m.key)) {
      plan.label(name,label(plan,m),record.get(34)??record.get(33)??position,205)
    }
    if(kind===8&&m.signature&&!same(m.signature,prior.signature)) {
      plan.numeric(record.get(33),m.signature.numerator)
      plan.numeric(record.get(34),m.signature.denominator)
    }
  }
  plan.support('Timeline markers')
}

function insert(plan:FlChanges,marker:TimeMarker,ticks:Tick,anchor:Field|undefined,before:boolean) {
  const tick=ticks(marker.step)
  if(!anchor||plan.layout.version<12_009_001||tick>0xffffff||
    marker.signature&&tick===0&&!marker.pattern||marker.songLoop&&marker.pattern) {
    plan.block('New markers need an original timeline, a valid position and an unchanged initial meter.')
    return
  }
  const text=label(plan,marker)
  const emit=(kind:number)=>{
    plan.numeric(undefined,tick+kind*0x1000000,anchor,148,before)
    plan.numeric(undefined,kind===8?marker.signature!.numerator:4,anchor,33,before)
    plan.numeric(undefined,kind===8?marker.signature!.denominator:4,anchor,34,before)
    plan.label(undefined,text,anchor,205,before)
  }
  if(marker.signature)emit(8)
  if(marker.songLoop)emit(4)
  else if(!marker.signature)emit(0)
  plan.support('New markers (default FL color)')
}

// Event 148 stores type in the high byte. A meter change and loop at
// one cue can be separate rows with the same name. Update both rows,
// without reordering any opaque records around them.
export function markerEdits(plan:FlChanges,row:Arrangement,next:Arrangement,ticks:Tick) {
  if(same(row.markers,next.markers))return
  const old=new Map(row.markers?.map(m=>[m.id,m]))
  const groups=new Map<string,TimeMarker[]>()
  for(const m of next.markers??[]){
    const key=m.pattern??''
    const group=groups.get(key)??[]
    group.push(m)
    groups.set(key,group)
  }
  for(const [pattern,markers] of groups){
    const pending:TimeMarker[]=[]
    let last:Field|undefined
    for(const marker of markers.sort((a,b)=>a.step-b.step)){
      const before=old.get(marker.id)
      if(!before){pending.push(marker);continue}
      old.delete(marker.id)
      if(!same(before,marker))update(plan,before,marker,ticks)
      const series=plan.layout.markers.get(marker.id)
      const first=series?.[0]?.get(148)
      if(last&&first&&first.start<last.start)plan.block('Keep the original chronological marker order.')
      for(const addition of pending)insert(plan,addition,ticks,first,true)
      pending.length=0
      last=series?.at(-1)?.get(205)
    }
    const anchor=pattern?plan.layout.patternIds.get(pattern)?.fields.get(164):plan.layout.rows.get(row.id)?.fields.get(233)
    for(const addition of pending)insert(plan,addition,ticks,last??anchor,false)
  }
  if(old.size)plan.block('Original markers cannot be removed without losing their native metadata.')
}
