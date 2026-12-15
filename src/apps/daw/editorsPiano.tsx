import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { MoveHorizontal } from 'lucide-react'
import { drag, usePopup, type MenuItem } from './controls'
import { clamp, uid, type Channel, type Note } from './model'
import { inScale, type Scale } from './editorsTools'
import { lassoNotes, matchesNotes, matchingNotes, noteStretchBounds, overlappingNotes, randomSelection,
  stretchNotes, trimNotes, type PathPoint } from './editorsSelectNotes'
import type { MeterMap } from './editorsMeter'
import type { Item } from './editorsTimeline'
import type { EditorProps } from './Editors'

const keyboards=['Classic','Modern','Flat','List'] as const
const labels=['None','All notes','Root notes','Highlighted notes'] as const
type Options={
  items:Item[];all:Item[];selected:Set<string>;select:(next:Set<string>)=>void
  px:number;row:number;enabled:boolean;meter:MeterMap
  write:(next:Note[],group?:string,remove?:Set<string>)=>void
  clear:()=>void
}
const ids=(notes:Note[])=>new Set(notes.map(n=>n.id))
const onlyNotes=(item:Item):item is Note=>'pitch' in item
const channelKind=(c:Channel)=>c.audioClip?'audio':c.voice==='sample'?'sampler':'instrument'
export function usePiano(props:EditorProps&{piano:boolean},settings:Options) {
  const {pattern,channel,project,piano,active,selectChannel,playing}=props
  const {items,all,selected,select,px,row,enabled,write}=settings
  const {menu,message}=usePopup()
  const [auto,locate]=useState(false)
  const [sameType,restrict]=useState(false)
  const channels=useMemo(()=>sameType?project.channels.filter(c=>channelKind(c)===channelKind(channel)):
    project.channels,[project.channels,channel,sameType])
  const [nudge,wheel]=useState(false)
  const [holdNotes,hold]=useState(()=>{
    try{return localStorage.getItem('orion.daw.piano.hold')==='1'}catch{return false}
  })
  const [preview,hear]=useState(true)
  const [left,resize]=useState(true)
  const [keyboard,style]=useState<typeof keyboards[number]>('Classic')
  const [label,names]=useState<typeof labels[number]>('Root notes')
  const [white,whites]=useState(false)
  const [above,swap]=useState(false)
  const [magic,lasso]=useState(false)
  const prior=useRef({pattern:pattern.id,channel:channel.id})
  useEffect(()=>{
    const last=prior.current
    prior.current={pattern:pattern.id,channel:channel.id}
    if(!auto||!piano||last.pattern===pattern.id||last.channel!==channel.id)return
    const used=new Set(pattern.notes.map(n=>n.channel))
    const first=channels.find(c=>used.has(c.id))
    if(first&&first.id!==channel.id)selectChannel(first.id)
  },[auto,piano,channel.id,pattern.id])
  const notes=()=>items.filter(onlyNotes)
  function random(add:boolean){select(randomSelection(notes(),selected,add))}
  function selectItems(allCommands=true):MenuItem[] {
    const current=notes()
    const matching=(check:(n:Note)=>boolean)=>select(ids(current.filter(check)))
    return [
      ...allCommands?[
        {text:'Select all',hint:'⌘A',run:()=>select(ids(current))},
        {text:'Deselect',hint:'⌘D',run:()=>select(new Set())},
        {text:'Invert selection',hint:'⇧I',run:()=>matching(n=>!selected.has(n.id))},
      ]:[],
      {text:'Select one at random',hint:'⇧R',run:()=>random(false)},
      {text:'Select more at random',hint:'⇧M',run:()=>random(true)},
      {text:'Select odd',hint:'⇧O',run:()=>matching(n=>Math.round(n.start)%2===1)},
      {text:'Select muted',run:()=>matching(n=>!!n.muted)},
      {text:'Select overlapping notes',run:()=>select(overlappingNotes(current))},
      {text:'Select stacked notes',run:()=>select(overlappingNotes(current,true))},
      {text:'Magic lasso',checked:magic,run:()=>lasso(!magic)},null,
      ...matchesNotes.map(mode=>({text:'Match '+mode.toLowerCase(),disabled:!selected.size,
        run:()=>select(matchingNotes(current,selected,mode))})),
    ]
  }
  const choose=(e:MouseEvent)=>menu(e,selectItems())
  function trim() {
    const current=notes()
    const next=trimNotes(current,props.range!)
    if(!next.length)return message('Trim selection','Choose a time range that contains notes on this channel.')
    write(next,undefined,ids(current))
    settings.clear()
    select(ids(next))
  }
  const toggleLeft=()=>resize(!left)
  function options(e:MouseEvent) {
    menu(e,[
      {text:'Auto locate channel',checked:auto,run:()=>locate(!auto)},
      {text:'Only show channels of the same type',checked:sameType,run:()=>restrict(!sameType)},
      {text:'Preview notes during playback',checked:preview,run:()=>hear(!preview)},
      {text:'Allow resizing from left',hint:'⌘⌥Home',checked:left,run:toggleLeft},
      {text:'Nudge notes with Shift + wheel',checked:nudge,run:()=>wheel(!nudge)},
      {text:'Click-and-hold note tools',checked:holdNotes,run:()=>{
        hold(!holdNotes)
        try{localStorage.setItem('orion.daw.piano.hold',holdNotes?'0':'1')}catch{/* preference is local to this window */}
      }},
      {text:'Magic lasso',checked:magic,run:()=>lasso(!magic)},null,
      {text:'Swap panels',checked:above,run:()=>swap(!above)},
      ...keyboards.map(k=>({text:k+' keyboard',checked:keyboard===k,run:()=>style(k)})),null,
      ...labels.map(k=>({text:'Labels · '+k,checked:label===k,run:()=>names(k)})),
      {text:'White notes only',checked:white,run:()=>whites(!white)},
    ])
  }
  function labeled(pitch:number,black:boolean,root:number,scale:Scale) {
    if(white&&black)return false
    if(label==='Root notes')return pitch%12===root
    if(label==='Highlighted notes')return inScale(pitch,root,scale)
    return label==='All notes'
  }

  const selection=useMemo(()=>{
    if(!piano||selected.size<2)return
    const notes=all.filter((n):n is Note=>selected.has(n.id)&&onlyNotes(n))
    if(notes.length<2)return
    const bounds=noteStretchBounds(notes)
    if(bounds)return {notes,bounds}
  },[piano,selected,all])
  const [factor,feedback]=useState<number>()
  function stretch(e:PointerEvent,edge?:number) {
    if(!selection||e.button!==0)return
    e.stopPropagation()
    e.preventDefault()
    const {bounds,notes}=selection
    const duration=bounds.end-bounds.start
    const reference=edge!==undefined?Math.max(1e-7,edge-bounds.start):duration
    let last=notes
    const group=uid()
    drag(e,(dx,_dy,ev)=>{
      const quarters=ev.altKey&&edge!==undefined
      const raw=bounds.end+dx/px*duration/reference
      const target=quarters?raw:settings.meter.quantize(raw,ev.altKey?0:props.snap)
      const next=stretchNotes(notes,bounds,target,0,quarters,1/settings.meter.ticksPerStep)
      if(last===next||last[0]!.length===next[0]!.length&&last.at(-1)!.start===next.at(-1)!.start)return
      last=next
      feedback(Math.round(next[0]!.length/notes[0]!.length*100))
      write(next,group)
    },()=>feedback(undefined))
  }
  const optionsEnabled=selection&&(enabled||factor!==undefined)
  const handle=optionsEnabled&&<button type="button" className="daw-ed-stretch" tabIndex={-1}
    title="Stretch selection · Alt for unsnapped timing · Right Shift + drag a note end" aria-label="Stretch selection"
    onPointerDown={e=>stretch(e)} onDoubleClick={e=>e.stopPropagation()}
    style={{left:selection.bounds.end*px+4,top:Math.max(0,selection.bounds.center*row-8)}}>
    <MoveHorizontal size={13}/>{factor!==undefined&&<span>{factor}%</span>}
  </button>

  const path=useRef<{points:PathPoint[];time:number;distance:number}>({points:[],time:0,distance:0})
  const reset=()=>{path.current={points:[],time:0,distance:0}}
  function follow(e:PointerEvent<HTMLDivElement>) {
    if(e.buttons||e.pointerType!=='mouse'||e.shiftKey||e.metaKey||e.altKey||e.ctrlKey)return reset()
    const rect=e.currentTarget.getBoundingClientRect()
    const point={x:e.clientX-rect.left,y:e.clientY-rect.top}
    let {points,time,distance}=path.current
    if(e.timeStamp-time>320||points.length>=200){points=[];distance=0}
    const last=points.at(-1)
    if(last) {
      const travelled=Math.hypot(last.x-point.x,last.y-point.y)
      if(travelled<4)return
      distance+=travelled
    }
    points.push(point)
    path.current={points,time:e.timeStamp,distance}
    if(distance<96||points.length<9||Math.hypot(point.x-points[0]!.x,point.y-points[0]!.y)>clamp(distance*.05,10,25))return
    let area=0
    for(let k=0;k<points.length;k++) {
      const a=points[k]!,b=points[(k+1)%points.length]!
      area+=a.x*b.y-a.y*b.x
    }
    reset()
    if(Math.abs(area)<1200||Math.abs(area)<distance*distance*.025)return
    const next=lassoNotes(notes(),points,px,row)
    if(next.size)select(next)
  }
  return {choose,selectItems,options,random,holdNotes,left,toggleLeft,nudge,toggleNudge:()=>wheel(!nudge),trim,labeled,channels,above,preview:!playing||preview,
    keyboard:keyboard.toLowerCase(),list:()=>style('List'),cycleStyle:()=>style(keyboards[(keyboards.indexOf(keyboard)+1)%keyboards.length]!),
    canStretch:!!optionsEnabled,stretch,handle,
    magic:magic&&active&&enabled&&!selected.size?{onPointerMove:follow,onPointerLeave:reset,onPointerDownCapture:reset}:{}}
}
