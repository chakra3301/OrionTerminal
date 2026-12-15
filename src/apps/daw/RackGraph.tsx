import type { PointerEvent } from 'react'
import { drag } from './controls'
import { clamp, uid, type Note } from './model'
import { cell, drawGraph, graphLabels, graphLevel, graphText, setGraph, type GraphKey } from './rackSteps'
import type { Edit } from './project'

type Props={
  source:Map<number,Note[]>; start:number; width:number; patternId:string; channel:string; edit:Edit
  field:GraphKey; change:(key:GraphKey)=>void
}
const keys=Object.keys(graphLabels) as GraphKey[]
export function RackGraph({source,start,width,patternId,channel,edit,field,change}:Props) {
  const center=field==='pan'||field==='fine'||field==='pitch'
  function paint(e:PointerEvent<HTMLDivElement>){
    if(e.button!==0&&e.button!==2)return
    e.preventDefault()
    const rect=e.currentTarget.getBoundingClientRect()
    const group=uid()
    const reset=e.altKey,scale=e.metaKey||e.ctrlKey,ramp=e.button===2
    const point=(x:number,y:number)=>({
      step:start+clamp(Math.floor((x-rect.left)*width/rect.width),0,width-1),
      value:clamp(1-(y-rect.top)/rect.height,0,1),
    })
    const first=point(e.clientX,e.clientY)
    let previous=first
    let prior=new Set<number>()
    const write=(x:number,y:number)=>{
      const next=point(x,y)
      const values=drawGraph(source,field,ramp||scale?first:previous,next,reset,scale)
      previous=next
      if(!values.size&&!prior.size)return
      edit(d=>{
        const pattern=d.patterns.find(a=>a.id===patternId)!
        const current=pattern.notes.filter(n=>n.channel!==channel||!values.has(cell(n))&&!prior.has(cell(n)))
        for(const index of prior)if(!values.has(index))for(const n of source.get(index)!)current.push(n)
        for(const [index,value] of values) {
          const hits=setGraph(field,source.get(index)!,value,pattern.length)
          for(const n of hits)current.push(n)
        }
        if(current.length<=250000)pattern.notes=current
      },group)
      prior=ramp?new Set(values.keys()):new Set()
    }
    write(e.clientX,e.clientY)
    drag(e,(_,__,ev)=>write(ev.clientX,ev.clientY))
  }
  return <div className="dw-graph">
    <section className="dw-graph-fields">
      {keys.map(key=><button key={key} aria-pressed={key===field} onClick={()=>change(key)}
        title={'Step '+graphLabels[key].toLowerCase()}>{graphLabels[key]}</button>)}
    </section>
    <div className={center?'center':''} onPointerDown={paint} onContextMenu={e=>e.preventDefault()}
      aria-label={graphLabels[field]+' graph'} role="group">
      {Array.from({length:width},(_,i)=>{
        const notes=source.get(start+i)
        const v=notes?graphLevel(field,notes):0
        const initial=center?.5:0
        return <span key={i} className={notes?.every(n=>n.muted)?'muted':''}
          title={notes?'Step '+(start+i+1)+' · '+graphText(field,notes):'Step '+(start+i+1)}>
          {notes&&<i className={v<initial?'down':''} style={{height:Math.abs(v-initial)*100+'%',bottom:Math.min(initial,v)*100+'%'}}/>}
        </span>
      })}
    </div>
    <small>Right-drag ramp · ⌥ reset · ⌘ adjust all</small>
  </div>
}
