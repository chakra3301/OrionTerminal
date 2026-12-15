import { useState, type PointerEvent } from 'react'
import { Check, Minus, Plus } from 'lucide-react'
import { drag, Tool } from './controls'
import { cloneEnvelope, fmArtLevel, type FmEnvelope } from './fmArt'
import { clamp, uid } from './model'

type Slot={name:string;value?:FmEnvelope;initial:FmEnvelope}
type Props={slots:Slot[];set:(index:number,env?:FmEnvelope,group?:string)=>void;close:()=>void}

export function fmInitial(levels:number[],times=[0,.05,.3,.45]):FmEnvelope {
  return {hold:levels.length-2,loop:-1,
    points:levels.map((level,i)=>({level,time:times[i]!,tension:0,shape:0}))}
}

export function FmEnvelopePlot({env}:{env:FmEnvelope}){
  const full={...env,hold:-1,loop:-1}
  const length=Math.max(.001,env.points.at(-1)!.time)
  const x=(i:number)=>100*env.points[i]!.time/length
  const points=Array.from({length:161},(_,i)=>i/1.6+','+(96-92*fmArtLevel(full,i*length/160)))
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Multipoint envelope">
    {[env.loop,env.hold].map((index,i)=>index<0?null:
      <path key={i} d={'M'+x(index)+' 0V100'} stroke="currentColor" opacity=".5"/>)}
    <polygon points={'0,96 '+points.join(' ')+' 100,96'}
      stroke="currentColor" fill="currentColor" fillOpacity=".15" strokeWidth="1.2" vectorEffect="non-scaling-stroke"/>
  </svg>
}

export function FmArtEditor({slots,set,close}:Props){
  const [target,select]=useState(0)
  const [selected,choose]=useState(1)
  const slot=slots[target]!,env=slot.value??slot.initial
  const points=env.points,n=points.length,index=Math.min(selected,n-1),point=points[index]!
  const total=Math.max(.05,points.at(-1)!.time)
  const mutate=(fn:(env:FmEnvelope)=>void,group?:string)=>{
    const next=cloneEnvelope(env)!
    fn(next)
    set(target,next,group)
  }
  const move=(e:PointerEvent<HTMLButtonElement>,i:number)=>{
    if(e.button!==0)return
    e.preventDefault()
    choose(i)
    const bounds=e.currentTarget.parentElement!.getBoundingClientRect()
    const prev=points[i-1]?.time??0,next=points[i+1]?.time??240,p=points[i]!,group=uid()
    drag(e,(dx,dy)=>{
      mutate(copy=>{
        copy.points[i]!.time=clamp(p.time+dx*total/bounds.width,prev,next)
        copy.points[i]!.level=clamp(p.level-dy/(bounds.height*.92),0,1)
      },group)
    })
  }
  const add=()=>{
    if(n>=128)return
    const time=(point.time+(points[index+1]?.time??Math.min(240,total+.15)))/2
    const level=fmArtLevel({...env,hold:-1,loop:-1},time)
    mutate(e=>{
      e.points.splice(index+1,0,{time,level,tension:0,shape:0})
      if(e.attack!==undefined&&e.attack>index)e.attack++
      if(e.hold>index)e.hold++
      if(e.loop>index)e.loop++
    })
    choose(index+1)
  }
  const remove=()=>{
    if(n<=1)return
    mutate(e=>{
      e.points.splice(index,1)
      if(e.attack!==undefined&&e.attack>=index)e.attack--
      if(e.hold>=index)e.hold--
      if(e.loop>=index)e.loop--
      if(e.loop>=e.hold)e.loop=-1
    })
    choose(Math.max(0,index-1))
  }
  return <div className="dw-fm-art">
    <div className="dw-fm-line">
      <select aria-label="Envelope destination" value={target} onChange={e=>{select(+e.target.value);choose(1)}}>
        {slots.map(({name,value},i)=><option value={i} key={i}>{name}{value?' •':''}</option>)}
      </select>
      <Tool title="Toggle multipoint envelope" active={!!slot.value}
        onClick={()=>set(target,slot.value?undefined:cloneEnvelope(slot.initial))}>{slot.value?'On':'Off'}</Tool>
      <Tool title="Return to controls" onClick={close}><Check size={13}/></Tool>
    </div>
    <div className="dw-fm-art-grid">
      <FmEnvelopePlot env={env}/>
      {points.map((p,i)=><button type="button" aria-label={'Envelope point '+(i+1)} aria-pressed={i===index}
        key={i} style={{left:100*p.time/total+'%',top:96-92*p.level+'%'}}
        onClick={()=>choose(i)} onPointerDown={e=>move(e,i)}/>)}
    </div>
    <div className="dw-fm-line">
      <Tool title="Add point after selection" disabled={n>=128} onClick={add}><Plus size={12}/></Tool>
      <Tool title="Remove point" disabled={n<=1} onClick={remove}><Minus size={12}/></Tool>
      <Tool title="Loop from selection to hold point" active={env.loop===index} disabled={index>=env.hold}
        onClick={()=>mutate(e=>{e.loop=e.loop===index?-1:index})}>Loop</Tool>
      <Tool title="Hold at selected point until key release" active={env.hold===index}
        onClick={()=>mutate(e=>{e.hold=e.hold===index?-1:index;if(e.loop>=e.hold)e.loop=-1})}>Hold</Tool>
    </div>
    <div className="dw-fm-line">
      <select aria-label="Incoming segment" value={point.shape}
        onChange={e=>mutate(copy=>{copy.points[index]!.shape=+e.target.value})}>
        {['Curve','Double','Hold','','','','','Power','Double power','Arc','Smooth','Bend',''].map(
          (value,i)=>value?<option key={i} value={i}>{value}</option>:point.shape===i?<option disabled key={i} value={i}>Shape {i}</option>:null)}
      </select>
      <input aria-label="Segment tension" type="range" value={point.tension} min={-1} max={1} step={.01}
        onChange={e=>mutate(copy=>{copy.points[index]!.tension=+e.target.value},'fm-shape')}/>
    </div>
    <small>Point {index+1}/{n} · {+point.time.toFixed(3)} s · {Math.round(point.level*100)}%</small>
  </div>
}
