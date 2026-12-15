import { MAX_EFFECT_SLOTS } from './slotCount'
import { useMemo, useState } from 'react'
import { activeTarget, controllable, controllerLimit, decodeTarget, matches, setController, targets, type Target } from './automation'
import { effects } from './effectNames'
import { needsMemory } from './controllerBus'
import { compileFormula, evaluateFormula } from './formula'
import { Dialog } from './controls'
import type { Edit } from './project'
import { noteOutputs } from './noteController'
import type { ControllerOutput, InternalLink, Project } from './model'
import './controllers.css'

import { mixerOutputs, portNames } from './controllerPorts'
import { isSurfaceKey, surfaceLabel } from './surface'
import { isPad } from './controllerPad'
export { portNames }
type Origin=Pick<InternalLink,'source'|'slot'|'output'|'channel'>
export type LinkRequest={target?:Target;from?:Origin}
function sources(project:Project) {
  const items:(Origin&{label:string})[]=[]
  project.inserts.forEach((row,source)=>row.effects.forEach((fx,slot)=>{
    if(fx&&mixerOutputs(fx).length){
      const label=row.name+' · '+(slot+1)+' · '+effects[fx.type]+(!fx.enabled||row.bypass?' (off)':'')
      for(const output of mixerOutputs(fx))items.push({source,slot,output,label:label+' / '+(isSurfaceKey(output)?surfaceLabel(fx,output):portNames[output])})
    }
  }))
  for(const c of project.channels)for(const output of noteOutputs(c.voice))
    items.push({source:0,slot:0,channel:c.id,output,label:c.name+' / '+portNames[output]})
  return items
}
const maps=[
  ['Default','Input'],['Inverted','1-Input'],['First half','Input*0.5'],['Second half','0.5+Input*0.5'],
  ['Bipolar','Abs(Input*2-1)'],['Slow start','Input^2'],['Fast start','Sqrt(Input)'],
  ['Switch','IfGE(Input,0.5)'],['8 steps','Round(Input*7)/7'],
] as const
export function ControllerLink({project:p,edit,request,close,open}:{
  project:Project;edit:Edit;request:LinkRequest;close:()=>void;open:(insert:number,slot:number)=>void
}) {
  const origin=request.from
  const initial=request.target??{insert:origin?.source??0,target:'volume'}
  const [t,choose]=useState<Target>(initial)
  const choices=useMemo(()=>targets(p,t.insert).filter(v=>controllable({insert:t.insert,target:v.target})),[p,t.insert])
  const list=useMemo(()=>sources(p),[p])
  const linked=p.controllers?.find(x=>matches(x,t))
  const start=origin??linked
  const found=start?list.findIndex(x=>x.source===start.source&&x.slot===start.slot&&x.output===start.output&&x.channel===start.channel):-1
  const [key,pick]=useState(found<0?list.length?'0':'peak':String(found))
  const [source,insert]=useState(t.insert)
  const [output,port]=useState<ControllerOutput>('peak')
  const [expression,set]=useState(linked?.mapping??'Input')
  const [failed,fail]=useState('')
  const available=list[Number(key)]
  const fresh=key==='surface'||key==='formula'||key==='peak'||isPad(key)
  const choicesOfOutput=fresh?mixerOutputs({type:key}):[]
  const slot=Array.from({length:MAX_EFFECT_SLOTS},(_,i)=>i).find(i=>!p.inserts[source]?.effects[i])
  const from=available?{source:available.source,slot:available.slot,output:available.output,channel:available.channel}:
    fresh&&slot!==undefined?{source,slot,output:choicesOfOutput.includes(output)?output:choicesOfOutput[0]!}:undefined
  const mapping=expression.trim()
  const check=useMemo(()=>{
    try{
      const ops=compileFormula(mapping,true)
      const stack=new Float64Array(196)
      const path=Array.from({length:257},(_,i)=>(i?'L':'M')+i+' '+(94-92*evaluateFormula(ops,stack,i/256)).toFixed(2)).join(' ')
      return {path}
    }catch(e){return {error:e instanceof Error?e.message:'Invalid formula'}}
  },[mapping])
  const name=p.inserts[t.insert]?.name+' · '+(choices.find(r=>r.target===t.target)?.name??t.target)
  const dest=decodeTarget(t.target)
  const strike=dest?.kind==='channel'&&/^(?:perc|classic|acid|flex|ogun|gms|piano)\d+$/.test(dest.key)
  const error=check.error??(!from?'This track has no free effect slot.':!activeTarget(p,t)?'Choose a parameter.':
    !linked&&(p.controllers?.length??0)>=controllerLimit?'Use up to '+controllerLimit+' internal links.':failed)
  const trackOptions=p.inserts.map((v,i)=><option key={i} value={i}>{i?i+' · ':''}{v.name}</option>)
  return <Dialog title="Link to controller" close={close}>
    <form className="dw-ctrl-link" onSubmit={e=>{
      e.preventDefault()
      if(error||!from)return
      if(fresh&&p.inserts[from.source]!.effects[from.slot]){fail('Choose a free slot.');return}
      edit(d=>{
        if(fresh){
          const row=d.inserts[from.source]!.effects
          while(row.length<=from.slot)row.push(null)
          row[from.slot]={type:key,enabled:true,mix:1,amount:.5}
        }
        setController(d,t,{...from,mapping:mapping.toLowerCase()==='input'?undefined:mapping})
      })
      close()
      if(fresh)open(from.source,from.slot)
    }}>
      {request.target?<strong>{name}</strong>:<div className="dw-ctrl-row">
        <label>Target track<select aria-label="Target track" className="dw-field" value={t.insert} onChange={e=>choose({insert:+e.target.value,target:'volume'})}>{trackOptions}</select></label>
        <label>Parameter<select aria-label="Target parameter" className="dw-field" value={t.target} onChange={e=>choose({...t,target:e.target.value as Target['target']})}>
          {choices.map(v=><option value={v.target} key={v.target}>{v.name}</option>)}
        </select></label>
      </div>}
      <label>Internal controller<select className="dw-field" aria-label="Internal controller" value={key} onChange={e=>pick(e.target.value)}>
        {list.map((v,i)=><option key={i} value={i}>{v.label}</option>)}
        <option value="peak">Add Peak Controller…</option>
        <option value="formula">Add Formula Controller…</option>
        <option value="surface">Add Control Surface…</option>
        <option value="xyctrl">Add X-Y Controller…</option>
        <option value="xyzctrl">Add X-Y-Z Controller…</option>
      </select></label>
      {fresh&&<div className="dw-ctrl-row">
        <label>Source track<select aria-label="Source track" className="dw-field" value={source} onChange={e=>insert(+e.target.value)}>{trackOptions}</select></label>
        {choicesOfOutput.length>1&&<label>Output<select aria-label="Controller output" className="dw-field" value={from?.output} onChange={e=>port(e.target.value as ControllerOutput)}>
          {choicesOfOutput.map(v=><option key={v} value={v}>{isSurfaceKey(v)?surfaceLabel({},v):portNames[v]}</option>)}
        </select></label>}
      </div>}
      <div className="dw-ctrl-map">
        <div><label>Mapping formula<input aria-label="Mapping formula" className="dw-field" value={expression} maxLength={1024} spellCheck={false} onChange={e=>set(e.target.value)}/></label>
          <select className="dw-field" aria-label="Mapping preset" value={maps.find(v=>v[1]===mapping)?.[1]??''} onChange={e=>set(e.target.value)}>
            <option disabled value="">Custom</option>
            {maps.map(([n,s])=><option value={s} key={n}>{n}</option>)}
          </select>
        </div>
        <svg aria-label="Mapping graph" className="dw-ctrl-chart" viewBox="0 0 256 96" preserveAspectRatio="none">
          <path d="M0 94 L256 2" stroke="#62848d" strokeWidth="1" strokeDasharray="4 4"/>
          <path d={check.path} stroke="#bded90" strokeWidth="2" fill="none" vectorEffect="non-scaling-stroke"/>
        </svg>
      </div>
      {error?<small role="alert">{error}</small>:<>
        {strike&&<small>Settings that create a voice are sampled at note-on. Offline drum hits use the detector base and LFO.</small>}
        {from&&needsMemory(p,{...from,...t})&&<small>The signal returns to its source. Orion delays this link by one audio block.</small>}
        {p.automation.some(a=>matches(a,t))&&<small>The active link takes priority over automation. Unlink to hear the automation again.</small>}
        {p.links?.some(a=>matches(a,t))&&<small>This replaces the current MIDI controller link.</small>}
        {!request.target&&linked&&<small>Accept to replace the existing controller link.</small>}
      </>}
      <div className="dw-actions">
        {linked&&<button type="button" onClick={()=>{edit(d=>{setController(d,t)});close()}}>Unlink</button>}
        <button type="button" onClick={close}>Cancel</button>
        <button disabled={!!error}>Accept</button>
      </div>
    </form>
  </Dialog>
}
