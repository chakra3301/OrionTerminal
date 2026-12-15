import { AudioLines, ChevronRight } from 'lucide-react'
import { sidechainSources } from './audioRouting'
import type { Insert } from './model'
import type { UnitBus, UnitDetails } from './unit'
import type { NativeBus, NativeFxPatch, NativePatch } from './unitNative'

export type Routes={outputs:NativeBus[];output:number;aux:number;source:number}

const available=(bus:UnitBus|undefined)=>!!bus&&bus.channels>=0&&bus.channels<=2&&
  !/^unused$/i.test(bus.name.trim())

export function readRoutes(details:UnitDetails,patch?:NativePatch):Routes {
  const fx=patch as NativeFxPatch|undefined
  return {
    outputs:patch?.outputs?.filter(row=>available(details.outputs?.[row.bus]))??[],
    output:fx?.output&&available(details.outputs?.[fx.output])?fx.output:0,
    aux:fx?.sidechain?.bus&&available(details.inputs?.[fx.sidechain.bus])?fx.sidechain.bus:1,
    source:fx?.sidechain?.insert??0,
  }
}
export function assignReturn(rows:NativeBus[],bus:number,insert:number) {
  const next=rows.filter(d=>d.bus!==bus)
  if(insert>=0&&next.length<7)next.push({bus,insert})
  return next.sort((a,b)=>a.bus-b.bus)
}

type Props={
  details:UnitDetails; instrument:boolean; inserts:Insert[]; insert:number
  routes:Routes; set:(r:Routes)=>void
}
export function UnitRoutes({details,instrument,inserts,insert,routes,set}:Props) {
  const outs=details.outputs?.slice(0,32)??[]
  const ins=details.inputs?.slice(0,32)??[]
  const hasAux=!instrument&&ins.slice(1).some(available)
  const hasOutputs=outs.slice(1).some(available)
  if(!hasAux&&!hasOutputs&&!routes.source&&!routes.outputs.length)return null
  const {outputs,output,source,aux}=routes
  const label=(i:number)=>inserts[i]?i===0?'Master':i+' · '+inserts[i]!.name:'Missing track'
  const bus=(row:UnitBus,i:number)=>String(i+1).padStart(2,'0')+' · '+(row.name||(!i?'Main':row.channels===1?'Mono':'Stereo'))
  const summary=instrument?outputs.length+' / '+Math.min(7,outs.slice(1).filter(available).length)+' returns':[
    hasAux?(source?'From '+label(source):'Sidechain off'):'',
    hasOutputs?'Out '+(output+1)+(outputs.length?' + '+outputs.length:''):'',
  ].filter(Boolean).join('   ·   ')
  const feeders=hasAux?sidechainSources(inserts)[insert]??[]:[]
  const destinations=instrument?inserts.map((_,i)=>i):
    inserts[insert]?.sends?.filter(s=>s.amount===0).map(s=>s.insert)??[]
  const fill=()=>{
    const outputs:NativeBus[]=[]
    let next=instrument?insert+1:0
    for(let i=1;i<outs.length&&outputs.length<7&&next<destinations.length;i++)
      if(available(outs[i]))outputs.push({bus:i,insert:destinations[next++]!})
    set({...routes,outputs})
  }
  return <details className="dw-unit-buses">
    <summary><ChevronRight size={12}/><AudioLines size={14}/>Mixer routing<span>{summary}</span></summary>
    <div>
      {hasOutputs&&(!output&&(instrument||!!destinations.length)||!!outputs.length)&&<><div className="dw-unit-bus-row">
        <b>{instrument?'Main follows channel':'Returns before fader'}</b>
        <button disabled={instrument?insert+1>=inserts.length:!destinations.length} title="Route outputs to consecutive tracks" onClick={fill}>Auto assign</button>
        <button disabled={!outputs.length} onClick={()=>set({...routes,outputs:[]})}>Clear</button>
      </div>
      <div className="dw-unit-outputs">
        {outs.map((port,i)=>{
          if(!i||!available(port))return null
          const track=outputs.find(d=>d.bus===i)?.insert
          return <label key={i}><span title={port.name}>{bus(port,i)}</span>
            <select aria-label={'Output '+(i+1)+' track'} value={track??-1} disabled={track===undefined&&outputs.length>=7}
              onChange={e=>set({...routes,outputs:assignReturn(outputs,i,+e.target.value)})}>
              <option value={-1}>Off</option>
              {track!==undefined&&!destinations.includes(track)&&<option value={track}>Disconnected</option>}
              {destinations.map(j=><option key={j} value={j}>{label(j)}</option>)}
            </select>
          </label>
        })}
      </div></>}
      {!instrument&&<>
      {hasOutputs&&<label>Wet output
        <select aria-label="Wet output" value={output} disabled={!!outputs.length} onChange={e=>set({...routes,output:+e.target.value})}>
          {outs.map((port,i)=>available(port)&&<option key={i} value={i}>{bus(port,i)}</option>)}
        </select></label>}
      {hasOutputs&&<small>{outputs.length?'Returns follow slot mix and trim. Clear them to change the main wet output.':
        output?'Select the main wet output for simultaneous returns.':
        'Add zero-level sends from this track to route additional wet outputs.'}</small>}
      {hasAux&&<>
        <label>Sidechain
          <select aria-label="Sidechain source" value={source} onChange={e=>set({...routes,source:+e.target.value})}>
            <option value={0}>Off</option>
            {!!source&&!feeders.includes(source)&&<option value={source}>Disconnected · {label(source)}</option>}
            {feeders.map(i=><option key={i} value={i}>{label(i)}</option>)}
          </select></label>
        <label>Aux input
          <select aria-label="Auxiliary input" value={aux} onChange={e=>set({...routes,aux:+e.target.value})}>
            {ins.map((port,i)=>i>0&&available(port)&&<option key={i} value={i}>{bus(port,i)}</option>)}
          </select></label>
        {!feeders.length&&<small>In Mixer, add a send to this track. Set it to zero for a sidechain only.</small>}
      </>}
      </>}
      <small>Applies to mixer playback and export. Plugin previews use the main pair.</small>
    </div>
  </details>
}
