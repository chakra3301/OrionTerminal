import { meterMap, type MeterMap } from './editorsMeter'
import { uid, type Note, type Pattern, type Project, type LoopPoint, type RackLoop } from './model'

export const isRackHit=(n:Note)=>n.length<=1.001&&!!(n.rackStep||n.pitch===60&&Math.abs(n.start-Math.round(n.start))<=.001)
const epsilon=1e-8
export function pointFor(loop:RackLoop|undefined,channel:string,steps:boolean):LoopPoint {
  if(!loop)return 'off'
  if(Object.hasOwn(loop.points,channel))return loop.points[channel]!
  if(loop.mode==='steps')return steps?'step':'off'
  return loop.mode==='all'?'beat':'bar'
}

// FL evaluates a fixed point relative to the channel's last occupied
// measure, even in patterns padded with additional silent bars.
export function rackPeriod(point:LoopPoint,end:number,meter:MeterMap) {
  if(point==='off'||!(end>0))return 0
  if(point==='step')return Math.max(1,Math.ceil(end-epsilon))
  const section=meter.at(Math.max(0,end-2*epsilon))
  if(point==='beat')return Math.min(section.next,section.start+Math.max(1,Math.ceil((end-section.start-epsilon)/section.beat))*section.beat)
  if(typeof point==='number')return Math.min(section.next,point)
  return section.next
}
export function noteEnd(notes:Note[]) {
  return notes.reduce((end,n)=>Math.max(end,n.start+n.length),0)
}

export function rackPeriods(p:Project,pattern:Pattern):Map<string,number> {
  const result=new Map<string,number>()
  if(!pattern.rackLoop?.enabled)return result
  const rows=new Map<string,{end:number;step:boolean}>()
  for(const n of pattern.notes) {
    const row=rows.get(n.channel)??{end:0,step:true}
    row.step&&=isRackHit(n)
    row.end=Math.max(row.end,n.start+n.length)
    rows.set(n.channel,row)
  }
  const meter=meterMap(p,pattern.id)
  for(const [id,row] of rows) {
    const period=rackPeriod(pointFor(pattern.rackLoop,id,row.step),row.end,meter)
    if(period>0)result.set(id,period)
  }
  return result
}

function copies(notes:Note[],periods:Map<string,number>,from:number,to:number,limit:number,editing=false) {
  const out:Note[]=[]
  if(!periods.size||to<=from||limit<=0)return out
  const groups=new Map<string,string>()
  function group(id:string,cycle:number) {
    const key=cycle+':'+id
    if(!editing)return key
    let mapped=groups.get(key)
    if(!mapped)groups.set(key,mapped=uid())
    return mapped
  }
  for(const source of notes) {
    const spacing=periods.get(source.channel)
    if(!spacing||source.start>=spacing-epsilon)continue
    const first=Math.max(1,Math.floor((from-source.start-source.length)/spacing)+1)
    const last=Math.ceil((to-source.start-epsilon)/spacing)
    for(let i=first;i<last;i++){
      const copy:Note={...source,id:editing?uid():'loop:'+i+':'+source.id,start:source.start+i*spacing}
      if(source.rackStep)copy.rackStep=group(source.rackStep,i)
      if(source.group)copy.group=group(source.group,i)
      out.push(copy)
      if(out.length>=limit)return out
    }
  }
  return out
}

// Ghosts are view-only. Include notes which begin to the left of the
// viewport but still overlap it, without allocating earlier repeats.
export function ghosts(p:Project,pattern:Pattern,channel:string|undefined,from:number,to:number,limit=20000):Note[] {
  if(!pattern.rackLoop?.enabled)return []
  const notes=channel===undefined?pattern.notes:pattern.notes.filter(n=>n.channel===channel)
  return copies(notes,rackPeriods(p,{...pattern,notes}),from,Math.min(to,pattern.length),limit)
}
export function rowGhosts(notes:Note[],period:number,from:number,to:number,limit=20000) {
  if(!(period>0)||!notes[0])return []
  return copies(notes,new Map([[notes[0].channel,period]]),from,to,limit)
}

function inside(n:Note,periods:Map<string,number>) {
  return n.start<(periods.get(n.channel)??Infinity)-epsilon
}

// Expand before layer routing and note expression so key switches, slides,
// retriggers, swing, live playback, MIDI, and offline rendering agree.
export function expandedRack(p:Project,patternId?:string):Project {
  if(!p.patterns.some(a=>a.rackLoop?.enabled&&(patternId===undefined||a.id===patternId)))return p
  let budget=500000
  return {...p,patterns:p.patterns.map(pattern=>{
    if(!pattern.rackLoop?.enabled||patternId!==undefined&&pattern.id!==patternId)return pattern
    const periods=rackPeriods(p,pattern)
    const notes=pattern.notes.filter(n=>inside(n,periods))
    const added=copies(notes,periods,0,pattern.length,budget+1)
    budget-=added.length
    if(budget<0)throw new Error('More than 500,000 repeated rack notes. Shorten the pattern or increase loop lengths.')
    const {rackLoop:_,...output}=pattern
    return {...output,notes:notes.concat(added)}
  })}
}

export function burnLoop(p:Project,patternId:string,channels?:Set<string>) {
  const a=p.patterns.find(a=>a.id===patternId)
  if(!a?.rackLoop?.enabled)return
  const periods=rackPeriods(p,a)
  if(channels)for(const key of periods.keys())if(!channels.has(key))periods.delete(key)
  const notes=a.notes.filter(n=>inside(n,periods))
  const added=copies(notes,periods,0,a.length,250001-notes.length,true)
  a.notes=notes.concat(added)
  if(!channels)delete a.rackLoop
  else for(const id of channels)a.rackLoop.points={...a.rackLoop.points,[id]:'off'}
}

export function setRackPoint(pattern:Pattern,id:string,point:LoopPoint) {
  const loop=pattern.rackLoop??{mode:'advanced',points:{},enabled:true}
  pattern.rackLoop={...loop,enabled:true,points:{...loop.points,[id]:point}}
}
