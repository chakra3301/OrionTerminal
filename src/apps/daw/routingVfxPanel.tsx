import { useEffect, useState, type CSSProperties, type MouseEvent } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, FolderOpen, Play, RotateCcw, X } from 'lucide-react'
import { Knob, Light, Tool, usePopup } from './controls'
import { colors, expression, propertyLabels, type Parameter } from './editorsParameters'
import { noteName } from './editorsTimeline'
import { scaleSteps, scaleNames, type Scale } from './editorsTools'
import { clamp, type Channel } from './model'
import { tint } from './routingLayerControls'
import type { LayerBranch } from './routingLayers'
import { hasSplitter, mapAll, mapChord, mapKey, mapScale, midiKeys, neutral, scaleLevel, tones, vfxOff, type Curve, type Vfx } from './routingVfx'
import { Splitter } from './routingSplitter'
import './routingVfx.css'

type Change=(next:Partial<Omit<LayerBranch,'target'|'enabled'>>,group?:string)=>void
type Props={
  branch:LayerBranch;branches:LayerBranch[];channels:Map<string,Channel>
  change:Change;choose:(id:string)=>void;close:()=>void
  pitch:number;play:(n:number)=>void;listen:(n:number)=>void
  color:number;paint:(n:number)=>void;velocity:number;pressure:(n:number)=>void
  activeSwitch?:number;activate:(n:number)=>void
  splitter:boolean;showSplitter:(next:boolean)=>void;preset:()=>void
}
const midi=(i:number)=>noteName(i)+' · '+i
const black=(n:number)=>[1,3,6,8,10].includes(n%12)
const arrows=(label:string,left:boolean,move:(offset:number)=>void,at:number)=>
  <Tool title={(left?'Previous ':'Next ')+label+' octave'} disabled={left?at<12:at>=96} onClick={()=>move(left?-12:12)}>
    {left?<ArrowLeft size={11}/>:<ArrowRight size={11}/>}
  </Tool>
const chordSteps={
  Unison:[0],Octave:[0,12],Fifth:[0,7],Power:[0,7,12],Major:[0,4,7],Minor:[0,3,7],
  'Major 7':[0,4,7,11],'Minor 7':[0,3,7,10],'Dominant 7':[0,4,7,10],Sus4:[0,5,7],
}
const percent=(n:number)=>Math.round(n)+'%'
const keyOptions=midiKeys.map(n=><option key={n} value={n}>{midi(n)}</option>)
function Levels({branch:b,change}:{branch:Vfx;change:Change}) {
  const [field,choose]=useState<Parameter>('velocity')
  const curve=b.levels?.[field]??neutral
  function update(patch?:Partial<Curve>,group?:string) {
    const levels={...b.levels}
    if(patch)levels[field]={...curve,...patch}
    else delete levels[field]
    change({levels:Object.keys(levels).length?levels:undefined},group)
  }
  function knob(label:string,key:Exclude<keyof Curve,'invert'>) {
    return <label>{label}
      <Knob title={'Level '+label.toLowerCase()} value={curve[key]} min={key==='gain'?0:-100}
        max={key==='gain'?200:100} reset={neutral[key]} size={24} step={1} display={percent}
        set={(n,g)=>update({[key]:n},g)}/>
      <small>{percent(curve[key])}</small>
    </label>
  }
  return <div className="vfx-module">
    <header>Level scaler
      <select aria-label="Scale note property" value={field} onChange={e=>choose(e.target.value as Parameter)}>
        {(Object.keys(expression) as Parameter[]).map(key=><option key={key} value={key}>
          {b.levels?.[key]?'● ':''}{propertyLabels[key]}
        </option>)}
      </select>
      <Tool title="Reset level curve" disabled={!b.levels?.[field]} onClick={()=>update()}><RotateCcw size={12}/></Tool>
    </header>
    <div className="vfx-levels">
      <svg aria-label="Level transfer curve" viewBox="0 0 128 64" preserveAspectRatio="none">
        <path d="M0 63 L128 1 M0 32 H128 M64 0 V64"/>
        <polyline points={midiKeys.map(n=>n+','+(63-62*scaleLevel(n/127,curve))).join(' ')}/>
      </svg>
      {knob('Center','center')}{knob('Tension','timeCurve')}{knob('Multiply','gain')}{knob('Offset','amount')}
    </div>
    <div className="vfx-strip">
      <Light title="Invert levels" active={curve.invert} onClick={()=>update({invert:!curve.invert})}/>
      Invert
      <Tool title="Reset all level assignments" disabled={!b.levels} onClick={()=>change({levels:undefined})}>Reset all</Tool>
    </div>
  </div>
}

function Colors({branch:b,change,color,paint,activeSwitch,activate}:Props) {
  const mask=b.colors??65535
  const set=(n:number)=>change({colors:n===65535?undefined:n})
  const output=b.remapColors?.[color]??color
  const route=(value:number)=>{
    const values=colors.map((_,i)=>i===color?value:b.remapColors?.[i]??i)
    change({remapColors:values.some((n,i)=>n!==i)?values:undefined})
  }
  return <div className="vfx-module">
    <header>Color mapper
      <Tool title="Accept all note colors" active={mask===65535} onClick={()=>set(65535)}>All</Tool>
      <Tool title="Block all note colors" active={mask===0} onClick={()=>set(0)}>None</Tool>
    </header>
    <div className="vfx-colors">{colors.map((tint,i)=>{
      const bit=1<<i
      return <button key={i} style={{'--vfx-hue':tint} as CSSProperties} aria-label={'Color '+(i+1)}
        aria-pressed={!!(mask&bit)} title={'Color '+(i+1)+' · Right-click to isolate and preview this color'}
        onContextMenu={()=>{set(bit);paint(i)}} onClick={()=>set(mask^bit)}>{i+1}</button>
    })}</div>
    <div className="vfx-strip">Color {color+1} →
      <select aria-label="Output note color" value={output} style={{color:colors[output]}} onChange={e=>route(+e.target.value)}>
        {colors.map((_,i)=><option key={i} value={i}>{i+1}</option>)}
      </select>
      <Tool title="Restore original output colors" disabled={!b.remapColors} onClick={()=>change({remapColors:undefined})}>Reset</Tool>
    </div>
    <div className="vfx-strip">Key switch
      <select aria-label="Layer key switch" value={b.trigger??''}
        onChange={e=>change({trigger:e.target.value===''?undefined:+e.target.value})}>
        <option value="">Always on</option>{keyOptions}
      </select>
      <Tool title="Activate this key switch" active={b.trigger!==undefined&&activeSwitch===b.trigger}
        disabled={b.trigger===undefined} onClick={()=>activate(b.trigger!)}>Set</Tool>
    </div>
  </div>
}

const windowAt=(key:number)=>clamp(12*Math.floor(key/12)-12,0,96)
const range=Array.from({length:32},(_,n)=>n)
function Keys({branch:b,change,play,pitch,listen,showSplitter}:Props) {
  const {menu}=usePopup()
  const keys=b.keys
  const mapped=(n:number)=>keys?.[n]??[n]
  const notes=mapped(pitch)
  const [input,left]=useState(()=>windowAt(pitch))
  const [output,right]=useState(()=>windowAt(notes[0]??pitch))
  const [scale,choose]=useState<Scale>('Major')
  const [root,tonic]=useState(0)
  const [voices,size]=useState(1)
  const [all,expand]=useState(false)
  useEffect(()=>{
    if(pitch<input||pitch>=input+32)left(windowAt(pitch))
    if(notes.length&&!notes.some(n=>n>=output&&n<output+32))right(windowAt(notes[0]!))
  },[pitch,b.target])
  function update(tones:number[]) {
    change({keys:mapKey(keys,pitch,tones)})
  }
  function chord(e:MouseEvent) {
    menu(e,[
      ...Object.entries(chordSteps).map(([text,steps])=>({text,hint:all?'All keys':noteName(pitch),run:()=>{
        if(all)change({keys:mapChord(steps)})
        else update(steps.map(n=>pitch+n))
      }})),
      null,
      {text:'Invert keyboard',hint:'All keys',run:()=>change({keys:mapAll(n=>[127-n])})},
      {text:'Silence all keys',run:()=>change({keys:mapAll(()=>[])})},
    ])
  }
  function keyStrip(start:number,source:boolean) {
    const name=source?'Input':'Output'
    return <div className={'vfx-keys'+(source?' from':' to')}>{range.map(i=>{
      const n=i+start
      const on=source?pitch===n:notes.includes(n)
      return <button key={n} title={midi(n)+(source?' · Click to select and preview':' · Click to add or remove · Right-click to assign only this note')}
        aria-label={name+' '+noteName(n)} aria-pressed={on} data-vfx-key={n}
        disabled={!source&&!on&&notes.length>=tones}
        className={(black(n)?'black':'white')+(source&&keys?.[n]?' changed':'')}
        onClick={()=>{
          if(source)play(n)
          else if(on)update(notes.filter(i=>i!==n))
          else {update([...notes,n]);listen(n)}
        }} onContextMenu={()=>{
          if(source)change({keys:mapKey(keys,n,[n])})
          else {update([n]);listen(n)}
        }}><span>{n%12===0&&noteName(n)}</span></button>
    })}</div>
  }
  function cables(n:number) {
    const x=(n-input+.5)*10
    return mapped(n).map(key=>{
      const y=(key-output+.5)*10
      return <path key={n+'-'+key} className={n===pitch?'selected':keys?.[n]?'changed':''}
        d={'M'+x+' 0 C '+x+' 52 '+y+' 28 '+y+' 80'}/>
    })
  }
  return <div className="vfx-module vfx-mapper">
    <header>Key mapper
      <Tool title="Keyboard splitter" active={hasSplitter(b)} onClick={()=>showSplitter(true)}>Splitter</Tool>
      <Tool title="Apply chord preset to the whole keyboard" active={all} onClick={()=>expand(!all)}>{all?'All keys':'This key'}</Tool>
      <Tool title="Chord presets" onClick={chord}>Chords <ChevronDown size={10}/></Tool>
      <Tool title="Reset full keyboard map" disabled={!keys} onClick={()=>change({keys:undefined})}><RotateCcw size={11}/> Reset</Tool>
    </header>
    <div className="vfx-strip">
      Input
      <select aria-label="Mapper input" value={pitch} onChange={e=>play(+e.target.value)}>{keyOptions}</select>
      <Tool title="Pass selected key through" active={!keys?.[pitch]} onClick={()=>update([pitch])}>Thru</Tool>
      <Tool title="Block selected key" active={!notes.length} onClick={()=>update([])}>Block</Tool>
      {arrows('input',true,n=>left(input+n),input)}{arrows('input',false,n=>left(input+n),input)}
    </div>
    {keyStrip(input,true)}
    <svg viewBox="0 0 320 80" preserveAspectRatio="none" className="vfx-matrix" aria-label="Keyboard connections">
      {range.flatMap(i=>i+input===pitch?[]:cables(i+input))}
      {pitch>=input&&pitch<input+32&&cables(pitch)}
    </svg>
    {keyStrip(output,false)}
    <div className="vfx-strip">
      Output
      <output>{notes.map(noteName).join('  ·  ')||'Blocked'}</output>
      {arrows('output',true,n=>right(output+n),output)}{arrows('output',false,n=>right(output+n),output)}
    </div>
    <div className="vfx-strip">
      <select aria-label="Map tonic" value={root} onChange={e=>tonic(+e.target.value)}>
        {midiKeys.slice(0,12).map(i=><option key={i} value={i}>{noteName(i).slice(0,-1)}</option>)}
      </select>
      <select aria-label="Map scale" value={scale} onChange={e=>choose(e.target.value as Scale)}>
        {scaleNames().map(name=><option key={name}>{name}</option>)}
      </select>
      <select aria-label="Map voices" value={voices} onChange={e=>size(+e.target.value)}>
        {['Snap','Thirds','Triads','Sevenths'].map((name,i)=><option key={name} value={i+1}>{name}</option>)}
      </select>
      <Tool title="Harmonize full keyboard to this scale" onClick={()=>change({keys:mapScale(root,scaleSteps(scale),voices)})}>Map scale</Tool>
    </div>
  </div>
}
export function VfxPanel(props:Props) {
  const {branch:b,channels,choose,branches,play,pitch,color,paint,change,close,velocity,pressure}=props
  const c=channels.get(b.target)!
  return <div className="rl-vfx" style={tint(c)}>
    <div className="route-inspector">
      <b>Layer</b>
      <select aria-label="VFX generator" value={b.target} onChange={e=>choose(e.target.value)}>
        {branches.map(item=><option key={item.target} value={item.target}>{channels.get(item.target)?.name}</option>)}
      </select>
      <Tool title="Audition selected input" onClick={()=>play(pitch)}><Play size={11} fill="currentColor"/>{noteName(pitch)}</Tool>
      <select aria-label="Preview note color" value={color} onChange={e=>paint(+e.target.value)} style={{color:colors[color]}}>
        {colors.map((_,i)=><option key={i} value={i}>Color {i+1}</option>)}
      </select>
      <label><Knob title="Input velocity" value={velocity} size={18} min={1} max={127} step={1} reset={102} display={String} set={pressure}/>
      <span>Vel {velocity}</span></label>
      <Tool title="Load VFX preset" onClick={props.preset}><FolderOpen size={12}/> FST</Tool>
      <Tool title="Clear VFX on this layer" onClick={()=>change(vfxOff)}><RotateCcw size={11}/> Clear</Tool>
      <Tool title="Close VFX editor" onClick={close}><X size={12}/></Tool>
    </div>
    <div className="vfx-stage">
      <div className="vfx-parameters">
        <Colors {...props}/>
        <Levels branch={b} change={change}/>
      </div>
      {props.splitter?<Splitter {...props} mapper={()=>props.showSplitter(false)}/>:<Keys {...props}/>}
    </div>
  </div>
}
