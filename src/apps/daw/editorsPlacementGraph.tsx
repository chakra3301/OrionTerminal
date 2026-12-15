import { useMemo, type CSSProperties, type MouseEvent } from 'react'
import { Link, Spline, Unlink } from 'lucide-react'
import { projectedPoints } from './automation'
import { spans } from './automationClips'
import { usePopup } from './controls'
import { AutomationGraph, type GraphTool } from './editorsAutomationGraph'
import { assignPoints, type PlacedAutomation } from './editorsPlacement'
import type { Shape } from './editorsCurves'
import { stepsPerBeat, type Automation, type AutomationPlacement, type Project } from './model'
import type { Edit } from './project'
import './editorsPlacement.css'

type View={
  lane:Automation; name:string; px:number; height:number; width:number; x:number; snap:number
  baseline:number;center:boolean;edit:Edit;focus:()=>void;tool:GraphTool;shape:Shape;slide?:boolean;beat?:number
}
type Piece=View&{clip:AutomationPlacement;start:number;end:number;compact:boolean;passive?:boolean}

function PieceGraph(props:Piece) {
  const {clip,start,end,lane,x,width,height,px,snap,name,baseline,center,edit,focus,tool,shape,compact,passive}=props
  const {message}=usePopup()
  const screen=Math.max(0,start*px-x)
  const widthPx=Math.min(width,end*px-x)-screen
  if(widthPx<=0)return null
  const left=screen+x-start*px
  const scroll=screen+x-clip.start*px+(clip.offset??0)*px
  const points=clip.points??lane.points
  return <div className="daw-placed-graph" style={{left,width:widthPx,height,pointerEvents:passive?'none':undefined}}
    onDoubleClick={e=>e.stopPropagation()} onContextMenu={e=>e.stopPropagation()}
    onPointerDown={e=>{
      if(e.button!==1&&!e.altKey&&!e.ctrlKey&&!e.metaKey)e.stopPropagation()
    }}>
    <AutomationGraph placed lfo={clip.points?clip.lfo:lane.lfo} beat={props.beat} origin={clip.start-(clip.offset??0)} x={scroll} width={widthPx} height={height} px={px} points={points} compact={compact}
      headX={-100} snap={snap} name={name} baseline={baseline} center={center}
      tool={tool} shape={shape} slide={props.slide} focus={focus}
      write={(points,key,slide)=>{
        if(points.length>50000)return message('Automation limit','A source can hold 50,000 points.')
        const next=points.length?points:[{step:0,value:baseline}]
        edit(d=>assignPoints(d,lane.id,clip.id,next,slide),key)
      }}/>
  </div>
}

type ClipProps=View&{
  item:PlacedAutomation; color:string; interactive:boolean; selected:boolean
  context:(e:MouseEvent)=>void; unique:()=>void
}
export function AutomationClipBody({item,color,interactive,selected,context,unique,...view}:ClipProps) {
  const {name,px,height}=view
  const width=item.length*px
  const edit=interactive&&height>=38&&width>=28
  if(width<9)return null
  return <>
    <div className="daw-ed-title" title={name+' · Drag title to move · Double-click to reveal lane'}>
      <span className="daw-ed-label"><button type="button" title={name+' clip menu'} aria-label={name+' clip menu'}
        onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onClick={context}
        onContextMenu={context}><Spline size={11}/></button><span className="daw-ed-name">{name}</span></span>
      {width>=84&&<button type="button" className="daw-placed-link"
        title={item.points?'Unique curve · Reconnect to shared source':'Shared curve · Make unique'}
        onPointerDown={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onClick={unique}>
        {item.points?<Unlink size={10}/>:<Link size={10}/>}
      </button>}
    </div>
    <div className={'daw-placed-body'+(selected?' chosen':'')} style={{'--curve':color} as CSSProperties}>
      <PieceGraph {...view} clip={item} height={Math.max(14,height-17)} start={item.start} end={item.start+item.length}
        compact={!edit} passive={!edit}/>
    </div>
    <i/><b/>
  </>
}

type LaneProps=View&{project:Project;headX:number;compact:boolean}
export function PlacedLaneGraph({project,headX,compact,...view}:LaneProps) {
  const {lane,x,width,px,height}=view
  const pieces=useMemo(()=>spans(project,lane),[project,lane])
  const result=useMemo(()=>{
    try{return {points:projectedPoints(project,lane)}}
    catch(e){return {error:e instanceof Error?e.message:'Automation projection failed.'}}
  },[project,lane])
  return <div className="daw-placed-lane" style={{height}} onClick={view.focus}>
    <AutomationGraph {...view} compact points={result.points??[]} headX={-100} write={()=>{}}/>
    {result.error?<small>{result.error}</small>:!compact&&pieces.map(({from,to,clip})=>
      to*px<=x||from*px>=x+width?null:
      <div className="daw-placed-piece" key={clip.id+'@'+from} style={{left:from*px-x,width:(to-from)*px}}>
        <PieceGraph {...view} beat={stepsPerBeat(project)} clip={clip} start={from} end={to} compact={(to-from)*px<14}/>
      </div>)}
    {!pieces.length&&<small>Muted or unplaced · Right-click the label for options</small>}
    <div className="daw-ed-head" style={{left:headX}}/>
  </div>
}
