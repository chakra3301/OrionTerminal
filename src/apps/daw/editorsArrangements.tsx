import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { ChevronDown, Combine, X } from 'lucide-react'
import { usePopup } from './controls'
import { arrangementName, extractArrangement } from './editorsArrangement'
import { blendPlan, defaultBlend, type Blend } from './editorsBlend'
import { beatLabel } from './editorsTimeline'
import './editorsBlend.css'
import { timeSpan } from './editorsSelection'
import type { TimeRange } from './audioPlan'
import type { Project } from './model'
import {
  activeArrangement, arrangements, createArrangement, removeArrangement, renameArrangement,
  switchArrangement, type Edit,
} from './project'

type PickerProps={
  project:Project;edit:Edit;selected:Set<string>;range?:TimeRange;cursor:number
  merged:(selected:Set<string>,step:number)=>void;recording?:boolean
}
export function ArrangementPicker(props:PickerProps) {
  const {project,edit,selected,range}=props
  const [blend,setBlend]=useState(false)
  const {menu,rename,message}=usePopup()
  const current=activeArrangement(project)
  const changeName=()=>rename({title:'Rename arrangement',value:current.name,save:name=>{
    if(name!==current.name)edit(d=>renameArrangement(d,current.id,name))
  }})
  function open(e:MouseEvent<HTMLButtonElement>) {
    if(e.shiftKey)return changeName()
    const anchor=e.currentTarget
    const list=arrangements(project)
    const create=(clone:boolean)=>rename({
      title:clone?'Clone arrangement':'New arrangement',
      value:arrangementName(list.map(a=>a.name),clone?current.name:undefined),
      save:name=>edit(d=>{createArrangement(d,name,clone)}),
    })
    const full=list.length>=32
    const extract=(ids?:Set<string>)=>{
      const area=ids?timeSpan(project.clips.filter(c=>ids.has(c.id))):range
      if(!area)return message('New arrangement','Select pattern or audio clips to copy.')
      const plan=extractArrangement(project,area,ids)
      if(typeof plan==='string')return message('New arrangement',plan)
      rename({title:ids?'New arrangement from selected clips':'New arrangement from time selection',
        value:arrangementName(list.map(a=>a.name),current.name),save:name=>edit(d=>plan(d,name))})
    }
    menu(e,[
      ...list.map(({id,name},i)=>({
        text:name,hint:String(i+1),checked:id===current.id,
        run:()=>{if(id!==current.id)edit(d=>switchArrangement(d,id))},
      })),null,
      {text:'New arrangement…',disabled:full,hint:full?'32 max':undefined,run:()=>create(false)},
      {text:'Clone arrangement…',disabled:full,run:()=>create(true)},
      {text:'New from time selection…',disabled:full||!range,run:()=>extract()},
      {text:'New from selected clips…',disabled:full||!selected.size,run:()=>extract(selected)},
      {text:'Merge with…',disabled:list.length===1||props.recording,run:()=>setBlend(true)},
      {text:'Rename arrangement…',run:changeName},
      {text:'Delete arrangement…',disabled:list.length===1,run:()=>menu({...e,currentTarget:anchor,preventDefault:()=>e.preventDefault()},[
        {text:'Cancel',run:()=>{}},
        {text:'Delete “'+current.name+'”',run:()=>edit(d=>removeArrangement(d,current.id))},
      ])},
    ])
  }
  return <><button type="button" className="daw-ed-arrangement" aria-label="Playlist arrangements" aria-haspopup="menu"
    title={current.name+' · Select or manage arrangements · Shift-click to rename'} onClick={open} onContextMenu={open}>
    <span>{current.name}</span><ChevronDown size={11}/>
  </button>
    {blend&&!!project.alternates?.length&&<BlendDialog {...props} close={()=>setBlend(false)}/>}
  </>
}

function BlendDialog({project,range,cursor,edit,merged,close,recording}:PickerProps&{close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null)
  const [id,choose]=useState(project.alternates![0]!.id)
  const [settings,update]=useState(defaultBlend)
  const [at]=useState(range?.start??cursor)
  const source=project.alternates!.find(a=>a.id===id)??project.alternates![0]!
  const plan=useMemo(()=>blendPlan(project,source,settings,at),[project,source,settings,at])
  useLayoutEffect(()=>{
    const modal=ref.current!
    modal.showModal()
    return ()=>modal.close()
  },[])
  const modes={merge:'Overlap with current clips',insert:'Insert space and shift later clips',replace:'Replace the entire arrangement'}
  const positions={start:'Song start',current:range?'Time selection start':'Playhead',end:'End of arrangement'}
  const flag=(key:'automation'|'markers'|'below',text:string)=>
    <button className="daw-note-flag" aria-pressed={settings[key]} disabled={key==='below'&&settings.mode==='replace'}
      onClick={()=>update({...settings,[key]:!settings[key]})}>{text}</button>
  return <dialog className="daw-note-dialog daw-arrange-blend" aria-label="Merge arrangements" ref={ref}
    onCancel={close} onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <header><Combine size={14}/><b>Merge into {activeArrangement(project).name}</b>
      <button title="Close" onClick={close}><X size={14}/></button>
    </header>
    <section>
      <label>Source
        <select aria-label="Source arrangement" value={source.id} onChange={e=>choose(e.target.value)}>
          {project.alternates!.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      <label>Mode
        <select aria-label="Merge mode" value={settings.mode} onChange={e=>{
          const mode=e.target.value as Blend['mode']
          update(mode==='replace'?{...settings,mode,position:'start',below:false}:{...settings,mode})
        }}>
          {Object.entries(modes).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>Position
        <select aria-label="Merge position" value={settings.position}
          onChange={e=>update({...settings,position:e.target.value as Blend['position']})}>
          {Object.entries(positions).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <div>{flag('below','Below current tracks')}{flag('automation','Automation')}{flag('markers','Markers')}</div>
      {typeof plan==='string'?<p role="alert">{plan}</p>:<>
        <output>{plan.count} clips · {plan.lanes} lanes · Track {1+plan.offset}+ · {beatLabel(project,plan.start)} – {beatLabel(project,plan.start+plan.span)}</output>
        {settings.mode==='replace'?<p role="alert">This clears all clips, track headers, markers and automation in the current arrangement. The source stays intact.</p>:
          <p>Patterns and audio sources stay linked. The original arrangement stays intact.</p>}
      </>}
    </section>
    <footer><span/><button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={typeof plan==='string'||recording} onClick={()=>{
        if(typeof plan==='string')return
        edit(plan.apply)
        merged(plan.ids,plan.start)
        close()
      }}>{settings.mode==='replace'?'Replace arrangement':'Merge'}</button>
    </footer>
  </dialog>
}
