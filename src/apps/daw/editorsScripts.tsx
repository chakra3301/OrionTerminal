import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Braces, Copy, Dices, Download, FileCode2, FolderOpen, ListFilter, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react'
import { Audition } from './editorsAudition'
import { keyLabels } from './editorsMarkerTools'
import { drag, type MenuItem } from './controls'
import { clamp, type Note, type Pattern } from './model'
import { writeExport } from './persistence'
import { noteName } from './editorsTimeline'
import { condition, factoryPrograms, levelParameter, maxBytes, maxSeed, maxSteps, program, readScript, scriptFields,
  scriptStep, scriptTools, type Field, type Script, type ScriptStep, type ScriptTool, type Values } from './editorsScriptData'
import { euclidean, recentScript, rememberScript, scriptPlan, scriptScore, type ScriptInput, type ScriptMode } from './editorsScript'
import { PianoSourceDialog } from './editorsPyDialog'
import { examples, maxPreset, readPianoPreset, readScoreFile, recentPiano, rememberPiano, type PianoPreset } from './editorsPyPreset'
import './editorsScripts.css'

const libraryKey='orion.daw.script.presets.1'
const modes:ScriptMode[]=['Replace','Layer','New pattern']
const defaultMode=(s:Script):ScriptMode=>s.steps.some(a=>(a.tool==='Euclidean'||a.tool==='Fill each')&&!a.bypass)?'Layer':'Replace'
const problem=(e:unknown)=>e instanceof Error?e.message:'Unable to load the script.'
const sourceOf=(s:Script)=>JSON.stringify(s,null,2)
function library():Script[] {
  try {
    const all=JSON.parse(localStorage.getItem(libraryKey)??'[]')
    if(Array.isArray(all))return all.slice(0,64).flatMap(raw=>{try{return [readScript(raw)]}catch{return []}})
  } catch {/* Local storage is optional. */}
  return []
}

function EuclideanWheel({v,rotate}:{v:Values;rotate:(index:number)=>void}) {
  const hits=euclidean(v.slots!,v.pulses!,v.rotate!)
  const points=hits.map((hit,i)=>{
    const a=i*Math.PI*2/hits.length
    return {hit,x:70+56*Math.sin(a),y:70-56*Math.cos(a)}
  })
  return <svg viewBox="0 0 140 140" className="script-wheel" role="slider" tabIndex={0}
    aria-label="Rotate rhythm" aria-valuemin={0} aria-valuemax={hits.length-1} aria-valuenow={v.rotate!%hits.length}
    onKeyDown={e=>{
      if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) {
        e.preventDefault()
        rotate((v.rotate!+hits.length+(['ArrowLeft','ArrowDown'].includes(e.key)?-1:1))%hits.length)
      }
    }} onPointerDown={e=>{
      if(e.button!==0)return
      const rect=e.currentTarget.getBoundingClientRect()
      const move=(x:number,y:number)=>{
        const a=Math.atan2(x-rect.left-rect.width/2,rect.top+rect.height/2-y)
        rotate((Math.round(a*hits.length/(Math.PI*2))+hits.length)%hits.length)
      }
      move(e.clientX,e.clientY)
      drag(e,(_dx,_dy,ev)=>move(ev.clientX,ev.clientY))
    }}>
    <circle cx="70" cy="70" r="56" stroke="#788d9b" fill="#253945"/>
    <polygon points={points.filter(p=>p.hit).map(p=>p.x+','+p.y).join(' ')} stroke="#ace5ac" fill="#68ae9d33"/>
    {points.map((p,i)=><circle key={i} cx={p.x} cy={p.y} r={Math.min(5,142/hits.length)}
      fill={i===v.rotate!%hits.length?'#ffc873':p.hit?'#b7edb6':'#536671'} stroke="#1d2d38"/>)}
    <text x="70" y="72" textAnchor="middle" fill="#e2f1ef" fontSize="17">{Math.min(v.pulses!,hits.length)} / {hits.length}</text>
    <text x="70" y="86" textAnchor="middle" fill="#abc1cf" fontSize="9">HITS / STEPS</text>
  </svg>
}

function Fields({fields,values,change}:{fields:Record<string,Field>;values:Values;change:(values:Values)=>void}) {
  return <>{Object.entries(fields).map(([id,f])=>{
    const set=(n:number)=>change({...values,[id]:n,...(id==='slots'?{pulses:Math.min(n,values.pulses!),rotate:values.rotate!%n}:{})})
    const val=values[id]!
    if(f.choices) {
      if(f.choices[0]==='Off')return <button className="daw-note-flag" key={id} aria-pressed={!!val} onClick={()=>set(1-val)}>{f.label}</button>
      return <label key={id}>{f.label}
        <select aria-label={f.label} value={val} onChange={e=>set(+e.target.value)}>
          {f.choices.map((choice,i)=><option key={i} value={i}>{choice}</option>)}
        </select>
      </label>
    }
    const max=id==='pulses'?values.slots!:id==='rotate'&&values.slots?values.slots-1:f.max
    const level=clamp(val,f.min,max)
    const label=['low','high'].includes(id)||f.label==='Fixed key'?noteName(val):level+f.unit
    const fill=100*(level-f.min)/Math.max(1,max-f.min)
    return <label key={id} className="daw-note-range">{f.label}
      <input type="range" min={f.min} max={max} value={level} aria-label={f.label} aria-valuetext={String(label)}
        style={{background:'linear-gradient(to right,#f0bc70 '+fill+'%,#2c3b45 '+fill+'%)'}}
        onChange={e=>set(+e.target.value)} onDoubleClick={()=>set(clamp(f.initial,f.min,max))}/>
      <output>{label}</output>
    </label>
  })}</>
}

type RecipeLaunch=true|{script:Script;filter?:boolean}
export type ScriptLaunch=RecipeLaunch|'source'|{preset:PianoPreset}
export async function scriptLaunchFor(file:File):Promise<ScriptLaunch>{
  if(file.size>maxPreset)throw Error('Choose a smaller script.')
  if(/\.pyscript$/i.test(file.name))return {preset:await readScoreFile(file)}
  const raw=JSON.parse(await file.text())
  if(raw?.version===2)return {preset:readPianoPreset(raw)}
  if(file.size>maxBytes)throw Error('Keep recipe scripts under 64 KiB.')
  return {script:readScript(raw)}
}
export function scriptLibrary(open:(script:ScriptLaunch)=>void):MenuItem[]{
  const list=(scripts:Script[])=>scripts.map(script=>({text:script.name+'…',hint:script.steps.length>1?script.steps.length+' operations':undefined,run:()=>open({script})}))
  const user=library()
  const filter={...scriptStep('Humanize'),bypass:true}
  return [
    {text:'Select by velocity and more…',run:()=>open({script:program('Select by velocity',filter),filter:true})},
    ...(user.length?[{text:'My scripts',children:list(user)}]:[]),
    {text:'Factory recipes',children:list(factoryPrograms)},null,
    ...list(scriptTools.map(tool=>program(tool,scriptStep(tool)))),
  ]
}

type Props={launch:ScriptLaunch;input:ScriptInput;stopTransport?:()=>void;close:()=>void;select:(items:Set<string>)=>void
  apply:(notes:Note[],created:Pattern|undefined,remove:Set<string>,selection?:Set<string>)=>void}

export function ScriptDialog({launch,...props}:Props) {
  const {notes}=props.input
  const example=recentPiano()??examples[notes.length?0:1]!
  const [preset,show]=useState<PianoPreset|undefined>(launch==='source'?example:
    typeof launch==='object'&&'preset' in launch?launch.preset:undefined)
  return preset?<PianoSourceDialog {...props} preset={preset} recipes={()=>show(undefined)}/>:
    <RecipeDialog {...props} launch={typeof launch==='object'&&'script' in launch?launch:true} openScore={p=>show(p??example)}/>
}

function RecipeDialog({launch,input,stopTransport,close,apply,select,openScore}:Omit<Props,'launch'>&{
  launch:RecipeLaunch;openScore:(preset?:PianoPreset)=>void
}) {
  const {project,pattern,channel}=input
  const [script,update]=useState(()=>launch!==true?launch.script:recentScript()?.script??(input.notes.length?program('Humanize',scriptStep('Humanize')):factoryPrograms[0]!))
  const [mode,send]=useState<ScriptMode>(()=>launch!==true?defaultMode(script):recentScript()?.mode??defaultMode(script))
  const [name,rename]=useState(script.name)
  const [user,store]=useState(library)
  const [page,show]=useState(launch!==true&&launch.filter?-1:0)
  const [code,source]=useState<string>()
  const [notice,report]=useState('')
  const ref=useRef<HTMLDialogElement>(null)
  const file=useRef<HTMLInputElement>(null)
  const hasCode=code!==undefined
  const stage=script.steps[page]
  const active=stage?.tool
  const selected=stage?.values??script.filter
  const current={...script,name:name.trim()||script.name}
  const channelData=project.channels.find(c=>c.id===channel)!
  const result=useMemo(()=>scriptScore(input,script),[project,pattern,channel,input.notes,input.selected,input.color,
    input.range,input.follow,input.root,input.scale,script])
  const counts=typeof result==='string'?undefined:result.counts
  const plan=useMemo(()=>typeof result==='string'?result:scriptPlan(input,result,current,mode),[result,mode,name])
  const acceptable=!hasCode&&typeof plan!=='string'&&script.steps.some(s=>!s.bypass)
  function accept() {
    if(!acceptable||typeof plan==='string')return
    rememberPiano(undefined)
    rememberScript(current,mode)
    apply(plan.next,plan.created,plan.remove)
  }
  useLayoutEffect(()=>{
    const el=ref.current!
    el.showModal()
    return ()=>el.close()
  },[])
  useLayoutEffect(()=>{
    ref.current?.querySelector('[data-current=true]')?.scrollIntoView({block:'nearest'})
  },[page])
  function load(next:Script) {
    update(next)
    rename(next.name)
    send(defaultMode(next))
    show(0)
    report('')
    source(undefined)
  }
  function setSteps(steps:ScriptStep[],focus=page) {
    update({...script,steps})
    show(focus)
    report('')
  }
  function replace(index:number,step:ScriptStep) {
    setSteps(script.steps.map((s,i)=>index===i?step:s))
  }
  function values(v:Values) {
    if(stage)replace(page,{...stage,values:v})
    else update({...script,filter:v})
  }
  function insert(item:ScriptStep) {
    const items=script.steps.slice()
    items.splice(page+1,0,item)
    setSteps(items,page+1)
  }
  function move(offset:number) {
    const steps=script.steps.slice()
    steps.splice(page,1)
    steps.splice(page+offset,0,stage!)
    setSteps(steps,page+offset)
  }
  function save(remove=false) {
    if(!name.trim())return report('Give the script a name first.')
    const remaining=user.filter(s=>s.name!==name.trim())
    if(!remove)remaining.unshift(current)
    if(remaining.length>64)return report('The library holds 64 scripts. Export or delete a script first.')
    try {
      localStorage.setItem(libraryKey,JSON.stringify(remaining))
      store(remaining)
      report(remove?'Removed from library.':'Saved in the Piano roll script library.')
    } catch {report('Local storage unavailable. Use Export to save a file.')}
  }
  function parse(data:string) {
    try {
      const raw=JSON.parse(data)
      if(raw?.version===2){openScore(readPianoPreset(raw));return}
      if(new Blob([data]).size>maxBytes)throw Error('Choose a script under 64 KiB.')
      load(readScript(raw))
    } catch(e){report(problem(e))}
  }
  async function open(f:File) {
    if(f.size>maxPreset)return report('Choose a smaller script.')
    try {
      if(/\.pyscript$/i.test(f.name))openScore(await readScoreFile(f))
      else parse(await f.text())
    }catch(e){report(problem(e))}
  }
  async function download() {
    try {
      if(await writeExport(current.name,'orionscript',new Blob([sourceOf(current)],{type:'application/json'})))report('Script exported.')
    } catch(e){report(problem(e))}
  }
  const ring=stage?.tool==='Euclidean'
  const control=active==='Map levels'?levelParameter(selected.control!):undefined
  const preview=typeof result==='string'||!result.next.length?undefined:result
  return <dialog ref={ref} aria-label="Piano roll scripts" className="daw-note-dialog daw-script" onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>{
      e.stopPropagation()
      if((e.target as Element).closest('textarea,input:not([type=range]),select'))return
      if(e.key==='Enter'&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();accept()}
      if(e.key===' '&&!e.repeat){e.preventDefault();ref.current?.querySelector<HTMLButtonElement>('[data-audition]')?.click()}
    }}>
    <header>
      <FileCode2 size={15}/><b>Piano roll · Scripts</b>
      <select aria-label="Script library" value="" disabled={hasCode} onChange={e=>{
        const key=e.target.value
        const [group,index]=key.split(':')
        if(group&&index)load((group==='factory'?factoryPrograms:group==='user'?user:
          scriptTools.map(tool=>program(tool,scriptStep(tool))))[Number(index)]!)
      }}>
        <option value="" disabled>Load script…</option>
        {!!user.length&&<optgroup label="My scripts">{user.map((s,i)=><option key={s.name} value={'user:'+i}>{s.name}</option>)}</optgroup>}
        <optgroup label="Factory">{factoryPrograms.map((s,i)=><option key={s.name} value={'factory:'+i}>{s.name}</option>)}</optgroup>
        <optgroup label="Single operation">{scriptTools.map((s,i)=><option key={s} value={'single:'+i}>{s}</option>)}</optgroup>
      </select>
      <input type="file" ref={file} hidden accept=".orionscript,.json,.pyscript" onChange={e=>{
        const f=e.target.files?.[0]
        if(f)void open(f)
        e.target.value=''
      }}/>
      <button title="Score script editor · .pyscript" disabled={hasCode} onClick={()=>openScore()}>.pyscript</button>
      <button title="Import Orion script" disabled={hasCode} onClick={()=>file.current?.click()}><FolderOpen size={15}/></button>
      <button title="Export Orion script" disabled={hasCode} onClick={download}><Download size={15}/></button>
      <button title="Edit script source" aria-pressed={hasCode} onClick={()=>{source(hasCode?undefined:sourceOf(current));report('')}}><Braces size={16}/></button>
      <button title="Close scripts" onClick={close}><X size={16}/></button>
    </header>
    <div className="script-main">
      <section className="daw-note-inspect">
        {preview?<Audition notes={preview.next} original={preview.original} project={project} channel={channelData}
          pattern={pattern} span={preview.span} control={control} stopTransport={stopTransport}/>:
          <p>{typeof plan==='string'?plan:'Adjust the input filter to match more notes.'}</p>}
      </section>
      {hasCode?<section className="script-source">
        <p>Edit the ordered score operations and their numeric settings. Preview checks every value before it changes any notes.</p>
        <textarea spellCheck={false} aria-label="Script source" value={code} onChange={e=>source(e.target.value)}/>
        <div>
          <button onClick={()=>{source(undefined);report('')}}>Discard source edits</button>
          <button className="daw-note-apply" onClick={()=>parse(code)}>Preview changes</button>
        </div>
      </section>:<>
        <section className="script-chain">
          <div className="script-library">
            <input aria-label="Script name" value={name} maxLength={80} onChange={e=>rename(e.target.value)}/>
            <button title="Save to library" onClick={()=>save()}><Save size={13}/></button>
            <button title="Remove saved script" disabled={!user.some(s=>s.name===name.trim())} onClick={()=>save(true)}><Trash2 size={13}/></button>
          </div>
          <div className="script-steps">
            <div data-current={page===-1}><button aria-pressed={page===-1} onClick={()=>show(-1)}>
              <ListFilter size={13}/>Input filter<small>{typeof result==='string'?'':result.original.length}</small>
            </button></div>
            {script.steps.map((step,i)=><div key={i} data-current={page===i} data-off={step.bypass}>
              <button title={'Enable '+step.tool} aria-pressed={!step.bypass} onClick={()=>replace(i,{...step,bypass:!step.bypass})}><i/></button>
              <button aria-pressed={page===i} onClick={()=>show(i)}><span>{i+1}</span>{step.tool}<small>{counts?.[i]}</small></button>
            </div>)}
          </div>
          <div className="script-tools">
            <label title="Add operation"><Plus size={13}/>
              <select aria-label="Add operation" value="" disabled={script.steps.length===maxSteps}
                onChange={e=>insert(scriptStep(e.target.value as ScriptTool))}>
                <option value="" disabled>Add operation</option>
                {scriptTools.map(tool=><option key={tool}>{tool}</option>)}
              </select>
            </label>
            <button title="Move earlier" disabled={page<=0} onClick={()=>move(-1)}><ArrowUp size={13}/></button>
            <button title="Move later" disabled={page<0||page>=script.steps.length-1} onClick={()=>move(1)}><ArrowDown size={13}/></button>
            <button title="Duplicate operation" disabled={!stage||script.steps.length===maxSteps} onClick={()=>insert(stage!)}><Copy size={13}/></button>
            <button title="Remove operation" disabled={!stage||script.steps.length===1} onClick={()=>
              setSteps(script.steps.filter((_,i)=>i!==page),Math.max(0,page-1))}><Trash2 size={13}/></button>
          </div>
        </section>
        <section className="script-editor">
          <div>
            {stage?<select aria-label="Operation" value={active} onChange={e=>replace(page,scriptStep(e.target.value as ScriptTool))}>
              {scriptTools.map(tool=><option key={tool}>{tool}</option>)}
            </select>:<strong>Input filter</strong>}
            <button title="Reset values" onClick={()=>values(stage?scriptStep(stage.tool).values:program('').filter)}><RotateCcw size={13}/></button>
            <span>{page<0?'Before all operations':stage?.bypass?'Bypassed':'Operation '+(page+1)}</span>
          </div>
          <div className="daw-note-controls">
            {ring&&<EuclideanWheel v={selected} rotate={rotate=>values({...selected,rotate})}/>}
            <Fields fields={active?scriptFields[active]:condition} values={selected} change={values}/>
          </div>
          <div className="daw-note-seed">
            <label>Seed <input type="number" aria-label="Script seed" min={0} max={maxSeed} value={script.seed}
              onChange={e=>update({...script,seed:clamp(Math.round(+e.target.value),0,maxSeed)})}/></label>
            <button title="New variation" onClick={()=>update({...script,seed:(script.seed+1)%(maxSeed+1)})}><Dices size={13}/>Variation</button>
          </div>
        </section>
      </>}
    </div>
    {notice&&<div className="script-notice" role="status">{notice}</div>}
    <footer>
      <span>{preview&&typeof plan==='string'?plan:channelData.name+' · '+keyLabels[input.root]+' '+(input.scale==='Chromatic'?'Major':input.scale)}</span>
      <button title="Select matching input notes without editing" disabled={hasCode||typeof result==='string'||!result.original.length}
        onClick={()=>{if(typeof result!=='string'){select(new Set(result.original.map(n=>n.id)));close()}}}>Select input</button>
      <select aria-label="Script destination" value={mode} onChange={e=>send(e.target.value as ScriptMode)}>
        {modes.map(m=><option key={m}>{m}</option>)}
      </select>
      <button onClick={close}>Cancel</button>
      <button className="daw-note-apply" disabled={!acceptable} onClick={accept}>Accept</button>
    </footer>
  </dialog>
}
