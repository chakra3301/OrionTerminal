import { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Volume2 } from 'lucide-react'
import { chTarget, matches } from './automation'
import { Knob, Tool, usePopup } from './controls'
import { noteName } from './editorsTimeline'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { clamp, type Automation, type Channel } from './model'
import {
  clonePercussion, controlScale, defaultPercussion, isPercussion, livePreset,
  padLabels, padPreset, percussionControls, percussionNames, rawPercussion,
  type PercussionPatch, type PercussionVoice,
} from './percussion'
import { beatData, beatPattern, canAddBeat, changeBeat, kitBeat } from './percussionSequence'
import { bassDuration, bassHz, kickFrequency, liveHz, padFrequency, synthesizePercussion } from './percussionVoice'
import type { Edit } from './project'
import './percussion.css'

type Props={
  channel:Channel; controls:MixerControls; lanes:Automation[]; edit:Edit
  preview:(channel:Channel,pitch?:number)=>void
  onPattern?:(id:string)=>void
}
type Change=(fn:(next:PercussionPatch)=>void,group?:string)=>void
type Pages=Record<string,number[][]>
const pad:Pages={Mallet:[[2,3,4,5],[0,28,29]],Skin:[[6,7,8,9],[10,11,12]],
  Filter:[[13,14,1,27],[15,16,17]],Bands:[[18,19,20,21,22],[23,24,25,26]],Vel:[[30,31,32,33],[34,35,36,37]]}
const pages:Record<PercussionVoice,Pages>={
  drumpad:pad,drumaxx:{...pad,Beat:[]},
  bassdrum:{Body:[[0,1,2,3,4],[5,6,7,8]],Layer:[[9,10,11,12],[13,14,15]],Noise:[[16,17,18,19],[20,21,22]]},
  fruitkick:{Pitch:[[0,1,2],[3,4,5]]},
  drumsynth:{Tone:[[0,1,2,3],[4,5,6,7,8]],Noise:[[9,10,11,12,13],[14,15,16,17]],Gate:[[18,19,20,21],[22,23,32,33]],
    Vel:[[25,26,27,28],[29,30,31]],Morph:[[34,37,24],[35,36]]},
}
const names:Record<PercussionVoice,string[]>={
  drumpad:padLabels,drumsynth:padLabels,drumaxx:padLabels,
  bassdrum:['Sub pulse','Hollow kick','Rumble','Pop kick','Knock','Electric'],
  fruitkick:['Deep fall','High drop','Short thud','Long bounce','Rubber','Snap'],
}
function preset(p:PercussionPatch,n:number) {
  const kind=p.kind,next=clonePercussion(p),a=next.pads?.[p.selected??0]
  const label=names[kind][n]!
  const target=a??next
  target.name=label
  if(kind==='drumsynth')target.values=livePreset(a!.key,n)
  else if(kind==='drumaxx'||kind==='drumpad')target.values=padPreset(n)
  else if(kind==='fruitkick'){
    next.values=n===0?defaultPercussion(kind).values:[
      [.7,.53,.12,.42,.69,.13],[.23,.37,.09,.24,.34,.02],[.36,.26,.19,.81,.42,.06],
      [.52,.33,.51,.56,.11,.43],[.55,.43,.03,.23,1,.6],
    ][n-1]!
  }else{
    next.values=defaultPercussion(kind).values
    if(n)Object.assign(next.values,[
      {3:.18,4:.26,6:.47,7:.11,13:.6,15:.28},{2:.96,3:.81,4:.52,6:.29,7:.44,8:.47,20:.2,21:.31},
      {2:.49,4:.19,6:.47,7:.58,8:.18,13:.87,15:.19},{2:.38,4:.67,6:.62,7:.15,8:.18,21:.36},
      {2:.71,3:.82,4:.42,6:.4,7:.81,8:.39,10:.87,11:.31,12:.63},
    ][n-1])
    delete next.noise
  }
  return next
}

function scope(kind:PercussionVoice,v:number[],noise?:string) {
  const data=synthesizePercussion(kind,v,16000,.8,.55,noise)
  const bins=new Float32Array(200)
  let peak=.00001
  for(let i=0;i<data.length;i++) {
    const j=Math.floor(i*200/data.length)
    bins[j]=Math.max(bins[j]!,Math.abs(data[i]!))
    peak=Math.max(peak,bins[j]!)
  }
  const path=Array.from(bins,(v,i)=>'M'+i+' '+(19-18*v/peak).toFixed(2)+'v'+(36*v/peak).toFixed(2)).join('')
  return <svg role="img" aria-label="Synthesized percussion waveform" viewBox="0 0 200 38" preserveAspectRatio="none"><path d={path}/></svg>
}

function BeatEditor({p,change,channel,edit,onPattern,controls,preview}:Pick<Props,'channel'|'edit'|'onPattern'|'controls'|'preview'>&{p:PercussionPatch;change:Change}) {
  const [index,select]=useState(0),[bar,view]=useState(0)
  const popup=usePopup()
  const b=kitBeat(p,index),cells=beatData(b)
  const size=b.steps||16,first=16*Math.min(bar,Math.floor((size-1)/16))
  const row=p.selected??0
  const send=()=>{
    const project=controls.project
    const pat=beatPattern(p,index,channel.id,(project?.patterns.length??0)+1)
    if(!pat.notes.length){popup.message('Empty beat','Enable one or more steps on a pad.');return}
    if(project&&!canAddBeat(project,pat.notes.length)){popup.message('Pattern limit','Free space for the new pattern first.');return}
    edit(draft=>{if(canAddBeat(draft,pat.notes.length))draft.patterns.push(pat)})
    onPattern?.(pat.id)
  }
  return <div className="dw-perc-beat">
    <section>
      <select aria-label="Beat" value={index} onChange={e=>{select(+e.target.value);view(0)}}>
        {Array.from({length:16},(_,i)=><option key={i} value={i}>Beat {i+1}</option>)}
      </select>
      <select aria-label="Beat length" value={size} onChange={e=>{
        const n=+e.target.value
        change(s=>changeBeat(s,index,b=>b.steps=n));view(0)
      }}>
        {Array.from({length:64},(_,i)=><option key={i} value={i+1}>{i+1} steps</option>)}
      </select>
      <select aria-label="Step page" value={first/16} onChange={e=>view(+e.target.value)}>
        {Array.from({length:Math.ceil(size/16)},(_,i)=><option key={i} value={i}>{1+16*i}–{Math.min(size,16*i+16)}</option>)}
      </select>
    </section>
    <div className="dw-perc-steps">
      {Array.from({length:16},(_,i)=>{
        const step=first+i,pos=row*64+step,v=cells[pos]!,on=!!(v&128),amount=v&127
        return <button key={i} disabled={step>=size} aria-label={'Step '+(step+1)} aria-pressed={on}
          title={'Step '+(step+1)+' · '+amount+' · Shift-click for an accent'}
          onClick={e=>{
            const n=e.shiftKey?255:v^128
            change(s=>changeBeat(s,index,(_b,data)=>data[pos]=n))
            if(n&128)preview(channel,p.pads![row]!.key)
          }}><i style={{height:(on?amount/127*100:0)+'%'}}/></button>
      })}
    </div>
    <section><span>Pad {row+1} · click steps to edit</span>
      <button onClick={send}>Send to Piano roll</button>
    </section>
  </div>
}

export function PercussionPanel(props:Props) {
  const {channel:c,controls,lanes,edit,preview}=props
  const kind=isPercussion(c.voice)?c.voice:'drumpad'
  const base=useMemo(()=>defaultPercussion(kind),[kind])
  const p=c.percussion??base,sel=p.selected??0,a=p.pads?.[sel]
  const v=a?.values??p.values,reset=base.pads?.[sel]?.values??base.values
  const name=percussionNames[kind],kit=kind==='drumaxx',live=kind==='drumsynth'
  const options=names[kind],tone=a?.name??p.name,index=options.indexOf(tone)
  const [chosen,set]=useState('')
  const page=Object.hasOwn(pages[kind],chosen)?chosen:Object.keys(pages[kind])[0]!
  const change:Change=(fn,group)=>edit(draft=>{
    const ch=draft.channels.find(x=>x.id===c.id)
    if(ch?.voice===kind)fn(ch.percussion??=defaultPercussion(kind))
  },group)
  const assign=(n:number)=>{
    const patch=preset(p,(n+options.length)%options.length)
    edit(draft=>{
      const ch=draft.channels.find(x=>x.id===c.id)
      if(ch?.voice===kind)ch.percussion=patch
    })
    preview({...c,percussion:patch},a?.key)
  }
  const scopeKey=v.join(',')
  const visual=useMemo(()=>scope(kind,scopeKey.split(',').map(Number),p.noise),[kind,scopeKey,p.noise])
  const select=(i:number)=>{
    change(s=>s.selected=i)
    preview({...c,percussion:{...p,selected:i}},p.pads![i]!.key)
  }
  const start=live?Math.floor(sel/12)*12:0
  const dial=(i:number)=>{
    const t={insert:c.insert,target:chTarget(c.id,('perc'+(sel*64+i)) as `perc${number}`)}
    const label=percussionControls[kind][i]!
    const scale=controlScale(kind,i)
    const display=(x:number)=>{
      const n=rawPercussion(kind,i,x)
      if(kind==='fruitkick'&&i<=1)return (i?kickFrequency(x):1046.5*2**(n/1200)).toFixed(i?1:0)+' Hz'
      if(kind==='bassdrum'&&i===6)return bassHz(x,v[1]!).toFixed(1)+' Hz'
      if(kind==='bassdrum'&&i===2)return Math.round(1000*bassDuration(x)/2**(4*v[1]!-2))+' ms'
      if(live&&(i===4||i===10))return Math.round(liveHz(x))+' Hz'
      if(live&&i===34)return noteName(n)
      if(live&&i===36)return n<0?'Off':String(n||'M')
      if(kit||kind==='drumpad'){
        if(i===11||i===29)return Math.round(padFrequency(i===11?x:v[11]!,i===29?x:v[29]!))+' Hz'
        if(i>=30&&i<=33)return n?percussionControls[kind][n+1]!:'Off'
      }
      return scale?String(n):Math.round(100*x)+'%'
    }
    const toggle=(live&&(i===22||i===32))||((kit||kind==='drumpad')&&i<=1)
    return <div key={i}>{mixerLevel(v[i]!,lanes.find(x=>matches(x,t)),controls,value=>
      toggle?<button className="dw-perc-switch" aria-pressed={value>=.5}
        onClick={()=>controls.change(t,value>=.5?0:1)} onContextMenu={e=>controls.menu(e,t)}>{label}</button>:
      <label title={label}><span>{label}</span><Knob title={name+' '+label} size={24} value={value} reset={reset[i]!}
        step={scale?1/(scale[1]-scale[0]):.001} display={display} set={(n,g)=>controls.change(t,n,g)} menu={e=>controls.menu(e,t)}/>
        <output>{display(value)}</output></label>)}</div>
  }
  return <div className="dw-perc">
    <header><b>{live?'DrumSynth':name}</b>
      <Tool title="Previous drum preset" onClick={()=>assign(index<0?-1:index-1)}><ChevronLeft size={14}/></Tool>
      <select aria-label="Drum preset" value={index} onChange={e=>assign(+e.target.value)}>
        {index<0&&<option disabled value={-1}>{tone||'Custom'}</option>}
        {options.map((s,i)=><option key={s} value={i}>{s}</option>)}
      </select>
      <Tool title="Next drum preset" onClick={()=>assign(index+1)}><ChevronRight size={14}/></Tool>
      <Tool title="Preview drum" onClick={()=>preview(c,a?.key)}><Volume2 size={14}/></Tool>
    </header>
    <div className="dw-perc-body">
      {a&&<div className="dw-perc-left">
        <div className="dw-perc-pads">
          {p.pads!.slice(start,start+(live?12:16)).map((b,j)=>
            <button key={j} aria-pressed={j+start===sel} title={noteName(b.key)+' · '+b.name}
              onClick={()=>select(start+j)}><b>{noteName(b.key)}</b><span>{b.mute?'Mute':b.solo?'Solo':b.name}</span></button>)}
        </div>
        {live?<section>
          <select aria-label="DrumSynth octave" value={Math.floor(sel/12)} onChange={e=>select(+e.target.value*12+sel%12)}>
            {Array.from({length:10},(_,i)=><option value={i} key={i}>{noteName(i*12)} – {noteName(i*12+11)}</option>)}
          </select>
        </section>:<section>
          <select aria-label="Pad key" value={a.key} onChange={e=>{
            const key=+e.target.value
            change(s=>{
              const b=s.pads!.find(b=>b.key===key)
              if(b)b.key=a.key
              s.pads![sel]!.key=key
            })
          }}>
            {Array.from({length:128},(_,i)=><option value={i} key={i}>{noteName(i)}</option>)}
          </select>
          {(['level','pan'] as const).map(k=><Knob key={k} title={'Pad '+k} value={a[k]??.5} size={19} reset={.5}
            set={(v,g)=>change(s=>s.pads![sel]![k]=clamp(v,0,1),g)}/>)}
          {(['mute','solo'] as const).map(k=><button key={k} title={'Pad '+k} aria-pressed={!!a[k]}
            onClick={()=>change(s=>s.pads![sel]![k]=!a[k])}>{k==='mute'?'M':'S'}</button>)}
        </section>}
      </div>}
      <div className="dw-perc-right">
        <div className="dw-perc-screen">{visual}</div>
        <div className="dw-perc-nav">{Object.keys(pages[kind]).map(n=><button key={n} aria-pressed={page===n} onClick={()=>set(n)}>{n}</button>)}</div>
        {page==='Beat'?<BeatEditor {...props} p={p} change={change}/>:pages[kind][page]!.map(row=>
          <section key={row[0]}>{row.map(dial)}</section>)}
      </div>
    </div>
    <footer>{kit?'Select a pad · Beat sends a copy to the Piano roll':live&&page==='Morph'?'Voice and send controls are retained for FL Studio':'Orion synthesis · approximate playback'}</footer>
  </div>
}
