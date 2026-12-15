import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown, ArrowUp, Check, Copy, Dices, Lock, Minus, Play, Plus, Redo2, RefreshCcw, Save,
  Split, Trash2, Undo2, Wand2, X, ZoomIn, ZoomOut,
} from 'lucide-react'
import { clamp, makePattern } from './model'
import type { TimeRange } from './audioPlan'
import { switches } from './routingLayers'
import { meterMap } from './editorsMeter'
import { Audition } from './editorsAudition'
import { ChordViewer } from './editorsChordViewer'
import { processors, rhythmsFor, type Processor } from './editorsCompose'
import type { NoteToolProps } from './editorsDialog'
import { chordName, chromatic, intervals, qualities, quality, type Tonality } from './editorsHarmony'
import { colors } from './editorsParameters'
import {
  accompaniment, alternatives, beginnings, defaultHarmony, evidence, generate, maxBlocks, modes, parseProgression,
  performanceNotes, performances, policies, progression, retune, substitute, transposeChord, voicings,
  type Block, type Generation, type Harmony, type Policy,
} from './editorsProgression'
import { progressions } from './editorsRiff'
import { timeSpan } from './editorsSelection'
import { detectKey } from './editorsStamps'
import { scaleNames, type Scale } from './editorsTools'
import './editorsProgression.css'

type Props=NoteToolProps&{switchTool:(t:Processor,simple?:boolean)=>void}
type History={past:Harmony[];next:Harmony[];value:Harmony;group?:string}
const variants=['Chord','Performance','Notes'] as const
type Variant=typeof variants[number]
const format=(n:number)=>Number(n.toFixed(3))
const stored='orion.piano.progressions.v1'
function saved() {
  try {
    const all=JSON.parse(localStorage.getItem(stored)??'[]')
    if(Array.isArray(all))return all.filter((row):row is string=>typeof row==='string'&&row.length<=1024).slice(0,64)
  } catch { /* Storage can be disabled by the browser. */ }
  return []
}

export function ProgressionView(props:Props) {
  const {project,pattern,channel,selected,range,close,notes,switchTool}=props
  const ref=useRef<HTMLDialogElement>(null)
  const line=useRef<HTMLInputElement>(null)
  const clipboard=useRef<Block[]>([])
  const area=useMemo(()=>selected?timeSpan(notes)??range:range,[notes,selected,range])
  const start=area?.start??0
  const {beat,bar,signature}=useMemo(()=>meterMap(project,pattern.id).at(start),[project,pattern.id,start])
  const duration=Math.max(1e-7,area?(area.end-start)/4:Math.min(bar,pattern.length/4))
  const original=useMemo(()=>{
    const rack=project.layers?.find(r=>r.enabled&&r.source===channel.id)
    const keys=rack?switches(rack):undefined
    return notes.filter(n=>n.channel===channel.id&&(n.slide||!keys?.has(n.pitch))&&
      (!area||n.start+n.length>start&&n.start<area.end))
  },[project.layers,notes,channel.id,area,start])
  const [history,setHistory]=useState<History>(()=>{
    const detected=props.scale==='Chromatic'&&original.length>=3?detectKey(original,props.root):undefined
    const key=detected??{root:props.root,scale:props.scale==='Chromatic'?'Major':props.scale}
    const value=defaultHarmony(key,duration,start,original,beat,Math.floor(Math.random()*2**31))
    return {value,past:[],next:[]}
  })
  const s=history.value
  const {blocks}=s
  const [selection,select]=useState<number[]>([])
  const active=selection.filter(i=>i<blocks.length)
  const index=active.at(-1)??0,b=blocks[index]!
  const [mode,setMode]=useState<Generation>(original.length?'Analyze':'Start over')
  const [relative,roman]=useState(false)
  const [zoom,zoomTo]=useState(1)
  const [tab,show]=useState<Variant>('Chord')
  const [options,expand]=useState(false)
  const [policy,setPolicy]=useState<Policy>('Keep')
  const [solo,isolate]=useState(false)
  const [newPattern,send]=useState(false)
  const [names,type]=useState('')
  const [presets,store]=useState(saved)
  const [error,warn]=useState('')
  const [cue,preview]=useState<TimeRange>()
  const [unit,snap]=useState(props.snap||beat/4)
  const [updateScale,link]=useState(true)
  const [seedLock,lock]=useState(false)
  const times=useMemo(()=>beginnings(blocks,start),[blocks,start])
  const end=times.at(-1)!
  const data=useMemo(()=>evidence(blocks,start,original),[blocks,start,original])
  const suggestions=useMemo(()=>alternatives(s,index,data[index]),[s,index,data])
  const rendered=useMemo(()=>performanceNotes(s,channel.id,props.color,start),[s,channel.id,props.color,start])
  const together=useMemo(()=>accompaniment(s,start,original,newPattern?'Keep':policy),[s,start,original,policy,newPattern])
  const notesToPlay=useMemo(()=>!rendered?[]:solo?rendered:rendered.concat(together.kept),[rendered,solo,together])
  const count=useMemo(()=>project.patterns.reduce((acc,p)=>acc+p.notes.length,0),[project.patterns])
  const issue=!rendered?'Choose a shorter duration or a coarser performance interval.':
    !rendered.length?'Enable main or bass notes.':
    count+rendered.length-(newPattern?0:together.remove.size)>250000?'This would exceed the 250,000-note project limit.':
    newPattern&&project.patterns.length>=1024?'The project already contains 1,024 patterns.':''
  const lengths=useMemo(()=>{
    const options=new Map(rhythmsFor({signature},duration))
    options.set(2*bar,'2 bars')
    return [...options].sort((a,b)=>a[0]-b[0])
  },[signature,duration,bar])
  useLayoutEffect(()=>{
    const node=ref.current!
    node.showModal()
    node.focus({preventScroll:true})
    return ()=>node.close()
  },[])
  function update(change:Partial<Harmony>,group?:string) {
    warn('')
    setHistory(h=>({value:{...h.value,...change},next:[],group,
      past:group&&group===h.group?h.past:h.past.slice(-63).concat(h.value)}))
  }
  function edit(blocks:Block[],group?:string) {
    if(blocks.length>maxBlocks)return warn('A progression can have at most '+maxBlocks+' chords.')
    update({blocks},group)
  }
  function revert(redo=false) {
    const {past,value,next}=history
    if(redo&&next.length)setHistory({value:next[0]!,past:past.concat(value),next:next.slice(1)})
    else if(!redo&&past.length)setHistory({value:past.at(-1)!,past:past.slice(0,-1),next:[value,...next]})
    else return
    warn('')
    select([])
  }
  function choose(i:number,multi=false) {
    select(current=>multi?current.includes(i)?current.filter(j=>j!==i):current.concat(i):[i])
  }
  function modify(fn:(b:Block)=>Block,i=index) {
    const target=active.includes(i)?active:[i]
    edit(blocks.map((b,j)=>target.includes(j)?fn(b):b))
    if(!active.includes(i))select(target)
  }
  function patch(partial:Partial<Block>) {modify(b=>({...b,...partial}))}
  function invert(i:number,d:number) {
    modify(b=>({...b,inversion:clamp((b.inversion??0)+d,-4,4)}),i)
  }
  function transpose(i:number,d:number) {modify(b=>transposeChord(b,d),i)}
  function root(key:Tonality) {update({...key,blocks:retune(s,key)})}
  function play(i:number,rest=false) {
    preview({start:times[i]!,end:rest?end:times[i+1]!})
  }
  function copy() {clipboard.current=(active.length?active:[index]).slice().sort((a,b)=>a-b).map(i=>blocks[i]!)}
  function paste() {
    if(!clipboard.current.length)return
    const next=blocks.slice()
    next.splice(index,clipboard.current.length,...clipboard.current)
    edit(next)
  }
  function remove() {
    const retained=blocks.filter((_,i)=>!(active.length?active:[index]).includes(i))
    if(!retained.length)return warn('Keep at least one chord.')
    edit(retained)
    select([])
  }
  function generateNow(only?:Set<number>) {
    const next={...s,seed:seedLock?s.seed:(s.seed+1)>>>0}
    update({blocks:generate(next,mode,data,only),seed:next.seed})
  }
  function resize(count:number) {
    const next=blocks.slice(0,Math.max(1,count))
    while(next.length<count)next.push({...blocks[next.length%blocks.length]!,locked:false})
    edit(next)
    select([])
  }
  function pass(i:number) {
    if(blocks.length>=maxBlocks||blocks[i]!.length<1/48)return warn('Split a longer chord or reduce the number of chords.')
    const left={...blocks[i]!,length:blocks[i]!.length/2,locked:false}
    const parts=blocks.slice()
    parts.splice(i,1,left,{...blocks[i]!,length:left.length})
    edit(generate({...s,blocks:parts},mode,evidence(parts,start,original),new Set([i])))
    select([i])
  }
  function input(text:string,replace=false) {
    const value=parseProgression(s,text,duration,replace?[]:active,data)
    if(typeof value==='string')return warn(value)
    edit(replace?value.slice(0,text.split(' ').length):value)
    select([])
    type('')
  }
  const text=blocks.map(c=>chordName(c,relative?s:undefined)).join(' ')
  function save() {
    const absolute=blocks.map(c=>chordName(c)).join(' ')
    const next=[absolute,...presets.filter(x=>x!==absolute)].slice(0,64)
    if(typeof parseProgression(s,absolute,duration)==='string')return warn('This scale needs a custom interval. Save the notes as a pattern instead.')
    try {
      localStorage.setItem(stored,JSON.stringify(next))
      store(next)
      type(absolute)
      warn('')
    } catch { warn('Preset storage is unavailable.') }
  }
  function accept() {
    if(issue||!rendered)return
    if(updateScale)props.useKey?.({root:s.root,scale:s.scale})
    if(newPattern) {
      const next=makePattern(project.patterns.length+1,Math.max(1/1024,end-start))
      next.name=('Chords · '+channel.name).slice(0,160)
      next.color=channel.color
      next.notes=rendered.map(n=>({...n,start:n.start-start}))
      props.accept(next.notes,next,new Set())
    } else props.accept(rendered.concat(together.replacements),undefined,together.remove)
  }
  const rhythms=(val:number)=>[...lengths,...lengths.some(([n])=>n===val)?[]:[[val,format(val)+' stp'] as [number,string]]]
    .map(([value,label])=><option key={value} value={value}>{label}</option>)
  function amount(name:string,key:'gate'|'density'|'levels'|'strum'|'adventure',min=0,max=100,step=1) {
    return <label>{name}<input type="range" aria-label={name} value={s[key]} min={min} max={max} step={step}
      onChange={e=>update({[key]:+e.target.value},key)}/>
      <output>{format(s[key])}{step===1?'%':' stp'}</output></label>
  }
  function alternativesAt(i:number) {select([i]);expand(true);show('Chord')}
  return <dialog ref={ref} className="daw-note-dialog daw-harmony" aria-label="Chord progression" onCancel={close}
    onContextMenu={e=>e.preventDefault()} onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      const mod=e.ctrlKey||e.metaKey
      const key=e.key.toLowerCase()
      if(e.target instanceof HTMLInputElement&&e.target.type!=='range') {
        if(e.target===line.current&&e.key==='Enter'){input(names);e.preventDefault()}
        return
      }
      if(mod&&key==='z')revert(e.shiftKey||e.altKey)
      else if(mod&&key==='a')select(blocks.map((_,i)=>i))
      else if(mod&&key==='d')select([])
      else if(mod&&key==='c')copy()
      else if(mod&&key==='v')paste()
      else if(mod&&key==='g')generateNow()
      else if(key==='delete')remove()
      else if(key==='backspace')snap(unit?0:props.snap||beat/4)
      else if(e.shiftKey&&key==='z')zoomTo(1)
      else if(e.target instanceof HTMLSelectElement)return
      else if(key===' '){if(!e.repeat)ref.current?.querySelector<HTMLButtonElement>('[data-audition]')?.click()}
      else if(e.key==='Enter'&&!(e.target instanceof HTMLButtonElement))accept()
      else return
      e.preventDefault()
    }}>
    <header>
      <Wand2 size={15}/>
      <select aria-label="Note tool" value="Chord progression" onChange={e=>switchTool(e.target.value as Processor)}>
        {Object.keys(processors).map(name=><option key={name}>{name}</option>)}
      </select>
      <b>{channel.name}</b>
      <button title="Four-chord controls and tool presets" onClick={()=>switchTool('Chord progression',true)}>Quick controls</button>
      <button title="Close chord progression" onClick={close}><X size={15}/></button>
    </header>
    <section className="daw-harmony-row primary">
      <button className="harmony-generate" title="Generate progression (Ctrl+G)" onClick={()=>generateNow()}><Dices size={15}/> Generate</button>
      <select aria-label="Generation mode" value={mode} onChange={e=>setMode(e.target.value as Generation)}>
        {modes.map(m=><option key={m} disabled={m==='Analyze'&&!original.length}>{m}</option>)}
      </select>
      <button title={'Lock variation seed · '+s.seed} aria-pressed={seedLock} onClick={()=>lock(!seedLock)}><Lock size={12}/></button>
      <i/>
      <select aria-label="Melody root" title="Key" value={s.root} onChange={e=>root({root:+e.target.value,scale:s.scale})}>
        {chromatic.map((name,i)=><option value={i} key={name}>{name}</option>)}
      </select>
      <select aria-label="Melody scale" title="Scale" value={s.scale} onChange={e=>root({root:s.root,scale:e.target.value as Scale})}>
        {scaleNames().filter(n=>n!=='Chromatic').map(name=><option key={name}>{name}</option>)}
      </select>
      <label>Octave<select aria-label="Octave" value={s.octave} onChange={e=>update({octave:+e.target.value})}>
        {[1,2,3,4,5,6,7,8,9].map(n=><option key={n}>{n}</option>)}
      </select></label>
      {amount('Adventure','adventure')}
    </section>
    <section className="daw-harmony-row">
      <select aria-label="Progression preset" value="" onChange={e=>{
        const id=+e.target.value
        if(!Number.isInteger(id))return
        if(id>=progressions.length)input(presets[id-progressions.length]!,true)
        else {
          const source=progression(s,duration,progressions[id]!)
          edit(blocks.map((b,i)=>b.locked?b:substitute(b,source[i%source.length]!)))
        }
      }}>
        <option disabled value="">Progressions</option>
        {progressions.map((p,i)=><option key={i} value={i}>{progression(s,duration,p).map(c=>chordName(c,s)).join(' · ')}</option>)}
        {!!presets.length&&<optgroup label="Saved">{presets.map((entry,i)=><option key={entry} value={i+progressions.length}>{entry}</option>)}</optgroup>}
      </select>
      <button title="Save chord names as a preset" onClick={save}><Save size={13}/></button>
      <i/>
      <button title="Get current progression" onClick={()=>{type(text);select([]);line.current?.focus()}}><Copy size={13}/></button>
      <input ref={line} aria-label="Type progression" placeholder="Cmaj7 G/B Am F  ·  I V vi IV"
        title="Type names or numerals · = keep · . repeat · ? regenerate" maxLength={1024} value={names}
        onChange={e=>{type(e.target.value);warn('')}}/>
      <button title="Use typed chords from selection" disabled={!names.trim()} onClick={()=>input(names)}><Check size={14}/></button>
      <i/>
      <button title="Undo chord edit" disabled={!history.past.length} onClick={()=>revert()}><Undo2 size={13}/></button>
      <button title="Redo chord edit" disabled={!history.next.length} onClick={()=>revert(true)}><Redo2 size={13}/></button>
      <button title="Roman numerals" aria-pressed={relative} onClick={()=>roman(!relative)}>I / V</button>
    </section>
    <ChordViewer s={s} relative={relative} times={times} beat={beat} unit={unit} zoom={zoom} zoomTo={zoomTo}
      melody={original} selected={active} color={props.color} edit={edit} choose={choose} alternates={alternativesAt}
      play={play} transpose={transpose} pass={pass} invert={invert} add={()=>resize(blocks.length+1)}/>
    <section className="daw-harmony-row secondary">
      <button title="Remove last chord" disabled={blocks.length<=1} onClick={()=>resize(blocks.length-1)}><Minus size={12}/></button>
      <label>Count <select aria-label="Chord count" value={blocks.length} onChange={e=>resize(+e.target.value)}>
        {Array.from({length:maxBlocks},(_,i)=><option key={i}>{i+1}</option>)}
      </select></label>
      <button title="Add chord" disabled={blocks.length>=maxBlocks} onClick={()=>resize(blocks.length+1)}><Plus size={12}/></button>
      <label>{active.length?'Length':'All lengths'}<select aria-label="Chord duration" value={b.length}
        onChange={e=>active.length?patch({length:+e.target.value}):edit(blocks.map(b=>({...b,length:+e.target.value})))}>
        {rhythms(b.length)}
      </select></label>
      <label>Snap<select aria-label="Resize snap" value={unit} onChange={e=>snap(+e.target.value)}>
        <option value={0}>None</option>{unit?rhythms(unit):rhythms(beat)}
      </select></label>
      <span>{format((end-start)/beat)} beats</span>
      <button title="Fit viewer" onClick={()=>zoomTo(1)}>{Math.round(100*zoom)}%</button>
      <button title="Zoom out" onClick={()=>zoomTo(Math.max(1,zoom-.25))}><ZoomOut size={13}/></button>
      <button title="Zoom in" onClick={()=>zoomTo(Math.min(4,zoom+.25))}><ZoomIn size={13}/></button>
    </section>
    <section className="daw-harmony-details">
      <div className="daw-harmony-inspector">
        <div className="daw-harmony-row">
          {variants.map(v=><button key={v} aria-pressed={tab===v} onClick={()=>show(v)}>{v}</button>)}
          <span>{active.length>1?active.length+' chords':(index+1)+' · '+chordName(b)}</span>
          <button title="Preview from chord" onClick={()=>play(index,true)}><Play size={11} fill="currentColor"/> From here</button>
        </div>
        {tab==='Chord'&&<>
          <div className="daw-harmony-row">
            <select aria-label="Chord root" value={b.root} onChange={e=>patch({root:+e.target.value})}>
              {chromatic.map((n,i)=><option key={i} value={i}>{n}</option>)}
            </select>
            <select aria-label="Chord type" value={quality(b)??'custom'} onChange={e=>patch({intervals:intervals(e.target.value)})}>
              {quality(b)===undefined&&<option disabled value="custom">Scale</option>}
              {qualities.map(q=><option key={q} value={q}>{q||'Major'}</option>)}
            </select>
            <label>Bass<select aria-label="Fixed bass" value={b.fixedBass??''} onChange={e=>patch({fixedBass:e.target.value===''?undefined:+e.target.value})}>
              <option value="">Root</option>
              {chromatic.map((n,i)=><option key={i} value={i}>{n}</option>)}
            </select></label>
            <button title="Regenerate selected chords" disabled={b.locked} onClick={()=>generateNow(new Set(active.length?active:[index]))}><RefreshCcw size={13}/></button>
            <button title="Add passing chord" onClick={()=>pass(index)}><Split size={13}/></button>
            <button title="Delete chord" disabled={blocks.length===1} onClick={remove}><Trash2 size={13}/></button>
          </div>
          <div className="daw-harmony-row">
            <label>Invert<select aria-label="Inversion" value={b.inversion??''} onChange={e=>patch({inversion:e.target.value===''?undefined:+e.target.value})}>
              <option value="">Auto</option>
              {[-4,-3,-2,-1,0,1,2,3,4].map(i=><option key={i}>{i}</option>)}
            </select></label>
            <button title="Transpose down" onClick={()=>transpose(index,-1)}><ArrowDown size={12}/></button>
            <button title="Transpose up" onClick={()=>transpose(index,1)}><ArrowUp size={12}/></button>
            <button title="Chord octave down" onClick={()=>transpose(index,-12)}>−12</button>
            <button title="Chord octave up" onClick={()=>transpose(index,12)}>+12</button>
            <label>Color<select aria-label="Chord color" style={{color:colors[b.color??props.color]}} value={b.color??props.color} onChange={e=>patch({color:+e.target.value})}>
              {colors.map((c,i)=><option key={i} value={i} style={{color:c}}>{i+1}</option>)}
            </select></label>
          </div>
          <div className="daw-harmony-row">
            <button aria-pressed={options} onClick={()=>expand(!options)}>Alternatives</button>
            {suggestions.slice(0,options?7:4).map(c=><button key={chordName(c)} title={'Try '+chordName(c)} onClick={()=>{
              modify(b=>substitute(b,c))
              play(index)
            }}>{chordName(c,relative?s:undefined)}</button>)}
          </div>
        </>}
        {tab==='Performance'&&<>
          <div className="daw-harmony-row">
            <select aria-label="Performance style" value={s.performance} onChange={e=>{
              const performance=e.target.value as Harmony['performance']
              update({performance,...performance==='Bassline'?{bass:true}:{}})
            }}>
              {performances.map(v=><option key={v}>{v}</option>)}
            </select>
            <select aria-label="Voicing" value={s.voicing} onChange={e=>update({voicing:e.target.value as Harmony['voicing']})}>
              {voicings.map(v=><option key={v}>{v}</option>)}
            </select>
            <button aria-pressed={s.smooth} onClick={()=>update({smooth:!s.smooth})}>Voice leading</button>
          </div>
          <div className="daw-harmony-row">
            {amount('Gate','gate',5)}
            {s.performance==='Humanize'?amount('Dynamics','levels'):
              s.performance!=='Hold'&&amount('Density','density')}
          </div>
          <div className="daw-harmony-row">
            {s.performance==='Humanize'?amount('Strum','strum',0,.5,.01):s.performance!=='Hold'&&
              <label>Interval<select aria-label="Performance interval" value={s.interval} onChange={e=>update({interval:+e.target.value})}>{rhythms(s.interval)}</select></label>}
            {s.performance!=='Hold'&&<button onClick={()=>update({seed:(s.seed+1)>>>0})}><Dices size={13}/> Vary</button>}
          </div>
        </>}
        {tab==='Notes'&&<>
          <div className="daw-harmony-row">
            <label>Existing notes<select aria-label="Existing notes" disabled={newPattern} value={policy} onChange={e=>setPolicy(e.target.value as Policy)}>
              {policies.map(name=><option key={name}>{name}</option>)}
            </select></label>
            <button aria-pressed={s.group} onClick={()=>update({group:!s.group})}>Group chords</button>
          </div>
          <div className="daw-harmony-row">
            <span>Chord {index+1}</span>
            <button aria-pressed={b.main??s.main} onClick={()=>patch({main:!(b.main??s.main)})}>Main notes</button>
            <button aria-pressed={b.bass??(s.bass||b.fixedBass!==undefined)}
              onClick={()=>patch({bass:!(b.bass??(s.bass||b.fixedBass!==undefined))})}>Bass note</button>
            <button onClick={()=>patch({bass:undefined,main:undefined})}>Use global</button>
          </div>
          <div className="daw-harmony-row">
            <button aria-pressed={updateScale} onClick={()=>link(!updateScale)}>Set Piano roll scale</button>
            <button aria-pressed={solo} onClick={()=>isolate(!solo)}>Solo preview</button>
          </div>
        </>}
      </div>
      <div className="daw-note-inspect">
        {!issue?<Audition notes={notesToPlay} original={original} project={project} channel={channel} pattern={pattern}
          cue={cue} span={{start,end}} stopTransport={props.stopTransport}/>:<p>{issue}</p>}
      </div>
    </section>
    {error&&<div role="alert">{error}</div>}
    <footer>
      <button aria-pressed={s.main} onClick={()=>update({main:!s.main})}>Main</button>
      <button aria-pressed={s.bass} onClick={()=>update({bass:!s.bass})}>Bass</button>
      <select aria-label="Destination" value={newPattern?'New pattern':'Layer'} onChange={e=>send(e.target.value==='New pattern')}>
        <option>Layer</option><option>New pattern</option>
      </select>
      <span>{newPattern?'Create pattern':original.length?policy+' · '+(selected?'selection':area?'time range':'channel'):'Add to channel'}</span>
      <button onClick={close}>Cancel</button>
      <button disabled={!!issue} className="daw-note-apply" onClick={accept}>Accept</button>
    </footer>
  </dialog>
}
