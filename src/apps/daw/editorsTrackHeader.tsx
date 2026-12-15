import { nextArmed } from './captureRoutes'
import type { DragEvent, MouseEvent } from 'react'
import { AudioWaveform, ChevronDown, ChevronRight, KeyboardMusic, LockKeyhole } from 'lucide-react'
import { clamp, uid, type Project } from './model'
import { drag } from './controls'
import { fixedHeight, groupTrack, resetTrackSize, resizeTrack, setTrack } from './editorsTracks'
import type { Edit } from './project'
import type { EditorProps } from './Editors'
import { TrackIcon } from './editorsTrackMode'
import './editorsTrackMode.css'

type Props={
  project:Project; row:number; top:number; height:number; unit:number; muted:boolean; edit:Edit
  rename:(row:number)=>void; context:(e:MouseEvent,row:number)=>void
  mute:(row:number,solo:boolean,group:boolean)=>void
  selected:boolean; select:(row:number,extend:boolean,toggle:boolean)=>void; open:(row:number)=>void
  drop:(e:DragEvent,row:number)=>void
  move:(action:'up'|'down')=>void
  arm?:EditorProps['armBus'];record?:EditorProps['recordTrack']; armed:number[]; armMany?:EditorProps['armMany']; recording?:boolean; mixer?:EditorProps['openMixer']
}

export function TrackHeader({project,row,top,height,unit,muted,edit,rename,context,mute,selected,select,open,drop,move,arm,armMany,record,armed,recording,mixer}:Props) {
  const track=project.tracks?.[row]
  const name=track?.name??'Track '+(row+1)
  const parent=(!row||!track?.grouped)&&project.tracks?.[row+1]?.grouped
  const collapsed=parent&&track?.collapsed
  const background=track?'color-mix(in srgb,'+track.color+' 64%,#273440)':undefined
  const bus=track?.insert
  const mode=track?.mode
  const linked=!!mode&&bus!==undefined
  const fixed=fixedHeight(track)
  const input=mode==='audio'&&!!bus&&armed.includes(bus)
  return <div className={'daw-ed-track'+(row&&track?.grouped?' grouped':'')+(parent?' parent':'')+
    (selected?' active':'')+(height<42?' short':'')+(height<24?' slim':'')} data-daw-track-header={row}
    title={name+' · Right-click for options · Shift-scroll to reorder'} style={{top,height,background}}
    onClick={e=>{if(!(e.target as Element).closest('button,.resize'))select(row,e.shiftKey,e.ctrlKey||e.metaKey)}}
    onDoubleClick={e=>{if(!(e.target as Element).closest('button,.resize')){if(linked||track?.pattern)open(row);else rename(row)}}}
    onContextMenu={e=>context(e,row)}
    onDragOver={e=>{
      if(e.dataTransfer.types.some(t=>['Files','application/x-daw-effect','application/x-orion-pattern','application/x-daw-voice'].includes(t)))e.preventDefault()
    }} onDrop={e=>drop(e,row)}
    onWheel={e=>{
      if(!e.shiftKey)return
      e.stopPropagation()
      const to=clamp(row+Math.sign(e.deltaY||e.deltaX),0,499)
      if(row!==to)move(row<to?'down':'up')
    }}>
    {parent&&<button className="fold" type="button" aria-expanded={!collapsed} aria-label={(collapsed?'Expand ':'Collapse ')+name}
      title={(collapsed?'Expand':'Collapse')+' track group'} onDoubleClick={e=>e.stopPropagation()}
      onClick={()=>edit(d=>setTrack(d,row,{collapsed:!collapsed}))}>
      {collapsed?<ChevronRight size={13}/>:<ChevronDown size={13}/>}
    </button>}
    {!!track?.icon&&height>=42&&<div className="daw-track-icon"><TrackIcon id={track.icon} size={Math.min(42,height*.64)}/></div>}
    <span>{name}</span>
    <button className="selector" type="button" aria-pressed={selected} title="Select track · Shift to extend · Ctrl to toggle"
      aria-label={'Select track '+(row+1)} onClick={e=>select(row,e.shiftKey,e.ctrlKey||e.metaKey)}/>
    <div className="daw-ed-track-tools">
      {linked?<button type="button" className={'mode'+(input?' armed':'')} title={mode==='audio'?'Open audio mixer track':'Open instrument'}
        aria-label={'Open '+name+(mode==='audio'?' mixer track':' instrument')} onClick={()=>open(row)}>
        {mode==='audio'?<AudioWaveform size={13}/>:<KeyboardMusic size={13}/>}
      </button>:track?.pattern?<LockKeyhole size={10}/>:null}
      {linked&&<button type="button" className="bus" title={'Open mixer insert '+bus} aria-label={name+' mixer insert '+bus}
        onClick={()=>mixer?.(bus)}>{bus||'M'}</button>}
      {mode==='audio'&&bus&&arm&&<button type="button" className={'arm'+(input?' armed':'')} title="Arm audio track · Shift-click for multiple inputs · Right-click to record"
        aria-label={'Arm '+name+' for recording'} aria-pressed={input} disabled={recording} onClick={e=>armMany?armMany(nextArmed(armed,bus,e.shiftKey)):arm(input?undefined:bus)}
        onContextMenu={e=>{e.preventDefault();e.stopPropagation();record?.(row,bus)}}/>}
    </div>
    <button className={'power'+(track?.muteLock?' locked':'')} type="button"
      title={track?.muteLock?'Mute locked · Shift-click to unlock':'Mute · Right-click to solo · Alt for the group · Shift-click to lock'}
      aria-label={'Mute track '+(row+1)} aria-pressed={muted}
      onClick={e=>e.shiftKey?edit(d=>setTrack(d,row,{muteLock:!track?.muteLock})):mute(row,e.ctrlKey||e.metaKey,e.altKey)} onDoubleClick={e=>e.stopPropagation()}
      onContextMenu={e=>{e.preventDefault();e.stopPropagation();mute(row,true,e.altKey)}}>{track?.muteLock&&<LockKeyhole size={10}/>}</button>
    <div className={'resize'+(fixed?' fixed':'')} title={(fixed?'Size locked on zoom · ':'')+'Drag to resize · Drag past minimum to toggle group · Alt-click or double-click to reset'}
      onDoubleClick={e=>{e.stopPropagation();edit(d=>resetTrackSize(d,row))}}
      onPointerDown={e=>{
        if(e.button!==0)return
        if(e.altKey)return edit(d=>resetTrackSize(d,row))
        const key=uid()
        let previous=height,grouped=false
        drag(e,(_,dy)=>{
          if(grouped)return
          if(row&&height+dy<7){
            grouped=true
            edit(d=>{
              setTrack(d,row,{height:track?.height,heightLock:track?.heightLock})
              groupTrack(d,row)
            },key)
            return
          }
          const value=clamp(Math.round(height+dy),16,180)
          if(value===previous)return
          previous=value
          edit(d=>resizeTrack(d,row,value,unit,fixed),key)
        })
      }}/>
  </div>
}
