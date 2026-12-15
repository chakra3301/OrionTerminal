import { useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Dices, RotateCcw, Volume2 } from 'lucide-react'
import { chTarget, matches } from './automation'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { clamp, uid, type Automation, type Channel } from './model'
import { defaultOgun, ogunNames, ogunUnits, ogunPosition, type OgunPatch } from './ogun'
import { autoTone, autoTimbre } from './ogunAuto'
import { ogunCount, ogunRoot, ogunTime, ogunX, ogunSample } from './ogunSpectrum'
import { drag, Knob, Tool } from './controls'
import type { Edit } from './project'
import './ogun.css'

type Props={
  channel:Channel; controls:MixerControls; lanes:Automation[]; edit:Edit
  preview:(channel:Channel)=>void
}
const scenes=['Glass reed','Wire bell','Dust trail','Aluminium','Aurora']
const modes=['Off','LP 12','LP 24','LP 36','LP 48','HP 12','HP 24','Band','Notch','Peak']
const maps=['Forced','Impulse','Decay','Release']
const pages=['Timbre','Seeds','Unison','Filter','Volume']
const groups=[[3,4,5,6,7,8],[9,10,11,0],[12,13,14,15,16],[17,18,19],[0,1,2]]
const neutral=defaultOgun()
function preset(i:number) {
  const s=defaultOgun()
  if(!i)return s
  const tone=[
    [9,4,359,15,8200,6800,1,80],[13,95,34,730,6600,5400,3,84],
    [16,0,260,62,5900,7100,2,128],[10,120,0,265,9100,7600,5,22],
  ][i-1]!
  s.richness=tone[0]!
  const set=(k:number,n:number)=>s.values[k]=ogunPosition(k,n)
  for(const [index,k] of [3,4,5,6,7,12,14].entries())set(k,tone[index+1]!)
  if(i===1||i===4) {
    const h=1/ogunRoot(s.richness)
    const peaks=i===1?[0,1,4,11,23]:[0,1,2,3,4,5,7,11]
    const line=[0,0,0,0]
    for(const j of peaks) {
      const x=ogunX((j+1)*h,true),d=i===1?.001:.004
      line.push(x-d,0,0,0,x,1/(1+j*.14),0,0,x+d,0,0,0)
    }
    s.maps[1]=[...line,1,0,0,0]
    s.maps[2]=[0,.7,0,0,1,.18,0,0]
    s.maps[3]=[0,.5,0,0,1,.33,0,0]
    if(i===4)s.envelope={attack:.3,decay:.52,sustain:.75,release:1.8,level:.9}
  } else {
    s.maps[1]=[0,.1,0,0,.46,.14,0,0,.72,.83,0,0,1,.16,0,0]
    s.maps[2]=[0,.08,0,0,.6,.6,0,0,1,.3,0,0]
    s.maps[3]=[0,.24,0,0,1,.2,0,0]
    set(10,615);set(11,329)
  }
  return s
}

function display(i:number,v:number) {
  const n=ogunUnits(i,v)
  if(i===19)return modes[n]!
  if(i===17)return Math.round(20*1000**v)+' Hz'
  if(i===6||i===7)return +ogunTime(v).toFixed(3)+' s'
  if(i===1||i===2)return n+(i===1?' st':' ct')
  if(i===10||i===11)return n?String(n):'All'
  if(i===12)return String(n)
  return Math.round(i===8?200*v-100:100*v)+'%'
}

function Spectrum({patch,index,set}:{patch:OgunPatch;index:number;set:(m:number[],g?:string)=>void}) {
  const m=patch.maps[index]!
  const count=ogunCount(patch.richness)
  const end=ogunX(count,patch.log)
  const line=ogunSample(m,481,h=>(h-1)*end/480)
  const path=Array.from(line,(v,i)=>i+','+((1-v)*88+4).toFixed(2)).join(' ')
  const dots=[]
  if(m.length<=256)for(let j=0;j<m.length;j+=4)if(m[j]!<=end)
    dots.push(<circle key={j} cx={m[j]!*480/end} cy={(1-m[j+1]!)*88+4} r="3"/>)
  const draw=(event:PointerEvent<SVGSVGElement>)=>{
    if(event.button!==0&&event.button!==2)return
    const box=event.currentTarget.getBoundingClientRect()
    const position=(x:number)=>end*clamp((x-box.left)/box.width,0,1)
    const level=(y:number)=>clamp(1-((y-box.top)*96/box.height-4)/88,0,1)
    const x=position(event.clientX),y=level(event.clientY)
    let index=0,closest=0,dist=1
    for(let i=0;i<m.length;i+=4) {
      const delta=Math.abs(m[i]!-x)
      if(delta<dist){closest=i;dist=delta}
      if(m[i]!<x)index=i+4
    }
    const values=m.slice()
    if(event.button===2){
      if(dist<9*end/box.width&&closest>0&&closest<values.length-4){values.splice(closest,4);set(values)}
      return
    }
    const total=patch.maps.reduce((sum,m)=>sum+m.length/4,0)
    if(dist<7*end/box.width||total>=65536||m.length>=32768*4)index=closest
    else values.splice(index,0,x,y,0,0)
    const gesture=uid()
    const apply=(x:number,y:number)=>{
      const current=values.slice()
      if(index!==0&&index!==values.length-4)current[index]=clamp(x,values[index-4]!,values[index+4]!)
      current[index+1]=y
      set(current,gesture)
    }
    apply(x,y)
    drag(event,(_dx,_dy,e)=>apply(position(e.clientX),level(e.clientY)))
  }
  return <svg className="dw-og-map" aria-label={'Ogun '+maps[index]+' map'} viewBox="0 0 480 96" preserveAspectRatio="none"
    onContextMenu={e=>e.preventDefault()} onPointerDown={draw}>
    <polygon points={'0,96 '+path+' 480,96'}/>
    <polyline points={path}/>
    {dots}
  </svg>
}

export function OgunPanel({channel:c,controls,lanes,edit,preview}:Props) {
  const [page,show]=useState(0)
  const [map,select]=useState(1)
  const p=c.ogun??defaultOgun()
  const change=(fn:(p:OgunPatch)=>void,group?:string)=>edit(draft=>{
    const channel=draft.channels.find(other=>other.id===c.id)
    if(channel)fn(channel.ogun??=defaultOgun())
  },group)
  const assign=(ogun:OgunPatch)=>{
    change(p=>{delete p.envelope;delete p.auto;Object.assign(p,ogun)})
    preview({...c,ogun})
  }
  const auto=p.auto
  const jump=(seed:number)=>assign(autoTone(seed>>>0,auto?.magic??0))
  const enter=()=>{
    if(!auto)jump(0)
    else {
      const next={...autoTimbre(p)}
      delete next.auto
      assign(next)
    }
  }
  const dial=(i:number)=>{
    const t={insert:c.insert,target:chTarget(c.id,`ogun${i}`)}
    const step=1/(ogunUnits(i,1)-ogunUnits(i,0))
    const label=({6:'Decay',7:'Release',8:'Balance',17:'Cutoff',19:'Mode'} as Record<number,string>)[i]??ogunNames[i]!
    return <div key={i}>{mixerLevel(p.values[i]!,lanes.find(a=>matches(a,t)),controls,value=>
      <label>{label}
        <Knob title={'Ogun '+ogunNames[i]} size={27} value={value} reset={neutral.values[i]!} step={step}
          set={(n,g)=>controls.change(t,n,g)} display={x=>display(i,x)} menu={e=>controls.menu(e,t)}/>
        <output>{display(i,value)}</output>
      </label>)}</div>
  }
  return <div className="dw-og">
    <header>
      <b>{auto?'AUTOGUN':'OGUN'}</b>
      <select aria-label="Ogun tones" value="" onChange={e=>assign(preset(+e.target.value))}>
        <option value="" disabled>Orion tones</option>
        {scenes.map((scene,i)=><option key={scene} value={i}>{scene}</option>)}
      </select>
      <button className="dw-og-env" aria-pressed={!!auto} onClick={enter}
        title={auto?'Keep this tone in Ogun':'Browse Orion tones by seed'}>Auto</button>
      <Tool title={auto?'Random Orion tone':'Randomize Ogun seeds'} onClick={()=>auto?jump(Math.floor(Math.random()*0x100000000)):
        assign({...p,values:p.values.map((v,i)=>[10,11].includes(i)?ogunPosition(i,Math.floor(Math.random()*10000)):v)})}><Dices size={15}/></Tool>
      <Tool title="Preview Ogun" onClick={()=>preview(c)}><Volume2 size={15}/></Tool>
    </header>
    {auto&&<div className="dw-og-auto">
      <label>{auto.imported?'Imported tone':'Orion seed'}</label>
      <Tool title="Previous Orion tone" onClick={()=>jump(auto.seed-1)}><ChevronLeft size={14}/></Tool>
      <input key={auto.seed} aria-label="Orion tone number" type="text" inputMode="numeric" maxLength={10}
        defaultValue={auto.imported?'':auto.seed} placeholder="Saved map" title="Enter an Orion seed from 0 through 4294967295"
        onKeyDown={e=>{
          e.stopPropagation()
          if(e.key==='Enter')e.currentTarget.blur()
          if(e.key==='Escape'){e.currentTarget.value=auto.imported?'':String(auto.seed);e.currentTarget.blur()}
        }}
        onBlur={e=>{
          const value=e.currentTarget.value.trim()
          if(/^\d+$/.test(value)&&+value<=0xffffffff&&(auto.imported||+value!==auto.seed))jump(+value)
          else e.currentTarget.value=auto.imported?'':String(auto.seed)
        }}/>
      <Tool title="Next Orion tone" onClick={()=>jump(auto.seed+1)}><ChevronRight size={14}/></Tool>
      <label>Magic<Knob title="Orion Magic" size={22} value={auto.magic} reset={0} step={.01}
        set={(n,g)=>change(s=>{if(s.auto)s.auto.magic=n},g)}/></label>
    </div>}
    <div className="dw-og-tabs">
      {maps.map((name,i)=><button aria-pressed={map===i} key={name} onClick={()=>select(i)}>{name}</button>)}
      <Tool title="Reset selected harmonic map" onClick={()=>change(s=>s.maps[map]=neutral.maps[map]!.slice())}><RotateCcw size={12}/></Tool>
    </div>
    <div className="dw-og-plot" title="Drag to add or move a point. Right-click an interior point to remove it.">
      <Spectrum patch={p} index={map} set={(m,g)=>change(s=>s.maps[map]=m,g)}/>
    </div>
    <div className="dw-og-rich">
      <button title="Toggle frequency scale" onClick={()=>change(s=>s.log=!s.log)}>{p.log?'Log':'Linear'}</button>
      Rich
      <input type="range" aria-label="Ogun richness" min="6" max="16" value={p.richness}
        onChange={e=>{const n=+e.target.value;change(s=>s.richness=n,'og-rich-'+c.id)}}/>
      <output>{ogunCount(p.richness)} partials</output>
    </div>
    <div className="dw-og-tabs">
      {pages.map((name,i)=><button aria-pressed={page===i} key={name} onClick={()=>show(i)}>{name}</button>)}
    </div>
    <section>{groups[page]!.map(dial)}
      {page===4&&<button className="dw-og-env" aria-pressed={!!p.envelope} onClick={()=>change(s=>{
        if(s.envelope)delete s.envelope
        else s.envelope={attack:.005,decay:.5,sustain:.7,release:.4,level:1}
      })}>ADSR {p.envelope?'on':'off'}</button>}
    </section>
    {page===4&&p.envelope&&<section>
      {(['attack','decay','sustain','release','level'] as const).map((key,i)=>{
        const max=[8,12,1,8,1][i]!
        const time=max!==1
        const value=p.envelope![key]
        const show=(x:number)=>time?+(x*x*max).toFixed(3)+' s':Math.round(x*100)+'%'
        const v=time?Math.sqrt(value/max):value
        return <label key={key}>{key}<Knob title={'Ogun envelope '+key} size={24} value={v} step={.001}
          display={show} set={(x,g)=>change(s=>{if(s.envelope)s.envelope[key]=time?x*x*max:x},g)}/><output>{show(v)}</output></label>
      })}
    </section>}
  </div>
}
