import { useEffect, useImperativeHandle, useRef, useState, type RefObject, type PointerEvent } from 'react'
import { rackRange } from './rackArrange'
import { cutSelf } from './channelFunctions'
import { drag, usePopup } from './controls'
import { uid, type Channel, type Pattern, type Project } from './model'
import type { Edit } from './project'
import { clearScores, cloneRows, copyScores, moveRows, pasteScores, rackKey, removeRows, rotateScores, routeRows,
  type RackClipboard, type RackCommand, type RackCommands } from './rackCommands'
import type { Windows } from './Windows'

export type RackTools={
  commands:RefObject<RackCommands|null>;snap:number;selectPattern:(id:string)=>void
  report:(text:string)=>void;restretch:()=>Promise<number>
}
type Props=RackTools&{
  project:Project;pattern:Pattern;channel:Channel;edit:Edit;win:Windows
  selectChannel:(id:string)=>void
}
type Selection={
  body:RefObject<HTMLDivElement|null>;channels:Channel[];extra:Set<string>;setExtra:(next:Set<string>)=>void
  filter:string;setGroup:(name:string)=>void;groups:string[];groupSelected:(id?:string)=>void
}
const remember='orion.daw.rack.assignments'
const showSelectors=()=>{try{return localStorage.getItem(remember)!=='hide'}catch{return true}}
export function useRackCommands(props:Props,selection:Selection){
  const {project:p,pattern:a,channel:c,edit,win,selectChannel,report}=props
  const {channels,extra,setExtra,body,filter,setGroup,groups,groupSelected}=selection
  const {message}=usePopup()
  const clipboard=useRef<RackClipboard>([])
  const [assignments,setAssignments]=useState(showSelectors)
  const all=new Set(channels.map(item=>item.id))
  const position=channels.findIndex(row=>row.id===c.id)
  const current=channels.filter(row=>row.id===c.id||extra.has(row.id)).map(row=>row.id)
  const select=(ids:string[])=>{
    if(!ids.length)return
    selectChannel(ids[0]!)
    setExtra(new Set(ids.slice(1)))
  }
  function paintSelection(e:PointerEvent,id:string){
    if(e.button!==2)return
    e.preventDefault()
    const visible=channels.map(row=>row.id)
    let last=''
    const paint=(to:string)=>{
      if(to===last)return
      last=to
      const picked=rackRange(visible,current,id,to)
      const first=picked.includes(c.id)?c.id:picked[0]
      if(first)select([first,...picked.filter(key=>key!==first)])
    }
    paint(id)
    drag(e,(_dx,_dy,point)=>{
      const box=body.current?.getBoundingClientRect()
      if(box&&body.current){
        if(point.clientY<box.top+7)body.current.scrollTop-=10
        if(point.clientY>box.bottom-7)body.current.scrollTop+=10
      }
      const over=document.elementFromPoint(point.clientX,point.clientY)?.closest<HTMLElement>('[data-daw-channel]')
      const row=over?.dataset.dawChannel
      if(row&&all.has(row))paint(row)
    })
  }
  const group=(delta:number)=>{
    const items=['All','Unsorted','Audio','Active',...groups.map(g=>'group:'+g)]
    setGroup(items[(items.indexOf(filter)+delta+items.length)%items.length]!)
    setExtra(new Set())
  }
  function run(command:RackCommand,id?:string){
    const ids=id&&(!current.includes(id)||command==='solo'||command==='mute')?[id]:current
    const selected=new Set(ids)
    if(command==='toggleAssignments'){
      setAssignments(!assignments)
      try{localStorage.setItem(remember,assignments?'hide':'show')}catch{/* session only */}
      return
    }
    if(command==='restretch'){
      void props.restretch().then(n=>report('Restretched '+n+' audio '+(n===1?'clip':'clips'))).catch(e=>report(String(e)))
      return
    }
    if(command==='playlist'){win.open('playlist');return}
    if(command==='selectAll'){select([...all]);return}
    if(command==='selectNone'){setExtra(new Set());return}
    if(command==='previousGroup'||command==='nextGroup'){group(command==='nextGroup'?1:-1);return}
    if(command==='unzip'){edit(d=>{for(const row of d.channels)delete row.zipped});return}
    if(command==='next'||command==='previous'){
      const dir=command==='next'?1:-1
      const index=position<0?(dir>0?0:channels.length-1):position+dir
      if(channels[index])select([channels[index]!.id])
      return
    }
    if(!ids.length)return
    if(command==='extendUp'||command==='extendDown'){
      const delta=command==='extendUp'?-1:1
      const rows=channels.flatMap((ch,i)=>selected.has(ch.id)&&channels[i+delta]?[channels[i+delta]!.id]:[])
      if(rows.length===ids.length)select(rows)
      return
    }
    if(command==='zip'||command==='ungroup'){
      edit(d=>{for(const row of d.channels)if(selected.has(row.id)){
        if(command==='zip')row.zipped=true
        else delete row.rackGroup
      }})
      if(command==='ungroup'){setGroup('All');setExtra(new Set())}
      return
    }
    if(command==='mute'||command==='solo'){
      edit(d=>{
        for(const row of d.channels){
          if(command==='solo'){
            row.solo=selected.has(row.id)&&!row.solo
            if(row.solo)row.muted=false
          }else if(selected.has(row.id))row.muted=!row.muted
        }
      })
      return
    }
    if(command==='group'){groupSelected(id??ids[0]);return}
    if(command==='cutSelf'){
      const channel=id??c.id
      if(!p.channels.some(ch=>ch.id===channel))return
      const used=new Set(p.channels.flatMap(ch=>[ch.sampler?.cut,ch.sampler?.cutBy]))
      const sam=p.channels.find(ch=>ch.id===channel)?.sampler
      if(!(sam?.cut&&sam.cut===sam.cutBy)&&Array.from({length:99},(_,i)=>i+1).every(n=>used.has(n))){
        message('Cut itself','All 99 cut groups are in use.')
        return
      }
      edit(d=>{cutSelf(d.channels,channel)})
      return
    }
    if(command==='moveUp'||command==='moveDown'){
      const direction=command==='moveUp'?-1:1
      edit(d=>moveRows(d.channels,selected,direction,all))
      return
    }
    if(command==='clone'){
      if(p.channels.length+ids.length>512){report('This project has room for '+(512-p.channels.length)+' more channels.');return}
      const copies=new Map(ids.map(k=>[k,uid()]))
      edit(d=>cloneRows(d,copies))
      if(filter==='Active')setGroup('All')
      select([...copies.values()])
      return
    }
    if(command==='delete'){
      if(ids.length>=p.channels.length){report('Keep at least one channel.');return}
      const next=channels.slice(Math.max(position,0)).find(x=>!selected.has(x.id))??
        [...channels].reverse().find(x=>!selected.has(x.id))??p.channels.find(x=>!selected.has(x.id))!
      if(!all.has(next.id))setGroup('All')
      edit(d=>removeRows(d,ids))
      select([next.id])
      return
    }
    if(command==='route'){
      const draft={...p,channels:p.channels.map(ch=>({...ch})),inserts:p.inserts.map(i=>({...i}))}
      const routes=routeRows(draft,selected)
      if(!routes){report('No free mixer tracks for this selection.');return}
      edit(d=>{routeRows(d,selected)})
      const row=routes.get(ids[0]!)
      report(routes.size===1?'Assigned to Insert '+row:'Assigned '+routes.size+' mixer tracks')
      return
    }
    if(command==='copy'||command==='cut'){
      clipboard.current=copyScores(a,ids)
      const n=clipboard.current.reduce((total,row)=>total+row.length,0)
      report((command==='copy'?'Copied ':'Cut ')+n+(n===1?' note':' notes'))
      if(command==='copy')return
    }
    const dest=channels.slice(channels.findIndex(ch=>ch.id===ids[0])).map(ch=>ch.id)
    const notes=clipboard.current
    if(command==='paste'){
      if(!notes.length){report('Copy a channel score first.');return}
      if(dest.length<notes.length){report('Select a higher row so all copied channels fit.');return}
      select(dest.slice(0,notes.length))
    }
    edit(d=>{
      const pattern=d.patterns.find(x=>x.id===a.id)
      if(!pattern)return
      if(command==='cut')clearScores(pattern,selected)
      if(command==='paste')pasteScores(d,pattern,dest,notes)
      if(command==='rotateLeft'||command==='rotateRight')rotateScores(pattern,selected,command==='rotateLeft'?-1:1,props.snap)
    })
  }

  useImperativeHandle(props.commands,()=>({
    run,
    selected:()=>current.slice(),
    select(ids){
      const known=new Set(p.channels.map(c=>c.id))
      const available=ids.filter(id=>known.has(id))
      if(!available.length)return
      setGroup('All')
      select(available)
    },
    key(e,typing){
      const target=e.target as HTMLElement|null
      if(target?.closest?.('select,input,textarea,[contenteditable=true],[role=slider],[role=spinbutton]')&&
          !e.metaKey&&!e.ctrlKey&&!e.altKey)return false
      const command=rackKey(e,typing)
      if(!command)return false
      if(e.repeat&&!/^(?:next|previous|extend|rotate|move)/.test(command))return true
      if(command==='mute'||command==='solo'){
        const id=channels[(Number(e.code.slice(-1))+9)%10]?.id
        if(!id)return false
        run(command,id)
      }else run(command)
      return true
    },
  }))
  useEffect(()=>{
    const parent=body.current?.parentElement
    if(!parent)return
    const wheel=(e:WheelEvent)=>{
      if(!e.shiftKey||e.ctrlKey||e.altKey||e.metaKey)return
      const delta=Math.sign(e.deltaY||e.deltaX)
      if(!delta)return
      e.preventDefault()
      const target=e.target as HTMLElement
      if(target.closest('.dw-cap')){
        const index=p.patterns.indexOf(a)
        const pattern=p.patterns[index+delta]
        if(pattern)props.selectPattern(pattern.id)
      }else if(target.closest('.dw-rack-row'))run(delta>0?'moveDown':'moveUp')
    }
    parent.addEventListener('wheel',wheel,{passive:false})
    return ()=>parent.removeEventListener('wheel',wheel)
  })
  return {run,current,paintSelection,assignments,canPaste:()=>!!clipboard.current.length}
}
