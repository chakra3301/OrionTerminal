import { clamp, makePattern, uid, type Note, type Pattern, type Project } from './model'
import type { TimeRange } from './audioPlan'
import { tempoMap, type TempoMap } from './tempo'
import { switches } from './routingLayers'
import { compose, orders, settings } from './editorsCompose'
import { meterMap, type MeterMap } from './editorsMeter'
import { keyContext } from './editorsGrid'
import { drawProperty, propertyLevel } from './editorsParameters'
import { intervals, levelParameter, readScript, type Script, type ScriptStep, type Values } from './editorsScriptData'
import { duplicateItems, timeSpan } from './editorsSelection'
import { fitPitch, inScale, type Scale } from './editorsTools'

const limit=40000
const overflow='Reduce the selection or number of repetitions. A script can process up to 40,000 notes per operation.'
const minimum=1e-7
const compare=(a:Note,b:Note)=>a.start-b.start||a.pitch-b.pitch
const order=(a:number,b:number)=>((a%b)+b)%b
function dice(seed:number) {
  let state=seed>>>0
  return ()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296)
}
export type ScriptInput={
  project:Project;pattern:Pattern;notes:Note[];selected:boolean;channel:string;range?:TimeRange;root:number;scale:Scale
  color:number;follow:boolean
}
type Score=ScriptInput&{meter:MeterMap;clock:TempoMap;span:TimeRange}
function tonal(score:Score,step:number) {
  const {root,scale}=keyContext(score.meter,step,score.root,score.scale,score.follow)
  return {root,scale:scale==='Chromatic'?'Major' as const:scale}
}
function filtered(notes:Note[],filter:Values,seed:number) {
  const random=dice(seed)
  const min=filter.soft!/100,max=filter.loud!/100,offset=filter.offset!-1
  let position=0
  return notes.filter((n,iNote)=>{
    if(n.pitch<filter.low!||n.pitch>filter.high!||n.velocity<min||n.velocity>max)return false
    if(filter.shortest&&n.length<filter.shortest||filter.longest&&n.length>filter.longest)return false
    if(filter.voice) {
      const lower=notes[iNote-1]?.start===n.start,higher=notes[iNote+1]?.start===n.start
      if(![true,!higher,!lower,higher&&lower,!higher&&!lower,higher||lower][filter.voice])return false
    }
    if(filter.color&&filter.color!==(n.color??0)+1)return false
    const i=position++-offset
    return i>=0&&!(i%filter.every!)&&random()*100<filter.chance!
  })
}
export function euclidean(slots:number,pulses:number,rotate:number) {
  const count=Math.min(slots,pulses)
  return Array.from({length:slots},(_,i)=>order((i-rotate)*count,slots)<count)
}
function rhythm(score:Score,notes:Note[],v:Values) {
  const {meter,span,channel,color}=score
  const hits=euclidean(v.slots!,v.pulses!,v.rotate!)
  const out:Note[]=[]
  let index=0,cursor=0
  for(let start=span.start;start<span.end-minimum;) {
    const local=meter.at(start)
    const duration=v.period===3?span.end-span.start:v.period===2?local.beat:v.period===1?2*local.bar:local.bar
    if(duration<=0)return null
    const interval=duration/hits.length
    let accent=true
    for(const [i,hit] of hits.entries()) {
      if(!hit)continue
      const time=start+(i+(i%2)*v.swing!/100)*interval
      if(time>=span.end-minimum)break
      if(out.length>=limit)return null
      while(cursor+1<notes.length&&notes[cursor+1]!.start<=time)cursor++
      const source=v.source&&notes.length?notes[v.source===1?index%notes.length:cursor]:undefined
      const velocity=clamp(v.velocity!/100*(source?.velocity??1)+(accent?v.accent!/100:0),.01,1)
      out.push({
        id:uid(),start:time,channel:source?.channel??channel,pitch:source?.pitch??v.pitch!,color:source?.color??color,
        length:Math.min(span.end-time,interval*v.gate!/100),velocity,
      })
      index++
      accent=false
    }
    start+=duration
  }
  return out
}

function echo(score:Score,notes:Note[],v:Values,random:()=>number) {
  if(notes.length*(v.repeats!+1)>limit)return null
  const out:Note[]=[]
  for(const n of notes) {
    const group=v.group?n.group??uid():n.group
    out.push({...n,group})
    let time=n.start
    let distance=intervals[v.interval!]!*score.meter.at(time).beat
    for(let i=1;i<=v.repeats!;i++) {
      const pitch=n.pitch+i*v.pitch!
      const velocity=n.velocity*(v.decay!/100)**i
      time+=distance
      if(pitch<0||pitch>127||velocity<.001||distance<minimum*100)break
      const jitter=distance*(random()-.5)*v.scatter!/100
      distance*=v.rate!/100
      out.push({...n,id:uid(),group,start:time+jitter,pitch,velocity:Math.min(1,velocity),
        length:Math.min(n.length,distance*v.gate!/100),pan:clamp((n.pan??0)+(i%2?1:-1)*v.pan!/100,-1,1)})
    }
  }
  return out
}
function stack(score:Score,notes:Note[],v:Values) {
  const count=v.voices!
  if(notes.length*count>limit)return null
  const out:Note[]=[]
  for(const n of notes) {
    const group=v.group?n.group??uid():n.group
    const {root,scale}=tonal(score,n.start)
    let pitch=n.pitch
    const made=new Set<number>()
    const inversion=clamp(v.inversion!,1-count,count-1)
    for(let i=0;i<count;i++) {
      if(i) {
        if(v.type===0) {
          for(let degree=0;degree<2;degree++) {
            do{pitch++}while(!inScale(pitch,root,scale))
          }
        } else pitch+=v.type===1?7:v.type===2?12:v.interval!
      }
      const key=pitch+(i<inversion?12:i>=count+inversion?-12:0)
      if(key<0||key>127||made.has(key))continue
      made.add(key)
      out.push({...n,id:i?uid():n.id,pitch:key,group,
        velocity:clamp(n.velocity*(v.decay!/100)**i,.001,1),pan:clamp((n.pan??0)+(2*i/(count-1)-1)*v.pan!/100,-1,1)})
    }
  }
  return out
}

function perform(score:Score,notes:Note[],stage:ScriptStep,seed:number):Note[]|null {
  const {tool,values:v}=stage
  const {span,clock,meter}=score
  const random=dice(seed),jitter=()=>random()*2-1
  switch(tool) {
    case 'Euclidean':return rhythm(score,notes,v)
    case 'Fill each':{
      const out:Note[]=[]
      const groups:Note[][]=[]
      if(v.source)for(const n of notes) {
        const chord=groups.at(-1)
        if(!chord||v.source===1||chord[0]!.start!==n.start)groups.push([n])
        else chord.push(n)
      }
      let position=0
      for(let start=span.start;start<span.end-minimum;){
        const local=meter.at(start)
        const interval=local.beat*intervals[v.interval!]!
        const end=Math.min(local.next,span.end)
        for(let k=0;start+k*interval<end-minimum;k++) {
          const at=start+(k+(k%2)*v.swing!/100)*interval
          const i=position++
          if(i>=limit)return null
          if(at>=end||random()*100>=v.chance!)continue
          const source=groups.length?groups[i%groups.length]!:[undefined]
          if(source.length+out.length>limit)return null
          for(const n of source) {
            const velocity=clamp(v.velocity!/100*(n?.velocity??1)+(i%v.accent!?0:v.boost!/100),.001,1)
            out.push({...n,id:uid(),group:undefined,channel:n?.channel??score.channel,pitch:n?.pitch??v.pitch!,
              color:n?.color??score.color,start:at,length:Math.min(span.end-at,interval*v.gate!/100),velocity})
          }
        }
        if(end<=start)return null
        start=end
      }
      return out
    }
    case 'Extract voice':{
      const out:Note[]=[]
      const voices=new Map<string,Note[]>()
      function extract(group:Note[]){
        group.sort((a,b)=>a.pitch-b.pitch)
        for(let i=0;i<group.length;i++){
          const n=group[i]!,bottom=!i,top=i===group.length-1
          if([top,bottom,!bottom&&!top,bottom||top,bottom&&top][v.voice!])
            out.push({...n,pitch:clamp(n.pitch+v.octaves!*12,0,127)})
        }
        group.length=0
      }
      for(const n of notes) {
        const key=n.channel+':'+(v.color?n.color??0:0)
        const group=voices.get(key)??[]
        if(group.length&&clock.time(n.start)-clock.time(group[0]!.start)>v.tolerance!/1000+1e-8)extract(group)
        group.push(n)
        voices.set(key,group)
      }
      for(const group of voices.values())extract(group)
      return out
    }
    case 'Stack':return stack(score,notes,v)
    case 'Note repeater':return echo(score,notes,v,random)
    case 'Flam':case 'Strum':case 'Arpeggiator':{
      const first=notes[0]?.start??span.start
      const bpm=clock.bpm(first)
      const signature=meter.at(first).signature
      const s=settings(tool==='Arpeggiator'?'Arpeggiate':tool,1,score.root,score.scale,false,{signature,bpm})
      s.seed=seed
      if(tool==='Flam') {
        if(notes.length*2>limit)return null
        s.milliseconds=v.delay!
        s.levels=v.velocity!
        s.before=!!v.ahead
        s.group=!!v.group
      } else if(tool==='Strum') {
        s.order=orders[v.order!]!
        s.spread=v.spread!*bpm/15000
        s.endSpread=v.release!*bpm/15000
        s.timeCurve=v.curve!
        s.amount=v.velocity!
        s.timing=v.time!*bpm/15000
        s.ahead=!!v.ahead
        s.trim=!!v.trim
      } else {
        s.order=orders[v.order!]!
        s.interval=intervals[v.interval!]!*s.beat
        s.rotation=v.rotate!
        s.octaves=v.octaves!
        s.repeats=v.repeats!
        s.accent=v.accent!
        s.gate=v.gate!
        s.swing=v.swing!
        s.groupChops=!!v.group
        if(notes.reduce((total,n)=>total+Math.ceil(n.length/s.interval),0)>limit*4)return null
      }
      return compose(notes,s,score.channel,score.pattern.length,undefined,span)
    }
    case 'Humanize':case 'Randomize':{
      const vary=tool==='Randomize'
      let previous=-1,noise=0
      return notes.map(n=>{
        if(!v.together||n.start!==previous)noise=jitter()
        previous=n.start
        const seconds=clock.time(n.start)+noise*v.time!/1000
        const start=Math.max(0,clock.step(Math.max(0,seconds)))
        const duration=Math.max(minimum,n.length*(1+jitter()*v.length!/100)-(v.trim?start-n.start:0))
        const next={...n,start,length:duration,velocity:clamp(n.velocity+jitter()*v.velocity!/100,.001,1)}
        if(v.pan)next.pan=clamp((n.pan??0)+jitter()*v.pan/100,-1,1)
        if(v.detune)next.fine=clamp((n.fine??0)+Math.round(jitter()*v.detune),-1200,1200)
        if(vary&&v.pitch) {
          const {root,scale}=tonal(score,n.start)
          const shifted=clamp(n.pitch+Math.round(jitter()*v.pitch),0,127)
          next.pitch=v.scale?fitPitch(shifted,root,scale):shifted
        }
        if(vary&&v.colors)next.color=Math.floor(random()*v.colors)
        return next
      })
    }
    case 'Play to end':{
      const next=new Map<string,number>()
      const out:Note[]=[]
      for(let i=notes.length-1;i>=0;) {
        const start=notes[i]!.start
        let j=i
        for(;j>=0&&Math.abs(notes[j]!.start-start)<1e-8;j--) {
          const n=notes[j]!
          const lane=n.channel+':'+(n.color??0)+(v.to===2?':'+n.pitch:'')
          const end=v.to===3?meter.at(start).next:v.to?next.get(lane)??span.end:span.end
          const tail=v.tail!*clock.bpm(end)/15000
          out.push({...n,length:Math.max(minimum,(end-n.start)*v.gate!/100+tail)})
        }
        for(;i>j;i--) {
          const n=notes[i]!
          next.set(n.channel+':'+(n.color??0)+(v.to===2?':'+n.pitch:''),start)
        }
      }
      return out
    }
    case 'Map levels':{
      const control=levelParameter(v.control!)
      const first=notes[0]?.start??0
      const span=Math.max(minimum,(notes.at(-1)?.start??first)-first)
      return notes.map(n=>{
        const pos=((n.start-first)/span)**(2**(v.curve!/50))
        const level=(v.start!+(v.end!-v.start!)*pos)/100
        const old=propertyLevel(n,control)
        const next={...n}
        drawProperty(next,control,v.mode===1?old+level:v.mode===2?old*level:level)
        return next
      })
    }
    case 'Quantize':return notes.map(n=>{
      const local=meter.at(n.start)
      const interval=intervals[v.interval!]!*local.beat
      const index=Math.round((n.start-local.start)/interval)
      const target=Math.min(local.next,local.start+(index+(index%2)*v.swing!/100)*interval)
      const start=n.start+(target-n.start)*v.strength!/100
      const length=n.length+(Math.max(1,Math.round(n.length/interval))*interval-n.length)*v.duration!/100
      const {root,scale}=tonal(score,start)
      const pitch=clamp(n.pitch+v.transpose!,0,127)
      return {...n,start,length,pitch:v.scale?fitPitch(pitch,root,scale):pitch}
    })
    case 'Rotate notes':return notes.map((n,index)=>{
      const i=order(index-v.amount!,notes.length)
      const from=notes[v.reverse?notes.length-i-1:i]!
      if(v.target===3)return {...from,id:n.id,channel:n.channel,start:n.start,length:n.length,group:n.group}
      if(v.target===2)return {...n,length:from.length}
      if(v.target===1)return {...n,velocity:from.velocity}
      return {...n,pitch:from.pitch}
    })
  }
}

export function scriptScore(input:ScriptInput,script:Script) {
  const {project:p,notes,pattern,channel,selected}=input
  const span=(selected?timeSpan(notes):input.range)??{start:0,end:pattern.length}
  if(!(span.end>span.start))return 'Choose a longer time range.'
  const triggers=new Map<string,Set<number>>()
  for(const rack of p.layers??[])if(rack.enabled)triggers.set(rack.source,switches(rack))
  const candidates=notes.filter(n=>!n.muted&&!n.slide&&n.velocity>0&&!triggers.get(n.channel)?.has(n.pitch)&&
    (selected||!input.range||n.start>=span.start&&n.start<span.end))
  const original=filtered(candidates.sort(compare),script.filter,script.seed)
  const meter=meterMap(p,pattern.id)
  const counts:number[]=[]
  let next=original
  if(next.length>limit)return overflow
  try {
    const score={...input,channel,span,meter,clock:tempoMap(p,'pattern',pattern.id)}
    for(const [i,stage] of script.steps.entries()) {
      if(!stage.bypass) {
        const out=perform(score,next,stage,script.seed+i*3571)
        if(!out||out.length>limit)return overflow
        if(out.some(n=>![n.start,n.length,n.pitch,n.velocity].every(Number.isFinite)||n.length<minimum||n.start<0||
          n.start>1000000||n.length>1000000||n.pitch<0||n.pitch>127))return 'This script exceeds the note or time limits.'
        next=out.sort(compare)
      }
      counts.push(next.length)
    }
  } catch(e) {return e instanceof Error?e.message:'Unable to preview this selection.'}
  // A copied hit is independent of the source step's retrigger group.
  const previous=new Map(original.map(n=>[n.id,n]))
  next=next.map(n=>{
    if(!n.rackStep||previous.get(n.id)===n)return n
    const item={...n}
    delete item.rackStep
    return item
  })
  const result=next.length?timeSpan(next):undefined
  const view={start:Math.min(span.start,result?.start??Infinity),end:Math.max(span.end,result?.end??0)}
  return {original,next,span:view,counts}
}

export type ScriptResult=Exclude<ReturnType<typeof scriptScore>,string>
export type ScriptMode='Replace'|'Layer'|'New pattern'
const lastKey='orion.daw.script.last.1'
let recent:{script:Script;mode:ScriptMode}|undefined
export function rememberScript(script:Script,mode:ScriptMode) {
  recent={script,mode}
  try{localStorage.setItem(lastKey,JSON.stringify(recent))}catch{/* Keep the session copy. */}
}
export function recentScript() {
  if(recent)return recent
  try {
    const data=JSON.parse(localStorage.getItem(lastKey)??'null')
    if(!data||!['Replace','Layer','New pattern'].includes(data.mode))return
    return recent={script:readScript(data.script),mode:data.mode as ScriptMode}
  } catch {return}
}
export function scriptPlan(input:ScriptInput,result:ScriptResult,script:Script,mode:ScriptMode) {
  const {project,channel}=input
  if(!result.next.length)return 'There are no matching notes. Adjust the input filter or add a generator.'
  const remove=new Set(mode==='Replace'?result.original.map(n=>n.id):[])
  if(project.patterns.reduce((sum,p)=>sum+p.notes.length,result.next.length-remove.size)>250000)
    return 'The result would exceed 250,000 notes. Reduce the selection.'
  if(mode==='Replace')return {next:result.next,remove}
  if(mode==='New pattern'&&project.patterns.length>=1024)return 'This project already has 1,024 patterns.'
  const next=duplicateItems(result.next,mode==='New pattern'?-result.span.start:0) as Note[]
  for(const n of next)delete n.rackStep
  if(mode==='Layer')return {next,remove}
  const created=makePattern(project.patterns.length+1,clamp(result.span.end-result.span.start,1/1024,1e6))
  created.name=script.name.trim()||'Piano roll script'
  created.color=project.channels.find(c=>c.id===channel)?.color??created.color
  created.notes=next
  return {next,remove,created}
}
