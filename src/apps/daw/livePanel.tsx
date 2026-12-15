import { liveLevels } from './midiSurfaceGrid'
import { useImperativeHandle, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import {
  ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleDot, Dices, FastForward, GripVertical,
  Keyboard, ListRestart, Pencil, Play, Plus, Repeat2, Square, Timer, X,
} from 'lucide-react'
import { Light, Tool, usePopup } from './controls'
import { keyRows, usePerformance, type LiveProps, type Take } from './liveHooks'
import {
  addLane, atTime, captureStart, catalog, clipRef, fromPlaylist, layoutKey, loadLayout, lookup, motions, patternRef,
  rowLimit, sceneLimit, sceneName, styles, syncOptions, type Lane, type Surface,
} from './liveGrid'
import { clamp, palette, stepsPerBeat, type Pattern, type Project } from './model'
import { toggleTrack } from './editorsTracks'
import { performanceId, performancePlan } from './liveSelection'
import { tempoMap } from './tempo'
import './live.css'

const dragType='application/x-orion-live'
const patternType='application/x-orion-pattern'
const tint=(color?:string)=>({'--lp-color':color} as CSSProperties)

function notesPath(p:Pattern) {
  const weights=new Float32Array(36)
  for(const n of p.notes) {
    if(n.muted)continue
    const i=clamp(Math.floor(n.start/p.length*36),0,35)
    weights[i]=Math.max(weights[i]!,n.velocity)
  }
  let d=''
  weights.forEach((v,i)=>{if(v)d+='M'+(2*i+.5)+' 10v-'+Math.round(v*9)})
  return d
}

function Sources({project:p,value,choose}:{project:Project;value:string;choose:(v:string)=>void}) {
  const [filter,setFilter]=useState('')
  const list=useMemo(()=>{
    const query=filter.toLowerCase()
    const patterns=new Map(p.patterns.map(a=>[a.id,a]))
    const items=p.patterns.filter(a=>a.name.toLowerCase().includes(query)||value===patternRef(a.id))
    let count=0
    const clips=p.clips.flatMap(c=>{
      const id=clipRef(c.id)
      const text='T'+(c.track+1)+' / '+atTime(c.start,p)+' · '+patterns.get(c.pattern)?.name+(c.muted?' (muted)':'')
      if(id!==value&&(count>=500||!text.toLowerCase().includes(query)))return []
      count++
      return [<option key={id} value={id}>{text}</option>]
    })
    return <>
      <optgroup label="Patterns">{items.map(a=><option key={a.id} value={patternRef(a.id)}>{a.name}</option>)}</optgroup>
      <optgroup label={count>=500?'Playlist · first 500 matches':'Playlist clips'}>{clips}</optgroup>
    </>
  },[p.patterns,p.clips,p.signature,filter,value])
  return <>
    <input aria-label="Filter sources" type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Filter…"/>
    <select aria-label="Pad source" value={value} onChange={e=>{choose(e.target.value);e.currentTarget.blur()}}>{list}</select>
  </>
}

export function LivePanel(props:LiveProps) {
  const takes=useMemo(()=>new Map<string,Take>(),[props.projectId])
  const projectId=performanceId(props.project,props.projectId)
  return <Performance key={projectId} {...props} projectId={projectId} takes={takes}/>
}

function Performance(props:LiveProps & {takes:Map<string,Take>}) {
  const {project:p,projectId,edit}=props
  const {menu,rename,message}=usePopup()
  const [grid,setGrid]=useState(()=>loadLayout(p,projectId))
  const [undo,setUndo]=useState<Surface>()
  const [rowBank,setRowBank]=useState(0)
  const [colBank,setColBank]=useState(0)
  const [paint,setPaint]=useState(false)
  const [selected,pick]=useState('')
  const [hint,setHint]=useState('')
  const [storageError,warn]=useState(false)
  const [over,highlight]=useState('')
  const [keys,setKeys]=useState(true)
  const sources=useMemo(()=>catalog(p),[p.clips,p.patterns])
  const source=lookup(sources,selected)?selected:patternRef(p.patterns[0]!.id)
  const notes=useMemo(()=>new Map(p.patterns.map(a=>[a.id,notesPath(a)])),[p.patterns])
  const live=usePerformance(props,grid,sources,rowBank,colBank,props.takes)
  const {engine,position,running}=live
  const received=useRef<LiveProps['request']>(undefined)
  const [incoming,announce]=useState<{first:number;count:number;text:string}>()
  const added=(col:number)=>!!incoming&&col>=incoming.first&&col<incoming.first+incoming.count
  useEffect(()=>{
    if(!incoming)return
    const timeout=window.setTimeout(()=>announce(undefined),3200)
    return ()=>clearTimeout(timeout)
  },[incoming])
  useEffect(()=>{
    const request=props.request
    if(!request||received.current===request)return
    received.current=request
    props.received?.()
    if(running)return message('Performance scenes','Stop the performance before adding new scenes.')
    const plan=performancePlan(p,grid,request)
    if(typeof plan==='string')return message('Performance scenes',plan)
    if(plan.grid!==grid){setUndo(grid);setGrid(plan.grid)}
    setRowBank(plan.rowBank)
    setColBank(plan.colBank)
    setPaint(false)
    announce({first:plan.first,count:plan.count,text:(plan.grid===grid?'Already assigned to ':'Added to ')+
      (plan.count===1?'scene '+(plan.first+1):'scenes '+(plan.first+1)+'–'+(plan.first+plan.count))})
  },[props.request,p,grid,running])
  const clock=useMemo(()=>tempoMap({...p,clips:[]}),[p.bpm,p.ppq,p.signature,p.automation,p.mutedTracks])
  const states=grid.rows.map(row=>engine?.sequence.status(row.track,position)??{})
  const queued=states.filter(s=>s.pending)
  const queuedAt=Math.min(...queued.map(s=>s.pending!.at))
  const playing=states.filter(s=>s.active)
  const cols=grid.scenes.slice(colBank,colBank+8)
  const rows=grid.rows.slice(rowBank,rowBank+8)
  useImperativeHandle(props.surface,()=>({
    stop:live.stop,playing:running,click:live.click,queued:!!queued.length,
    levels:liveLevels(rows.length,cols.length,colBank,states.slice(rowBank,rowBank+8),(r,c)=>{
      const src=lookup(sources,rows[r]!.cells[colBank+c])
      return !!src&&!src.clip?.muted
    }),
    run(key:string){
      switch(key){
        case 'liveToggle':live.toggle();break
        case 'liveStop':live.stop();break
        case 'liveStopAll':live.stopAll();break
        case 'liveCancel':live.cancel();break
        case 'liveClick':live.toggleClick();break
        case 'liveNextRows':if(rowBank+8<grid.rows.length)setRowBank(rowBank+8);break
        case 'livePrevRows':if(rowBank)setRowBank(rowBank-8);break
        case 'liveNextCols':if(colBank+8<grid.scenes.length)setColBank(colBank+8);break
        case 'livePrevCols':if(colBank)setColBank(colBank-8);break
      }
    },
  }))
  const captureAt=useMemo(()=>atTime(captureStart(p),p),[p.clips,p.automation,p.signature])
  const meter=clamp(1+Math.log10(Math.max(.00001,engine?.level()??0))*.45,0,1)
  useEffect(()=>{
    try {
      localStorage.setItem(layoutKey(projectId),JSON.stringify(grid))
      warn(false)
    } catch {warn(true)}
  },[grid,projectId])

  function set(change:(next:Surface)=>void) {
    announce(undefined)
    const next=structuredClone(grid)
    change(next)
    setUndo(grid)
    setGrid(next)
  }
  function reset() {
    if(running)return
    announce(undefined)
    setUndo(grid)
    setGrid(fromPlaylist(p))
    setRowBank(0)
    setColBank(0)
  }
  function restore() {
    if(!undo||running)return
    announce(undefined)
    setUndo(grid)
    setGrid(undo)
    if(rowBank>=undo.rows.length)setRowBank(0)
    if(colBank>=undo.scenes.length)setColBank(0)
  }
  function assign(row:number,col:number,ref:string) {
    set(d=>{d.rows[row]!.cells[col]=ref})
  }
  function addRows() {
    const to=grid.rows.length
    if(to>=rowLimit)return
    set(d=>{for(let i=0;i<8&&d.rows.length<rowLimit;i++)d.rows.push(addLane(d.rows))})
    setRowBank(Math.floor(to/8)*8)
  }
  function addScenes() {
    const to=grid.scenes.length
    if(to>=sceneLimit)return
    set(d=>{for(let i=0;i<8&&d.scenes.length<sceneLimit;i++)d.scenes.push(sceneName(d.scenes.length))})
    setColBank(Math.floor(to/8)*8)
  }
  function mute(track:number) {
    edit(d=>toggleTrack(d,track,false))
  }
  function trackMenu(e:MouseEvent,index:number) {
    const row=grid.rows[index]!
    const name=p.tracks?.[row.track]?.name??'Track '+(row.track+1)
    function patch(changes:Partial<Lane>) {set(d=>Object.assign(d.rows[index]!,changes))}
    const anchor=e.currentTarget
    const position=()=>menu({...e,currentTarget:anchor,preventDefault:()=>{}},[
      {text:'Start from beginning',checked:!row.position,run:()=>patch({position:undefined})},
      {text:'Auto · song position',checked:row.position===-1,run:()=>patch({position:-1})},null,
      ...syncOptions.slice(1).map(([position,text])=>({text,checked:row.position===position,run:()=>patch({position})})),
    ])
    menu(e,[
      {text:'Rename and color…',run:()=>rename({title:'Playlist track',value:name,
        color:p.tracks?.[row.track]?.color??palette[row.track%palette.length],
        save:(name,color)=>edit(d=>{(d.tracks??={})[row.track]={...d.tracks?.[row.track],name,color}})})},
      {text:'Mute Playlist track',checked:p.mutedTracks.includes(row.track),run:()=>mute(row.track)},null,
      ...(Object.keys(styles) as Lane['press'][]).map(press=>({text:styles[press],checked:row.press===press,run:()=>patch({press})})),
      null,...(Object.keys(motions) as Lane['motion'][]).map(motion=>({text:motions[motion],checked:row.motion===motion,run:()=>patch({motion})})),
      null,{text:'Queue launches',checked:row.queue,run:()=>patch({queue:!row.queue})},
      {text:'Tolerant trigger sync',checked:row.tolerant,run:()=>patch({tolerant:!row.tolerant})},
      {text:'Position sync…',hint:row.position===-1?'Auto':syncOptions.find(([id])=>id===row.position)?.[1]??'Off',run:position},
      null,{text:'Follow global sync',checked:row.sync===undefined,run:()=>patch({sync:undefined})},
      {text:'Sync · Auto',checked:row.sync===-1,run:()=>patch({sync:-1})},
      ...syncOptions.map(([sync,name])=>({text:'Sync · '+name,checked:row.sync===sync,run:()=>patch({sync})})),
      null,{text:'Clear track pads',run:()=>patch({cells:[]})},
    ])
  }
  function sceneMenu(e:MouseEvent,col:number) {
    menu(e,[
      {text:'Launch over playing tracks',hint:'Shift',run:()=>live.scene(col,true)},
      {text:'Rename scene…',run:()=>rename({title:'Scene name',value:grid.scenes[col]!,save:name=>set(d=>{d.scenes[col]=name})})},
      {text:'Duplicate to next scene',disabled:col+1>=grid.scenes.length,run:()=>set(d=>{
        for(const row of d.rows)row.cells[col+1]=row.cells[col]??''
      })},
      {text:'Clear scene',run:()=>set(d=>{for(const row of d.rows)row.cells[col]=''})},
    ])
  }
  function padMenu(e:MouseEvent,row:number,col:number) {
    const ref=grid.rows[row]!.cells[col]
    const src=lookup(sources,ref)
    menu(e,[
      {text:'Assign '+lookup(sources,source)!.pattern.name,run:()=>assign(row,col,source)},
      {text:'Pick this source',disabled:!src,run:()=>pick(ref!)},
      {text:'Use entire pattern',disabled:!src?.clip,run:()=>assign(row,col,patternRef(src!.pattern.id))},
      {text:'Clear pad',disabled:!ref,run:()=>assign(row,col,'')},null,
      {text:'Launch scene',run:()=>live.scene(col)},
      {text:'Stop track',disabled:!running,run:()=>live.stopRow(row)},
    ])
  }
  function pad(row:Lane,index:number,col:number) {
    const ref=row.cells[col]
    const src=lookup(sources,ref)
    const pattern=src?.pattern
    const clip=src?.clip
    const title=pattern?.name??(ref?'Missing source':'')
    const {active,pending,queue}=states[index]!
    const now=active?.col===col
    const queuedIndex=queue?.findIndex(c=>c.col===col)??-1
    const cue=pending?.col===col||queuedIndex>=0
    const key=keyRows[(index-rowBank)%3]?.[col-colBank]
    const offset=(index-rowBank)*8+(col-colBank)
    const midi=(props.padMap?.first??36)+(props.padMap?.flip?offset^56:offset)
    const id=index+'-'+col
    const info=title?title+(clip?' · Playlist '+atTime(clip.start,p):'')+' · '+Number(((clip?.length??pattern?.length??0)/stepsPerBeat(p)).toFixed(2))+' beats':'Empty · Stop track'
    const text=info+' · MIDI '+midi+' · Right-click to assign'
    const down=(pointer:string)=>live.launch(index,col,pointer)
    return <button key={col} className={'lp-pad'+(src?' loaded':'')+(src&&added(col)?' added':'')+(now?' playing':'')+(cue?' queued':'')+
      (over===id?' over':'')+(clip?.muted||ref&&!src?' muted':'')} style={tint(pattern?.color)}
      aria-label={'Track '+(row.track+1)+' / '+grid.scenes[col]+' · '+(title||'Empty')} aria-pressed={now}
      onPointerEnter={()=>setHint(text)} onPointerLeave={()=>setHint('')}
      onContextMenu={e=>padMenu(e,index,col)}
      onPointerDown={e=>{
        if(e.button!==0)return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        if(paint||e.altKey)assign(index,col,e.shiftKey?'':source)
        else down('pointer:'+e.pointerId)
      }}
      onLostPointerCapture={e=>live.release('pointer:'+e.pointerId)}
      onClick={e=>{if(!e.detail)paint?assign(index,col,source):live.launch(index,col)}}
      onDragOver={e=>{
        if(e.dataTransfer.types.some(t=>t===dragType||t===patternType)) {
          e.preventDefault();e.stopPropagation();highlight(id);e.dataTransfer.dropEffect='copy'
        }
      }}
      onDragLeave={()=>highlight('')}
      onDrop={e=>{
        const pattern=e.dataTransfer.getData(patternType)
        const ref=e.dataTransfer.getData(dragType)||(pattern?patternRef(pattern):'')
        highlight('')
        if(!ref)return
        e.preventDefault()
        e.stopPropagation()
        if(lookup(sources,ref))assign(index,col,ref)
      }}>
      <span>{cue?<Timer size={11}/>:now?<Play size={10} fill="currentColor"/>:null}{title}</span>
      {pattern&&<svg viewBox="0 0 72 10" preserveAspectRatio="none"><path d={notes.get(pattern.id)}/></svg>}
      <small>{queuedIndex>=0?'#'+(queuedIndex+2):keys&&index-rowBank<6?(index-rowBank>2?'⇧':'')+key:keys?'':midi}</small>
      {now&&<i style={{transform:'scaleX('+clamp((position-active.clip.start)/active.clip.length,0,1)+')'}}/>}
    </button>
  }

  return <div className="daw-live" onContextMenu={e=>e.preventDefault()}>
    <div className="lp-toolbar">
      <Tool title="Performance transport (Space)" active={running} onClick={live.toggle}><Play size={13} fill="currentColor"/></Tool>
      <Tool title="Stop performance now" onClick={()=>live.stop()} disabled={!running}><Square size={12} fill="currentColor"/></Tool>
      <Tool title="Metronome" active={live.click} onClick={live.toggleClick}><Timer size={14}/></Tool>
      <div className="lp-clock" aria-label="Performance clock">
        <b>{engine&&!engine.ready?'Loading':atTime(position,p)}</b>
        <span title="Launch timing follows Playlist tempo. Pattern tempo events play in Song mode after capture.">{Number(clock.bpm(position).toFixed(2))} BPM</span>
        <i style={{transform:'scaleX('+meter+')'}}/>
      </div>
      <label>Sync <select aria-label="Trigger sync" value={grid.sync} onChange={e=>{
        const sync=+e.currentTarget.value
        set(d=>{d.sync=sync});e.currentTarget.blur()
      }}>{syncOptions.map(([n,name])=><option key={n} value={n}>{name}</option>)}</select></label>
      <Tool title="Stop all at next sync" disabled={!running} onClick={live.stopAll}><Square size={11}/> Stop all</Tool>
      <Tool title="Cancel queued launches (Esc)" disabled={!queued.length} onClick={live.cancel}><X size={13}/> Cue</Tool>
      <Tool title={'Capture take at '+captureAt+' in Playlist'} active={running||live.captured} className="lp-capture"
        disabled={!running&&!live.captured} onClick={live.capture}><CircleDot size={13}/> Capture</Tool>
    </div>
    <div className="lp-toolbar lp-source">
      <Tool title="Assign mode · Shift-click to clear" active={paint} onClick={()=>setPaint(!paint)}><Pencil size={13}/> Assign</Tool>
      <Sources project={p} value={source} choose={pick}/>
      <button draggable className="lp-grip" title="Drag source to a pad" style={tint(lookup(sources,source)?.pattern.color)}
        onDragStart={e=>{e.dataTransfer.setData(dragType,source);e.dataTransfer.effectAllowed='copy'}}>
        <GripVertical size={15}/>
      </button>
      <Tool title="Undo or redo layout edit" disabled={!undo||running} onClick={restore}><ListRestart size={13}/></Tool>
      <Tool title="Build scenes from the Playlist" disabled={running} onClick={reset}>From Playlist</Tool>
      <Tool title="Show keyboard labels or MIDI notes" active={keys} onClick={()=>setKeys(!keys)}><Keyboard size={15}/></Tool>
    </div>
    <div className={'lp-scroll'+(paint?' paint':'')}>
      <div className="lp-grid" style={{gridTemplateColumns:'minmax(108px,1.28fr) repeat('+cols.length+',minmax(70px,1fr))',
        gridTemplateRows:'30px repeat('+rows.length+',minmax(43px,1fr))'}}>
        <div className="lp-banks">
          <Tool title="Previous scenes" disabled={colBank===0} onClick={()=>setColBank(colBank-8)}><ChevronLeft size={14}/></Tool>
          <b>{colBank+1}–{colBank+cols.length}</b>
          <Tool title="Next scenes" disabled={colBank+8>=grid.scenes.length} onClick={()=>setColBank(colBank+8)}><ChevronRight size={14}/></Tool>
          <Tool title="Add scene bank" disabled={grid.scenes.length>=sceneLimit} onClick={addScenes}><Plus size={13}/></Tool>
        </div>
        {cols.map((name,i)=>{
          const col=i+colBank
          const active=playing.length>0&&playing.every(s=>s.active?.col===col)
          return <button key={col} className={'lp-scene'+(added(col)?' added':'')+(active?' playing':'')+(queued.some(s=>s.pending?.col===col)?' queued':'')}
            title={'Launch '+name+' · Shift to layer · MIDI '+((props.padMap?.first??36)+64+i)} onClick={e=>live.scene(col,e.shiftKey)} onContextMenu={e=>sceneMenu(e,col)}>
            <Play size={11} fill="currentColor"/><span>{name}</span><small>{i+1}</small>
          </button>
        })}
        {rows.map((row,j)=>{
          const i=j+rowBank
          const {track}=row
          const info=p.tracks?.[track]
          const muted=p.mutedTracks.includes(track)
          const label=info?.name??'Track '+(track+1)
          const state=states[i]!
          const Icon=row.motion==='loop'?Repeat2:row.motion==='once'?Play:['next','stay','stop'].includes(row.motion)?FastForward:Dices
          return <div key={track} className={'lp-row'+(muted?' muted':'')}>
            <div className="lp-track" style={tint(info?.color??palette[track%palette.length])} onContextMenu={e=>trackMenu(e,i)}>
              <Light active={!muted} title={'Mute '+label} onClick={()=>mute(track)}/>
              <button title={'Track settings · '+label} onClick={e=>trackMenu(e,i)}>
                <b>{label}</b><span><Icon size={11}/>{styles[row.press]}{row.sync!==undefined?' *':''}</span>
              </button>
              <Tool title={'Stop '+label} disabled={!state.active&&!state.pending} active={state.pending?.col===-1}
                onClick={()=>live.stopRow(i)}><Square size={11} fill="currentColor"/></Tool>
            </div>
            {cols.map((_,k)=>pad(row,i,k+colBank))}
          </div>
        })}
      </div>
    </div>
    <div className="lp-footer">
      <Tool title="Previous tracks" disabled={rowBank===0} onClick={()=>setRowBank(rowBank-8)}><ChevronUp size={14}/></Tool>
      <b>{rowBank+1}–{rowBank+rows.length}</b>
      <Tool title="Next tracks" disabled={rowBank+8>=grid.rows.length} onClick={()=>setRowBank(rowBank+8)}><ChevronDown size={14}/></Tool>
      <Tool title="Add track bank" disabled={grid.rows.length>=rowLimit} onClick={addRows}><Plus size={13}/></Tool>
      <span role="status" className={live.error||storageError?'error':''}>{live.error||
        (storageError?'Layout storage unavailable.':queued.length?queued.reduce((n,s)=>n+1+(s.queue?.length??0),0)+' queued for '+atTime(queuedAt,p):
          paint?'Click pads to assign · Shift-click clears · Click Assign again to perform':
          incoming?.text||hint||(running?'Capture stops and appends this take at '+captureAt:
            live.captured?'Take ready · Capture appends at '+captureAt+' · Play to begin a new take':
              '1–8 launch scenes · Shift layers · Right-click a track for trigger settings'))}</span>
      <small>{playing.length} active</small>
    </div>
  </div>
}
