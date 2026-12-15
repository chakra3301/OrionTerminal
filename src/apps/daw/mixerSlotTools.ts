import { useEffect, useRef, type CSSProperties, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react'
import { type MenuItem, usePopup } from './controls'
import { effects, type Edit } from './project'
import type { Effect, Project } from './model'
import { deleteSlot, firstGap, insertSlot, orderEffect, slotCount, transferEffect, type ClipboardEffect, type Location } from './mixerSlots'
import { effectInstance } from './wrapperInstance'

const kind='application/x-orion-mixer-slot'
type Args={p:Project;index:number;edit:Edit;focus:(i:number)=>void;editing:number|null;setEditing:(i:number|null)=>void;recording:boolean}
const pluginName=(fx:Effect)=>fx.native?.name??effects[fx.type]
export function slotName(fx:Effect|null|undefined,slot:number){
  return fx?.name??(fx?pluginName(fx):'Slot '+(slot+1))
}
export function slotTint(fx:Effect|null|undefined){
  return fx?.color?{'--dw-slot-tint':fx.color} as CSSProperties:undefined
}
function hit(element:Element,index:number){
  const strip=element.closest<HTMLElement>('[data-strip]'),row=element.closest<HTMLElement>('[data-daw-slot]')
  if(!strip&&!row)return
  return {strip,row,insert:strip?+strip.dataset.strip!:index,slot:row?+row.dataset.dawSlot!:-1}
}

// Reference identity tracks the original bus if the whole track is moved
// after copying. Parameter values remain frozen at copy time.
function locate(p:Project,source:ClipboardEffect){
  const id=effectInstance(source.effect)
  for(const [insert,t] of p.inserts.entries())for(const [slot,fx] of t.effects.entries())
    if(fx&&effectInstance(fx)===id)return {...source,insert,slot}
}

export function useMixerSlots({p,edit,index,focus,editing,setEditing,recording}:Args){
  const {message,rename}=usePopup()
  const root=useRef<HTMLDivElement>(null)
  const copied=useRef<ClipboardEffect|undefined>(undefined)
  const drag=useRef<ClipboardEffect|undefined>(undefined)
  const marked=useRef<HTMLElement|undefined>(undefined)
  const last=useRef(-Infinity)
  function clear(){
    if(marked.current)delete marked.current.dataset.mixDrop
    marked.current=undefined
  }
  function end(){
    clear()
    drag.current=undefined
  }
  function label(insert:number,slot:number){
    const fx=p.inserts[insert]?.effects[slot]
    if(!fx)return
    focus(insert)
    rename({title:'Rename and color effect',value:slotName(fx,slot),color:fx.color??'#758993',save:(name,color)=>edit(d=>{
      const row=d.inserts[insert]?.effects[slot]
      if(!row)return
      if(name===pluginName(row))delete row.name
      else row.name=name
      row.color=color
    })})
  }
  function reveal(insert:number,slot:number){
    requestAnimationFrame(()=>{
      const area=root.current
      if(!area)return
      const panel=area.querySelector('.dw-fx-list')
      const stack=area.querySelector('[data-strip="'+insert+'"] .dw-strip-fx')
      for(const parent of [panel,stack]){
        const row=parent?.querySelector('[data-daw-slot="'+slot+'"]')
        if(!parent||!row)continue
        const bounds=parent.getBoundingClientRect(),item=row.getBoundingClientRect()
        if(item.top<bounds.top)parent.scrollTop+=item.top-bounds.top
        else if(item.bottom>bounds.bottom)parent.scrollTop+=item.bottom-bounds.bottom
      }
    })
  }
  function shift(insert:number,slot:number,amount:number){
    const to=slot+amount
    if(recording||to<0||to>=slotCount||!p.inserts[insert]?.effects[slot])return
    edit(d=>orderEffect(d,{insert,slot},to))
    if(index===insert)reveal(insert,to)
    if(index===insert&&editing!==null){
      if(editing===slot)setEditing(to)
      else if(editing===to)setEditing(slot)
    }
  }
  useEffect(()=>{
    const node=root.current
    if(!node)return
    function wheel(e:WheelEvent){
      if(!e.shiftKey||e.ctrlKey||e.metaKey||!(e.deltaY||e.deltaX)||!(e.target instanceof Element))return
      const target=hit(e.target,index)
      if(!target?.row||!p.inserts[target.insert]?.effects[target.slot]||e.target.closest('.dw-knob,.dw-light'))return
      e.preventDefault()
      e.stopPropagation()
      const now=performance.now()
      if(now-last.current<110)return
      last.current=now
      shift(target.insert,target.slot,Math.sign(e.deltaY||e.deltaX))
    }
    node.addEventListener('wheel',wheel,{capture:true,passive:false})
    return ()=>node.removeEventListener('wheel',wheel,true)
  })
  function transfer(source:ClipboardEffect,to:Location,copy:boolean){
    if(recording)return
    const result=transferEffect(p,source,to,copy)
    if(typeof result==='string')return message(copy?'Copy effect':'Move effect',result)
    edit(result)
    if(editing!==null)setEditing(null)
    focus(to.insert)
    reveal(to.insert,to.slot)
  }
  function paste(to:Location){
    if(!copied.current)return
    const source=locate(p,copied.current)
    if(!source)return message('Paste effect','The source track or effect is no longer available. Copy an effect from this project first.')
    transfer(source,to,true)
  }
  function items(insert:number,slot:number):MenuItem[]{
    const loc={insert,slot},rows=p.inserts[insert]!.effects,fx=rows[slot]
    const gap=firstGap(rows,slot)
    const copy=copied.current
    const after=rows.some((row,i)=>i>slot&&!!row)
    const result:MenuItem[]=[null]
    if(fx){
      result.push(
        {text:'Rename and color…',hint:'Shift+Right-click',color:fx.color,run:()=>label(insert,slot)},
        ...(fx.name||fx.color?[{text:'Reset name and color',run:()=>edit(d=>{
          const item=d.inserts[insert]!.effects[slot]!
          delete item.name
          delete item.color
        })}]:[]),
        {text:'Copy effect',run:()=>{copied.current={...loc,effect:fx}}},
        {text:'Duplicate effect',disabled:recording||gap<0,run:()=>transfer({...loc,effect:fx},{insert,slot:slot+1},true)}
      )
    }
    if(copy)result.push({text:'Paste effect',hint:slotName(copy.effect,copy.slot).slice(0,22),disabled:recording||gap<0,run:()=>paste(loc)})
    if(fx||after)result.push(
      {text:'Slot',children:[
        {text:'Insert empty slot above',disabled:recording||!fx||gap<0,run:()=>{edit(d=>insertSlot(d,loc));setEditing(null)}},
        {text:'Delete slot and shift up',disabled:recording,run:()=>{edit(d=>deleteSlot(d,loc));setEditing(null)}},
      ]}
    )
    return result.length>1?result:[]
  }
  function start(e:DragEvent,source:ClipboardEffect){
    if(recording)return e.preventDefault()
    drag.current=source
    e.dataTransfer.setData(kind,'effect')
    e.dataTransfer.effectAllowed='copyMove'
    e.stopPropagation()
  }
  function hover(e:DragEvent,drop=false){
    const source=drag.current
    if(!source||!e.dataTransfer.types.includes(kind))return
    e.preventDefault()
    e.stopPropagation()
    clear()
    const target=hit(e.target as Element,index)
    if(!target||recording)return
    const {row,insert,strip}=target,rows=p.inserts[insert]?.effects
    if(!rows)return
    const same=insert===source.insert
    const copy=same?e.altKey||e.ctrlKey||e.metaKey:!e.shiftKey
    const where=row??strip!
    if(!drop&&row&&row.parentElement){
      const panel=row.parentElement,box=panel.getBoundingClientRect()
      if(e.clientY<box.top+10)panel.scrollTop-=7
      else if(e.clientY>box.bottom-10)panel.scrollTop+=7
    }
    let slot=row?target.slot:firstGap(rows)
    let side='copy'
    if(row&&rows[slot]){
      const box=row.getBoundingClientRect()
      const after=e.clientY>=box.top+box.height/2
      side=after?'after':'before'
      if(after)slot++
      if(!copy&&same&&slot>source.slot)slot--
    }
    const blocked=slot<0||slot>=slotCount||((copy||!same)&&firstGap(rows,slot)<0)
    e.dataTransfer.dropEffect=blocked?'none':copy?'copy':'move'
    if(drop){
      end()
      if(blocked)return message(copy?'Copy effect':'Move effect','There is no free slot at or below this position.')
      if(!copy&&same&&source.slot===slot)return
      transfer(source,{insert,slot},copy)
    }else{
      marked.current=where
      where.dataset.mixDrop=blocked?'blocked':side
    }
  }
  function button(insert:number,slot:number){
    const fx=p.inserts[insert]?.effects[slot]
    return fx?{
      draggable:!recording,
      onDragStart:(e:DragEvent)=>start(e,{insert,slot,effect:fx}),
      onDragEnd:end,
      onKeyDown:(e:KeyboardEvent)=>{
        if(e.key!=='F2')return
        e.stopPropagation()
        e.preventDefault()
        label(insert,slot)
      },
      onAuxClick:(e:MouseEvent)=>{
        if(e.button===1){e.preventDefault();label(insert,slot)}
      }
    }:undefined
  }
  return {items,label,button,shift,reveal,area:{
    ref:root,onDragOverCapture:(e:DragEvent)=>hover(e),onDropCapture:(e:DragEvent)=>hover(e,true),
    onDragLeaveCapture:(e:DragEvent)=>{
      if(marked.current&&e.target instanceof Element&&marked.current.contains(e.target)&&
        (!(e.relatedTarget instanceof Node)||!marked.current.contains(e.relatedTarget)))clear()
    }
  }}
}
