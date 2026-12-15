import { useMemo, useState, type PointerEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react'
import { drag, Knob, percent, Tool } from './controls'
import { fmCoefficients, type FmOperator } from './fm'
import { clonePartials, emptyPartials, operatorPartials, partialCycle, type FmPartials } from './fmPartials'
import { clamp, uid } from './model'

type Props={op:FmOperator;update:(fields:Partial<FmOperator>,group?:string)=>void;close:()=>void}
type Lane='levels'|'phases'
const pages=Array.from({length:8},(_,i)=>i)
const bands=Array.from({length:32},(_,i)=>i)
export function FmParts({op,update,close}:Props){
  const [page,to]=useState(0)
  const [i,highlight]=useState(0)
  const [mode,select]=useState<Lane>('levels')
  const partials=useMemo(()=>operatorPartials(op,fmCoefficients),[op])
  const paint=(p:FmPartials,group?:string,shape=op.shape)=>{
    const bank=clonePartials(p)!
    update({wave:'Draw',shape,points:partialCycle(bank,64,shape),partials:bank},group)
  }
  const first=32*page
  const choose=(v:number)=>{to(v);highlight(v*32+i%32)}
  const draw=(e:PointerEvent<SVGSVGElement>)=>{
    if(e.button!==0&&e.button!==2)return
    e.preventDefault()
    const rect=e.currentTarget.getBoundingClientRect(),group=uid(),clear=e.button===2
    const copy=clonePartials(partials)!,values=copy[mode]
    const index=(x:number)=>first+clamp(Math.floor((x-rect.left)*32/rect.width),0,31)
    let prev=index(e.clientX)
    const point=(x:number,y:number)=>{
      const k=index(x),v=clear?0:clamp((rect.bottom-y)/rect.height,0,1)
      const from=values[prev]!
      for(let j=Math.min(prev,k);j<=Math.max(prev,k);j++)
        values[j]=prev===k?v:from+(v-from)*(j-prev)/(k-prev)
      highlight(k);prev=k;paint(copy,group)
    }
    point(e.clientX,e.clientY)
    drag(e,(_,__,ev)=>point(ev.clientX,ev.clientY))
  }
  const apply=(kind:string)=>{
    if(!kind)return
    const p=emptyPartials()
    if(kind==='normal'){
      const peak=Math.max(...partials.levels)
      if(peak)paint({...partials,levels:partials.levels.map(x=>x/peak)})
      return
    }
    if(kind==='clear'){
      const copy=clonePartials(partials)!
      copy[mode].fill(0,first,first+32)
      paint(copy);return
    }
    for(let h=1;h<=256;h++)p.levels[h-1]=kind==='saw'?1/h:kind==='odd'?h%2/h:kind==='bell'?[1,.25,.5,.05,0,.3][h-1]??0:+(h===1)
    paint(p,undefined,0)
  }
  return <div className="dw-fm-parts">
    <div className="dw-fm-line">
      <Tool title="Edit harmonic magnitude" active={mode==='levels'} onClick={()=>select('levels')}>Level</Tool>
      <Tool title="Edit harmonic phase" active={mode==='phases'} onClick={()=>select('phases')}>Phase</Tool>
      <select value="" aria-label="Spectrum actions" onChange={e=>apply(e.target.value)}>
        <option value="" disabled>Tools</option>
        <option value="normal">Normalize</option><option value="clear">Clear page</option>
        <option value="odd">Odd harmonics</option><option value="saw">All harmonics</option><option value="bell">Bell</option>
      </select>
      <Tool title="Return to operator" onClick={close}><Check size={14}/></Tool>
    </div>
    <svg viewBox="0 0 320 100" role="img" aria-label="Paint 32 partials" preserveAspectRatio="none"
      onPointerDown={draw} onContextMenu={e=>e.preventDefault()} className={'graph '+mode}>
      {bands.map(j=>{
        const k=first+j,height=100*partials[mode][k]!
        return <g key={k}><rect x={j*10} y={0} height={100} width={10} opacity={i===k?.26:j%4===0?.07:.01}/>
          <rect x={j*10+1} y={100-height} width={8} height={height} opacity={mode==='phases'&&!partials.levels[k]?0.35:1}/>
        </g>
      })}
    </svg>
    <div className="dw-fm-line">
      <Tool title="Previous harmonics" disabled={!page} onClick={()=>choose(page-1)}><ChevronLeft size={12}/></Tool>
      <select value={page} aria-label="Harmonic range" onChange={e=>choose(+e.target.value)}>
        {pages.map(x=><option key={x} value={x}>{32*x+1} – {32*x+32}</option>)}
      </select>
      <Tool title="Next harmonics" disabled={page===7} onClick={()=>choose(page+1)}><ChevronRight size={12}/></Tool>
      <Knob title="Partial source shape" value={op.shape??0} max={512} step={1} size={20}
        display={v=>['Sine','Triangle','Saw','Square','Pulse'][v/128]??Math.round(v)+'/512'}
        set={(v,g)=>paint(partials,g,v)}/>
      <Tool title="Reset to fundamental" onClick={()=>apply('sine')}><RotateCcw size={12}/></Tool>
    </div>
    <div className="dw-fm-line">
      <b>H{i+1}</b>
      <input type="range" aria-label="Selected partial" step={.001} min={0} max={1} value={partials[mode][i]}
        onChange={e=>{
          const p=clonePartials(partials)!
          p[mode][i]=+e.target.value
          paint(p,'fm-harmonic-'+mode+i)
        }}/>
      <small>{mode==='levels'?percent(partials.levels[i]!):Math.round(partials.phases[i]!*360)+'°'}</small>
    </div>
  </div>
}
