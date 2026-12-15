import { useRef, useState } from 'react'
import { Download, FolderOpen } from 'lucide-react'
import { writeExport } from './persistence'
import { beatMarkers, captureGroove, decodeGroove, encodeGroove, grooveMarkers, pulseGroove, type Groove } from './waveGroove'
import type { Marker } from './waveWarp'

type Props={name:string;markers:Marker[];rate:number;beat:number;gap:number;division:number
  bars:number;setBars:(n:number)=>void;denominator:number;change:(m:Marker[],more?:boolean)=>void;fail:(message:string)=>void}
const examples:Record<string,[number,number,boolean?]>={
  'Swing 54%':[4,8],'Swing 58%':[4,16],'Swing 66%':[4,32],
  'Half-beat swing':[2,33],'Beat triplets':[3,0],
  'Shift offbeats':[2,0,true],'Shift subdivisions':[4,0,true],
}
const initial={strength:0,shift:0}
type Link={base:Marker[];result:Marker[];strength:number;shift:number}
export function GrooveControls({markers,name,rate,beat,bars,setBars,denominator,gap,division,change,fail}:Props) {
  const [loaded,store]=useState<{groove:Groove;name:string}>()
  const [preset,choose]=useState('Straight')
  const [saving,lock]=useState(false)
  const [link,set]=useState<Link>()
  const file=useRef<HTMLInputElement>(null)
  const dragging=useRef('')
  const current=link?.result===markers?link:undefined
  const base=current?.base??markers
  const {strength,shift}=current??initial
  function template(key:string) {
    if(key==='Loaded'&&loaded)return loaded.groove
    const [spacing,swing,tag]=examples[key]??[division,0]
    return pulseGroove(spacing,swing,tag,bars)
  }
  const selected=template(preset)
  function edit(amount:number,ms:number,groove=selected,more=false) {
    const result=grooveMarkers(base,bars*beat,groove,amount,Math.round(rate*ms/1000),gap)
    set({base,result,strength:amount,shift:ms})
    change(result,more)
  }
  function control(label:string,value:number,min:number,max:number,unit:string,mix:boolean) {
    const adjust=(next:number,more=false)=>mix?edit(next,shift,selected,more):edit(strength,next,selected,more)
    return <label>{label}<input type="range" aria-label={label} min={min} max={max} value={value}
      onBlur={()=>{dragging.current=''}}
      onPointerDown={()=>{dragging.current=''}} onPointerUp={()=>{dragging.current=''}}
      onDoubleClick={()=>adjust(0)} onChange={e=>{
        adjust(+e.target.value,dragging.current===label)
        if(e.target.matches(':active'))dragging.current=label
      }}/>
      <output>{value}{unit}</output>
    </label>
  }
  async function load(input:File) {
    try {
      if(input.size>1024*1024)throw Error('Choose a groove file smaller than 1 MiB.')
      const groove=decodeGroove(await input.text())
      store({groove,name:input.name.replace(/\.groovepat$/i,'')})
      choose('Loaded')
      if(markers.length>2)edit(100,0,groove)
    } catch(e){fail(e instanceof Error?e.message:String(e))}
  }
  async function save() {
    lock(true)
    try {
      const xml=encodeGroove(captureGroove(markers,bars*beat))
      await writeExport(name+' - groove','groovepat',new Blob([xml],{type:'application/xml'}))
    } catch(e){fail(e instanceof Error?e.message:String(e))}
    finally{lock(false)}
  }
  return <div className="dw-wav-tools dw-tune-groove">
    <b>Groove</b>
    <select aria-label="Groove template" value={preset} onChange={e=>{
      const key=e.target.value
      choose(key)
      if(markers.length>2)edit(100,0,template(key))
    }}>
      <option>Straight</option>
      {Object.keys(examples).map(text=><option key={text}>{text}</option>)}
      {loaded&&<option value="Loaded">{loaded.name} · {loaded.groove.bars} bars</option>}
    </select>
    <div className="dw-wav-block">
      <input hidden type="file" accept=".groovepat" ref={file} onChange={e=>{
        const input=e.target.files?.[0]
        if(input)void load(input)
        e.target.value=''
      }}/>
      <button title="Open NewTime groove pattern" onClick={()=>file.current?.click()}><FolderOpen size={13}/></button>
      <button title="Save warp markers as NewTime groove pattern" disabled={saving||markers.length<3} onClick={()=>void save()}><Download size={13}/></button>
    </div>
    <label>Bar<select aria-label="Beats per groove bar" value={bars} onChange={e=>{setBars(+e.target.value);set(undefined)}}>
      {Array.from({length:32},(_,i)=><option key={i} value={i+1}>{i+1}/{denominator}</option>)}
    </select></label>
    <button title="Add warp markers at the current grid spacing without changing timing" onClick={()=>{
      try {change(beatMarkers(markers,beat/division,gap))}
      catch(e){fail(e instanceof Error?e.message:String(e))}
    }}>Fill grid</button>
    {control('Groove amount',strength,0,100,'%',true)}
    {control('Shift',shift,-200,200,' ms',false)}
    <button title="Apply the full groove to compatible markers" disabled={markers.length<3} onClick={()=>edit(100,shift)}>Apply groove</button>
  </div>
}
