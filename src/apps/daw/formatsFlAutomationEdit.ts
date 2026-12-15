import { envelopeRows, decodeEnvelope, lfoWords } from './formatsEnvelope'
import type { Automation, AutomationPlacement, AutomationPoint } from './model'
import type { NewAutomationClip } from './formatsFlPatternEdit'
import { except, same, type CurveSource, type FlChanges } from './formatsFlLayout'
import { curveKinds, curveKind as shape, curveAmount as tension } from './formatsCurve'
import { fromWire, toWire } from './flControlScale'

type Tick=(step:number)=>number

// FL keeps a few opaque bytes on each point, including apparently redundant
// status values on many recent files. Preserve them on every surviving row.
// A change in cardinality must be a pure insertion or deletion in time order.
function align(before:AutomationPoint[],next:AutomationPoint[],data:DataView,start:number,stride:number) {
  if(before.length===next.length)return next.map((_,i)=>i)
  const tail=start+stride*before.length
  if(data.getUint32(0,true)!==1||tail+36>data.byteLength||
    !(start===21?[-1]:[-1,0]).includes(data.getInt32(tail+4,true))||
    data.getInt32(tail,true)!==1||[8,12,16].some(i=>data.getInt32(tail+i,true)!==-1))return
  const adding=before.length<next.length
  const indices:number[]=[]
  let i=0,j=0
  while(i<before.length||j<next.length){
    if(i<before.length&&j<next.length&&before[i]!.step===next[j]!.step){
      indices.push(i++)
      j++
    } else if(adding&&j<next.length){
      indices.push(-1)
      j++
    } else if(!adding&&i<before.length){
      if(data.getUint32(start+stride*(i+1)-4,true)>=curveKinds.length)return
      i++
    } else return
  }
  return indices
}

function updatePoints(bytes:Uint8Array,curve:CurveSource,before:AutomationPoint[],next:AutomationPoint[],beat:number,offset=9){
  const {min,max,control}=curve
  if(!next.length||next.length>50000||max===min||control.roomDry!==undefined)return false
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const rows=envelopeRows(v,offset)
  if(!rows||rows.count!==before.length)return false
  const {start,tail,size:stride,version}=rows
  const width=version===1?4:8
  const indices=align(before,next,v,start,stride)
  if(!indices)return false
  const out=new Uint8Array(bytes.length+stride*(next.length-before.length)),data=new DataView(out.buffer)
  const write=(offset:number,n:number)=>width===4?data.setFloat32(offset,n,true):data.setFloat64(offset,n,true)
  out.set(bytes.subarray(0,start))
  out.set(bytes.subarray(tail),start+stride*next.length)
  data.setUint32(start-4,next.length,true)
  for(let i=0;i<next.length;i++){
    const j=indices[i]!,prior=before[j],p=next[i]!,at=start+stride*i
    const previous=next[i-1],original=before[j-1]
    if(j>=0)out.set(bytes.subarray(start+j*stride,start+(j+1)*stride),at)
    const delta=p.step-(previous?.step??0)
    if(!Number.isFinite(delta)||!Number.isFinite(p.value)||!(Math.abs(tension(previous))<=1)||shape(previous)<0)return false
    if(!prior||delta!==prior.step-(original?.step??0)){
      if(delta<0||p.step>1_000_000)return false
      write(at,delta/beat)
    }
    if(prior?.value!==p.value){
      const normalized=toWire(p.value,control)
      const relative=(normalized-min)/(max-min)
      if(!Number.isFinite(relative)||relative< -1e-8||relative>1+1e-8||
        Math.abs(fromWire(normalized,control)-p.value)>.0001)return false
      write(at+width,Math.min(1,Math.max(0,relative)))
    }
    if(!prior||shape(previous)!==shape(original)||tension(previous)!==tension(original)){
      if(data.getUint8(at+stride-4)>=curveKinds.length)return false
      data.setFloat32(at+stride-8,tension(previous),true)
      data.setUint8(at+stride-4,shape(previous))
    }
  }
  return out
}

type Layer={points:AutomationPoint[];lfo?:Automation['lfo']}
function editLink(plan:FlChanges,parent:number,key:'speedLink'|'amountLink',before:Layer,next:Layer,beat:number){
  const prior=before.lfo?.[key],values=next.lfo?.[key]
  if(same(prior,values))return true
  const {layout}=plan
  const curve=layout.lfoCurves.get(parent)?.[key]
  if(!prior||!values||!curve||layout.automationUnsafe||layout.version<20_009_000)return false
  const {source,references,field}=curve
  if(layout.curveOwners.get(source)!==1||layout.sourceLinks.get(source)!==1||layout.duplicateChannels.has(source)||
     (layout.playlistRefs.get(source)??0)!==references)return false
  // Restrict edits to untransformed links. A formula, duplicate target,
  // extra placement or alias may also affect a hidden destination.
  const link=layout.sourceLinkFields.get(source)
  if(!link||link.size!==20||![64,227].includes(layout.bytes[link.body+link.size]!))return false
  const bytes=plan.data(link),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  if(v.getUint32(4,true)||v.getUint16(8,true)!==(key==='speedLink'?0x600:0x604)||
    v.getUint16(10,true)!==parent||v.getUint32(12,true)!==8||v.getUint32(16,true)!==469)return false
  const data=updatePoints(plan.data(field),curve,prior,values,beat)
  if(!data)return false
  plan.replace(field,data)
  plan.support('Linked LFO curves')
  return true
}
function editCurve(plan:FlChanges,curve:CurveSource,old:Layer,next:Layer,beat:number) {
  const {source,field,min,max}=curve
  if(plan.layout.curveOwners.get(source)!==1)return false
  if(!editLink(plan,source,'speedLink',old,next,beat)||!editLink(plan,source,'amountLink',old,next,beat)){
    plan.block('Keep the original linked LFO sources and value ranges. Shared or custom links require a fresh FL export.')
    return false
  }
  const changed=old.lfo&&next.lfo?!except(old.lfo,next.lfo,['speedLink','amountLink']):!same(old.lfo,next.lfo)
  if(!changed&&same(old.points,next.points))return true
  let out=updatePoints(plan.data(field),curve,old.points,next.points,beat)
  if(!out)return false
  if(changed){
    const lfo=next.lfo
    const wire=new DataView(out.buffer)
    const main=envelopeRows(wire)
    if(!main||wire.getUint32(0,true)!==1||wire.getUint8(8)>1||
       lfo&&(lfo.min!==min||lfo.max!==max))return false
    const offset=main.tail+36
    const rows=envelopeRows(wire,offset)
    if(!rows||rows.tail+36>wire.byteLength||wire.getInt32(rows.tail,true)!==1||
      ![0,-1].includes(wire.getInt32(rows.tail+4,true)))return false
    if(lfo){
      const prior=old.lfo?.points??decodeEnvelope({wire,min:0,max:1},50000,beat,offset)
      if(!old.lfo&&(prior.length!==1||prior[0]?.value!==1||prior[0].step!==0||
        wire.getInt32(rows.tail+4,true)!==0))return false
      let controls:number[]
      try{controls=lfoWords(lfo)}catch{return false}
      const updated=updatePoints(out,{...curve,control:{scale:1},min:0,max:1},prior,lfo.points,beat,offset)
      if(!updated)return false
      out=updated
      const v=new DataView(out.buffer)
      const tail=envelopeRows(v,offset)!.tail
      v.setInt32(4,lfo.amount,true)
      v.setUint8(8,lfo.additive?1:0)
      v.setInt32(tail+4,lfo.enabled?-1:0,true)
      controls.forEach((n,k)=>v.setInt32(tail+20+4*k,n,true))
    }else wire.setInt32(rows.tail+4,0,true)
    plan.support('Automation clip LFO')
  }
  plan.replace(field,out)
  plan.support('Automation points and curves')
  return true
}

function move(plan:FlChanges,source:CurveSource,prior:AutomationPlacement,next:AutomationPlacement,ticks:Tick,beat:number) {
  const record=plan.layout.clips.get(prior.id)
  if(!record||source.muted&&!next.muted||next.track>record.top||next.start+next.length>1_000_000)return false
  const data=plan.edit(record.event),at=record.offset
  if(data.getUint16(at+6,true)!==source.source)return false
  if(next.track!==prior.track)data.setInt16(at+12,record.top-next.track,true)
  if(next.start!==prior.start)data.setInt32(at,ticks(next.start),true)
  if(!!next.muted!==!!prior.muted)data.setUint8(at+19,(data.getUint8(at+19)&~32)|(next.muted?32:0))
  if(next.length!==prior.length||(next.offset??0)!==(prior.offset??0)){
    data.setInt32(at+8,Math.max(1,ticks(next.length)),true)
    data.setFloat32(at+24,(next.offset??0)/beat,true)
    data.setFloat32(at+28,((next.offset??0)+next.length)/beat,true)
  }
  plan.support('Automation clip positions and mutes')
  return true
}

// Disconnect the destination and remove the placements. Preserve the FL
// rack source (including the original E234 curve, name and hidden state)
// to keep every later channel ID and every unknown reference unchanged.
function unlink(plan:FlChanges,lane:Automation,curve:CurveSource|undefined,removed:string[]) {
  const {layout}=plan
  if(!curve||!lane.clips||layout.lfoCurves.has(curve.source)||layout.automationUnsafe||layout.version<20_009_000||
    layout.curveOwners.get(curve.source)!==1||lane.clips.some(c=>c.points)||
    (layout.playlistRefs.get(curve.source)??0)!==lane.clips.length)return false
  const field=layout.sourceLinkFields.get(curve.source)
  if(!field||field.size!==20||![64,227].includes(layout.bytes[field.body+field.size]!))return false
  const bytes=plan.data(field),v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  if(v.getUint32(4,true)!==0||v.getUint32(12,true)!==8||v.getUint32(16,true)!==469)return false
  for(const c of lane.clips)removed.push(c.id)
  plan.remove(field)
  plan.support('Removed automation links (original rack curves kept)')
  return true
}

export function automationEdits(plan:FlChanges,before:Automation[],next:Automation[],ticks:Tick,beat:number,removed:string[]) {
  const added:NewAutomationClip[]=[]
  const lanes=new Map(before.map(l=>[l.id,l]))
  const source=(id:string)=>{
    const curve=plan.layout.curves.get(id)
    if(curve&&plan.layout.sourceLinks.get(curve.source)===1&&!plan.layout.duplicateChannels.has(curve.source))return curve
  }
  for(const lane of next) {
    const old=lanes.get(lane.id)
    lanes.delete(lane.id)
    if(!old)continue // New links are checked and written by newAutomation.
    if(same(lane,old))continue
    if(!except(old,lane,['points','clips','lfo'])||!lane.clips||!old.clips){
      plan.block('Automation targets must keep their original FL links.')
      continue
    }
    if((old.lfo?.speedLink||old.lfo?.amountLink||old.clips.some(c=>c.lfo?.speedLink||c.lfo?.amountLink))&&
       (lane.clips.length!==old.clips.length||lane.clips.some((clip,i)=>!except(clip,old.clips![i]!,['points','lfo'])))){
      plan.block('Keep the placements of linked LFO curves aligned or export a fresh FL project.')
      continue
    }
    const shared=source(lane.id)
    if((!same(old.points,lane.points)||!same(old.lfo,lane.lfo))&&(!shared||!editCurve(plan,shared,old,lane,beat)))
      plan.block('Automation point edits require one unambiguous envelope within its original value range.')
    const placements=new Map(old.clips.map(c=>[c.id,c]))
    for(const clip of lane.clips){
      const prior=placements.get(clip.id)
      placements.delete(clip.id)
      if(same(prior,clip))continue
      if(!prior) {
        if(clip.points||!shared||shared.muted&&!clip.muted)plan.block('Automation clips must reference an existing shared curve.')
        else added.push({...clip,source:shared.source,beat})
        continue
      }
      const curve=prior.points?source(prior.id):shared
      if(!curve||prior.group!==clip.group||!!prior.points!==!!clip.points) {
        plan.block('Automation clips must retain their original sources and groups.')
        continue
      }
      if(prior.points&&clip.points&&(!same(prior.points,clip.points)||!same(prior.lfo,clip.lfo))&&
        !editCurve(plan,curve,{points:prior.points,lfo:prior.lfo},{points:clip.points,lfo:clip.lfo},beat))
        plan.block('Automation clip points cannot overwrite a shared or unsupported original curve.')
      if(!except(clip,prior,['points','lfo'])&&!move(plan,curve,prior,clip,ticks,beat))
        plan.block('Automation clip positions and mutes must fit the original Playlist.')
    }
    for(const [id,prior] of placements){
      if(!shared||prior.points)plan.block('Automation clips with unique or linked native curves cannot be deleted.')
      else removed.push(id)
    }
  }
  for(const lane of lanes.values())if(!unlink(plan,lane,source(lane.id),removed))
    plan.block('Shared, custom or ambiguous automation links cannot be removed from the source.')
  return added
}
