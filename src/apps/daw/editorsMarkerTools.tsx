import { useLayoutEffect, useRef, useState } from 'react'
import { Flag, X } from 'lucide-react'
import { uid, type Project } from './model'
import { meterMap, type KeySignature, type ScoreMarker, type Signature } from './editorsMeter'

export const keyLabels=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']
const meterText=(s:Signature)=>s.numerator+'/'+s.denominator
const keyText=(key:KeySignature)=>keyLabels[key.root]+(key.minor?' minor':' major')
export function markerText(m:ScoreMarker) {
  const tags:string[]=[]
  if(m.signature)tags.push(meterText(m.signature))
  if(m.key)tags.push(keyText(m.key))
  const name=tags.join(' · ')
  return !name?m.name:!m.name||tags.includes(m.name)||name===m.name?name:name+' · '+m.name
}
export function clearChange(m:ScoreMarker,field:'key'|'signature') {
  const automatic=m.key&&m.name===keyText(m.key)||m.signature&&m.name===meterText(m.signature)
  delete m[field]
  if(automatic)m.name=m.key?keyText(m.key):m.signature?meterText(m.signature):m.songLoop?'Loop':'Marker'
}
type Change={step:number;pattern?:string;id?:string;end?:number;kind:'signature'|'key'}
type Fields={signature?:Signature;key?:KeySignature}
export const markerCapacity=(p:Project,pattern?:string)=>{
  const active=1024-(p.markers?.length??0)
  if(!pattern)return active
  const shared=p.markers?.filter(m=>m.pattern).length??0
  return (p.alternates??[]).reduce((v,a)=>Math.min(v,1024-shared-(a.markers?.length??0)),active)
}
export function addFlags(p:Project,pattern:string|undefined,steps:number[],name='Auto') {
  const occupied=new Set(p.markers?.filter(m=>m.pattern===pattern).map(m=>m.step))
  const fresh=[...new Set(steps)].filter(n=>!occupied.has(n)&&n>=0&&n<=1e6)
  if(fresh.length>markerCapacity(p,pattern))return
  return fresh.map(step=>({id:uid(),name,color:'#edb374',step,pattern}))
}

export function markChange(p:Project,change:Change,fields:Fields) {
  const {pattern,step,end,kind,id}=change
  const markers:ScoreMarker[]=p.markers?.slice()??[]
  const current=meterMap(p,pattern)
  function place(at:number,patch:Fields,markerId?:string) {
    const label=patch.key?keyText(patch.key):meterText(patch.signature!)
    let i=markers.findIndex(m=>markerId?m.id===markerId:
      m.pattern===pattern&&Math.abs(m.step-at)<1e-8&&m[kind]!==undefined)
    if(i<0&&!markerId)i=markers.findIndex(m=>m.pattern===pattern&&Math.abs(m.step-at)<1e-8)
    const old=markers[i]
    if(!old)markers.push({id:uid(),name:label,color:patch.key?'#9bd5b7':'#82c8e9',step:at,pattern,...patch})
    else {
      const auto=old.key&&old.name===keyText(old.key)||old.signature&&old.name===meterText(old.signature)
      markers[i]={...old,name:auto?label:old.name,...patch}
    }
  }
  place(step,fields,id)
  if(fields.signature&&end!==undefined&&end>step&&!markers.some(m=>m.pattern===pattern&&m.step===end&&m.signature)) {
    place(end,{signature:{...current.at(end).signature}})
  }
  if(markers.length-(p.markers?.length??0)>markerCapacity(p,pattern))return
  return markers
}

type Props={project:Project;change:Change;close:()=>void;save:(markers:ScoreMarker[])=>void}
export function MarkerDialog({project,change,close,save}:Props) {
  const meter=meterMap(project,change.pattern)
  const original=meter.at(change.step).signature
  const key=meter.keyAt(change.step)
  const [numerator,count]=useState(original.numerator)
  const [denominator,unit]=useState(original.denominator)
  const [root,pitch]=useState(key?.root??0)
  const [minor,mode]=useState(key?.minor??false)
  const [span,restore]=useState(change.end!==undefined)
  const [error,report]=useState(false)
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const node=ref.current!
    node.showModal()
    return ()=>node.close()
  },[])
  const time=change.kind==='signature'
  return <dialog className="daw-note-props daw-auto-dialog daw-marker-dialog" aria-label={time?'Time signature':'Key signature'}
    ref={ref} onCancel={close} onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <form onSubmit={e=>{
      e.preventDefault()
      const markers=markChange(project,{...change,end:span?change.end:undefined},
        time?{signature:{numerator,denominator}}:{key:{root,minor}})
      if(!markers)return report(true)
      save(markers)
      close()
    }}>
      <header><Flag size={14}/><b>{time?'Time signature':'Key signature'}</b><span/>
        <button type="button" title="Close" onClick={close}><X size={14}/></button>
      </header>
      <section>
        <p>{change.pattern?'Pattern':'Playlist'} · {meter.label(change.step)}</p>
        {time?<>
          <label>Beats per bar<select aria-label="Beats per bar" value={numerator} onChange={e=>count(+e.target.value)}>
            {Array.from({length:32},(_,i)=><option value={i+1} key={i}>{i+1}</option>)}
          </select></label>
          <label>Beat unit<select aria-label="Beat unit" value={denominator} onChange={e=>unit(+e.target.value as Signature['denominator'])}>
            {[1,2,4,8,16,32].map(n=><option value={n} key={n}>1/{n}</option>)}
          </select></label>
          {change.end!==undefined&&<label className="marker-restore"><input type="checkbox" checked={span} onChange={e=>restore(e.target.checked)}/>
            Restore meter at {meter.label(change.end)}</label>}
        </>:<>
          <label>Root note<select aria-label="Key root" value={root} onChange={e=>pitch(+e.target.value)}>
            {keyLabels.map((name,i)=><option value={i} key={i}>{name}</option>)}
          </select></label>
          <label>Scale<select aria-label="Key scale" value={minor?'minor':'major'} onChange={e=>mode(e.target.value==='minor')}>
            <option value="major">Major</option><option value="minor">Natural minor</option>
          </select></label>
        </>}
        {error&&<p role="alert">Free a time marker before adding this change.</p>}
      </section>
      <footer><button type="button" onClick={close}>Cancel</button><button type="submit">Accept</button></footer>
    </form>
  </dialog>
}
export type MarkerEdit=Change
