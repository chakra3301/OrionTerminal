import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { Tool } from './controls'
import { clamp } from './model'
import { surfaceLabels, surfacePalette, type Widget } from './surface'

type Props={w:Widget;change:(v:Widget)=>void;close:()=>void}
export function SurfaceProperties({w:original,change,close}:Props){
  const [w,set]=useState(original)
  const dial=w.kind==='knob'||w.kind==='number'||w.kind==='slider'
  const text=w.kind==='check'||w.kind==='button'||w.kind==='label'
  const patch=(values:Partial<Widget>)=>set(v=>({...v,...values}))
  const num=(key:'min'|'max'|'w'|'h'|'font'|'speed',label:string,low=-2147483648,high=2147483647)=>
    <label>{label}<input type="number" min={low} max={high} step={1} defaultValue={Math.round(w[key])}
      onChange={e=>patch({[key]:clamp(Math.round(+e.target.value),low,high)})}/></label>
  const color=(key:'text'|'color'|'rail',name:string)=>
    <label>{name}<input type="color" value={w[key]} onChange={e=>patch({[key]:e.target.value})}/></label>
  return <div className="dw-sf-dialog" onKeyDown={e=>{
    if(e.key==='Escape')close()
    e.stopPropagation()
  }} onPointerDown={e=>{if(e.target===e.currentTarget)close()}}>
    <form onSubmit={e=>{e.preventDefault();change(w);close()}}>
      <header>{surfaceLabels[w.kind]} properties
        <Tool title="Discard changes" onClick={close}><X size={13}/></Tool>
      </header>
      <label>Name<input autoFocus type="text" maxLength={128} value={w.name} onChange={e=>patch({name:e.target.value})}/></label>
      {text&&<label>Caption<input type="text" maxLength={256} value={w.caption} onChange={e=>patch({caption:e.target.value})}/></label>}
      {!!w.ports.length&&<label>Hint<input type="text" value={w.hint} maxLength={256} onChange={e=>patch({hint:e.target.value})}/></label>}
      <div className="dw-sf-props">{num('w','Width',12,8192)}{num('h','Height',12,8192)}</div>
      {dial&&<>
        <div className="dw-sf-props">{num('min','Minimum')}{num('max','Maximum')}</div>
        <div className="dw-sf-props">
          <label>Default<input type="number" step="any" min={Math.min(w.min,w.max)} max={Math.max(w.min,w.max)}
            value={Math.round(w.min+(w.max-w.min)*w.initial)} onChange={e=>patch({initial:w.min===w.max?0:clamp((Number(e.target.value)-w.min)/(w.max-w.min),0,1)})}/></label>
          {num('speed','Move speed',0)}
        </div>
      </>}
      {(text||w.kind==='number')&&num('font','Text size',1,256)}
      {w.kind==='button'&&<label><input type="checkbox" checked={w.latch} onChange={e=>patch({latch:e.target.checked})}/>Stay down</label>}
      {w.kind==='slider'&&<label><input type="checkbox" checked={w.vertical} onChange={e=>patch({vertical:e.target.checked})}/>Vertical</label>}
      {w.kind!=='label'&&w.kind!=='panel'&&<label><input type="checkbox" checked={!!w.showName} onChange={e=>patch({showName:e.target.checked})}/>Show name</label>}
      <div className="dw-sf-colors">
        {color('color','Color')}{color('text','Text')}{color('rail','Rail')}
      </div>
      <div className="dw-sf-palette">{surfacePalette.map((color,i)=><button type="button" key={color}
        aria-label={'Palette color '+(i+1)} style={{backgroundColor:color}} onClick={()=>patch({color})}/>)}</div>
      <footer><button type="button" onClick={close}>Cancel</button>
        <button type="submit"><Check size={12}/>Apply</button></footer>
    </form>
  </div>
}
