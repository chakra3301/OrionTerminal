import { useState, type MouseEvent } from 'react'
import { ChevronRight, Play, X, Triangle, ChevronsUpDown, HelpCircle } from 'lucide-react'
import { arpChords, arpModes } from './channelArp'
import { cutSelf, durationText, fnFlag, fnValue, functionRanges, timeKnob,
  type ChannelFunctions, type FunctionFlag, type FunctionKey } from './channelFunctions'
import { balanceText, drag, Knob, percent, Tool, usePopup } from './controls'
import { noteName } from './editorsTimeline'
import { ChannelKnob, type MixerControls } from './MixerLevel'
import { clamp, uid, type Channel, type Project } from './model'
import type { Edit } from './project'
import type { SamplerSettings } from './samplerSettings'
import './channelFunctions.css'

const subdivisions=[1/6,1/4,1/3,1/2,2/3,3/4,1,4/3,1.5,2,3,4,6,8]
const names=['1/6','1/4','1/3','1/2','2/3','3/4','1','1⅓','1½','2','3','4','6','8']
const echoDefault={feedback:0,pan:0,pitch:0,delay:144,echoes:4,modX:0,modY:0,pingPong:false,fat:false}
const echoes:[string,ChannelFunctions][]=[
  ['Reset delay',{}],
  ['Three steps',{feedback:6656,modX:-14}],
  ['Stereo bounce',{feedback:7680,pan:6400,pingPong:true,modX:-12}],
  ['Falling fifths',{feedback:7168,delay:96,pitch:-700,echoes:3,pan:1600}],
  ['Rising octaves',{feedback:5632,delay:192,pitch:1200,echoes:2}],
  ['Double',{feedback:4096,echoes:1,delay:7,pitch:-6,pan:3200,fat:true}],
  ['Chorus',{feedback:3840,echoes:3,delay:5,pitch:12,pan:2000,fat:true}],
]
const modes=[<X size={12}/>,<Triangle size={9} fill="currentColor"/>,
  <Triangle size={9} fill="currentColor" style={{transform:'rotate(180deg)'}}/>,
  <ChevronsUpDown size={13}/>,<span style={{letterSpacing:-2}}>↕↕</span>,<HelpCircle size={11}/>]
const digits=Array.from({length:128},(_,i)=><option key={i} value={i}>{noteName(i)}</option>)
type Setter=(v:number,group?:string)=>void

function StepValue({label,title,min=0,max,value,set}:{
  label:string;title:string;min?:number;max:number;value:number;set:Setter
}){
  const {rename}=usePopup()
  const apply:Setter=(n,g)=>set(clamp(Math.round(n),min,max),g)
  const text=value===0?'---':String(value)
  return <label className="dw-ch-value">{label}
    <button role="spinbutton" aria-label={title} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max}
      title={title+' · Drag up or down, double-click to type'}
      onDoubleClick={()=>rename({title,value:String(value),save:s=>{if(s.trim()&&Number.isFinite(+s))apply(+s)}})}
      onContextMenu={e=>{e.preventDefault();apply(min)}}
      onPointerDown={e=>{
        if(e.button!==0)return
        const group=uid(),r=e.currentTarget.getBoundingClientRect()
        const arrow=e.clientX>=r.right-11?(e.clientY<(r.top+r.bottom)/2?1:-1):0
        if(arrow)apply(value+arrow,group)
        drag(e,(_,dy)=>apply(value+arrow-dy/6,group))
      }}
      onKeyDown={e=>{
        const v=e.key==='Home'?min:e.key==='End'?max:
          e.key==='ArrowUp'?value+1:e.key==='ArrowDown'?value-1:undefined
        if(v===undefined)return
        e.preventDefault();e.stopPropagation();apply(v)
      }}
      onWheel={e=>{e.stopPropagation();apply(value-Math.sign(e.deltaY))}}>
      {text}<ChevronsUpDown size={10}/>
    </button>
  </label>
}

type Props={channel:Channel;project:Project;controls:MixerControls;edit:Edit;preview:()=>void}
export function ChannelFunctionsPanel({channel:c,project,controls,edit,preview}:Props) {
  const {menu,message}=usePopup()
  const [tracker,track]=useState<'key'|'velocity'>('key')
  const s=c.sampler,f=c.misc
  const lo=fnValue(f,'low'),hi=fnValue(f,'high'),root=s?.root??60
  const ppq=project.ppq??960
  const set=(fields:ChannelFunctions,group?:string,sampler?:Partial<SamplerSettings>,fieldsC?:Partial<Channel>)=>edit(d=>{
    const ch=d.channels.find(row=>row.id===c.id)
    if(!ch)return
    if(Object.keys(fields).length)ch.misc={...ch.misc,...fields}
    if(sampler)ch.sampler={...ch.sampler,...sampler}
    if(fieldsC)Object.assign(ch,fieldsC)
  },group)
  const sample=(fields:Partial<SamplerSettings>,g?:string)=>set({},g,fields)
  const number=(k:FunctionKey):Setter=>(v,g)=>set({[k]:v},g)
  const toggle=(k:FunctionFlag,text:string,title=text)=><Tool title={title} className="dw-ch-switch" active={fnFlag(f,k)}
    onClick={()=>set(k==='fat'&&f?.fat?{fat:false,feedback:Math.min(fnValue(f,'feedback'),12800)}:{[k]:!fnFlag(f,k)})}>{text}</Tool>
  function dial(k:FunctionKey,label:string,title:string,size=23){
    const [min,max,reset]=functionRanges[k],value=fnValue(f,k)
    const time=k==='shift'||k==='gate'||k==='time'||k==='slide'||k==='delay'
    const format=(v:number)=>time?k==='gate'&&v===max?'Full':k==='time'&&v===max?'Off':
      k==='delay'?(v/48).toFixed(2)+' steps':durationText(v,ppq):
      k==='levelPan'||k==='pan'?balanceText(v/6400):k==='pitch'?v+' ct':
        percent(v/(k==='feedback'?12800:k==='arpGate'?48:max))
    const popup=(e:MouseEvent<HTMLButtonElement>)=>menu(e,[
      {text:'Reset',run:()=>number(k)(reset)},
      ...(k==='swing'?[{text:'Truncate swing notes',checked:!!f?.truncate,run:()=>set({truncate:!f?.truncate})}]:[]),
      ...(time?[null,...subdivisions.map((n,i)=>({steps:n,name:names[i],raw:k==='delay'?Math.round(n*48):timeKnob(n)}))
        .filter(v=>v.raw<=max).map(v=>({text:v.name+(v.steps===1?' step':' steps'),checked:value===v.raw,run:()=>number(k)(v.raw)}))]:[]),
    ])
    return <label className="dw-ch-dial">
      <Knob title={title} value={value} set={number(k)} min={min} max={max} reset={reset} step={1} size={size}
        display={format} menu={time||k==='swing'?popup:undefined}/>{label}</label>
  }
  const mid=tracker==='key'?'keyMid':'velocityMid',center=fnValue(f,mid)
  const group=(k:'cut'|'cutBy'|'polyphony',label:string,title:string,max=99)=>
    <StepValue label={label} title={title} value={s?.[k]??0} set={(v,g)=>sample({[k]:v},g)} max={max}/>
  const count=(k:'range'|'repeat'|'echoes',label:string,title:string)=>
    <StepValue label={label} title={title} value={fnValue(f,k)} min={1} max={functionRanges[k][1]} set={number(k)}/>
  const zone=(key:'low'|'high',val:number)=>set(key==='low'?{low:val,high:Math.max(val,hi)}:{low:Math.min(val,lo),high:val})
  return <div className="dw-ch-scroll"><div className="dw-ch-functions">
    <div className="dw-ch-top">
      <section>
        <header>Levels adjustment</header>
        <div className="dw-ch-line">
          {dial('levelPan','Pan','Pan offset',30)}
          <label className="dw-ch-dial"><ChannelKnob title="Volume multiplier" size={30} channel={c} parameter="multiplier"
            controls={controls} lanes={(controls.project??project).automation}/>Vol</label>
          {dial('levelX','Mod X','Mod X offset',30)}
          {dial('levelY','Mod Y','Mod Y offset',30)}
        </div>
      </section>
      <section>
        <header>Polyphony</header>
        <div className="dw-ch-line">{group('polyphony','Max','Max voices',64)}{dial('slide','Slide','Portamento time')}</div>
        <div className="dw-ch-line">{toggle('porta','Porta','Portamento')}{toggle('mono','Mono','Monophonic')}</div>
      </section>
      <section>
        <header>Time</header>
        <div className="dw-ch-line">
          {dial('gate','Gate','Gate time')}{dial('shift','Shift','Time shift')}{dial('swing','Swing','Swing mix')}
        </div>
        <div className="dw-ch-line">{toggle('fullPorta','Full porta','Full portamento')}</div>
      </section>
      <section>
        <header>{(['velocity','key'] as const).map(k=><Tool key={k} title={k==='key'?'Key tracking':'Velocity tracking'}
          active={tracker===k} onClick={()=>track(k)}>{k==='key'?'Key':'Vol'}</Tool>)} Tracking</header>
        <div className="dw-ch-line">
          {dial(tracker+'Pan' as FunctionKey,'Pan','Tracking pan')}
          {dial(tracker+'X' as FunctionKey,'Mod X','Tracking Mod X')}
          {dial(tracker+'Y' as FunctionKey,'Mod Y','Tracking Mod Y')}
        </div>
        <label className="dw-ch-line">Mid<input type="range" aria-label="Tracking midpoint"
          title={tracker==='key'?noteName(center):String(center)} value={center} min={0} max={131}
          onDoubleClick={()=>number(mid)(functionRanges[mid][2])}
          onChange={e=>number(mid)(+e.target.value,'tracking-'+c.id+'-'+mid)}/></label>
      </section>
    </div>
    <div className="dw-ch-lower">
      <section>
        <header>Group</header>
        {group('cut','Cut','Cut')}{group('cutBy','By','Cut by')}
        <Tool title="Cut itself" active={!!s?.cut&&s.cut===s.cutBy}
          onClick={()=>edit(d=>{if(!cutSelf(d.channels,c.id))message('Cut itself','All 99 cut groups are in use.')})}>Cut self</Tool>
      </section>
      <section>
        <header>{arpModes.map((name,i)=><Tool key={i} title={'Arpeggiator · '+name}
          active={i===fnValue(f,'direction')} onClick={()=>set({direction:i})}>{modes[i]}</Tool>)} Arpeggiator</header>
        <div className="dw-ch-line">
          {dial('time','Time','Arpeggio time',26)}{dial('arpGate','Gate','Arpeggio gate',26)}
          {count('range','Range','Arpeggio range in octaves')}{count('repeat','Repeat','Arpeggio repeats')}
        </div>
        <div className="dw-ch-line">{toggle('arpSlide','Slide','Slide arpeggio notes')}
          <label className="dw-ch-chords">Chord
            <select aria-label="Arpeggio chord" value={fnValue(f,'chord')} onChange={e=>set({chord:+e.target.value})}>
              {arpChords.map(({id,name})=><option key={id} value={id}>{name}</option>)}
            </select>
          </label>
        </div>
      </section>
      <section>
        <header><Tool title="Echo presets" onClick={e=>menu(e,echoes.map(([text,fields])=>({text,run:()=>set({...echoDefault,...fields})})))}>
          <ChevronRight size={12} fill="currentColor"/></Tool>Echo delay / fat mode</header>
        <div className="dw-ch-line">
          {dial('feedback','Feed','Echo feedback')}{dial('pan','Pan','Echo pan')}
          {dial('modX','Mod X','Echo Mod X')}{dial('modY','Mod Y','Echo Mod Y')}
          {dial('pitch','Pitch','Echo pitch')}{dial('delay','Time','Echo time')}
        </div>
        <div className="dw-ch-line">{count('echoes','Echoes','Echo count')}
          <div>{toggle('pingPong','Ping pong')}{toggle('fat','Fat mode')}</div>
        </div>
      </section>
    </div>
    <section className="dw-ch-root">
      <header>Root note
        <select aria-label="Root note" value={root} onChange={e=>sample({root:+e.target.value})}>{digits}</select>
        <span>Zone</span>
        <select aria-label="Lowest key" value={lo} onChange={e=>zone('low',+e.target.value)}>{digits}</select> to
        <select aria-label="Highest key" value={hi} onChange={e=>zone('high',+e.target.value)}>{digits}</select>
        <Tool title="Preview channel" onClick={preview}><Play size={10} fill="currentColor"/></Tool>
      </header>
      <div className="dw-ch-line">
        <Tool title="Reset root and fine pitch" onClick={()=>set({low:0,high:127},undefined,{root:60,fine:0})}>Reset</Tool>
        <Tool title="Enable main pitch" className="dw-ch-switch" active={!c.ignoreMasterPitch} onClick={()=>set({},undefined,undefined,{ignoreMasterPitch:!c.ignoreMasterPitch})}>Enable main pitch</Tool>
        {toggle('addRoot','Add to key','Apply transpose before selecting a sample')}
        <label className="dw-ch-line">Fine tune
          <input type="range" aria-label="Fine pitch" min={-100} max={100} value={s?.fine??0} title={(s?.fine??0)+' ct'}
            onChange={e=>sample({fine:+e.target.value},'fine-'+c.id)} onDoubleClick={()=>sample({fine:0})}/>
        </label>
      </div>
    </section>
  </div></div>
}
