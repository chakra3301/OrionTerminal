import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Dices, FolderOpen, Ghost, RotateCcw, Wrench, X } from 'lucide-react'
import { compose, orders, processors, rhythmsFor, settings, type Processor, type Settings } from './editorsCompose'
import { Audition } from './editorsAudition'
import { ProgressionView } from './editorsProgressionView'
import { isArtTool } from './editorsArticulate'
import { ArtControls } from './editorsArtControls'
import { LfoControls } from './editorsLfoControls'
import { ToolPresets } from './editorsPresets'
import { clocks, exampleScores, modulations, orientations, rates, templates, timeModes } from './editorsTemplate'
import { Knob } from './controls'
import { switches } from './routingLayers'
import { keyNames } from './editorsKeyNames'
import { expression, type Parameter, type Property } from './editorsParameters'
import { grooves, layerGuide, pulses, type ScoreReference } from './editorsGuide'
import { motion, progressions, roman } from './editorsRiff'
import { endOf, noteName } from './editorsTimeline'
import { duplicateItems, timeSpan } from './editorsSelection'
import { scaleNames, type Scale } from './editorsTools'
import { makePattern, stepsPerBar, type Channel, type Note, type Pattern, type Project } from './model'
import type { TimeRange } from './audioPlan'
import './editorsDialog.css'

export type NoteToolProps={
  initial:Processor;notes:Note[];channel:Channel;pattern:Pattern;project:Project;selected:boolean
  color:number;root:number;scale:Scale;snap:number;range?:TimeRange;stopTransport?:()=>void
  reference?:Pattern;showGuide:(guide:Pattern)=>void;close:()=>void; property?:Property;trigger?:number
  accept:(next:Note[],created:Pattern|undefined,remove:Set<string>)=>void
  useKey?:(key:{root:number;scale:Scale})=>void
}
type Destination='Edit'|'Layer'|'New pattern'
type FileSource={name:string;patterns:Pattern[];channels:Channel[]}
const destinations:Destination[]=['Edit','Layer','New pattern']

export function NoteDialog(props:NoteToolProps) {
  const [tool,open]=useState(props.initial)
  const [quick,simple]=useState(false)
  const switchTool=(next:Processor,short=false)=>{open(next);simple(short)}
  return tool==='Chord progression'&&!quick?
    <ProgressionView {...props} switchTool={switchTool}/>:
    <StandardDialog {...props} initial={tool} switchTool={switchTool}/>
}

function StandardDialog(props:NoteToolProps&{switchTool:(tool:Processor)=>void}) {
  const {initial,close,notes,snap,root,scale,channel,pattern,project,selected,reference}=props
  const selection=useMemo(()=>selected?timeSpan(notes):props.range,[notes,selected,props.range])
  const availableTime=selection?selection.end-selection.start:pattern.length
  const rhythms=rhythmsFor(project,snap)
  const bar=stepsPerBar(project)
  const harmony=new Map(rhythms)
  if(!harmony.has(bar/4))harmony.set(bar/4,'¼ bar')
  harmony.set(bar*2,'2 bars')
  const durations=[...harmony].sort((a,b)=>a[0]-b[0])
  const chordTime=durations.reduce((n,[d])=>d*4<=availableTime?d:n,durations[0]![0])
  const names=useMemo(()=>keyNames(project,channel),[project,channel])
  const triggers=useMemo(()=>{
    const rack=project.layers?.find(r=>r.source===channel.id&&r.enabled)
    return rack?switches(rack):new Set<number>()
  },[project.layers,channel.id])
  const defaults=(tool:Processor)=>({...settings(tool,snap,root,scale,!notes.length,project),color:props.color,chordTime,
    trigger:props.trigger??triggers.values().next().value??names.keys().next().value??24,
    control:props.property&&props.property in expression?props.property as Parameter:'velocity' as const,
  })
  const [s,update]=useState(()=>defaults(initial))
  if(!rhythms.some(([n])=>n===s.interval))rhythms.push([s.interval,+s.interval.toFixed(3)+' stp'])
  if(!durations.some(([n])=>n===s.chordTime))durations.push([s.chordTime,+s.chordTime.toFixed(3)+' stp'])
  const ref=useRef<HTMLDialogElement>(null)
  const {tool}=s
  const riff=tool==='Riff machine',chords=tool==='Chord progression'
  const random=tool==='Randomizer',burn=tool==='Burn MIDI',quantize=tool==='Quantize'
  const generated=riff||chords||burn||random&&s.sequence
  const chop=tool==='Chop',arp=tool==='Arpeggiate',strum=tool==='Strum'
  const score=(arp||chop)&&s.template==='Score'
  const reroll=random||riff||chords||tool==='Articulate'&&!!s.randomLength||strum&&(s.timing>0||s.order==='Random')||arp&&!score&&s.order==='Random'
  const [presetVersion,reload]=useState(0)
  const [destination,send]=useState<Destination>(burn?'New pattern':'Edit')
  const [file,load]=useState<FileSource>()
  const [error,fail]=useState('')
  const [importing,wait]=useState(false)
  const input=useRef<HTMLInputElement>(null)
  const references=useMemo<ScoreReference[]>(()=>{
    const other:ScoreReference[]=project.patterns.filter(p=>p.notes.length&&p.id!==pattern.id&&p.id!==reference?.id)
    const ghosts=pattern.notes.filter(n=>n.channel!==channel.id)
    if(ghosts.length)other.unshift({...pattern,id:'ghosts-'+pattern.id,name:'Ghost channels',notes:ghosts})
    const routed=layerGuide(project,pattern,channel.id)
    if(routed)other.unshift(routed)
    if(reference) {
      if(!(reference as ScoreReference).routed)other.unshift(reference)
      else {
        const ids=new Set(project.channels.map(c=>c.id))
        const valid=reference.notes.filter(n=>ids.has(n.channel))
        if(valid.length)other.unshift({...reference,notes:valid})
      }
    }
    if(pattern.notes.length)other.push(pattern)
    const examples=tool==='Quantize'||score&&(tool==='Chop'||tool==='Arpeggiate')?exampleScores(tool,channel.id,s.beat):[]
    return [...file?.patterns??[],...examples,...other]
  },[project,pattern,channel.id,reference,file,tool,score,s.beat])
  const [guideId,choose]=useState(reference?.id??'')
  const [sourceChannel,pick]=useState('')
  const source=references.find(p=>p.id===guideId)??references[0]
  const voices=useMemo(()=>{
    if(!source)return []
    const ids=new Set(source.notes.map(n=>n.channel))
    return [...project.channels,...file?.channels??[]].filter(c=>ids.has(c.id))
  },[source,project.channels,file])
  const guide=useMemo(()=>source&&sourceChannel?
    {...source,id:source.id+'@'+sourceChannel,notes:source.notes.filter(n=>n.channel===sourceChannel)}:source,[source,sourceChannel])
  const needsGuide=burn||quantize&&s.groove==='Reference'||arp&&s.pulse==='Reference'||score
  const dials=random||score||quantize&&needsGuide
  async function open(file:File) {
    wait(true)
    fail('')
    try {
      if(!/\.(midi?|fsc)$/i.test(file.name))throw new Error('Select a MIDI or FSC score file.')
      if(file.size>128*1024*1024)throw new Error('The score exceeds the 128 MiB limit.')
      const {importSequence}=await import('./formats')
      const {project:p}=importSequence(new Uint8Array(await file.arrayBuffer()),file.name)
      const patterns=p.patterns.filter(a=>a.notes.length)
      if(!patterns.length)throw new Error('No notes found in this score.')
      load({name:file.name,channels:p.channels,patterns})
      choose(patterns[0]!.id)
      pick('')
    } catch(e){fail(e instanceof Error?e.message:String(e))}
    finally{wait(false)}
  }
  useLayoutEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  const useRange=generated||tool==='Key switches'||tool==='LFO'
  const span=useMemo(()=>((selected||useRange)?selection:undefined)??{start:0,end:pattern.length},
    [selected,selection,useRange,pattern.length])
  const target=useMemo(()=>{
    const inputs=useRange&&!selected&&props.range?notes.filter(n=>n.start>=span.start&&n.start<span.end):notes
    if(!triggers.size||generated)return inputs
    return inputs.filter(n=>n.slide||n.channel!==channel.id||!triggers.has(n.pitch))
  },[notes,useRange,selected,props.range,span,triggers,channel.id,generated])
  const context=useMemo(()=>selected&&tool==='Articulate'&&s.legato&&!s.selectionOnly?
    pattern.notes.filter(n=>n.channel!==channel.id||!triggers.has(n.pitch)):undefined,
    [selected,tool,s.legato,s.selectionOnly,pattern.notes,triggers,channel.id])
  const next=useMemo(()=>{
    if(needsGuide&&!guide)return []
    const composed=compose(target,s,channel.id,pattern.length,needsGuide?guide:undefined,span,context)
    if(tool!=='Key switches'||!composed||destination==='New pattern')return composed
    const existing=new Set(pattern.notes.filter(n=>n.channel===channel.id&&!n.muted&&!n.slide&&n.pitch===s.trigger).map(n=>n.start))
    const original=new Set(target)
    return composed.filter(n=>original.has(n)||!existing.has(n.start))
  },[target,s,channel.id,pattern,needsGuide,guide,span,tool,destination,context])
  const previewSpan=useMemo(()=>{
    if(burn&&!s.fit&&guide)return {start:span.start,end:span.start+guide.length}
    const start=next?.reduce((time,n)=>Math.min(time,n.start),span.start)??span.start
    return start<span.start?{...span,start}:span
  },[burn,s.fit,guide,span,next])
  const remove=useMemo(()=>new Set(destination==='Edit'?target.map(n=>n.id):[]),[destination,target])
  const total=useMemo(()=>project.patterns.reduce((n,p)=>n+p.notes.length,0),[project.patterns])
  const oversized=!next||next.length+total-remove.size>250000||next.some(n=>n.start>1000000||n.length>1000000||n.length<1e-7)
  const full=destination==='New pattern'&&project.patterns.length>=1024
  const clearByGuide=quantize&&!!guide&&needsGuide&&s.accent===100&&target.length>0&&destination==='Edit'
  const available=!oversized&&(!!next.length||clearByGuide)&&!full&&!importing
  const change=(patch:Partial<Settings>)=>update({...s,...patch})
  const reset=()=>{update(defaults(tool));reload(presetVersion+1)}
  function range(label:string,field:keyof Settings,min:number,max:number,step=1,unit='%',sign=1) {
    const value=Number(s[field])*sign
    return <label className="daw-note-range">{label}
      <input aria-label={label} type="range" min={min} max={max} value={value} step={step}
        onDoubleClick={()=>change({[field]:defaults(tool)[field]})}
        onChange={e=>change({[field]:Number(e.target.value)*sign})}/>
      <output>{value}{unit}</output>
    </label>
  }
  function flag(text:string,field:keyof Settings) {
    return <button className="daw-note-flag" aria-pressed={!!s[field]} onClick={()=>change({[field]:!s[field]})}>{text}</button>
  }
  const apply=()=>{
    if(!available||!next)return
    if(destination==='Edit')return props.accept(next,undefined,remove)
    const copied=duplicateItems(next,destination==='New pattern'?-previewSpan.start:0) as Note[]
    if(destination==='Layer')return props.accept(copied,undefined,remove)
    const end=copied.reduce((a,n)=>Math.max(a,endOf(n)),previewSpan.end-previewSpan.start)
    const created=makePattern(project.patterns.length+1,Math.min(1_000_000,Math.max(1/1024,end)))
    created.name=(burn&&guide?guide.name:tool+' · '+channel.name).slice(0,160)
    created.color=channel.color
    created.notes=copied
    props.accept(copied,created,remove)
  }
  function options(label:string,field:keyof Settings,values:readonly string[]) {
    return <label>{label}<select aria-label={label} value={String(s[field])} onChange={e=>change({[field]:e.target.value})}>
      {values.map(name=><option key={name}>{name}</option>)}
    </select></label>
  }
  const layer=destination==='Layer'
  return <dialog ref={ref} aria-label="Piano roll note tools" className="daw-note-dialog" onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if(e.key==='Enter'&&!(e.target instanceof HTMLButtonElement)){apply();e.preventDefault()}
      if(e.key===' '&&!(e.target instanceof HTMLSelectElement||e.target instanceof HTMLInputElement)){
        e.preventDefault()
        if(!e.repeat)ref.current?.querySelector<HTMLButtonElement>('[data-audition]')?.click()
      }
    }}>
    <header>
      <Wrench size={15}/>
      <select value={tool} aria-label="Note tool" onChange={e=>{
        const name=e.target.value as Processor
        if(name==='Chord progression')return props.switchTool(name)
        update(defaults(name))
        send(name==='Burn MIDI'?'New pattern':'Edit')
        e.currentTarget.blur()
      }}>
        {Object.keys(processors).map(name=><option key={name}>{name}</option>)}
      </select>
      <b>{channel.name}</b>
      {chords&&<button onClick={()=>props.switchTool('Chord progression')}>Chord viewer</button>}
      <ToolPresets key={tool+presetVersion} s={s} defaults={()=>defaults(tool)} update={update}/>
      <button title="Close note tools" onClick={close}><X size={14}/></button>
    </header>
    <div className="daw-note-body">
      <div className="daw-note-inspect">
        {!oversized&&!!next.length?<Audition notes={next} control={tool==='Scale levels'||tool==='LFO'||dials?s.control:undefined} original={target} project={project}
          channel={channel} pattern={pattern} guide={needsGuide&&!burn?guide:undefined} span={previewSpan} stopTransport={props.stopTransport}/>:
          <p>{oversized?'Too many notes or steps. Try a coarser interval or a smaller selection.':
            needsGuide&&!guide?'Choose a reference pattern or open a MIDI or FSC score.':
            clearByGuide?'Zero-velocity groove notes will remove all targeted notes.':
            'No notes to audition. Try another rhythm or generate a riff.'}</p>}
        {needsGuide&&<div className="daw-note-source">
          <label>Reference
            <select aria-label="Reference pattern" value={source?.id??''} disabled={!source}
              onChange={e=>{choose(e.target.value);pick('')}}>
              {references.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Channel
            <select aria-label="Reference channel" value={sourceChannel} disabled={!source} onChange={e=>pick(e.target.value)}>
              <option value="">All channels</option>
              {voices.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <div>
            <input ref={input} type="file" accept=".mid,.midi,.fsc" hidden onChange={e=>{
              const picked=e.target.files?.[0]
              if(picked)void open(picked)
              e.target.value=''
            }}/>
            <button disabled={importing} onClick={()=>input.current?.click()}><FolderOpen size={13}/> MIDI / FSC</button>
            <button disabled={!guide||guide.id===pattern.id||importing} title="Display reference as read-only ghost notes"
              onClick={()=>guide&&props.showGuide(guide)}><Ghost size={13}/> Show ghosts</button>
          </div>
          {error?<small role="alert">{error}</small>:file&&<small>{file.name}</small>}
          {score&&<small>C5 keeps the source pitch. Use color 5 to sustain, 9 to lock the octave and 13 to set the loop end.</small>}
        </div>}
      </div>
      <div className="daw-note-controls">
        {random&&flag('Generate a melody','sequence')}
        {(arp||chop)&&options('Template','template',templates)}
        {score&&<>
          <label>Time multiplier<select aria-label="Time multiplier" value={s.timeMult} onChange={e=>change({timeMult:+e.target.value})}>
            {rates.map(v=><option key={v} value={v}>{v<1?'1/'+(1/v):v}×</option>)}
          </select></label>
          {arp&&options('Pattern','flipPattern',orientations)}
          {arp&&options('Range pattern','flipRange',orientations)}
        </>}
        {arp&&<>
          {options('Sync','clock',clocks)}
          <small>{s.clock==='Note'?'Start on each attack.':s.clock==='Block'?'Continue until all notes end.':
            s.clock==='Chord'?'Restart each time a note ends.':'Play one pass per block.'}</small>
        </>}
        {chop&&<button className="daw-note-flag" title="Align cuts to the pattern timeline instead of each note"
          aria-pressed={s.clock==='Time'} onClick={()=>change({clock:s.clock==='Time'?'Note':'Time'})}>Absolute pattern</button>}
        {(arp&&!score||strum)&&options('Order','order',orders)}
        {burn&&<>
          <p>{guide?.routed?'Print routed notes to their individual layer channels.':
            'Print notes from the reference into '+channel.name+'.'} Choose a new pattern to keep the original.</p>
          {range('Transpose','transpose',-36,36,1,' st')}
          {flag('Scale time to fit','fit')}
          {flag('Preserve color groups','keepColors')}
        </>}
        {generated&&!burn&&<>
          <label>Scale
            <select aria-label="Melody root" value={s.root} onChange={e=>change({root:+e.target.value})}>
              {Array.from({length:12},(_,n)=><option key={n} value={n}>{noteName(n).slice(0,-1)}</option>)}
            </select>
            <select aria-label="Melody scale" value={s.scale} onChange={e=>change({scale:e.target.value as Scale})}>
              {scaleNames().map(name=><option key={name}>{name}</option>)}
            </select>
          </label>
          {riff&&options('Part','motion',motion)}
          {(riff||chords)&&<>
            <label>Progression
              <select aria-label="Chord progression" value={progressions.findIndex(p=>String(p)===String(s.progression))}
                onChange={e=>change({progression:progressions[+e.target.value]!})}>
                <option disabled value={-1}>Custom</option>
                {progressions.map((degrees,i)=><option key={i} value={i}>{degrees.map(k=>roman[k]).join(' · ')}</option>)}
              </select>
            </label>
            <div className="daw-note-degrees">
              {s.progression.map((degree,i)=><select key={i} aria-label={'Chord '+(i+1)} value={degree} onChange={e=>{
                const next=s.progression.slice()
                next[i]=+e.target.value
                change({progression:next})
              }}>{roman.map((name,n)=><option key={n} value={n}>{name}</option>)}</select>)}
              <select aria-label="Chord duration" value={s.chordTime} onChange={e=>change({chordTime:+e.target.value})}>
                {durations.map(([value,name])=><option key={value} value={value}>{name}</option>)}
              </select>
            </div>
            {range('Chord voices','voices',2,5,1,'')}
            {range('Inversion','inversion',0,3,1,'')}
          </>}
          {range('Octave','octave',1,8,1,'')}
          {range('Range','range',riff||chords?12:3,36,1,' st')}
          {!chords&&range('Density','density',1,100)}
          {riff&&<>
            {range('Pitch variation','pitchVariation',0,100)}
            {range('Rhythm variation','rhythmVariation',0,100)}
          </>}
        </>}
        {!score&&(arp||chop||generated&&!chords&&!burn||quantize||tool==='Claw machine')&&<label>Interval
          <select aria-label="Interval" value={s.interval} onChange={e=>change({interval:+e.target.value})}>
            {rhythms.map(([v,name])=><option key={v} value={v}>{name}</option>)}
          </select>
        </label>}
        {quantize&&<>
          {options('Groove','groove',grooves)}
          {range('Start strength','strength',0,100)}
          {range('Sensitivity','sensitivity',0,100)}
          {options('Mode','timeMode',timeModes)}
          {s.timeMode.startsWith('Quantize')&&range(s.timeMode==='Quantize duration'?'Length strength':'End strength','duration',0,100)}
        </>}
        {(random||riff||chords)&&range('Timing','timing',0,.5,.01,' stp')}
        {(riff||chords)&&<>
          {range('Velocity','levels',0,100)}
          {range('Panning','pan',0,100)}
        </>}
        {random&&<>
          {range('Duration variation','randomLength',-100,100)}
          {range('Portamento','portaChance',0,100)}
          <div className="daw-note-pair">{flag('Bipolar','bipolar')}{flag('Reset levels','resetLevels')}</div>
        </>}
        {strum&&<>
          <div className="daw-note-pair">{flag('Start','strumStart')}{flag('End','strumEnd')}</div>
          {s.strumStart&&<>
            {range('Stagger','spread',-2,2,.01,' stp')}
            <small>Negative stagger reverses the stroke.</small>
            {range('Time tension','timeCurve',-100,100,1,'%',-1)}
            {range('Timing variation','timing',0,.3,.01,' stp')}
            {range('Velocity fall','amount',-100,100,1,'%',-1)}
            {range('Velocity tension','velocityCurve',-100,100,1,'%',-1)}
          </>}
          {s.strumEnd&&<>
            {range('Release stagger','endSpread',-1,1,.01,' stp')}
            {range('End tension','endCurve',-100,100,1,'%',-1)}
          </>}
          <div className="daw-note-pair">
            {s.strumStart&&flag('Trigger ahead','ahead')}
            {flag('Chop chords','chopChords')}
          </div>
          <div className="daw-note-pair">
            {s.strumStart&&flag('Preserve note ends','trim')}
            {!s.order.includes('/')&&flag('Alternate direction','alternate')}
          </div>
        </>}
        {arp&&range('Octaves','octaves',1,4,1,'')}
        {arp&&!score&&<>
          {options('Rhythm','pulse',pulses)}
          {range('Repeat each','repeats',1,8,1,'')}
          {range('Rotation','rotation',0,12,1,'')}
        </>}
        {!score&&(quantize||arp||riff)&&range('Swing','swing',0,67)}
        {!dials&&(quantize||arp)&&range('Accent strength','accent',0,100)}
        {dials&&<div className="daw-note-mix">
          <div>{random?'Variation':'Reference mix'} · {expression[s.control].label}
            {random&&<button title="Keep timing and pitches, reroll levels" onClick={()=>change({levelSeed:(s.levelSeed+1)>>>0})}>
              <Dices size={12}/> Levels
            </button>}
          </div>
          {(['velocity',...modulations] as const).map((key,i)=>{
            const field=key==='velocity'?random?'levels':'accent':key
            return <div key={key} data-active={key===s.control}>
              <Knob title={expression[key].label} size={27} min={random?-100:0} max={100} value={s[field]} display={v=>v+'%'}
                step={1} reset={random&&key==='velocity'?12:0} set={v=>change({control:key,[field]:v})}/>
              <span>{['VOL','PAN','REL','PIT','X','Y'][i]}</span>
              <output>{s[field]}%</output>
            </div>
          })}
        </div>}
        {isArtTool(tool)&&<ArtControls s={s} change={change} names={names} range={range} selected={selected}/>}
        {tool==='LFO'&&<>
          <label>Control<select aria-label="Control" value={s.control} onChange={e=>change({control:e.target.value as Parameter})}>
            {(Object.keys(expression) as Parameter[]).map(key=><option key={key} value={key}>{expression[key].label}</option>)}
          </select></label>
          <LfoControls s={s} change={change} project={project} length={span.end-span.start}/>
          {range('Strength','strength',0,100)}
          <small>Applies a value at each note start. Use the Playlist LFO for continuous automation.</small>
        </>}
        {(arp||chop||generated&&!burn)&&range('Gate','gate',5,100)}
        {!score&&(arp||chop)&&range('Velocity ramp','amount',-100,100)}
        {(arp||chop)&&flag('Group notes','groupChops')}
        {reroll&&<div className="daw-note-seed">
          <label>Seed <input aria-label="Seed" type="number" min={0} max={4294967295} step={1} value={s.seed}
            onChange={e=>change({seed:Math.max(0,Math.min(4294967295,Math.round(+e.target.value)))})}/></label>
          <button onClick={()=>change({seed:(s.seed+1)>>>0})}><Dices size={14}/> New variation</button>
        </div>}
      </div>
    </div>
    {full&&<div role="alert">A project can hold 1,024 patterns.</div>}
    <footer>
      <button title="Reset parameters" onClick={reset}><RotateCcw size={12}/></button>
      <select aria-label="Destination" value={destination} onChange={e=>send(e.target.value as Destination)}>
        {destinations.map(d=><option key={d}>{d}</option>)}
      </select>
      <span>{destination==='New pattern'?'Create a pattern':layer?'Keep original notes':!target.length?'New notes':
        (generated?'Replace ':'Edit ')+(selected?'selection':props.range&&generated?'time range':'this channel')}</span>
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={!available} onClick={apply}>Accept</button>
    </footer>
  </dialog>
}
