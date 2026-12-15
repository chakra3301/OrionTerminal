import { Repeat } from 'lucide-react'
import { useState, type CSSProperties, type MouseEvent } from 'react'
import { Tool, usePopup } from './controls'
import { meterMap } from './editorsMeter'
import { burnLoop, isRackHit, noteEnd, pointFor, rackPeriod, setRackPoint } from './rackLoops'
import { clamp, type Channel, type LoopPoint, type Note, type Pattern, type Project, type RackLoop } from './model'
import type { Edit } from './project'

type Shared={project:Project;pattern:Pattern;edit:Edit}
const names={steps:'Loop step channels',all:'Loop all channels',advanced:'Advanced looping'} as const
const modes=(Object.keys(names) as (keyof typeof names)[])
const pointNames={off:"Don't loop",bar:'Bar',beat:'Beat',step:'Step'}
const points=Object.keys(pointNames) as (keyof typeof pointNames)[]
const label=(point:LoopPoint)=>typeof point==='number'?Number(point.toFixed(2)):point==='off'?'…':pointNames[point]

export function useRackLoopTools({project:p,pattern:a,edit}:Shared,selected:Set<string>) {
  const {menu}=usePopup()
  const [always,show]=useState(false)
  const [colorful,color]=useState(true)
  const enabled=a.rackLoop?.enabled
  const mode=a.rackLoop?.mode
  function update(newMode?:RackLoop['mode']) {
    edit(d=>{
      const pattern=d.patterns.find(b=>b.id===a.id)!
      const current=pattern.rackLoop??{mode:'steps',points:{},enabled:false}
      if(!newMode)pattern.rackLoop={...current,enabled:!current.enabled}
      else if(current.mode===newMode)pattern.rackLoop={...current,enabled:true}
      else {
        const fields:Record<string,LoopPoint>={}
        if(newMode==='advanced'){
          const rolls=new Set(pattern.notes.filter(n=>!isRackHit(n)).map(n=>n.channel))
          for(const c of p.channels)fields[c.id]=current.enabled?pointFor(current,c.id,!rolls.has(c.id)):'off'
        }
        pattern.rackLoop={mode:newMode,points:fields,enabled:true}
      }
    })
  }
  const options=(e:MouseEvent)=>menu(e,[
    ...modes.map(m=>({text:names[m],checked:m===(mode??'steps'),run:()=>update(m)})), null,
    {text:'Burn selected channels',disabled:!enabled,run:()=>edit(d=>burnLoop(d,a.id,selected))},
    {text:'Burn all looping channels',disabled:!enabled,run:()=>edit(d=>burnLoop(d,a.id))},null,
    {text:'Colorful loop controls',checked:colorful,run:()=>color(!colorful)},
    {text:'Always show advanced controls',checked:always,run:()=>show(!always)},
  ])
  const tool=<Tool title="Loop channels · right-click for options" active={!!enabled}
    onClick={()=>update()} onContextMenu={options}><Repeat size={14}/></Tool>
  return {tool,options,showLoop:!!(always||enabled&&mode==='advanced'),colorful}
}

export function LoopControl({pattern:a,project:p,channel:c,notes,edit,colorful}:Shared&{channel:Channel;notes:Note[];colorful:boolean}) {
  const {menu,rename}=usePopup()
  const point=pointFor(a.rackLoop,c.id,notes.every(isRackHit))
  const set=(value:LoopPoint)=>edit(d=>setRackPoint(d.patterns.find(b=>b.id===a.id)!,c.id,value))
  const end=noteEnd(notes)
  const meter=meterMap(p,a.id)
  const duration=rackPeriod(point,end,meter)
  function context(e:MouseEvent) {
    menu(e,[
      ...points.map(value=>({text:pointNames[value],checked:value===point,run:()=>set(value)})),null,
      {text:'Set to next beat',disabled:!end,run:()=>set(rackPeriod('beat',end,meter))},
      {text:'Set to next bar',disabled:!end,run:()=>set(rackPeriod('bar',end,meter))},
      {text:'Set loop length…',checked:typeof point==='number',run:()=>{
        rename({title:'Loop length in steps',value:String(duration||a.length),save:value=>{
          const n=Number(value)
          if(Number.isFinite(n)&&n>0)set(clamp(n,1/1024,1000000))
        }})
      }},null,
      {text:'Burn to pattern',disabled:!duration||!a.rackLoop?.enabled,run:()=>edit(d=>burnLoop(d,a.id,new Set([c.id])))},
    ])
  }
  return <button className="dw-loop-point" style={{'--dw-loop-color':colorful?c.color:'#8aaab6'} as CSSProperties}
    title={c.name+' loop point'+(duration?' · '+duration+' steps':'')+' · right-click for options'}
    aria-pressed={!!a.rackLoop?.enabled&&point!=='off'} onContextMenu={context}
    onClick={()=>set(points[typeof point==='number'?0:(points.indexOf(point)+1)%4]!)}>
    {label(point)}
  </button>
}
