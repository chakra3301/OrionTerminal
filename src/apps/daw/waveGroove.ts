import { clamp } from './model'
import { outputLength, warpAt, type Marker } from './waveWarp'

export type Groove={bars:number;points:{position:number;shift?:boolean}[]}
const limit=8192
const invalid=()=>Error('Choose a valid NewTime groove pattern with ordered markers.')
// FL v1 groove files consist solely of a root and indexed empty points.
// Read this small grammar without an XML loader or external entities.
export function decodeGroove(text:string):Groove {
  if(text.length>1024*1024||/[&!]/.test(text))throw invalid()
  const xml=text.trim().replace(/^<\?xml[^?]*\?>\s*/,'')
  const root=/^<GroovePattern\s+Version="1\.0"\s+NumOfMarkers="(\d+)"\s+NumOfBars="(\d+)"\s*>([\s\S]*)<\/GroovePattern>$/.exec(xml)
  if(!root)throw invalid()
  const count=Number(root[1]),bars=Number(root[2]),body=root[3]!
  if(!count||count>limit||!bars||bars>1024)throw invalid()
  const token=/\s*<GroovePoint_(\d+)\s+Position="([-+\d.eE]+)"(?:\s+IsShiftMarker="([01])")?\s*\/>/y
  const points:Groove['points']=[]
  let prior=-1
  for(let i=0;i<count;i++) {
    const value=token.exec(body)
    if(!value||Number(value[1])!==i)throw invalid()
    const position=Number(value[2])
    if(!Number.isFinite(position)||position<0||position<=prior||position>=bars)throw invalid()
    prior=position
    points.push(value[3]==='1'?{position,shift:true}:{position})
  }
  if(body.slice(token.lastIndex).trim())throw invalid()
  return {bars,points}
}
export function encodeGroove(groove:Groove) {
  const {bars,points}=groove
  const flags=points.some(p=>p.shift)
  const text=[
    '<?xml version="1.0" encoding="UTF-8"?>','',
    '<GroovePattern Version="1.0" NumOfMarkers="'+points.length+'" NumOfBars="'+bars+'">',
    ...points.map((p,i)=>'  <GroovePoint_'+i+' Position="'+p.position+'"'+(flags?' IsShiftMarker="'+Number(!!p.shift)+'"':'')+'/>'),
    '</GroovePattern>',
  ].join('\r\n')
  decodeGroove(text)
  return text
}

export function captureGroove(markers:Marker[],bar:number):Groove {
  const start=markers.find(m=>m.role==='downbeat')?.out??0
  const bars=Math.ceil((outputLength(markers)-start)/bar)
  const points=markers.slice(0,-1).filter(m=>m.out>=start).map(m=>({
    position:(m.out-start)/bar,...m.role==='shift'?{shift:true}:{},
  }))
  if(!bars||bars>1024||points.length>limit)throw Error('A groove supports up to 1,024 bars and 8,192 points.')
  return {bars,points}
}

export function pulseGroove(division:number,swing=0,alternate=false,beats=4):Groove {
  const pulses=division*beats
  return {bars:1,points:Array.from({length:Math.ceil(pulses)},(_,i)=>({
    position:(i+(i%2?swing/100:0))/pulses,...i%2&&alternate?{shift:true}:{},
  })).filter(p=>p.position<1)}
}
function nearest(groove:Groove,position:number) {
  const {bars,points}=groove
  const pass=Math.floor(position/bars)*bars
  const relative=position-pass
  let low=0,high=points.length
  while(low<high){
    const mid=(low+high)>>1
    if(points[mid]!.position<relative)low=mid+1
    else high=mid
  }
  const before=points[low-1]??points.at(-1)!,after=points[low]??points[0]!
  const left=before.position-(low===0?bars:0),right=after.position+(low===points.length?bars:0)
  return relative-left<right-relative?{position:pass+left,shift:before.shift}:{position:pass+right,shift:after.shift}
}

// Map the closest compatible attack to each groove point. Downbeats restart
// the template and remain fixed. Moving a shift group always preserves its
// inter-marker distances, stopping at the first unselected neighbor.
export function grooveMarkers(source:Marker[],bar:number,groove:Groove,mix:number,shift:number,gap:number) {
  const choices=new Map<number,{index:number;shift:boolean}>()
  let origin=0
  for(let i=1;i<source.length-1;i++) {
    const m=source[i]!
    if(m.role==='downbeat'){origin=m.out;continue}
    if(m.role==='shift')continue
    const point=nearest(groove,(m.out-origin)/bar)
    const target=Math.round(point.position*bar+origin)
    if(target<source[i-1]!.out+gap||target>source[i+1]!.out-gap)continue
    const current=choices.get(target)
    if(!current||Math.abs(source[current.index]!.out-target)>Math.abs(m.out-target))
      choices.set(target,{index:i,shift:!!point.shift})
  }
  const markers=source.slice()
  for(const [target,{index,shift:tag}] of choices) {
    const m=source[index]!
    const out=Math.round(m.out+(target-m.out)*clamp(mix/100,0,1))
    markers[index]={...m,out,role:tag?'shift':'groove'}
  }
  const active=new Set<number>()
  for(let i=1;i<markers.length-1;i++)if(markers[i]!.role==='shift')active.add(i)
  return slideMarkers(markers,active,shift,gap)
}

export function slideMarkers(markers:Marker[],active:Set<number>,delta:number,gap:number) {
  let amount=Math.round(delta)
  for(const i of active) {
    if(i<=0||i>=markers.length-1)return markers
    const target=markers[i]!.out
    if(!active.has(i-1))amount=Math.max(amount,Math.min(0,markers[i-1]!.out+gap-target))
    if(!active.has(i+1))amount=Math.min(amount,Math.max(0,markers[i+1]!.out-gap-target))
  }
  return markers.map((m,i)=>active.has(i)?{...m,out:m.out+amount}:m)
}

export function beatMarkers(markers:Marker[],step:number,gap:number) {
  if(!Number.isFinite(step)||step<1||outputLength(markers)/step>limit)
    throw Error('Use a larger beat interval or a shorter selection.')
  const result:Marker[]=[markers[0]!]
  let origin=0
  for(let i=1;i<markers.length;i++) {
    const target=markers[i]!
    let time=origin+step*Math.ceil((markers[i-1]!.out+gap-origin)/step)
    for(;time<=target.out-gap;time+=step) {
      const source=Math.round(warpAt(markers,time,true))
      if(source<=result.at(-1)!.source||source>=target.source)continue
      result.push({source,out:Math.round(time)})
    }
    result.push(target)
    if(target.role==='downbeat')origin=target.out
  }
  if(result.length>limit+2)throw Error('Too many warp markers. Clear some markers first.')
  return result
}

// The grid restarts at a user-placed downbeat. Ignore that point when
// dragging the downbeat itself so it can still snap to its preceding grid.
export function snapFrame(points:Marker[],frame:number,step:number,ignore?:Marker) {
  if(!(step>0))return frame
  let origin=0
  for(const p of points) {
    if(p.out>frame)break
    if(p!==ignore&&p.role==='downbeat')origin=p.out
  }
  return Math.round(origin+Math.round((frame-origin)/step)*step)
}

// Keep the number of ruler labels bounded across high zoom factors, long
// files and large automatic marker sets. Partial bars end at a downbeat.
export function warpTicks(markers:Marker[],start:number,end:number,beat:number,beats:number,division:number) {
  const ticks:{out:number;bar:boolean;downbeat:boolean;label:string}[]=[]
  const spacing=(end-start)/24
  const subdivisions=[8,6,4,3,2,1].find(n=>division%n===0&&beat/n>=spacing)
  const step=subdivisions?beat/subdivisions:beat*beats*Math.ceil(spacing/(beat*beats))
  const starts=[0,...markers.filter(m=>m.role==='downbeat').map(m=>m.out)]
  let number=1
  for(let j=0;j<starts.length;j++){
    const origin=starts[j]!,until=starts[j+1]??Infinity
    if(origin>end)break
    if(until>start) {
      const first=Math.max(0,Math.ceil((start-origin)/step))
      for(let k=first;origin+k*step<Math.min(until,end);k++) {
        const out=origin+k*step
        const time=k*step/beat
        const whole=Math.round(time)
        const bar=whole%beats===0&&Math.abs(whole-time)<1e-6
        const downbeat=j>0&&k===0
        const label=Math.abs(whole-time)<1e-6?number+Math.floor(whole/beats)+'.'+(1+whole%beats):''
        const previous=ticks.at(-1)
        if(previous&&out-previous.out<spacing*.75) {
          if(!downbeat||previous.downbeat)continue
          ticks.pop()
        }
        ticks.push({out,bar,downbeat,label})
      }
    }
    number+=Math.max(1,Math.ceil((until-origin-.5)/(beat*beats)))
  }
  return ticks
}
