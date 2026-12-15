import { clamp, type Project } from './model'
import { meterMap } from './editorsMeter'
import { snapGrid, type LocalSnap } from './editorsSnap'

export type StepOptions={timing:'piano'|'main'|'rack';gate:number;overdub:boolean}
export type PianoStep={pattern:string;channel:string;px:number;local:LocalSnap}
export type StepCell={start:number;end:number;back:number;gap:number;overdub:boolean}
export const stepDefaults:StepOptions={timing:'piano',gate:1,overdub:false}
const prefs='orion.daw.step.entry'
export function loadStepOptions():StepOptions{
  try{
    const data=JSON.parse(localStorage.getItem(prefs)??'null')
    if(data&&['piano','main','rack'].includes(data.timing)&&[.25,.5,.75,.9,1].includes(data.gate)&&typeof data.overdub==='boolean')
      return {timing:data.timing,gate:data.gate,overdub:data.overdub}
  }catch{/* defaults */}
  return stepDefaults
}
export function saveStepOptions(next:StepOptions){
  try{localStorage.setItem(prefs,JSON.stringify(next))}catch{/* session only */}
}

// Step entry respects an open Piano roll's local snap, including zoom-aware
// Line/Cell timing. Magnetic edges have no regular pulse and use Main.
export function stepCell(p:Pick<Project,'markers'|'signature'|'ppq'>,pattern:string,channel:string,position:number,
  main:number,options:StepOptions,focus?:PianoStep):StepCell{
  const roll=options.timing==='piano'&&focus?.pattern===pattern&&focus.channel===channel?focus:undefined
  const local=options.timing==='rack'?1:roll?.local??'Main'
  const base=meterMap(p,pattern)
  const snap=snapGrid(base,local==='Events'||local==='Markers'?'Main':local,main||1,roll?.px??1,true,[])
  const size=snap.step||1
  const quantize=(at:number)=>snap.map.quantize(at,size)
  const span=(at:number)=>options.timing==='rack'?1:snap.map.interval(at,size)
  const limit=1e6
  const start=clamp(quantize(position),0,limit-1/1024)
  const next=base.at(start)
  let end=start+span(start)
  if(next.next>end-1e-7||span(start)>next.bar){
    const change=base.sections(start,end)[0]!
    end=Math.min(end,change.end)
  }else end=next.next
  end=clamp(end,start+1/1024,limit)
  const prior=base.at(start-1e-6)
  const duration=span(Math.max(0,start-1e-6))
  const origin=duration>prior.bar?base.sections(Math.max(0,start-1e-6),start)[0]!.start:prior.start
  const back=clamp(origin+(Math.ceil((start-origin)/duration-1e-7)-1)*duration,0,start)
  return {start,end,back,gap:(1-options.gate)*(end-start),overdub:options.overdub}
}
