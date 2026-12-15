import { scaleLevel } from './routingVfx'
import { snapModes, touchPresets, triggerModes } from './editorsArticulate'
import { expression, propertyLabels, type Parameter } from './editorsParameters'
import { noteName } from './editorsTimeline'
import { scaleNames, type Scale } from './editorsTools'
import type { Settings } from './editorsCompose'
import { clamp } from './model'

type Props={
  s:Settings; change:(patch:Partial<Settings>)=>void
  range:(label:string,field:keyof Settings,min:number,max:number,step?:number,unit?:string)=>React.ReactNode
  names:Map<number,string>;selected:boolean
}
const midi=Array.from({length:128},(_,i)=>i)
export function ArtControls({s,change,range,names,selected}:Props) {
  const flag=(text:string,key:keyof Settings)=><button className="daw-note-flag" aria-pressed={!!s[key]} onClick={()=>change({[key]:!s[key]})}>{text}</button>
  function keyPicker(label:string,key:'trigger'|'low'|'high') {
    return <label>{label}
      <select value={s[key]} aria-label={label} onChange={e=>{
        const note=+e.target.value
        change({[key]:note,...key==='low'&&note>s.high?{high:note}:key==='high'&&note<s.low?{low:note}:{}})
      }}>
        {midi.map(n=><option key={n} value={n}>{noteName(n)} · {n}{names.has(n)?' — '+names.get(n):''}</option>)}
      </select>
    </label>
  }
  const delay=<>
    {flag('Absolute time','absolute')}
    {s.absolute?range('Time','milliseconds',0,250,1,' ms'):range('Time','spread',0,2,.01,' stp')}
  </>
  if(s.tool==='Key switches')return <>
    <p>Insert trigger notes for a MIDI instrument or layer. Choose the key assigned to the articulation.</p>
    {keyPicker('Switch key','trigger')}
    <label>Repeat
      <select value={s.triggerMode} aria-label="Repeat" onChange={e=>change({triggerMode:e.target.value as Settings['triggerMode']})}>
        {triggerModes.map(name=><option key={name}>{name}</option>)}
      </select>
    </label>
    {delay}
    {range('Key duration','triggerLength',.02,4,.01,' stp')}
    {range('Key velocity','levels',1,100)}
  </>
  if(s.tool==='Articulate')return <>
    <div className="daw-art-presets">{Object.entries(touchPresets).map(([name,preset])=><button key={name}
      aria-pressed={s.gate===preset.gate&&s.tail===preset.tail&&s.legato===preset.legato&&s.amount===preset.amount&&
        s.chopChords===('chopChords' in preset)&&s.gapMs===('gapMs' in preset?preset.gapMs:0)}
      onClick={()=>change({chopChords:false,gapMs:0,randomLength:0,...preset})}>{name}</button>)}</div>
    <div className="daw-note-pair">
      {flag('Legato before gating','legato')}
      {flag('Chop chords','chopChords')}
    </div>
    {selected&&s.legato&&flag('Only with selection','selectionOnly')}
    {s.legato&&range('Minimum gap','gapMs',0,150,1,' ms')}
    {range('Gate','gate',5,200)}
    {range('Variation','randomLength',0,100)}
    {range('Release','tail',-100,100)}
    {range('Velocity','amount',-100,100)}
  </>
  if(s.tool==='Flam')return <>
    {delay}
    {flag('Before main stroke','before')}
    {range('Stroke velocity','levels',1,150)}
    {flag('Group notes','group')}
  </>
  if(s.tool==='Claw machine')return <>
    {range('Period','gridCount',2,64,1,' slots')}
    {range('Trash every','drop',0,16,1,'')}
    {range('Time distortion','timeCurve',-100,100)}
    {range('Remove shorter','minimum',0,.5,.005,' stp')}
    {flag('Stretch to compensate','compensate')}
  </>
  if(s.tool==='Limit')return <>
    <label>Scale
      <select aria-label="Limit root" value={s.root} onChange={e=>change({root:+e.target.value})}>
        {midi.slice(0,12).map(n=><option key={n} value={n}>{noteName(n).slice(0,-1)}</option>)}
      </select>
      <select aria-label="Limit scale" value={s.scale} onChange={e=>change({scale:e.target.value as Scale})}>
        {scaleNames().map(name=><option key={name}>{name}</option>)}
      </select>
    </label>
    <label>Snap
      <select aria-label="Pitch rounding" value={s.rounding} onChange={e=>change({rounding:e.target.value as Settings['rounding']})}>
        {snapModes.map(name=><option key={name}>{name}</option>)}
      </select>
    </label>
    <div className="daw-art-keyboard">
      {midi.map(key=><button type="button" key={key} className={([1,3,6,8,10].includes(key%12)?'black ':'')+(key%12===s.root?'root':'')}
        tabIndex={-1} title={noteName(key)+' · Set nearest range boundary'} aria-pressed={key>=s.low&&key<=s.high}
        onClick={()=>change(Math.abs(key-s.low)<Math.abs(key-s.high)?{low:key}:{high:key})}/>)}
    </div>
    {keyPicker('Lowest key','low')}
    {keyPicker('Highest key','high')}
    {range('Transpose','transpose',-48,48,1,' st')}
    {flag('Wrap to lowest octave','wrap')}
  </>
  if(s.tool==='Flip')return <>
    {flag('Flip horizontally','horizontal')}
    {s.horizontal&&flag('Preserve start times','keepStarts')}
    {flag('Flip vertically','vertical')}
  </>
  if(s.tool==='Scale levels')return <>
    <label>Control<select aria-label="Control" value={s.control} onChange={e=>change({control:e.target.value as Parameter})}>
      {(Object.keys(expression) as Parameter[]).map(key=><option key={key} value={key}>{propertyLabels[key]}</option>)}
    </select></label>
    <svg className="daw-art-mapping" viewBox="0 0 200 52" preserveAspectRatio="none" aria-label="Level mapping">
      <path d="M0 51 L200 1"/>
      <polyline points={midi.map(i=>i/127*200+','+clamp(51-50*scaleLevel(i/127,s),1,51)).join(' ')}/>
    </svg>
    {range('Center','center',-100,100)}
    {range('Tension','timeCurve',-100,100)}
    {range('Multiply','gain',0,200)}
    {range('Offset','amount',-100,100)}
    {flag('Invert','invert')}
  </>
  return null
}
