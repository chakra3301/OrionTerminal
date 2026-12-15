import { RackFill } from './RackFill'
import { RackGradient, rackMenu } from './rackMenu'
import { CutGroups } from './editorsCut'
import { icons, TrackIcon } from './editorsTrackIcon'
import { detachTrack } from './editorsLinks'
import './rackArrange.css'
import { LoopControl, useRackLoopTools } from './RackLoopControls'
import { burnLoop, rackPeriods, rowGhosts } from './rackLoops'
import { RackGraph } from './RackGraph'
import { useRackCommands, type RackTools } from './useRackCommands'
import { paintSteps, rackNote, stepsIn, stepHit, type GraphKey } from './rackSteps'
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'
import { BarChart3, ChevronLeft, ChevronRight, Grid2X2, Piano, Plus, Volume2 } from 'lucide-react'
import { drag, Knob, Light, Tool, usePopup } from './controls'
import { mixerLevel, ChannelKnob, type MixerControls } from './MixerLevel'
import { canGate, chTarget } from './automation'
import { clamp, stepsPerBar, stepsPerBeat, uid, type Channel, type Mode, type Note, type Pattern, type Project, type Voice } from './model'
import { kits, resizePattern, synths, type Edit } from './project'
import { Frame, type Windows } from './Windows'
import type { Playhead } from './session'

interface Props extends RackTools {
  wrapper?:import('./wrapperTools').WrapperTools
  graph:boolean
  setGraph:(v:boolean)=>void
  controls:MixerControls
  project:Project
  channel:Channel
  pattern:Pattern
  win:Windows
  edit:Edit
  cursor:Playhead
  mode:Mode
  playing:boolean
  selectChannel:(id:string)=>void
  preview:(channel:Channel, pitch?:number, velocity?:number)=>void
  showMixer:(insert:number)=>void
  openLayers:(channel:string)=>void
  add:(e:MouseEvent)=>void
  replace:(voice:Voice,name:string,channel:Channel)=>void
  sample:(id:string)=>void
  playPattern:()=>void
  stopTransport?:()=>void
  recording?:boolean
}
type Selection={openFill:(id:string)=>void;cut:(id:string)=>void;extra:Set<string>; choose:(id:string,e?:MouseEvent)=>void; group:(id?:string)=>void}
type RowProps = Props & Selection & ReturnType<typeof useRackCommands> & { period:number; showLoop:boolean; colorful:boolean; c:Channel; notes:Note[]; start:number; width:number; field:GraphKey; changeField:(k:GraphKey)=>void; pianoView:boolean }
const none:Note[]=[]

function Row(props:RowProps) {
  const {c,notes,channel,pattern,project,edit,preview,win,showMixer,start,width,graph,pianoView}=props
  const {menu,rename}=usePopup()
  const active=c.id===channel.id
  const change=(values:Partial<Channel>,group?:string)=>edit(d=>{
    Object.assign(d.channels.find(row=>row.id===c.id)!,values)
  },group)
  const choose=(e?:MouseEvent)=>props.choose(c.id,e)
  const highlight=active||props.extra.has(c.id)
  const name=()=>rename({title:'Channel name',value:c.name,color:c.color,save:(name,color)=>change({name,color})})
  const iconMenu=()=>[
    {text:'None',checked:!c.icon,run:()=>change({icon:undefined})},
    ...icons.map(([id,text])=>({text,checked:c.icon===id,run:()=>change({icon:id})})),
  ]
  const open=()=>{choose();win.open('piano')}
  const solo=()=>edit(d=>{for(const row of d.channels) {
    row.solo=row.id===c.id?!row.solo:false
    if(row.solo)row.muted=false
  }})
  const fill=(gap:number)=>edit(d=>{
    const a=d.patterns.find(a=>a.id===pattern.id)!
    a.notes=a.notes.filter(n=>n.channel!==c.id)
    if(gap)for(let n=0;n<a.length;n+=gap) a.notes.push(rackNote(c.id,n))
  })
  function context(e:MouseEvent) {
    if(!highlight)choose()
    const linked=Object.entries(project.tracks??{}).filter(([,t])=>t.mode==='instrument'&&t.channel===c.id)
    const grouped=highlight&&props.current.length>1
    menu(e,[
      {text:'Piano roll',hint:'F7', run:open},
      {text:'Channel settings',run:()=>{choose();win.open('sampler')}},
      ...(props.wrapper?[{text:'Plugin options',children:props.wrapper.generator(c)}]:[]),
      {text:'MIDI channel through',hint:'Note colors',checked:!!c.midiThrough,run:()=>change({midiThrough:!c.midiThrough})},
      {text:'MIDI layers…',run:()=>props.openLayers(c.id)},
      {text:'Load sample…',run:()=>props.sample(c.id)},
      {text:'Rename and color…',run:name},
      {text:'Change icon',children:iconMenu()},
      {text:'Group selected…',hint:'⌥G',run:()=>props.group(c.id)},
      {text:'Cut groups…',run:()=>props.cut(c.id)},
      {text:'Cut itself',checked:!!c.sampler?.cut&&c.sampler.cut===c.sampler.cutBy,run:()=>props.run('cutSelf',c.id)},
      {text:'Route to free mixer track',hint:'⌘L',run:()=>props.run('route',c.id)},
      ...(c.rackGroup?[{text:'Remove from '+c.rackGroup,run:()=>change({rackGroup:undefined})}]:[]),
      ...(linked.length?[{text:'Separate from instrument track',run:()=>edit(d=>{
        for(const [index,track] of linked)d.tracks![+index]=detachTrack(track)
      })}]:[]),
      {text:'Move up',hint:'⌥↑',run:()=>props.run('moveUp',c.id)},
      {text:'Move down',hint:'⌥↓',run:()=>props.run('moveDown',c.id)},
      {text:'View mixer track',hint:'F9',run:()=>showMixer(c.insert)},null,
      ...[2,4,8].map(gap=>({text:'Fill each '+gap+' steps',disabled:pattern.length/gap>20000,run:()=>fill(gap)})),
      {text:'Advanced fill…',disabled:!!c.audioClip||props.recording,run:()=>props.openFill(c.id)},
      {text:'Clear notes in pattern',run:()=>fill(0)},null,
      {text:'Cut',hint:'⌘X',run:()=>props.run('cut',c.id)},
      {text:'Copy',hint:'⌘C',run:()=>props.run('copy',c.id)},
      {text:'Paste',hint:'⌘V',disabled:!props.canPaste(),run:()=>props.run('paste',c.id)},
      {text:'Rotate left',hint:'⇧⌘←',run:()=>props.run('rotateLeft',c.id)},
      {text:'Rotate right',hint:'⇧⌘→',run:()=>props.run('rotateRight',c.id)},null,
      {text:'Solo',checked:c.solo,run:solo},
      {text:'Zip selected',hint:'⌥Z',run:()=>props.run('zip',c.id)},
      {text:grouped?'Clone selected':'Clone channel',hint:'⌥C',disabled:project.channels.length>=512,run:()=>props.run('clone',c.id)},
      {text:grouped?'Delete selected':'Delete channel',hint:'⌥⌫',disabled:project.channels.length===1,run:()=>props.run('delete',c.id)},
    ])
  }
  const period=props.period
  const piano=pianoView || notes.some(n=>!stepHit(n))
  const slots=useMemo(()=>stepsIn(notes),[notes])
  const ghost=useMemo(()=>rowGhosts(notes,period,piano?0:start,piano?pattern.length:Math.min(pattern.length,start+width)),[notes,period,piano,pattern.length,start,width])
  const echoes=useMemo(()=>stepsIn(ghost),[ghost])
  const lit=(n:number)=>!!(period&&n>=period?echoes:slots).get(n)?.some(hit=>!hit.muted)
  const paintRow=(d:Project,steps:number[],erase:boolean,commit:boolean)=>{
    if(commit)burnLoop(d,pattern.id,new Set([c.id]))
    paintSteps(d.patterns.find(a=>a.id===pattern.id)!,c.id,steps,erase,!!d.keepSteps)
  }
  function paint(e:PointerEvent<HTMLDivElement>) {
    if(e.button!==0&&e.button!==2)return
    e.preventDefault()
    choose()
    const rect=e.currentTarget.getBoundingClientRect()
    const hit=(x:number)=>Math.floor((x-rect.left)*width/rect.width)+start
    const first=hit(e.clientX)
    const erase=e.button===2 || lit(first)
    if(!erase && first<pattern.length)preview(c)
    const group=uid()
    let previous=first,burned=false
    const touched=new Set<number>()
    function set(at:number) {
      at=clamp(at,start,start+width-1)
      const changed:number[]=[]
      for(let n=Math.min(previous,at); n<=Math.max(previous,at);n++) {
        if(n>=pattern.length||n<0||touched.has(n)||lit(n)!==erase)continue
        touched.add(n)
        changed.push(n)
      }
      previous=at
      if(!changed.length)return
      const commit=!!period&&!burned&&changed.some(n=>n>=period)
      if(commit)burned=true
      edit(d=>paintRow(d,changed,erase,commit),group)
    }
    set(first)
    drag(e,(_x,_y,ev)=>set(hit(ev.clientX)))
  }
  if(c.zipped)return <div className={'dw-rack-row zipped'+(active?' current':'')} data-daw-channel={c.id}>
    <button className="dw-zip" title={'Unzip '+c.name} aria-label={'Unzip '+c.name} aria-pressed={highlight}
      style={{'--voice':c.color} as CSSProperties} onClick={e=>choose(e)}
      onDoubleClick={()=>change({zipped:false})} onContextMenu={e=>{e.preventDefault();change({zipped:false})}}>
      <span>{c.name}</span>
    </button>
  </div>
  const low=notes.reduce((v,n)=>Math.min(v,n.pitch),127)
  const high=notes.reduce((v,n)=>Math.max(v,n.pitch),0)
  const gate=canGate(c)?{insert:c.insert,target:chTarget(c.id,'enabled')}:undefined
  const gateLane=gate&&(props.controls.project??project).automation.find(l=>l.target===gate.target)
  const audible=!project.channels.some(c=>c.solo)||c.solo
  const draw=(rows:Note[])=>rows.map(n=>'M'+n.start+' '+(12+((high+low)/2-n.pitch)*18/Math.max(6,high-low))+'h'+n.length*.94).join(' ')
  return <div className={'dw-rack-row'+(active?' current':'')+(props.showLoop?' advanced':'')} data-daw-channel={c.id}
    onDragOver={e=>{if(e.dataTransfer.types.includes('application/x-daw-voice'))e.preventDefault()}}
    onDrop={e=>{
      const item=[...kits,...synths].find(([voice])=>voice===e.dataTransfer.getData('application/x-daw-voice'))
      if (item){e.stopPropagation();props.replace(...item,c)}
    }}>
    <div className="dw-rack-knobs">
      {mixerLevel(Number(!c.muted),gateLane,props.controls,value=>
        <Light title={c.name+' mute · right-click to solo'+(gate?' · Shift-right-click to automate':'')} active={value>=.5&&audible} solo={c.solo}
          menu={e=>gate&&e.shiftKey?props.controls.menu(e,gate):solo()}
          onClick={e=>e.altKey?edit(d=>{for(const row of d.channels)if(row.rackGroup===c.rackGroup)row.muted=value>=.5}):
            gate?props.controls.change(gate,Number(value<.5)):change({muted:!c.muted})}/>,gate)}
      <ChannelKnob channel={c} parameter="pan" title={c.name+' pan'} controls={props.controls} lanes={(props.controls.project??project).automation}/>
      <ChannelKnob channel={c} parameter="volume" title={c.name+' volume'} controls={props.controls} lanes={(props.controls.project??project).automation}/>
      {props.assignments&&<button className="dw-assign" title={'Target mixer track · '+project.inserts[c.insert]?.name+' · drag or double-click'}
        onPointerDown={e=>{
          if(e.button!==0)return
          const group=uid()
          drag(e,(_,dy)=>change({insert:clamp(c.insert-Math.round(dy/6),0,project.inserts.length-1)},group))
        }} onDoubleClick={()=>showMixer(c.insert)}
        onClick={e=>{if(e.detail===0)showMixer(c.insert)}}
        onContextMenu={e=>menu(e,project.inserts.map((t,i)=>({text:(i?i+'  ':'')+t.name,checked:i===c.insert,run:()=>change({insert:i})})))}>
        {c.insert||'---'}
      </button>}
    </div>
    <button className="dw-channel-name" style={{'--voice':c.color} as CSSProperties} title={c.name+' · Channel settings · right-click for options'}
      onClick={()=>{choose();win.open('sampler')}} onContextMenu={context}
      onAuxClick={e=>{
        if(e.button!==1)return
        e.preventDefault()
        if((e.target as Element).closest('svg'))menu(e,iconMenu())
        else name()
      }}>
      {!!c.icon&&<TrackIcon id={c.icon} size={12}/>}<span>{c.name}</span>{piano && <Piano size={12}/>}
    </button>
    <button title={'Select '+c.name} aria-pressed={highlight} className="dw-select-channel" onClick={e=>{choose(e);if(!e.shiftKey&&!e.ctrlKey&&!e.metaKey)preview(c)}} onContextMenu={e=>e.preventDefault()}
      aria-description="Right-click and drag to select a range. Double-click to select all visible channels."
      onPointerDown={e=>props.paintSelection(e,c.id)} onDoubleClick={()=>props.run('selectAll')}/>
    {piano ? <button title={'Piano roll · '+c.name} className="dw-mini" onClick={open} onContextMenu={context}>
      <svg viewBox={'0 0 '+pattern.length+' 24'} preserveAspectRatio="none">
        {ghost.length>0&&<path d={draw(ghost)} fill="none" stroke="currentColor" opacity=".37" strokeWidth={2}/>}
        <path d={draw(period?notes.filter(n=>n.start<period):notes)}
          fill="none" stroke="currentColor" strokeWidth={2}/>
      </svg>
    </button> :
    <div className="dw-steps" onPointerDown={paint} onContextMenu={e=>e.preventDefault()}>
      {Array.from({length:width},(_,i)=>{
        const n=i+start
        const note=lit(n)
        const looped=!!period&&n>=period
        const set=()=>{choose();edit(d=>paintRow(d,[n],note,looped))}
        return <button key={n} className={'dw-step'+(Math.floor(n/stepsPerBeat(project))%2?' red':'')+(note?' lit':'')+(looped?' ghost':'')}
          aria-label={c.name+' step '+(n+1)} aria-pressed={!!note} title={c.name+' · Step '+(n+1)+(looped?' · Loop · click to burn and edit':'')}
          disabled={n>=pattern.length} onClick={e=>{if(e.detail===0)set()}}><i/></button>
      })}
    </div>}
    {props.showLoop&&<LoopControl pattern={pattern} project={project} edit={edit} channel={c} notes={notes} colorful={props.colorful}/>}
    {active&&graph&&<RackGraph source={slots} start={start} width={width} patternId={pattern.id}
      channel={c.id} edit={edit} field={props.field} change={props.changeField}/>}
  </div>
}

export const Rack = memo(function Rack(props:Props) {
  const {project:p,pattern:a,win,edit,add}=props
  const [group,setGroup]=useState('All')
  const [extra,setExtra]=useState(new Set<string>())
  const groups=Array.from(new Set(p.channels.flatMap(c=>c.rackGroup?[c.rackGroup]:[])))
  const filter=group.startsWith('group:')&&!groups.includes(group.slice(6))?'All':group
  const active=props.channel.id
  const loops=useRackLoopTools(props,new Set([active,...extra]))
  const periods=useMemo(()=>rackPeriods(p,a),[p.signature,p.markers,a])
  const choose=(id:string,e?:MouseEvent)=>{
    if(e?.shiftKey) {
      const a=channels.findIndex(row=>row.id===active),b=channels.findIndex(row=>row.id===id)
      if(a>=0&&b>=0){setExtra(new Set(channels.slice(Math.min(a,b),Math.max(a,b)+1).map(row=>row.id)));return}
    }
    if(e?.metaKey||e?.ctrlKey) {
      const next=new Set(extra)
      if(next.has(id))next.delete(id)
      else next.add(id)
      setExtra(next)
      return
    }
    setExtra(new Set())
    props.selectChannel(id)
  }
  function groupSelected(id=active){
    const ids=id===active||extra.has(id)?new Set([...extra,active]):new Set([id])
    rename({title:'Group selected channels',value:p.channels.find(row=>row.id===id)?.rackGroup??'Group '+(groups.length+1),save:name=>{
      const label=name.trim().slice(0,160)
      if(!label)return
      edit(d=>{for(const row of d.channels)if(ids.has(row.id))row.rackGroup=label})
      setGroup('group:'+label)
      setExtra(new Set([...ids].filter(key=>key!==active)))
    }})
  }
  const [page,setPage]=useState(0)
  const [colors,gradient]=useState<string[]>()
  const [fillId,openFill]=useState<string>()
  const [cuts,showCut]=useState<string>()
  const cutting=cuts&&p.channels.find(c=>c.id===cuts)
  const addButton=useRef<HTMLButtonElement>(null)
  const [piano,setPiano]=useState(false)
  const {graph,setGraph}=props
  const [field,changeField]=useState<GraphKey>('velocity')
  const {menu,rename}=usePopup()
  const body=useRef<HTMLDivElement>(null)
  const width=16
  const pages=Math.max(1,Math.ceil(a.length/width))
  const start=width*clamp(page,0,pages-1)
  const shown=win.order.includes('rack')
  const {cursor,mode,playing}=props
  useEffect(()=>{
    const el=body.current
    if(!el||!shown)return
    const clips=mode==='song'?p.clips.filter(c=>c.pattern===a.id&&!c.muted&&!p.mutedTracks.includes(c.track)).sort((x,y)=>y.start-x.start):[]
    const draw=()=>{
      const now=cursor.get()
      const clip=clips.find(c=>now>=c.start&&now<c.start+c.length)
      const tick=!playing?-1:mode==='pattern'?now:clip?(now-clip.start+(clip.offset??0))%a.length:-1
      const cell=Math.floor(tick)-start
      el.style.setProperty('--dw-current-step',cell>=0&&cell<width?cell*100/width+'%':'-200%')
      el.style.setProperty('--dw-piano-playhead',tick<0?'-200%':tick*100/a.length+'%')
    }
    draw()
    return cursor.subscribe(draw)
  },[cursor,playing,mode,shown,p.clips,p.mutedTracks,a.id,a.length,start])
  const byChannel=useMemo(()=>{
    const rows=new Map<string,Note[]>()
    for(const note of a.notes) {
      const row=rows.get(note.channel)
      if(row)row.push(note)
      else rows.set(note.channel,[note])
    }
    return rows
  },[a.notes])
  useEffect(()=>{setPage(0)},[a.id])
  useEffect(()=>{
    const item=body.current?.querySelector<HTMLElement>('.dw-rack-row.current')
    if(item&&body.current){
      const scroller=body.current
      if(item.offsetTop<scroller.scrollTop)scroller.scrollTop=item.offsetTop
      else if(item.offsetTop+item.offsetHeight>scroller.scrollTop+scroller.clientHeight)
        scroller.scrollTop=item.offsetTop+item.offsetHeight-scroller.clientHeight
    }
  },[props.channel.id,graph])
  const length=()=>rename({title:'Pattern length in steps',value:String(a.length),save:v=>{
    if(Number.isFinite(Number(v))&&Number(v)>0)edit(d=>resizePattern(d,a.id,Number(v)))
  }})
  const swingTarget={insert:0,target:'swing'} as const
  const sizes=[...new Set([4,8,12,16,24,32,48,64,128,...[1,2,4,8].map(n=>n*stepsPerBar(p))])].sort((a,b)=>a-b)
  const tools=<>
    {mixerLevel(p.swing,(props.controls.project??p).automation.find(a=>a.target==='swing'),props.controls,value=>
      <Knob title="Main swing" value={value} set={(swing,g)=>props.controls.change(swingTarget,swing,g)}
        menu={e=>props.controls.menu(e,swingTarget)} size={19}/>)}
    <button className="dw-steps-length" title="Pattern length in steps" onClick={length} onContextMenu={e=>menu(e,sizes.map(size=>({
      text:size+' steps',hint:size%stepsPerBar(p)?'':size/stepsPerBar(p)+(size===stepsPerBar(p)?' bar':' bars'),checked:size===a.length,run:()=>edit(d=>resizePattern(d,a.id,size))
    })))}>{a.length}</button>
    {loops.tool}
    <Tool title="Graph editor" active={graph} onClick={()=>setGraph(!graph)}><BarChart3 size={14}/></Tool>
    <Tool title="Show piano roll previews" active={piano} onClick={()=>setPiano(!piano)}><Grid2X2 size={13}/></Tool>
  </>
  const channels=p.channels.filter(c=>filter==='All'||(filter==='Unsorted'&&!c.rackGroup&&!c.audioClip)||
    (filter==='Audio'&&c.sample)||(filter==='Active'&&byChannel.has(c.id))||
    (c.rackGroup&&filter==='group:'+c.rackGroup))
  const actions=useRackCommands(props,{channels,extra,setExtra,body,filter,setGroup,groups,groupSelected})
  return <><Frame id="rack" win={win} tools={tools} icon={<>
    <select className="dw-group" value={filter} aria-label="Channel display filter" onChange={e=>{setGroup(e.target.value);setExtra(new Set())}}>
      {['All','Unsorted','Audio','Active'].map(g=><option key={g}>{g}</option>)}
      {groups.map(name=><option key={'group:'+name} value={'group:'+name}>{name}</option>)}
    </select>
    <button title="Play selected pattern" onClick={props.playPattern}><Volume2 size={13}/></button>
  </>} menu={e=>menu(e,[
    {text:'Add one…',run:()=>addButton.current?.click()},
    {text:'Set pattern length…',run:length},
    {text:'Graph editor',hint:'⌘K',checked:graph,run:()=>setGraph(!graph)},
    {text:'Advanced fill…',disabled:!!props.channel.audioClip||props.recording,run:()=>openFill(active)},
    {text:'Mute removed steps',checked:p.keepSteps,run:()=>edit(d=>{d.keepSteps=!d.keepSteps})},
    {text:'Piano roll previews',checked:piano,run:()=>setPiano(!piano)},
    {text:'Mixer track selectors',hint:'⌥M',checked:actions.assignments,run:()=>actions.run('toggleAssignments')},
    ...rackMenu({p,a,rows:channels,ids:actions.current,edit,report:props.report,rename,run:actions.run,gradient,
      select:ids=>props.commands.current?.select?.(ids)}),null,
    {text:'Route to free mixer tracks',hint:'⌘L',run:()=>actions.run('route')},
    {text:'Clone selected',hint:'⌥C',run:()=>actions.run('clone')},
    {text:'Delete selected',hint:'⌥⌫',run:()=>actions.run('delete')},
    {text:'Zip selected',hint:'⌥Z',run:()=>actions.run('zip')},
    {text:'Unzip all',hint:'⌥U',run:()=>actions.run('unzip')},null,
    {text:'Group selected…',hint:'⌥G',run:()=>groupSelected()},
    {text:'Group by mixer track',run:()=>{
      edit(d=>{for(const c of d.channels)c.rackGroup=(c.insert+' · '+d.inserts[c.insert]!.name).slice(0,160)})
      setGroup('All')
    }},
    ...(filter.startsWith('group:')?[{text:'Ungroup '+filter.slice(6),run:()=>{
      edit(d=>{for(const row of d.channels)if(row.rackGroup===filter.slice(6))delete row.rackGroup})
      setGroup('All')
    }}]:[]),
    {text:'Restretch all',hint:'⌥⌘R',run:()=>actions.run('restretch')},
    {text:'Enable all channels',run:()=>edit(d=>d.channels.forEach(c=>{c.solo=false;c.muted=false}))},
  ])}>
    <div ref={body} className={'dw-rack-body'+(actions.assignments?'':' no-assignments')}>
      {channels.map(c=><Row key={c.id} {...props} {...actions} c={c} notes={byChannel.get(c.id)??none} start={start} width={width}
        period={periods.get(c.id)??0} showLoop={loops.showLoop} colorful={loops.colorful} pianoView={piano} extra={extra} group={groupSelected} cut={showCut} openFill={openFill} choose={choose} field={field} changeField={changeField}/>)}
      {!channels.length&&<button className="dw-empty" onClick={()=>setGroup('All')}>No matches · Show all channels</button>}
    </div>
    <div className="dw-rack-foot">
      <button ref={addButton} onClick={add} title="Add channel" aria-label="Add channel"><Plus size={16}/></button>
      <button title="Previous steps" disabled={!start} onClick={()=>setPage(start/width-1)}><ChevronLeft size={14}/></button>
      <input aria-label="Rack page" type="range" min="0" max={pages-1||1} disabled={pages===1} value={start/width} onChange={e=>setPage(+e.target.value)}/>
      <small>{start+1}–{Math.min(start+width,Math.ceil(a.length))}</small>
      <button title="Next steps" disabled={start/width>=pages-1} onClick={()=>setPage(start/width+1)}><ChevronRight size={14}/></button>
    </div>
  </Frame>
  {fillId&&<RackFill first={fillId} p={p} pattern={a} rows={byChannel} periods={periods} edit={edit}
    stopTransport={props.playing?props.stopTransport:undefined} recording={props.recording} close={()=>openFill(undefined)}/>}
  {colors&&<RackGradient ids={colors} channels={p.channels} close={()=>gradient(undefined)} edit={edit}/>}
  {cutting&&<CutGroups channels={p.channels} source={cutting} close={()=>showCut(undefined)} edit={edit}/>}
  </>
})
