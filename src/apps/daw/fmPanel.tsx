import { defaultFmFx, fxControls } from './fmFx'
import { FmParts } from './FmParts'
import { FmXY } from './FmXY'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { chTarget } from './automation'
import { fmKey, fmKnobs, fmPosition, fmStart } from './fmControl'
import { sytrusCutoff } from './fmMod'
import { faderGain } from './levels'
import { createContext, useContext, useEffect, useState, type PointerEvent } from 'react'
import { Check, Save, Trash2, Volume2, X } from 'lucide-react'
import { drag, Knob, Light, percent, Tool } from './controls'
import { clamp, uid, type Channel, type Automation } from './model'
import { response } from './fxMath'
import type { Edit } from './project'
import {
  cloneFm, defaultFm, fmFilters, fmGraph, fmLevel, fmMatrix, fmWaveform, fmWaves,
  type FmOperator, type FmSettings, type FmWave,
} from './fm'
import { algorithms, fmPresets, presetKey, userPresets, type FmUserPreset } from './fmPresets'
import { FmArtEditor, FmEnvelopePlot, fmInitial } from './FmArtEditor'
import { addRouting, routeFilter, type FmBus } from './fmRouting'
import { nativeShape } from './fmNative'
import { fmRelease } from './fmMotion'
import './fm.css'

type Commit=(mutate:(s:FmSettings)=>void, group?:string)=>void
type Props={channel:Channel; controls:MixerControls; lanes:Automation[]; edit:Edit; preview:(pitch:number)=>void}
type Part={s:FmSettings; commit:Commit}
type TabProps={op:number; tab:(v:number)=>void}
type SetValue=(v:number,group?:string)=>void

const numbers=[1,2,3,4,5,6]
const sec=(t:number)=>t<1?Math.round(t*1000)+' ms':+t.toFixed(2)+' s'
const hz=(h:number)=>h>=1000?+(h/1000).toFixed(2)+' kHz':Math.round(h)+' Hz'
const cents=(v:number)=>+v.toFixed(1)+' ct'

const NativeContext=createContext<Pick<Props,'channel'|'controls'|'lanes'>|undefined>(undefined)

function Dial({label,title=label,id,value,set,min=0,max=1,step=.01,reset=0,display=percent,log=false}:{
  label:string; title?:string; id?:number; value:number; set:SetValue; min?:number; max?:number
  step?:number; reset?:number; display?:(v:number)=>string; log?:boolean
}) {
  const native=useContext(NativeContext)
  if(native&&id!==undefined){
    const {channel,lanes,controls}=native
    const t={insert:channel.insert,target:chTarget(channel.id,fmKey(id))}
    const dial=fmKnobs.get(id)!
    const format=(v:number)=>{
      switch(dial.kind){
        case 'volume':return display(faderGain(v*1.25))
        case 'balance':return display(.125+.875*v)
        case 'detune':return display(faderGain(v)*43.85)
        case 'level':return display(2*v-1)
        case 'phase':return display(Math.round(360*(v-Math.round(v))))
        case 'cutoff':return display(sytrusCutoff(v*256))
        case 'resonance':return display(1+2.5*v*v)
        default:return display(v)
      }
    }
    return mixerLevel(fmPosition(channel.fm,id),lanes.find(a=>a.target===t.target),controls,v=>
      <div className="dw-fm-dial">
        <Knob title={dial.name} size={25} value={v} reset={dial.reset} step={.001}
          set={(n,g)=>controls.change(t,n,g)} display={format} menu={e=>controls.menu(e,t)}/>
        <span>{label}</span><small>{format(v)}</small>
      </div>,t)
  }
  const unit=(v:number)=>Math.log(v/min)/Math.log(max/min)
  const convert=(v:number)=>clamp(+(min*(max/min)**v).toPrecision(5),min,max)
  return <div className="dw-fm-dial">
    {log?<Knob title={title} size={25} value={unit(value)} reset={unit(reset)} step={.001}
      set={(v,g)=>set(convert(v),g)} display={v=>display(convert(v))}/>:
      <Knob title={title} value={value} min={min} max={max} step={step} reset={reset} size={25} set={set} display={display}/>}
    <span>{label}</span><small>{display(value)}</small>
  </div>
}

function Wave({o,set}:{o:FmOperator;set?:(v:number[],group?:string)=>void}) {
  const points=o.shape===undefined||o.wave==='Draw'?fmWaveform(o.wave,o.points):
    Array.from({length:64},(_,i)=>nativeShape(o.shape!,i/64))
  const draw=(e:PointerEvent<SVGSVGElement>)=>{
    if(!set||e.button!==0)return
    e.preventDefault()
    const rect=e.currentTarget.getBoundingClientRect(),group=uid()
    let last=-1
    const paint=(x:number,y:number)=>{
      const i=clamp(Math.round((x-rect.left)*(points.length-1)/rect.width),0,points.length-1)
      const v=clamp(1-2*(y-rect.top)/rect.height,-1,1)
      if(last!==-1&&last!==i) {
        for(let k=last+Math.sign(i-last);k!==i;k+=Math.sign(i-last))
          points[k]=points[last]!+(v-points[last]!)*(k-last)/(i-last)
      }
      points[i]=v
      last=i
      set(points.slice(),group)
    }
    paint(e.clientX,e.clientY)
    drag(e,(_,__,ev)=>paint(ev.clientX,ev.clientY))
  }
  return <svg aria-label={set?'Draw waveform':o.wave} role="img" className={'dw-fm-wave'+(set?' edit':'')}
    viewBox="0 0 63 100" preserveAspectRatio="none" onPointerDown={draw}>
    <path d="M0 50H63" stroke="currentColor" strokeOpacity=".3"/>
    <polyline fill="none" points={points.map((v,i)=>i+','+(50-v*46)).join(' ')}
      stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" vectorEffect="non-scaling-stroke"/>
  </svg>
}

function Overview({s,commit,tab}:Part & Pick<TabProps,'tab'>) {
  const {active}=fmGraph(s)
  const native=useContext(NativeContext)
  const target=native&&{insert:native.channel.insert,target:chTarget(native.channel.id,'sy11')}
  return <div className="dw-fm-overview">
    <div className="dw-fm-sources">{s.operators.map((o,i)=>
      <button type="button" onClick={()=>tab(i+1)} key={i} title={'Edit operator '+(i+1)+' · '+o.wave}
        className={active.has(i)?o.output?'carrier':'source':''}>
        <b>{i+1}</b><Wave o={o}/><span>{o.fixed?hz(o.frequency):o.ratio+'×'}</span>
      </button>)}</div>
    <div className="dw-fm-line">
      <b>Unison</b>
      <select aria-label="Unison voices" value={s.unison} onContextMenu={e=>target&&native.controls.menu(e,target)} onChange={e=>{
        const unison=Number(e.target.value)
        if(target)native.controls.change(target,(unison-1)/8)
        else commit(next=>{next.unison=unison})
      }}>{(s.native?[1,2,3,4,5,6,7,8,9]:[1,2,3]).map(v=><option key={v} value={v}>{v===1?'Off':v+' voices'}</option>)}</select>
      <small>{active.size} active · {s.operators.filter((o,i)=>active.has(i)&&o.output).length} out</small>
    </div>
    <div className="dw-fm-dials">
      <Dial id={0} label="Volume" value={s.volume} max={s.native?1.905:1} reset={s.native?1:.82} set={(v,g)=>commit(p=>{p.volume=v},g)}/>
      <Dial label="FM" title="FM depth" value={s.depth} max={2} reset={1} set={(v,g)=>commit(p=>{p.depth=v},g)}/>
      {s.native?<><Dial id={16} label="Phase" title="Unison phase" value={s.unisonPhase??0} set={(v,g)=>commit(p=>{p.unisonPhase=v},g)}/>
        <Dial id={13} label="Sides" title="Unison level balance" value={s.unisonLevel??100/128} reset={100/128} set={(v,g)=>commit(p=>{p.unisonLevel=v},g)}/></>:
        <Dial label="Phase" title="Random phase" value={s.phaseRandom} set={(v,g)=>commit(p=>{p.phaseRandom=v},g)}/>}
      <Dial id={14} label="Detune" title="Unison detune" value={s.detune} max={50} step={.1} reset={9} display={cents} set={(v,g)=>commit(p=>{p.detune=v},g)}/>
      <Dial id={12} label="Width" title="Stereo width" value={s.width} reset={.68} set={(v,g)=>commit(p=>{p.width=v},g)}/>
    </div>
  </div>
}

function Envelope({o}:{o:FmOperator}) {
  if(o.volumeEnv)return <FmEnvelopePlot env={o.volumeEnv}/>
  const total=o.attack+o.decay+o.release
  const attack=o.attack/total*84,release=100-o.release/total*84
  const points=Array.from({length:41},(_,i)=>{
    const t=o.attack+i*o.decay/40
    return (84*t/total)+','+(96-92*fmLevel(o,t))
  })
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Volume envelope">
    <path d={'M'+attack+' 0V100 M'+release+' 0V100'} stroke="currentColor" opacity=".3"/>
    <polygon points={'0,96 '+points.join(' ')+' '+release+','+(96-92*o.sustain)+' 100,96'}
      stroke="currentColor" fill="currentColor" fillOpacity=".15" strokeWidth="1.2" vectorEffect="non-scaling-stroke"/>
  </svg>
}

function PitchField({o,set,native}:{o:FmOperator;set:SetValue;native?:boolean}) {
  const value=o.fixed?o.frequency:o.ratio
  const [draft,type]=useState<string|null>(null)
  const min=o.fixed?.1:native?.0001:.125,max=o.fixed?16000:native?64:32
  return <input aria-label={o.fixed?'Fixed frequency':'Frequency ratio'} type="number"
    value={draft??value} min={min} max={max} step={native?o.fixed?.01:.0001:o.fixed?1:.125}
    onFocus={e=>e.currentTarget.select()} onChange={e=>type(e.target.value)}
    onKeyDown={e=>{
      if(e.key==='Enter'){e.currentTarget.blur();e.preventDefault()}
      if(e.key==='Escape'){type(null);e.stopPropagation()}
    }} onBlur={()=>{
      if(draft && isFinite(Number(draft)))set(clamp(Number(draft),min,max))
      type(null)
    }}/>
}

function Operator({s,commit,op}:Part & Pick<TabProps,'op'>) {
  const index=op-1,o=s.operators[index]!
  const patch=(fields:Partial<FmOperator>,g?:string)=>commit(p=>Object.assign(p.operators[index]!,fields),g)
  const edit=(key:keyof FmOperator):SetValue=>(value,g)=>patch({
    ...(['attack','decay','sustain','release'].includes(key)?{volumeEnv:undefined}:{}),[key]:value,
  },g)
  const [expanded,expand]=useState(false)
  const [partials,show]=useState(false)
  if(partials)return <FmParts op={o} update={patch} close={()=>show(false)}/>
  if(expanded)return <FmArtEditor slots={[
    {name:'Volume',value:o.volumeEnv,initial:fmInitial([0,1,o.sustain,0],
      [0,o.attack,o.attack+o.decay,o.attack+o.decay+o.release])},
    {name:'Pitch',value:o.pitchEnv,initial:fmInitial([.5,.5,.5,.5])},
    {name:'Modulation',value:o.modEnv,initial:fmInitial([1,1,1,1])},
    {name:'Pan',value:o.panEnv,initial:fmInitial([.5,.5,.5,.5])},
  ]} set={(i,env,g)=>patch({[['volumeEnv','pitchEnv','modEnv','panEnv'][i]!]:env},g)}
    close={()=>expand(false)}/>
  return <div className="dw-fm-op">
    <div className="dw-fm-line">
      <Light title={'Enable operator '+op} active={o.enabled} onClick={()=>patch({enabled:!o.enabled})}/>
      <select aria-label="Waveform" value={o.wave} onChange={e=>{
        const wave=e.target.value as FmWave,index=fmWaves.indexOf(wave)
        patch({wave,partials:undefined,points:wave==='Draw'?o.points:undefined,shape:s.native&&index<5?index*128:undefined})
      }}>
        {fmWaves.map(w=><option key={w}>{w}</option>)}
      </select>
      <Tool title="Fixed pitch" active={o.fixed} onClick={()=>patch({fixed:!o.fixed})}>{o.fixed?'Hz':'Ratio'}</Tool>
      <PitchField key={String(o.fixed)} o={o} native={s.native} set={edit(o.fixed?'frequency':'ratio')}/>
    </div>
    <div className="dw-fm-plots">
      <div className="dw-fm-wavebox" title="Drag to draw one period"><Wave o={o} set={(points,g)=>patch({wave:'Draw',partials:undefined,shape:undefined,points},g)}/>
        <button type="button" title="Edit harmonic levels and phases" onClick={()=>show(true)}>HARM</button>
      </div>
      <div><button type="button" className="dw-fm-art-open" title="Edit volume, pitch and modulation envelopes" onClick={()=>expand(true)}>
        <Envelope o={o}/><b>ENV</b></button></div>
    </div>
    <div className="dw-fm-dials">
      {!o.fixed&&s.native&&<Dial label="Offset" title="Frequency offset" min={-1} max={1} step={.0001}
        value={Math.sign(o.offsetHz??0)*Math.log1p(Math.abs(o.offsetHz??0))/Math.log(10000)}
        display={v=>+(Math.sign(v)*(10000**Math.abs(v)-1)).toPrecision(3)+' Hz'}
        set={(v,g)=>patch({offsetHz:+(Math.sign(v)*(10000**Math.abs(v)-1)).toFixed(2)},g)}/>}
      <Dial label="Fine" min={-100} max={100} step={1} value={o.fine} display={cents} set={edit('fine')}/>
      <Dial id={fmStart(index)} label="Phase" min={-180} max={180} step={1} value={o.phase} display={v=>v+'°'} set={edit('phase')}/>
      <Dial id={fmStart(index)+1} label="Level" reset={1} value={o.level} set={edit('level')}/>
      <Dial label="Pan" min={-1} value={o.pan} display={v=>v===0?'Center':percent(Math.abs(v))+(v<0?' L':' R')} set={edit('pan')}/>
    </div>
    <div className="dw-fm-dials" title={o.volumeEnv?'Adjusting ADSR replaces the multipoint volume envelope':undefined}>
      <Dial label="Attack" max={8} step={.001} reset={.001} value={o.attack} display={sec} set={edit('attack')}/>
      <Dial label="Decay" min={.001} max={12} reset={.45} log value={o.decay} display={sec} set={edit('decay')}/>
      <Dial label="Sustain" reset={1} value={o.sustain} set={edit('sustain')}/>
      <Dial label="Release" min={.001} max={8} reset={.28} log value={o.release} display={sec} set={edit('release')}/>
    </div>
  </div>
}

function Filter({s,commit}:Part) {
  const curve=(frequency:number)=>{
    const gain=response(s.filter==='off'?[]:[{enabled:true,type:s.filter,frequency,q:s.resonance,gain:0}])
    return Array.from({length:161},(_,i)=>i+','+(34-gain(20*1000**(i/160))*1.6)).join(' ')
  }
  return <div className="dw-fm-filter">
    <div className="dw-fm-line">
      <b>Filter</b>
      <select aria-label="Filter type" value={s.filter} onChange={e=>{
        const filter=e.target.value as FmSettings['filter']
        commit(p=>{
          p.filter=filter
          if(p.routing){
            const f=p.routing.filters[p.routing.primary]!
            delete f.bands
            if(!f.stages&&filter!=='off')f.stages=1
          }
        })
      }}>{fmFilters.map((f,i)=><option key={f} value={f}>{['Off','Low pass','High pass','Band pass','Notch'][i]}</option>)}</select>
      {s.filter!=='off'&&s.sweep!==0&&<small>Start → End</small>}
    </div>
    <div className="dw-fm-curve">
      <svg viewBox="0 0 160 100" preserveAspectRatio="none" role="img" aria-label="Filter response from 20 Hz to 20 kHz">
        <path d="M0 34H160 M53 0V100 M106 0V100" stroke="currentColor" opacity=".22"/>
        {s.sweep!==0&&<polyline points={curve(clamp(s.cutoff*2**s.sweep,20,21168))} fill="none" stroke="#85d8d3"
          strokeWidth="1.3" strokeDasharray="3 2" vectorEffect="non-scaling-stroke"/>}
        <polyline points={curve(s.cutoff)} fill="none" stroke="currentColor" strokeWidth="1.6" vectorEffect="non-scaling-stroke"/>
      </svg>
      <span>20</span><span>200</span><span>2k</span><span>20k</span>
    </div>
    <div className="dw-fm-dials">
      <Dial id={fmStart(6+(s.routing?.primary??0))+2} label="Cutoff" value={s.cutoff} min={20} max={20000} reset={7500} display={hz} log set={(v,g)=>commit(p=>{p.cutoff=v},g)}/>
      <Dial id={fmStart(6+(s.routing?.primary??0))+3} label="Res" title="Resonance" value={s.resonance} min={.35} max={15} reset={.8} display={v=>v.toFixed(2)} log set={(v,g)=>commit(p=>{p.resonance=v},g)}/>
      <Dial label="Sweep" value={s.sweep} min={-6} max={6} step={.1} display={v=>+v.toFixed(1)+' oct'} set={(v,g)=>commit(p=>{p.sweep=v},g)}/>
      <Dial label="Fall" value={s.fall} min={.005} max={8} reset={.38} display={sec} log set={(v,g)=>commit(p=>{p.fall=v},g)}/>
      <Dial label="Drive" value={s.drive} set={(v,g)=>commit(p=>{p.drive=v},g)}/>
    </div>
  </div>
}

function Buses({s,commit}:Part) {
  const [index,select]=useState(s.routing?.primary??0)
  const [expanded,expand]=useState(false)
  const copy={...s}
  const routing=addRouting(copy)
  const f=routeFilter(copy,index)
  const update=(fields:Partial<FmBus>,g?:string)=>commit(p=>{
    const r=addRouting(p)
    Object.assign(r.filters[index]!,fields)
    if(r.primary===index) {
      if(fields.cutoff!==undefined)p.cutoff=fields.cutoff
      if(fields.resonance!==undefined)p.resonance=fields.resonance
      if(fields.filter!==undefined)p.filter=fields.filter
    }
  },g)
  if(expanded)return <FmArtEditor slots={[
    {name:'Volume',value:f.volumeEnv,initial:fmInitial([1,1,1,1])},
    {name:'Cutoff',value:f.cutoffEnv,initial:fmInitial([.5,.5,.5,.5])},
    {name:'Resonance',value:f.resonanceEnv,initial:fmInitial([.5,.5,.5,.5])},
    {name:'Pan',value:f.panEnv,initial:fmInitial([.5,.5,.5,.5])},
  ]} set={(i,env,g)=>update({[['volumeEnv','cutoffEnv','resonanceEnv','panEnv'][i]!]:env},g)}
    close={()=>expand(false)}/>
  return <div className="dw-fm-buses">
    <div className="dw-fm-line">
      <select aria-label="Filter bus" value={index} onChange={e=>select(+e.target.value)}>
        {[0,1,2].map(i=><option key={i} value={i}>F{i+1}{routing.primary===i?' •':''}</option>)}
      </select>
      <select aria-label="Bus filter" value={f.filter} onChange={e=>{
        const filter=e.target.value as FmSettings['filter']
        update({filter,bands:undefined,stages:filter==='off'?0:f.stages||1})
      }}>
        {fmFilters.map((kind,i)=><option key={kind} value={kind}>{['Off','LP','HP','BP','Notch'][i]}</option>)}
      </select>
      <select aria-label="Filter stages" value={f.stages||1} disabled={f.filter==='off'}
        onChange={e=>update({stages:+e.target.value})}>
        {[1,2,3,4,5].map(n=><option key={n} value={n}>{n>3?'~'+(n-2):n}×</option>)}
      </select>
      <Tool title="Edit filter envelopes" active={!!(f.cutoffEnv||f.resonanceEnv||f.volumeEnv||f.panEnv)} onClick={()=>expand(true)}>ENV</Tool>
    </div>
    {[routing.direct,f.input].map((row,r)=>
      <div key={r} className="dw-fm-dials">
        <b title={r?'Send to selected filter':'Direct output'}>{r?'F'+(index+1):'Dry'}</b>
        {row.map((amount,i)=><Dial key={i} label={String(i+1)} value={amount} min={-1}
          title={'Operator '+(i+1)+(r?' to filter '+(index+1):' direct output')}
          set={(v,g)=>commit(p=>{
            const next=addRouting(p)
            const send=r?next.filters[index]!.input:next.direct
            send[i]=v
          },g)}/>)}
      </div>)}
    <div className="dw-fm-dials">
      <Dial id={s.routing?fmStart(6+index)+2:undefined} label="Cutoff" value={f.cutoff} min={20} max={20000} reset={7500} display={hz} log set={(v,g)=>update({cutoff:v},g)}/>
      <Dial id={s.routing?fmStart(6+index)+3:undefined} label="Res" title="Resonance" value={f.resonance} min={.35} max={15} reset={1} display={v=>v.toFixed(2)} log set={(v,g)=>update({resonance:v},g)}/>
      <Dial label="Out" title="Filter output" min={-1} value={f.output} set={(v,g)=>update({output:v},g)}/>
      <Dial label="FX" title={'Filter '+(index+1)+' FX send'} min={-1} value={f.aux??0} set={(v,g)=>update({aux:v},g)}/>
      {index<2&&<Dial label={'To F'+(index+2)} title="Send to next filter" min={-1} value={f.next} set={(v,g)=>update({next:v},g)}/>}
    </div>
  </div>
}

function Effects({s,commit}:Part) {
  const [page,open]=useState(0)
  const fx=s.fx??defaultFmFx(),names=['Chorus','Delay 1','Delay 2','Delay 3','Reverb']
  const section=page===0?'chorus':page===4?'reverb':'delay'
  const controls=fxControls[section]
  const params=(source:typeof fx):Record<string,number>=>section==='delay'?source.delay[page-1]!:source[section]
  const update=(key:string,v:number,g?:string)=>commit(p=>{params(p.fx??=defaultFmFx())[key]=Math.round(v)},g)
  const dials=controls.filter(([key])=>key!=='on'&&key!=='sync'&&key!=='wetOnly')
  const values=params(fx)
  return <div className="dw-fm-buses dw-fm-effects">
    <div className="dw-fm-line">
      <select value={page} aria-label="FM effects unit" onChange={e=>open(+e.target.value)}>
        {names.map((name,i)=><option key={name} value={i}>{name}</option>)}
      </select>
      {controls.filter(([key])=>key==='on'||key==='sync'||key==='wetOnly').map(([key,name,min,max])=>
        <Tool key={key} title={names[page]+' '+name} active={!!values[key]}
          onClick={()=>update(key,values[key]?0:min||max)}>{name}</Tool>)}
    </div>
    <div className="dw-fm-dials">
      <b title="Operator sends to the shared effects unit">FX</b>
      {numbers.map((n,i)=><Dial key={i} label={String(n)} title={'Operator '+n+' FX send'} min={-1}
        value={s.routing?.aux?.[i]??0} set={(value,g)=>commit(p=>{
          const r=addRouting(p)
          const sends=r.aux??=Array<number>(6).fill(0)
          sends[i]=value
          p.fx??=defaultFmFx()
        },g)}/>)}
    </div>
    {[dials.slice(0,Math.ceil(dials.length/2)),dials.slice(Math.ceil(dials.length/2))].map((list,i)=>
      <div className="dw-fm-dials" key={i}>
        {list.map(([key,name,min,max,reset])=><Dial key={key} title={names[page]+' '+name}
          label={name} value={values[key]!} min={min} max={max} step={1} reset={reset}
          set={(v,g)=>update(key,v,g)}
          display={v=>key==='mode'?['Normal','Swap','Ping'][Math.round(v)]!:
            key==='time'&&values.sync?+(v/192).toFixed(3)+' beat':
            key==='time'||key==='pre'?Math.round(v*500/192)+' ms':
            key==='offset'?+(.5*Math.sign(v)*(1001**(Math.abs(v)/512)-1)).toFixed(1)+' ms':
            key==='high'||key==='damping'?hz(v*100):key==='low'?hz(v):
            key==='decay'?sec(v/10):max>9?percent(v/max):String(Math.round(v))}/>)}
      </div>)}
  </div>
}

function Matrix({s,commit,op,tab}:Part & TabProps) {
  const [ring,toggle]=useState(false)
  const matrix=ring?s.ring??fmMatrix():s.matrix
  const {feedback,active}=fmGraph(s)
  const rows=s.operators.map((o,i)=><div className={'dw-fm-row'+(op===i+1?' focus':'')} key={i}>
    <button type="button" aria-label={'Source operator '+(i+1)} aria-pressed={op===i+1}
      className={active.has(i)?'active':''} onClick={()=>tab(i+1)}>{i+1}</button>
    {[...matrix[i]!,o.output].map((v,j)=>{
      const output=j===6,loop=feedback.has(i*6+j)&&!output
      const title=(ring&&!output?'Ring · ':'')+'Operator '+(i+1)+(output?' output':' to '+(j+1)+(loop?' feedback':''))
      const color=output?'#b9e481':v<0?'#7cd6f7':ring?'#eb97db':'#ffa84c'
      const start=output?215:v<0?360+v*145:0
      const length=Math.abs(v)*(output?290:145)
      return <div key={j} className={'dw-fm-cell'+(op===j+1?' target':'')+(output?' output':'')+(i===j?' self':'')}>
        <div style={{background:v===0?'':('conic-gradient(from '+start+'deg,'+color+' '+length+'deg,#30393f 0)')}}>
          <Knob title={title} min={output?0:-1} value={v} size={17}
            set={(value,g)=>commit(p=>{
              if(output)p.operators[i]!.output=value
              else if(ring)(p.ring??=fmMatrix())[i]![j]=value
              else p.matrix[i]![j]=value
            },g)}/>
        </div>
      </div>
    })}
  </div>)
  return <div className="dw-fm-matrix">
    <div className="dw-fm-row dw-fm-head">
      <span title="Source row → destination column">↘</span>
      {numbers.map(n=><button type="button" key={n} aria-label={'Target operator '+n}
        aria-pressed={n===op} onClick={()=>tab(n)}>{n}</button>)}
      <b>Out</b>
    </div>
    {rows}
    <div className="dw-fm-routing">
      <Tool title="Frequency modulation" active={!ring} onClick={()=>toggle(false)}>FM</Tool>
      <Tool title="Ring modulation" active={ring} onClick={()=>toggle(true)}>RM</Tool>
      <select aria-label="Apply routing algorithm" value="" onChange={e=>{
        const {out,routes}=algorithms[e.target.value]!
        toggle(false)
        commit(p=>{
          p.matrix=fmMatrix(routes)
          delete p.ring
          delete p.routing
          p.operators.forEach((o,i)=>{o.output=out[i]??0})
        })
      }}>
        <option value="" disabled>Routing…</option>
        {Object.keys(algorithms).map(name=><option key={name}>{name}</option>)}
      </select>
    </div>
  </div>
}

function savedPatches() {
  try{return userPresets(localStorage.getItem(presetKey))}
  catch{return []}
}
function Presets({s,commit,preview}:Part & Pick<Props,'preview'>) {
  const [library,load]=useState(savedPatches)
  const [name,rename]=useState<string|null>(null)
  const [error,report]=useState('')
  const [confirm,remove]=useState<string|null>(null)
  const json=JSON.stringify(s)
  const factory=Object.keys(fmPresets).find(n=>JSON.stringify(fmPresets[n])===json)
  const mine=library.find(p=>JSON.stringify(p.patch)===json)
  const persist=(next:FmUserPreset[])=>{
    try{
      const raw=JSON.stringify(next)
      if(next.length>96||raw.length>1_250_000){report('Library is full');return}
      localStorage.setItem(presetKey,raw)
      window.dispatchEvent(new Event('orion:daw-presets'))
      load(next)
      rename(null)
      report('')
      remove(null)
    }catch{report('Storage unavailable')}
  }
  const text=name?.trim()??''
  const exists=library.some(p=>p.name===text)
  return <div className="dw-fm-presets">
    {error&&<button type="button" role="alert" onClick={()=>report('')}>{error} ×</button>}
    {name!==null?<form onSubmit={e=>{
      e.preventDefault()
      if(text)persist([{name:text,patch:cloneFm(s)},...library.filter(p=>p.name!==text)])
    }}>
      <input autoFocus aria-label="Preset name" maxLength={40} value={name} placeholder="Preset name"
        onChange={e=>rename(e.target.value)} onKeyDown={e=>{
          e.stopPropagation()
          if(e.key==='Escape')rename(null)
        }}/>
      <button type="submit" disabled={!text} className="dw-tool">{exists?'Replace':'Save'}</button>
      <Tool title="Cancel save" onClick={()=>rename(null)}><X size={13}/></Tool>
    </form>:confirm&&confirm===mine?.name?<div className="dw-fm-confirm">
      <span>Delete {confirm}?</span>
      <Tool title="Confirm delete" onClick={()=>persist(library.filter(p=>p.name!==confirm))}><Check size={13}/></Tool>
      <Tool title="Cancel delete" onClick={()=>remove(null)}><X size={13}/></Tool>
    </div>:<>
      <b>Preset</b>
      <select aria-label="FM preset" value={mine?'@'+mine.name:factory??''} onChange={e=>{
        const v=e.target.value
        const next=v.startsWith('@')?library.find(p=>p.name===v.slice(1))?.patch:fmPresets[v]
        if(next)commit(s=>Object.assign(s,{origin:undefined,ring:undefined,fx:undefined,stages:undefined,native:undefined,unisonPhase:undefined,unisonLevel:undefined},cloneFm(next)))
      }}>
        {!mine&&!factory&&<option value="" disabled>Custom</option>}
        {library.length>0&&<optgroup label="My presets">
          {library.map(p=><option key={p.name} value={'@'+p.name}>{p.name}</option>)}
        </optgroup>}
        <optgroup label="Factory">
          {Object.keys(fmPresets).map(n=><option key={n}>{n}</option>)}
        </optgroup>
      </select>
      <Tool title="Save preset" onClick={()=>rename(mine?.name??'')}><Save size={14}/></Tool>
      {mine&&<Tool title="Delete preset" onClick={()=>remove(mine.name)}><Trash2 size={14}/></Tool>}
    </>}
    <Tool title="Preview C5" onClick={()=>preview(60)}><Volume2 size={15}/></Tool>
  </div>
}

export function FmPanel({channel,edit,preview,controls,lanes}:Props) {
  const [op,tab]=useState(0)
  useEffect(()=>tab(0),[channel.id])
  const s=channel.fm??defaultFm
  const commit:Commit=(mutate,group)=>edit(p=>{
    const ch=p.channels.find(c=>c.id===channel.id)
    if(!ch)return
    const next=cloneFm(ch.fm??defaultFm)
    mutate(next)
    ch.fm=next
    if(next.native) {
      const tail=fmRelease(next,p.bpm)
      if(tail>ch.release)ch.release=Math.min(8,tail)
    }
  },group)
  const part={s,commit}
  return <section className="dw-fm" aria-label="FM synthesizer">
    <div className="dw-fm-body">
      <div className="dw-fm-editor">
        <div className="dw-fm-tabs">
          {['Main',...numbers,'Filter','X/Y','Bus','FX'].map((label,i)=>
            <button type="button" key={i} aria-label={typeof label==='string'?label:'Operator '+label}
              aria-pressed={op===i} onClick={()=>tab(i)}>{label}</button>)}
        </div>
        <NativeContext.Provider value={s.native?{channel,controls,lanes}:undefined}>
        {op===0?<Overview {...part} tab={tab}/>:op===7?<Filter {...part}/>:op===8?
          <FmXY {...part} channel={channel} controls={controls} lanes={lanes}/>:op===9?<Buses {...part}/>:op===10?<Effects {...part}/>:<Operator {...part} op={op} key={op}/>}
        </NativeContext.Provider>
      </div>
      <Matrix {...part} op={op} tab={tab}/>
    </div>
    <Presets {...part} key={channel.id} preview={preview}/>
  </section>
}
