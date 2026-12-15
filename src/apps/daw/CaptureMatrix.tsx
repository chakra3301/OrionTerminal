import { Plus, X } from 'lucide-react'
import { maxPins, suggestedBuses, suggestedRoutes } from './captureRoutes'
import type { Project } from './model'
import type { CaptureRoute } from './takePlan'
import './captureMatrix.css'

type Props={project:Project;routes:CaptureRoute[];set:(rows:CaptureRoute[])=>void;available:number;native:boolean}
export function CaptureMatrix({project,routes,set,available,native}:Props){
  const buses=routes.map(r=>r.bus)
  const used=new Set(routes.flatMap(r=>r.channels===2?[r.first,r.first+1]:[r.first]))
  const freePin=Array.from({length:available},(_,i)=>i).find(i=>!used.has(i))
  const freeBus=suggestedBuses(project,buses).find(i=>!buses.includes(i))
  const total=routes.reduce((sum,r)=>sum+r.channels,0)
  function update(index:number,patch:Partial<CaptureRoute>){
    set(routes.map((r,i)=>i===index?{...r,...patch}:r))
  }
  const count=routes.length
  return <section className="dw-capture-matrix">
    <header><strong>Input routing</strong><span>{count} tracks · {total} ch</span></header>
    <div className="dw-capture-fill">
      <span>Assign</span>
      <button title="Assign consecutive mono inputs" disabled={available<count} onClick={()=>set(suggestedRoutes(project,buses,1,count))}>Mono</button>
      <button title="Assign consecutive stereo pairs" disabled={2*count>Math.min(maxPins,available)} onClick={()=>set(suggestedRoutes(project,buses,2,count))}>Stereo pairs</button>
    </div>
    <div className="dw-capture-map">
      {routes.map((r,i)=><div key={i}>
        <span style={{backgroundColor:project.inserts[r.bus]?.color}}>{i+1}</span>
        <select aria-label={'Physical input '+(i+1)} value={r.first+'-'+r.channels} onChange={e=>{
          const [n,width]=e.currentTarget.value.split('-')
          update(i,{first:Number(n),channels:width==='2'?2:1})
        }}>
          {r.first+r.channels>available&&<option disabled value={r.first+'-'+r.channels}>Unavailable</option>}
          <optgroup label="Mono">{Array.from({length:available},(_,i)=><option key={i} value={i+'-1'}>In {i+1}</option>)}</optgroup>
          <optgroup label="Stereo">{Array.from({length:Math.floor(available/2)},(_,i)=><option key={i} value={i*2+'-2'}>{i*2+1} + {i*2+2}</option>)}</optgroup>
        </select>
        <select aria-label={'Destination insert '+(i+1)} value={r.bus} onChange={e=>update(i,{bus:Number(e.target.value)})}>
          {project.inserts.map((b,j)=>j>0?<option key={j} value={j}>{j} · {b.name}</option>:null)}
        </select>
        <button aria-label={'Remove route '+(i+1)} disabled={count<=2} onClick={()=>set(routes.filter((_,n)=>n!==i))}><X size={13}/></button>
      </div>)}
    </div>
    <button disabled={total>=maxPins||freeBus===undefined||freePin===undefined}
      onClick={()=>set([...routes,{first:freePin!,channels:1,bus:freeBus!}])}><Plus size={12}/> Add input</button>
    <p>{native?'Select distinct inputs on one device.':'The browser must expose each selected channel separately. Some devices provide only mono or stereo.'}</p>
    <p>Dry takes are grouped on the Playlist. Each track plays through its insert. Monitoring and pitch correction are off.</p>
  </section>
}
