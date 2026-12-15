import { useMemo, useState } from 'react'
import { Dialog } from './controls'
import { matches, targets, type Target } from './automation'
import { freeTrack } from './editorsPlacement'
import { stepsPerBeat, type AutomationPoint, type Project } from './model'
import { type Edit } from './project'
import { valueAt } from './curve'
import { tempoMap } from './tempo'
import { clipLfoOscillator } from './automationLfo'
import { exportAutomationPreset, prepareAutomationPreset, type AutomationPreset } from './formatsAutomationPreset'
import { writeExport } from './persistence'
import './automationPreset.css'

export type AutomationPresetRequest={
  data?:AutomationPreset
  target:Target
  location?:{step:number;track:number}
}
type Props={
  request:AutomationPresetRequest;project:Project;edit:Edit;close:()=>void
  range?:{start:number;end:number};focus:(target:Target)=>void
}
function preview(points:AutomationPoint[],lfo:import('./model').AutomationLfo|undefined,beat:number){
  const at=lfo?.enabled?clipLfoOscillator(lfo,beat).value:valueAt
  const last=points.at(-1)?.step??0
  return Array.from({length:421},(_,i)=>(i?'L':'M')+i+' '+(80-76*at(points,last*i/420)).toFixed(2)).join('')
}
const rounded=(n:number)=>Number(n.toFixed(3))

export function AutomationPresetDialog({request,project:p,range,edit,close,focus}:Props) {
  const {data,location}=request
  const [to,choose]=useState<Target>(request.target)
  const [selection,pick]=useState('')
  const [track,row]=useState(()=>(location?.track??freeTrack(p)??0)+1)
  const [fit,stretch]=useState(!!range&&!location)
  const [flip,invert]=useState(false)
  const [saving,save]=useState(false)
  const [failure,fail]=useState('')
  const insert=p.inserts[to.insert]?to.insert:0
  const options=useMemo(()=>targets(p,insert),[p,insert])
  const spec=options.find(s=>s.target===to.target)??options[0]!
  const target={insert,target:spec.target}
  const lane=p.automation.find(a=>matches(a,target))
  const clips=lane?.clips
  const clip=clips?.find(c=>c.id===selection)
  const shared=selection==='source'||!!lane&&!clips||!data&&!clip
  const adding=!shared&&!clip
  const beat=stepsPerBeat(p)
  const suggested=range?.start??0
  const start=fit&&range&&adding?range.start:location?.step??suggested
  const span=clip?.length??(adding&&range?range.end-range.start:undefined)
  let plan:ReturnType<typeof prepareAutomationPreset>|undefined
  let error=''
  if(data)try{
    plan=prepareAutomationPreset(p,data,target,shared?{kind:'source'}:clip?{kind:'clip',id:clip.id}:
      {kind:'new',track:track-1,step:start},fit?span:undefined,flip)
  }catch(e){error=e instanceof Error?e.message:'Cannot place this curve.'}
  const lfo=plan?plan.lfo:data?data.lfo:clip?.points?clip.lfo:lane?.lfo
  const points=plan?.points??(data?data.points:clip?.points??lane?.points??[])
  const length=plan?.length??(points.at(-1)?.step??0)*(data?beat:1)
  const clock=useMemo(()=>tempoMap(p),[p])
  const zero=plan?.start??clip?.start??0
  const seconds=clock.time(zero+length)-clock.time(zero)
  const label=p.inserts[insert]!.name+' · '+spec.name
  async function submit() {
    if(plan){
      edit(plan.apply)
      focus(target)
      close()
      return
    }
    if(data||saving||!points.length)return
    save(true)
    fail('')
    try{
      const raw=exportAutomationPreset(p,target,points,label,lfo)
      if(await writeExport(label,'fst',new Blob([Uint8Array.from(raw)])))close()
    }catch(e){fail(e instanceof Error?e.message:'Could not write this preset.')}
    finally{save(false)}
  }
  return <Dialog title={data?'Load automation clip':'Export automation clip · Beta'} close={close}>
    <div className="daw-curve-preset">
      <strong title={data?.name??label}>{data?.name??label}</strong>
      <svg viewBox="0 0 420 84" preserveAspectRatio="none" role="img" aria-label="Automation preview">
        <path d="M0 42H420 M105 0V84 M210 0V84 M315 0V84"/>
        <path className="envelope" d={preview(points,lfo,data&&!plan?1:beat)}/>
      </svg>
      <small>{points.length} points{lfo?.enabled?' + LFO':''} · {rounded(length/beat)} beats · {seconds.toFixed(2)} s at current tempo</small>
      {data&&<>
        <label>Insert<select aria-label="Insert" value={insert} onChange={e=>{
          choose({insert:+e.currentTarget.value,target:'volume'})
          pick('')
        }}>
          {p.inserts.map((s,i)=><option value={i} key={i}>{i?i+' · ':''}{s.name}</option>)}
        </select></label>
        <label>Parameter<select aria-label="Parameter" value={target.target} onChange={e=>{
          choose({insert,target:e.currentTarget.value as Target['target']})
          pick('')
        }}>{options.map(s=><option value={s.target} key={s.target}>{s.name}</option>)}</select></label>
      </>}
      {lane&&<label>{data?'Destination':'Source'}<select aria-label={data?'Destination':'Source'} value={shared?'source':clip?.id??''} disabled={saving} onChange={e=>pick(e.currentTarget.value)}>
        {data&&clips&&<option value="">New independent clip</option>}
        <option value="source">{clips?'Shared curve · '+clips.filter(c=>!c.points).length+' clips':'Entire continuous lane'}</option>
        {clips?.map((c,i)=><option key={c.id} value={c.id}>{i+1} · Track {c.track+1} at beat {rounded(1+c.start/beat)}{c.points?' · Unique':''}</option>)}
      </select></label>}
      {data&&<>
        {adding&&<label>Playlist track<span><input aria-label="Playlist track" type="number" min="1" max="500" value={track||''}
          onChange={e=>row(+e.currentTarget.value)}/> at beat {rounded(1+start/beat)}</span></label>}
        <div className="curve-options">
          <label><input type="checkbox" checked={flip} onChange={e=>invert(e.currentTarget.checked)}/> Invert</label>
          {span!==undefined&&<label><input type="checkbox" checked={fit} onChange={e=>stretch(e.currentTarget.checked)}/>
            {clip?'Fit to clip':'Fit to selection'}</label>}
        </div>
        <small>{clip?'Replaces only this clip’s curve, starting at its left edge. Its position and length stay fixed.':
          shared?clips?'Replaces the source for all shared clips. Unique clips keep their curves.':
            'Replaces every point on this continuous lane.':'Creates a Playlist clip. Existing curves stay in place.'}</small>
        {data.warnings.map(text=><small key={text}>{text}</small>)}
      </>}
      {!data&&<small>Saves the whole source curve. Presets omit the target, Playlist trims and placements.</small>}
      {(error||failure)&&<small role="alert">{error||failure}</small>}
      <div className="dw-actions"><button onClick={close}>Cancel</button>
        <button onClick={submit} disabled={!!error||!points.length||saving}>{data?adding?'Add clip':'Replace curve':'Export .fst…'}</button>
      </div>
    </div>
  </Dialog>
}
