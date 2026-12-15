import { Reader, safeName } from './formatsBinary'
import { flEvents } from './formatsFlReader'
import { FLWriter, writeAutomation } from './formatsFlWriter'
import { curveKinds } from './formatsCurve'
import { decodeClipLfo, decodeEnvelope } from './formatsEnvelope'
import { clipLfoRate, clipLfoSpeed, copyClipLfo, lfoPoints } from './automationLfo'
import { addressFor } from './formatsFlAutomation'
import { channelScale } from './formatsMisc'
import { fromWire, type Conversion } from './flControlScale'
import { activeTarget, matches, type Target } from './automation'
import { stepsPerBar, stepsPerBeat, uid, type AutomationPoint, type AutomationLfo, type Project } from './model'

// A mode 32 automation preset has no controller link. Keep its curve in
// beat units and native knob space until the user chooses a destination.
export type AutomationPreset={name:string;points:AutomationPoint[];lfo?:AutomationLfo;warnings:string[]}
export function importAutomationPreset(bytes:Uint8Array,filename:string):AutomationPreset|undefined {
  if(bytes.length>128*1024*1024)throw new Error('Preset exceeds 128 MiB.')
  if(bytes.length<22)return
  const file=new Reader(bytes)
  if(file.tag()!=='FLhd')return
  const header=new Reader(file.take(file.dword(true)))
  if(header.word(true)!==32)return
  let version=0,channels=0,kind:number|undefined,levels:DataView|undefined,wire:DataView|undefined
  let name='',bad=false
  for(const {id,view,value,payload} of flEvents(file)){
    if(id===199){
      const label=safeName(new TextDecoder().decode(payload.subarray(0,128)))
      const parts=/^(\d{1,2})\.(\d{1,3})(?:\.(\d{1,3}))?(?:\.\d+)*$/.exec(label)
      if(version||!parts)return
      version=Number(parts[1])*1e6+Number(parts[2])*1e3+Number(parts[3]??0)
    }else if(id===64)channels++
    else if(id===21){
      if(value!==5)return
      if(kind!==undefined||!channels)bad=true
      kind=value
    }else if(id===213||id===227||id===201&&payload.some(Boolean))bad=true
    else if(id===219){
      if(levels||view.byteLength<8)bad=true
      levels=view
    }else if(id===234) {
      if(wire)bad=true
      wire=view
    }else if(id===192||id===203){
      const decoder=new TextDecoder(version<11_005_005?'windows-1252':'utf-16le')
      name=safeName(decoder.decode(payload.subarray(0,512)))
    }
  }
  if(kind!==5)return
  if(bad||channels!==1||!wire||version<4e6||version>=27e6)
    throw new Error('Choose one supported Automation Clip preset.')
  const scale=channelScale(version)/12800
  const min=levels?levels.getInt32(0,true)*scale:0,max=levels?levels.getInt32(4,true)*scale:1
  const points=decodeEnvelope({wire,min,max},50000,1)
  if(!points.length||min<0||min>1||max<0||max>1)
    throw new Error('The automation envelope is damaged, unsupported or too large.')
  const warnings:string[]=[]
  const n=wire.getUint32(17,true)
  const size=wire.getUint32(13,true)===1?16:24
  const lfo=decodeClipLfo({wire,min,max},50000,1,msg=>warnings.push(msg))
  if(Array.from({length:n},(_,i)=>wire.getUint8(21+(i+1)*size-4)).some(k=>k>=curveKinds.length))
    warnings.push('Some curve types are approximated.')
  return {name:safeName(filename.replace(/\.fst$/i,''))||name||'Automation',points,lfo,warnings}
}

function dial(p:Project,t:Target):Conversion {
  return addressFor(p,t,()=>true)??{scale:1}
}
function check(points:AutomationPoint[]) {
  if(!points.length||points.length>50000)throw new Error('A curve needs 1 to 50,000 points.')
  let previous=0
  for(const pt of points){
    if(!(pt.step>=previous&&pt.step<=1e6&&pt.value>=0&&pt.value<=1&&Math.abs(pt.tension??0)<=1))
      throw new Error('The curve is outside the supported range.')
    previous=pt.step
  }
}
export function exportAutomationPreset(p:Project,t:Target,points:AutomationPoint[],name:string,lfo?:AutomationLfo) {
  check(points)
  if(lfo?.speedLink||lfo?.amountLink)throw new Error('This clip uses linked LFO controls. Export an FL project to retain both links.')
  const out=new FLWriter()
  writeAutomation(out,{
    ...dial(p,t),name,parameter:0,address:0,source:0,beat:stepsPerBeat(p),
    insert:t.insert,target:t.target,track:0,length:points.at(-1)!.step,points,lfo,clips:[],
  })
  return out.finish(32,1)
}

type Placement={kind:'new';step:number;track:number}|{kind:'source'}|{kind:'clip';id:string}
export function prepareAutomationPreset(p:Project,preset:AutomationPreset,target:Target,
  where:Placement,fit?:number,invert=false) {
  if(!activeTarget(p,target))throw new Error('Choose an available control.')
  const lane=p.automation.find(a=>matches(a,target))
  const clip=where.kind==='clip'?lane?.clips?.find(c=>c.id===where.id):undefined
  if(where.kind==='clip'&&!clip||where.kind==='source'&&!lane)throw new Error('Choose an existing curve.')
  if(!lane&&p.automation.length>=1024)throw new Error('This Playlist already has 1,024 automation lanes.')
  if(where.kind==='new'){
    if(lane&&!lane.clips)throw new Error('This control already has continuous automation.')
    if(!Number.isInteger(where.track)||where.track<0||where.track>499)throw new Error('Choose a Playlist track from 1 to 500.')
    if(p.automation.reduce((n,l)=>n+(l.clips?.length??0),p.clips.length)>=100000)
      throw new Error('This Playlist already has 100,000 clips.')
  }
  check(preset.points)
  const beats=preset.points.at(-1)!.step
  const beat=stepsPerBeat(p)
  const length=fit??(beats?beats*beat:stepsPerBar(p))
  const start=where.kind==='new'?where.step:clip?.start??0
  if(!(start>=0&&length>=1/1024&&start+length<=1e6))throw new Error('Choose a shorter range within the Playlist.')
  const conversion=dial(p,target)
  const key=conversion.level??conversion.dynamics
  const points=preset.points.map(p=>{
    const step=beats?p.step/beats*length:0
    const point:AutomationPoint={...p,step,value:fromWire(invert?1-p.value:p.value,conversion)}
    if(key)point.dial=key
    return point
  })
  check(points)
  const lfo=copyClipLfo(preset.lfo)
  if(lfo){
    const stretch=beats?length/beats:beat
    lfo.points.forEach(pt=>{pt.step*=stretch})
    if(fit&&beats)lfo.speed=clipLfoSpeed(clipLfoRate(lfo.speed)*beat/stretch)
    if(invert){lfo.min=1-lfo.min;lfo.max=1-lfo.max}
    check(lfo.points)
  }
  const original=where.kind==='source'?lane:clip
  let sum=points.length+lfoPoints(lfo)-(original?.points?.length??0)-lfoPoints(original?.lfo)
  for(const row of [p,...p.alternates??[]]){
    for(const a of row.automation){
      sum+=a.points.length+lfoPoints(a.lfo)
      for(const c of a.clips??[])sum+=(c.points?.length??0)+lfoPoints(c.lfo)
    }
    if(row===p&&sum>1000000||sum>2000000)throw new Error('The imported curve would exceed the automation point limit.')
  }
  const apply=(d:Project)=>{
    const row=d.automation.find(a=>matches(a,target))
    if(where.kind==='new'){
      const item={id:uid(),track:where.track,start,length}
      if(row)row.clips!.push({...item,points,lfo})
      else d.automation.push({id:uid(),insert:target.insert,target:target.target,points,lfo,clips:[item]})
    }else if(where.kind==='source'){row!.points=points;row!.lfo=lfo}
    else {
      const item=row!.clips!.find(c=>c.id===where.id)!
      item.points=points
      item.lfo=lfo
      delete item.offset
    }
  }
  return {points,lfo,start,length,apply}
}
