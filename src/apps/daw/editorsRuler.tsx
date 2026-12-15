import { useMemo, useState, type MouseEvent, type PointerEvent as Pointer } from 'react'
import { ChevronFirst, ChevronLast, Flag, Plus, X } from 'lucide-react'
import { drag, usePopup } from './controls'
import { clamp, uid, type Mode, type TimeMarker } from './model'
import { duplicateItems } from './editorsSelection'
import { orderedRange, sectionAt, inRange, updateItems, type Item } from './editorsTimeline'
import { barFlags, type MeterMap, type ScoreMarker } from './editorsMeter'
import { addFlags, clearChange, markerCapacity, markerText, MarkerDialog, type MarkerEdit } from './editorsMarkerTools'
import { loopMarkers, moveRegion, playlistRegions, type RegionCommand } from './editorsRegions'
import { resizePattern } from './project'
import type { TimeRange } from './audioPlan'
import type { EditorProps } from './Editors'

type Axis={meter:MeterMap;total:number; span?:number; px:number; x:number; width:number; head:number|null; selecting:boolean}
type TimelineProps=Pick<EditorProps,'project'|'pattern'|'range'|'setRange'|'seek'|'edit'|'snap'> & {piano:boolean}
type Commands={select:(ids:Set<string>)=>void; reveal:(step:number)=>void}

export function useRuler(props:TimelineProps,axis:Axis,items:Item[],commands:Commands) {
  const {project,pattern,piano,range,setRange,seek,edit,snap}=props
  const scope=piano ? pattern.id : undefined
  const meter=axis.meter
  const beat=meter.label
  const {head,total,x,px}=axis
  const edgeLimit=Math.min(1e6,piano?total:axis.span??total)
  const {rename,menu,message}=usePopup()
  const [drawing,setDrawing]=useState<TimeRange>()
  const [moving,setMoving]=useState<{id:string;step:number}>()
  const current=range && orderedRange(range.start,range.end,total)
  const visibleRange=drawing ?? current
  const [editor,open]=useState<MarkerEdit>()
  const mode:Mode=piano?'pattern':'song'
  const markers=useMemo(()=>(project.markers??[]).filter(m=>m.pattern===scope)
    .sort((a,b)=>a.step-b.step),[project.markers,scope])
  const at=clamp(head??0,0,total)
  const limited=markerCapacity(project,scope)<=0

  function select(next:TimeRange|undefined) {
    setRange?.(next,mode)
    commands.select(new Set(next?items.filter(i=>inRange(i,next)).map(i=>i.id):[]))
  }
  function jump(time:number) {
    const target=clamp(time,0,Math.max(0,total-1e-7))
    commands.reveal(target)
    seek(target,mode)
  }
  function cycle(direction:number) {
    const target=direction>0 ? markers.find(m=>m.step>at+1e-6)??markers[0] :
      [...markers].reverse().find(m=>m.step<at-1e-6)??markers.at(-1)
    if(target)jump(target.step)
  }
  function move(id:string,step:number) {
    edit(d=>{
      const target=d.markers?.find(m=>m.id===id)
      if (target)target.step=clamp(step,0,1000000)
    })
  }
  function nameMarker(marker?:TimeMarker,step=at) {
    if(!marker && limited)return message('Time markers','A project can hold 1,024 markers.')
    rename({
      title:marker?'Time marker name and color':'Add time marker',
      value:marker?.name??'Marker '+(markers.length+1),
      color:marker?.color??'#edb374',
      save:(name,color)=>{
        const id=marker?.id??uid()
        edit(d=>{
          if (marker) {
            const target=d.markers?.find(m=>m.id===id)
            if (target)Object.assign(target,{name,color})
          } else {
            d.markers??=[]
            d.markers.push({id,name,color,step:clamp(step,0,edgeLimit),pattern:scope})
          }
        })
      },
    })
  }
  function section(start:number) {
    const area=sectionAt(markers,start,total)
    if (area)select(area)
  }
  function addMany(steps:number[]) {
    const flags=addFlags(project,scope,steps)
    if(!flags)return message('Time markers','This would exceed the 1,024-marker limit.')
    if(flags.length)edit(d=>{d.markers=[...d.markers??[],...flags]})
  }
  function signature(kind:MarkerEdit['kind'],marker?:ScoreMarker,step?:number) {
    open({kind,id:marker?.id,step:marker?.step??step??current?.start??at,pattern:scope,end:marker||step!==undefined?undefined:current?.end})
  }
  function loop(step=current?.start??at,marker?:TimeMarker) {
    if(piano)return
    const replacement=loopMarkers(project,step,marker)
    if(!replacement)return message('Song loop','Place the loop within the timeline and the 1,024-marker limit.')
    edit(d=>{d.markers=replacement})
  }
  function arrange(step:number,action:RegionCommand) {
    const plan=moveRegion(project,total,step,action)
    if(typeof plan==='string')return message('Marker region',plan)
    edit(plan.apply)
    setRange?.(undefined,mode)
    commands.select(plan.ids)
    commands.reveal(plan.step)
  }
  function markerMenu(e:MouseEvent,marker?:ScoreMarker,step?:number) {
    const start=marker?.step??step??at
    const clearField=(field:MarkerEdit['kind'])=>edit(d=>{
      const item=d.markers?.find(m=>m.id===marker?.id)
      if(item)clearChange(item,field)
    })
    const region=playlistRegions(markers,total)
    const index=region.findIndex(r=>r.start===start)
    const loopAt=marker?.step??step??current?.start??at
    const target=marker??markers.find(m=>Math.abs(loopAt-m.step)<1e-8)
    const affected=new Set(markers.filter(m=>!current||m.step>=current.start&&m.step<current.end).map(m=>m.id))
    const remove=(ids:Set<string>)=>edit(d=>{d.markers=d.markers?.filter(m=>!ids.has(m.id))})
    menu(e,[
      {text:'Add time marker',hint:'⌥T',disabled:limited,run:()=>nameMarker(undefined,step??at)},
      {text:'Add auto marker',disabled:limited,run:()=>addMany([step??at])},
      {text:'Add markers at selection edges',disabled:!current||limited,run:()=>addMany([current!.start,current!.end])},
      ...[1,2,4,8].map(n=>({
        text:'Add every '+(n>1?n+' bars':'bar')+' in selection',disabled:!current||limited,
        run:()=>addMany(barFlags(meter,current!.start,current!.end,n)),
      })),
      {text:(marker?.signature?'Edit':'Add')+' time signature…',hint:'⇧⌥T',run:()=>signature('signature',marker,step)},
      {text:(marker?.key?'Edit':'Add')+' key signature…',run:()=>signature('key',marker,step)},
      ...piano?[]:[{text:target?'Song loop':'Place song loop',checked:!!target?.songLoop,hint:'⇧T',
        disabled:!target&&limited,run:()=>loop(loopAt,target)}],
      null,
      {text:'Previous marker',hint:'⌥←',disabled:!markers.length,run:()=>cycle(-1)},
      {text:'Next marker',hint:'⌥→',disabled:!markers.length,run:()=>cycle(1)},
      null,
      {text:'Select to next marker',disabled:!setRange||start>=total,run:()=>section(start)},
      {text:'Loop from here to end',disabled:!setRange||start>=total,run:()=>select({start,end:total})},
      ...piano?[{text:'Set pattern end here',disabled:start<1/1024||start===pattern.length,run:()=>edit(d=>resizePattern(d,pattern.id,start))}]:[],
      {text:'Select full timeline',disabled:!setRange,run:()=>select({start:0,end:total})},
      {text:'Clear time selection',disabled:!current,run:()=>select(undefined)},
      null,
      ...(marker ? [
        {text:'Rename and color…',run:()=>nameMarker(marker)},
        {text:'Move to playhead',run:()=>move(marker.id,at)},
        ...piano?[]:[
          {text:'Move content left',disabled:index<=0,run:()=>arrange(start,'left')},
          {text:'Move content right',disabled:index<0||index===region.length-1,run:()=>arrange(start,'right')},
          {text:'Duplicate marker and clips',disabled:index<0||limited,run:()=>arrange(start,'duplicate')},
        ],
        ...marker.key?[{text:'Remove key change',run:()=>clearField('key')}]:[],
        ...marker.signature?[{text:'Remove meter change',run:()=>clearField('signature')}]:[],
        {text:'Delete marker',run:()=>remove(new Set([marker.id]))},
      ] : [
        {text:current?'Delete markers in selection':'Delete all markers',disabled:!affected.size,run:()=>remove(affected)},
        ...markers.map(m=>({text:(m.songLoop?'▾ ':'')+markerText(m),hint:beat(m.step),color:m.color,run:()=>jump(m.step)})),
      ]),
    ])
  }
  function moveMarker(e:Pointer<HTMLButtonElement>,marker:TimeMarker) {
    e.stopPropagation()
    if(e.button===1)return nameMarker(marker)
    if(e.button!==0)return
    if(e.ctrlKey||e.metaKey)return section(marker.step)
    let target=marker.step
    drag(e,(dx,_dy,ev)=>{
      if(Math.abs(dx)<3 && target===marker.step)return
      target=clamp(meter.quantize(marker.step+dx/px,ev.altKey?0:snap),0,edgeLimit)
      setMoving({id:marker.id,step:target})
    },()=>{
      setMoving(undefined)
      if (target===marker.step)jump(target)
      else move(marker.id,target)
    })
  }
  function rulerPointer(e:Pointer<HTMLDivElement>) {
    const element=e.currentTarget
    const left=element.getBoundingClientRect().left
    const position=(clientX:number,alt:boolean)=>clamp(meter.quantize((clientX-left+x)/px,alt?0:snap),0,total)
    const origin=position(e.clientX,e.altKey)
    const markerStep=clamp(meter.quantize((e.clientX-left+x)/px,e.altKey?0:snap),0,edgeLimit)
    const edge=(e.target as HTMLElement).dataset.edge
    if (!setRange || (!edge && !axis.selecting && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button!==2)) {
      const move=(clientX:number,alt:boolean)=>seek(Math.min(position(clientX,alt),Math.max(0,total-1/meter.ticksPerStep)),mode)
      move(e.clientX,e.altKey)
      return drag(e,(_dx,_dy,p)=>move(p.clientX,p.altKey))
    }
    const copy=!!current && !edge && e.shiftKey && e.button===0 && current.start<=origin && origin<current.end
    const anchor=current && edge ? (edge==='left'?current.end:current.start) : origin
    let next:TimeRange|undefined
    let offset=0
    let menuClick=e.button===2&&!edge
    drag(e,(_dx,_dy,ev)=>{
      if(menuClick&&Math.abs(_dx)<3)return
      menuClick=false
      const step=position(ev.clientX,ev.altKey)
      if (copy && current) {
        offset=clamp(step-origin,-current.start,total-current.end)
        next={start:current.start+offset,end:current.end+offset}
      } else next=orderedRange(anchor,step,total)
      setDrawing(next)
    },()=>{
      setDrawing(undefined)
      if(menuClick)return markerMenu({...e,type:'contextmenu',currentTarget:element,preventDefault:()=>e.preventDefault()},undefined,markerStep)
      if (copy && current && next && offset) {
        const copies=duplicateItems(items.filter(i=>inRange(i,current)),offset)
        if (copies.length)edit(d=>updateItems(d,scope??null,copies))
        setRange(next,mode)
        commands.select(new Set(copies.map(c=>c.id)))
      } else if (!edge||next)select(next)
    })
  }

  const controls=<div className="daw-ed-corner">
    <button title="Time markers" aria-label="Time markers" onClick={e=>markerMenu(e)}><Flag size={12}/></button>
    <button title="Add time marker (Alt+T)" aria-label="Add time marker" onClick={()=>nameMarker()}><Plus size={12}/></button>
    <button title="Previous marker (Alt+Left)" aria-label="Previous marker" disabled={!markers.length} onClick={()=>cycle(-1)}><ChevronFirst size={12}/></button>
    <button title="Next marker (Alt+Right)" aria-label="Next marker" disabled={!markers.length} onClick={()=>cycle(1)}><ChevronLast size={12}/></button>
    {current && <button title="Clear time selection" aria-label="Clear time selection" onClick={()=>select(undefined)}><X size={12}/></button>}
  </div>
  const strip=<>
    {editor&&<MarkerDialog project={project} change={editor} close={()=>open(undefined)} save={markers=>edit(d=>{d.markers=markers})}/>}
    {visibleRange && <div className="daw-ed-loop" title={beat(visibleRange.start)+' – '+beat(visibleRange.end)}
      style={{left:visibleRange.start*px-x,width:(visibleRange.end-visibleRange.start)*px}}>
      <i data-edge="left"/><i data-edge="right"/>
    </div>}
    {!!markers.length && <div className="daw-ed-flags">
      {markers.map((m,i)=>{
        const step=moving?.id===m.id?moving.step:m.step
        const left=step*px-x
        if (moving?.id!==m.id && (left < -164 || left>axis.width))return null
        const width=clamp(((markers[i+1]?.step??Infinity)-step)*px-1,10,160)
        return <button type="button" key={m.id} title={(m.songLoop?'Song loop · ':'')+markerText(m)+' · '+beat(step)+' · Double-click to select · Middle-click to rename'} aria-label={'Marker '+m.name}
          className={(moving?.id===m.id?'dragging ':'')+(m.songLoop?'song-loop':'')} style={{left,maxWidth:width,color:m.color}}
          onPointerDown={e=>moveMarker(e,m)} onClick={e=>{if(!e.detail)jump(m.step)}} onDoubleClick={e=>{e.stopPropagation();section(m.step)}}
          onContextMenu={e=>markerMenu(e,m)}>{markerText(m)}</button>
      })}
    </div>}
  </>
  const guides=<>
    {visibleRange && <div className="daw-ed-loop-guide" style={{left:visibleRange.start*px,width:(visibleRange.end-visibleRange.start)*px}}/>}
    {markers.map(m=>{
      const left=(moving?.id===m.id?moving.step:m.step)*px
      return left>=x-1 && left<=x+axis.width ?
        <div key={m.id} className={'daw-ed-flag-line'+(m.songLoop?' song-loop':'')} style={{left,borderColor:m.color}}/>:null
    })}
  </>
  return {controls,strip,guides,rulerPointer,markerCount:markers.length,add:()=>nameMarker(),
    auto:()=>addMany([at]),signature:()=>signature('signature'),loop,cycle,clear:()=>select(undefined)}
}
