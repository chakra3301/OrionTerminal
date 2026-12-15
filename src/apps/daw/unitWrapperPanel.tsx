import { ChevronRight, Search, X } from 'lucide-react'
import { Tool } from './controls'
import type { Unit, UnitDetails } from './unit'
import { wrapperMatches,type WrapperRow } from './unitWrapperFile'

export type WrapperFile={name:string;rows:WrapperRow[];index:number;hint?:string}
type Props={
  file:WrapperFile
  unit?:Unit
  details?:UnitDetails
  effect:boolean
  select:(index:number)=>void
  find:(row:WrapperRow)=>void
  review:(row:WrapperRow)=>void
  close:()=>void
}

export function WrapperPanel({file,unit,details,effect,select,find,review,close}:Props){
  const row=file.rows[file.index]!
  const matched=wrapperMatches(row,unit,details)
  const mismatch=effect&&row.instrument
  const note=row.reason||(mismatch?'Open Native plugins from the Channel Rack to use this instrument.':
    matched?'Class verified · '+(row.state?.kind==='Component'?'experimental component import':row.state?.kind):
    details?'Different plugin class. Select the matching plugin or change its class.':
    'Open the matching installed plugin to check its class.')
  return <section className="dw-unit-options dw-unit-wrapped" aria-label="FL Studio plugin states">
    <div>
      <b title={file.name}>{file.name}</b>
      <span>{file.index+1} / {file.rows.length}</span>
      <Tool title="Forget FLP or FST states" onClick={close}><X size={12}/></Tool>
    </div>
    {file.hint&&<small>{file.hint}</small>}
    <div>
      <select aria-label="Saved plugin state" value={file.index} onChange={e=>select(Number(e.target.value))}>
        {file.rows.map((item,i)=><option key={i} value={i}>
          {item.position} · {item.name} · {item.family}{item.reason?' (unavailable)':''}
        </option>)}
      </select>
      {!row.reason&&!mismatch&&(matched?
        <button className="dw-unit-open" onClick={()=>review(row)}>Review <ChevronRight size={12}/></button>:
        <Tool title="Find by plugin name" onClick={()=>find(row)}><Search size={12}/> Find</Tool>)}
    </div>
    <small className={matched&&!mismatch?'matched':row.reason||mismatch?'dw-unit-warning':''}>
      {row.vendor&&<strong>{row.vendor} · </strong>}{note}
    </small>
  </section>
}
