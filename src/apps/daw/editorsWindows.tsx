import { useLayoutEffect, useRef, useState, type ComponentType, type MouseEvent } from 'react'
import { Columns2, CopyPlus, Piano, Pin } from 'lucide-react'
import { usePopup } from './controls'
import type { EditorProps } from './Editors'
import type { Note } from './model'
import type { Playhead } from './session'
import { Frame, isPianoPanel, labels, pianoPanels, tilePanels, type PianoPanel, type Windows } from './Windows'

type Shared=Omit<EditorProps,'step'|'active'> & {cursor:Playhead}
type Source={pattern:string;channel:string}
type Bindings=Partial<Record<PianoPanel,Source>>
type Props={
  editor:Shared;win:Windows;enabled:boolean
  Timeline:ComponentType<Shared&{active:boolean;piano?:boolean}>
}

const same=(a:Source|undefined,b:Source)=>a?.pattern===b.pattern&&a.channel===b.channel
// Shared across pin views of the same immutable score. Transport and
// pointer-hint updates should not walk a dense pattern on every render.
const occupancy=new WeakMap<Note[],Set<string>>()
function occupiedChannels(notes:Note[]) {
  const known=occupancy.get(notes)
  if(known)return known
  const used=new Set(notes.map(n=>n.channel))
  occupancy.set(notes,used)
  return used
}
export function PianoWindows({editor,win,enabled,Timeline}:Props) {
  const popup=usePopup()
  const {project,pattern,channel}=editor
  const global={pattern:pattern.id,channel:channel.id}
  const front=isPianoPanel(win.front)?win.front:undefined
  const previous=useRef<{front?:PianoPanel;source:Source}>({front,source:global})
  const selectionChanged=!same(previous.current.source,global)
  const changingWindow=previous.current.front!==front
  const [pins,bind]=useState<Bindings>({})
  const [midi,ownMidi]=useState<PianoPanel>('piano')
  const latest=useRef(editor)
  const activated=useRef<PianoPanel|undefined>(front)
  const clipboard=useRef<Note[]>([])
  const open=pianoPanels.filter(id=>win.order.includes(id))
  const owner=front??(open.includes(midi)?midi:open[0])
  const available=pianoPanels.find(id=>id!=='piano'&&!open.includes(id)&&!pins[id])
  const free=available??pianoPanels.find(id=>id!=='piano'&&!open.includes(id))
  function source(id:PianoPanel) {
    // A new score selected in the rack or browser follows the main editor.
    // A title-bar focus change instead recalls that window's saved score.
    const follows=id===front?(!changingWindow||selectionChanged):
      id==='piano'&&!front&&selectionChanged
    const saved=follows?global:pins[id]??global
    const p=project.patterns.find(a=>a.id===saved.pattern)??pattern
    const c=project.channels.find(c=>c.id===saved.channel)??channel
    return {pattern:p,channel:c}
  }
  const visible=source(front??'piano')
  const requested={pattern:visible.pattern.id,channel:visible.channel.id}
  function select(which:Source) {
    if(which.pattern!==global.pattern)editor.selectPattern(which.pattern)
    if(which.channel!==global.channel)editor.selectChannel(which.channel)
  }
  useLayoutEffect(()=>{
    latest.current=editor
    activated.current=front
    previous.current={front,source:global}
    if(front&&owner!==midi)ownMidi(front)
    if(front&&!same(requested,global))select(requested)
    const id=front??'piano'
    if(!same(pins[id],requested))bind(state=>({...state,[id]:requested}))
  })
  function openRoll(which:Source) {
    if(!free)return
    bind(s=>({...s,[free]:which}))
    win.open(free)
    select(which)
  }
  function tile(id:PianoPanel,stacked=false) {
    if(!tilePanels(win.size,open,stacked))return popup.message('Tile Piano rolls','Enlarge the workspace to fit these editors.')
    win.tile(open,id,stacked)
  }
  return <>{open.map(id=>{
    const {pattern:a,channel:c}=source(id)
    const current={pattern:a.id,channel:c.id}
    const other=a.id!==pattern.id
    const active=enabled&&id===front
    const pinned=id!=='piano'
    const used=occupiedChannels(a.notes)
    const occupied=new Set(open.map(id=>source(id)).filter(row=>row.pattern.id===a.id).map(row=>row.channel.id))
    const next=project.channels.find(ch=>!occupied.has(ch.id)&&used.has(ch.id))
      ??project.channels.find(ch=>ch.id!==c.id&&used.has(ch.id))??c
    const pin=()=>openRoll({pattern:a.id,channel:next.id})
    const create=(e:MouseEvent)=>{
      popup.menu(e,project.channels.map(row=>({
        text:row.name,color:row.color,hint:used.has(row.id)?'Notes':undefined,
        run:()=>openRoll({pattern:a.id,channel:row.id}),
      })))
    }
    const options=(e:MouseEvent)=>{
      const anchor=e.currentTarget
      popup.menu(e,[
        {text:'Open another Piano roll',hint:free?next.name:'4 open',run:pin,disabled:!free},
        {text:'Open channel in new roll…',run:()=>create({...e,currentTarget:anchor,preventDefault:()=>{}}),disabled:!free},
        {text:'Choose pattern…',run:()=>popup.menu({...e,currentTarget:anchor,preventDefault:()=>{}},
          project.patterns.map(row=>({text:row.name,color:row.color,checked:a.id===row.id,run:()=>select({...current,pattern:row.id})})))},
        {text:'Tile Piano rolls',run:()=>tile(id),disabled:open.length<2},
        {text:'Stack Piano rolls',run:()=>tile(id,true),disabled:open.length<2},
        null,
        ...pianoPanels.flatMap(key=>{
          if(!pins[key]&&!open.includes(key))return []
          const view=source(key)
          return [{
            text:labels[key]+' · '+view.channel.name,checked:key===id,
            hint:open.includes(key)?view.pattern.name:'Hidden',run:()=>{
              select({pattern:view.pattern.id,channel:view.channel.id})
              win.open(key)
            },
          }]
        }),
      ])
    }
    const recall=(field:keyof Source,value:string)=>{
      bind(s=>({...s,[id]:{...current,[field]:value}}))
      if(activated.current===id||!activated.current&&!pinned) {
        if(field==='pattern')editor.selectPattern(value)
        else editor.selectChannel(value)
      }
    }
    const focused=(fn:(owner:Shared)=>void)=>{
      if(!other)return fn(editor)
      requestAnimationFrame(()=>{
        if(latest.current.pattern.id===a.id)fn(latest.current)
      })
    }
    return <Frame key={id} id={id} win={win} subtitle={open.length>1||pinned?a.name+' · '+c.name:c.name}
      icon={pinned?<Pin size={12}/>:<Piano size={14}/>} menu={options}
      activate={()=>{activated.current=id;select(current)}} closed={()=>bind(s=>({...s,[id]:undefined}))}
      tools={<>
        {open.length>1&&<button title="Tile Piano rolls · Shift-click to stack" aria-label="Tile Piano rolls"
          onClick={e=>tile(id,e.shiftKey)}><Columns2 size={13}/></button>}
        <button title="Open another Piano roll · Right-click to choose a channel" aria-label="Open another Piano roll"
          disabled={!free} onClick={pin} onContextMenu={create}><CopyPlus size={13}/></button>
      </>}>
      <Timeline piano {...editor} pattern={a} channel={c} active={active} range={other?undefined:editor.range}
        setRange={(range,mode)=>focused(o=>o.setRange?.(range,mode))}
        seek={(step,mode)=>focused(o=>o.seek(step,mode))}
        playEditor={editor.playEditor?mode=>focused(o=>o.playEditor?.(mode)):undefined}
        selectChannel={value=>recall('channel',value)} selectPattern={value=>recall('pattern',value)}
        setMidiScale={id===owner?editor.setMidiScale:undefined}
        pinChannel={free?channel=>openRoll({pattern:a.id,channel}):undefined}
        preview={(pitch,velocity,length,signal,color)=>editor.previewChannel?.(c,pitch,velocity,length,signal,color)}
        hidePlayhead={other&&editor.mode==='pattern'} pianoClipboard={clipboard}/>
    </Frame>
  })}</>
}
