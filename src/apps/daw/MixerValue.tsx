import { useState } from 'react'
import { numericText, readTypedValue, type ValueScale } from './mixerValues'

export type TypedValue={title:string;value:number;scales:ValueScale[];save:(value:number)=>void}

export function MixerValue({value,scales,save,close}:TypedValue&{close:()=>void}){
  const [index,pick]=useState(0)
  const scale=scales[index]!
  const [text,type]=useState(numericText(scale.read(value)))
  // Opening an entry and changing units must not quantize the existing value.
  const [last,keep]=useState(value)
  const next=text===numericText(scale.read(last))?last:readTypedValue(scale,text)
  return <form onSubmit={e=>{e.preventDefault();if(next!==undefined){save(next);close()}}}>
    <div className="dw-row">
      <input className="dw-field" aria-label="Parameter value" autoFocus onFocus={e=>e.target.select()}
        value={text} maxLength={48} onChange={e=>type(e.target.value)} aria-invalid={next===undefined}/>
      <select className="dw-field" aria-label="Value units" value={index} onChange={e=>{
        const index=Number(e.target.value)
        const result=next??last
        keep(result)
        pick(index)
        type(numericText(scales[index]!.read(result)))
      }}>{scales.map((s,i)=><option key={i} value={i}>{s.name}</option>)}</select>
    </div>
    <div className="dw-row" style={{fontVariantNumeric:'tabular-nums',color:next===undefined?'#ffc4a3':'#b7c9d8'}}>
      {numericText(scale.lower)} to {numericText(scale.upper)}
      {next!==undefined&&<span style={{marginLeft:'auto'}}>{numericText(scales.at(-1)!.read(next))} normalized</span>}
    </div>
    <div className="dw-actions"><button type="button" onClick={close}>Cancel</button><button disabled={next===undefined}>Accept</button></div>
  </form>
}
