import { useMemo, useState, type PointerEvent, type CSSProperties } from 'react'
import { ChevronDown, Pencil, Plus, Trash2, X } from 'lucide-react'
import { drag, Knob, percent, Tool, usePopup } from './controls'
import { noteName } from './editorsTimeline'
import { effects } from './effectNames'
import { clamp, uid, type Channel, type Project } from './model'
import type { Edit } from './project'
import { linkLimit, macroLimit, setLayerMacro, type LayerField, type LayerRack } from './routingLayers'

export function Zone({label,a,b,keys=false,set}:{label:string;a:number;b:number;keys?:boolean;set:(a:number,b:number,id?:string)=>void}) {
  const min=keys?0:1,count=128-min
  const name=(n:number)=>keys?noteName(n):String(n)
  const left=(a-min)*100/count,width=(b-a+1)*100/count
  const [point,choose]=useState<'low'|'high'>('low')
  const value=point==='low'?a:b
  const title=label+' · '+name(a)+' – '+name(b)+' · Drag edges to resize, middle to move · Double-click to reset'
  function down(e:PointerEvent<HTMLDivElement>) {
    if(e.button!==0)return
    e.preventDefault()
    e.currentTarget.focus({preventScroll:true})
    const r=e.currentTarget.getBoundingClientRect()
    const x=e.clientX-r.left
    const l=left*r.width/100,h=(left+width)*r.width/100
    const whole=h-l>15&&x>l+7&&x<h-7
    const low=x<=(l+h)/2
    choose(low?'low':'high')
    const group=uid()
    function move(dx:number) {
      const delta=Math.round(dx*count/r.width)
      const n=min+Math.floor((x+dx)*count/r.width)
      if(whole) {
        const d=clamp(delta,min-a,127-b)
        set(a+d,b+d,group)
      } else if(low)set(clamp(n,min,b),b,group)
      else set(a,clamp(n,a,127),group)
    }
    if(!whole)move(0)
    drag(e,move)
  }
  return <div className="rl-zone" role="slider" aria-label={label} title={title}
    aria-valuetext={name(a)+' – '+name(b)} aria-valuenow={value} aria-valuemin={min} aria-valuemax={127}
    tabIndex={0} onPointerDown={down} onDoubleClick={()=>set(min,127)} onKeyDown={e=>{
      if(e.key==='ArrowUp')choose('high')
      else if(e.key==='ArrowDown')choose('low')
      else if(e.key==='ArrowLeft'||e.key==='ArrowRight') {
        const inc=(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?12:1)
        if(point==='low')set(clamp(a+inc,min,b),b)
        else set(a,clamp(b+inc,a,127))
      } else return
      e.preventDefault()
      e.stopPropagation()
    }}>
    <i style={{left:left+'%',width:width+'%'}}/><span>{name(a)} – {name(b)}</span>
  </div>
}

const naturals=Array.from({length:128},(_,i)=>i).filter(i=>![1,3,6,8,10].includes(i%12))
const keys=Array.from({length:128},(_,i)=>{
  const black=!naturals.includes(i)
  const index=naturals.findIndex(p=>p===i+Number(black))
  return {i,black,style:{left:100*(index-(black?.33:0))/naturals.length+'%',width:100*(black?.66:1)/naturals.length+'%'}}
})
export function LayerKeys({play,active,held,zone,triggers,latched}:{triggers?:Set<number>;latched?:number;play:(pitch:number)=>void;active:number;held:boolean;zone?:[number,number]}) {
  function down(e:PointerEvent<HTMLDivElement>) {
    if(e.button!==0)return
    const root=e.currentTarget
    let previous=-1
    function hit(x:number,y:number) {
      const point=document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-layer-pitch]')
      if(!point||!root.contains(point))return
      const n=Number(point.dataset.layerPitch)
      if(previous!==n){previous=n;play(n)}
    }
    hit(e.clientX,e.clientY)
    drag(e,(_x,_y,ev)=>hit(ev.clientX,ev.clientY))
  }
  return <div className="rl-keyboard" aria-label="Audition layer keys" onPointerDown={down}>
    {keys.map(({i,black,style})=><button key={i} data-layer-pitch={i} aria-label={'Preview '+noteName(i)}
      title={noteName(i)+(triggers?.has(i)?' · Activate articulation':'')} tabIndex={i===active?0:-1} style={style} className={(black?'black':'')+
        (triggers?.has(i)?' switch':'')+(latched===i?' latched':'')+(held&&i===active?' played':'')+(zone&&i>=zone[0]&&i<=zone[1]?' zone':'')}
      onClick={e=>{if(!e.detail)play(i)}} onKeyDown={e=>{
        if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
        e.preventDefault()
        e.stopPropagation()
        const pitch=clamp(i+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?12:1),0,127)
        play(pitch)
        e.currentTarget.parentElement?.querySelector<HTMLButtonElement>('[data-layer-pitch="'+pitch+'"]')?.focus()
      }}>{i%12===0&&noteName(i)}</button>)}
  </div>
}

const fields:[LayerField,string][]=[
  ['gain','MIDI gain'],['transpose','Transpose'],['volume','Channel volume'],['pan','Pan'],
  ['cutoff','Filter cutoff'],['attack','Attack'],['release','Release'],
]
function destinations(p:Project,c:Channel):[LayerField,string][] {
  const list=fields.slice()
  p.inserts[c.insert]!.effects.forEach((fx,i)=>{if(fx)list.push(['mix:'+i as LayerField,(i+1)+' · '+effects[fx.type]+' mix'])})
  return list
}
export const tint=(c:Channel)=>({'--layer-color':c.color} as CSSProperties)
type MacrosProps={rack:LayerRack;p:Project;edit:Edit}
export function Macros({rack,p,edit}:MacrosProps) {
  const {menu,rename}=usePopup()
  const [index,choose]=useState(-1)
  const current=rack.macros[index]
  const channels=useMemo(()=>new Map(p.channels.map(c=>[c.id,c])),[p.channels])
  const choices=rack.branches.map(b=>channels.get(b.target)!)
  function change(fn:(r:LayerRack,d:Project)=>void,group?:string) {
    edit(d=>{
      const r=d.layers?.find(r=>r.source===rack.source)
      if(r)fn(r,d)
    },group)
  }
  function link(target:string,field:LayerField,i:number) {
    change((r,d)=>{
      const m=r.macros[index]!
      if(i>=m.links.length&&m.links.length>=linkLimit)return
      m.links[i]={target,field,from:field==='transpose'?.375:0,to:field==='transpose'?.625:field==='gain'?.5:1}
      setLayerMacro(d,r,index,m.value)
    })
  }
  function taken(id:string,k:LayerField,i:number) {
    return rack.macros.some((m,j)=>m.links.some((l,n)=>l.target===id&&l.field===k&&!(j===index&&n===i)))
  }
  const unused=(c:Channel,i:number)=>destinations(p,c).find(([k])=>!taken(c.id,k,i))?.[0]
  const name=(idx:number)=>rename({title:'Macro name',value:rack.macros[idx]!.name,save:value=>{
    change(r=>{r.macros[idx]!.name=value})
  }})
  const remove=(idx:number)=>{
    choose(-1)
    change(r=>{r.macros.splice(idx,1)})
  }
  return <div className="rl-matrix">
    <div className="rl-macros">
      <span>Control<br/>surface</span>
      {rack.macros.map((m,i)=><div key={i} className={current===m?'selected':''}>
        <Knob size={25} title={'Macro '+(i+1)+' · '+m.name} value={m.value} reset={.5}
          set={(v,g)=>change((r,d)=>setLayerMacro(d,r,i,v),g)}
          menu={e=>menu(e,[{text:'Edit links',run:()=>choose(i)},{text:'Rename…',run:()=>name(i)},
            {text:'Remove macro',run:()=>remove(i)}])}/>
        <button onClick={()=>choose(i===index?-1:i)} title={'Edit links · '+m.name} aria-pressed={current===m}>
          <b>{m.name}</b><small>{percent(m.value)} · {m.links.length} links</small><ChevronDown size={10}/>
        </button>
      </div>)}
      <Tool title="Add macro" disabled={rack.macros.length>=macroLimit} onClick={()=>{
        choose(rack.macros.length)
        change(r=>r.macros.push({name:'Macro '+(r.macros.length+1),value:.5,links:[]}))
      }}><Plus size={12}/> Macro</Tool>
    </div>
    {current&&<div className="rl-links">
      <div>
        <b>{current.name}</b>
        <Tool title="Rename macro" onClick={()=>name(index)}><Pencil size={12}/></Tool>
        <Tool title="Add link" disabled={current.links.length>=linkLimit||!choices.some(c=>unused(c,-1))} onClick={()=>{
          const c=choices.find(c=>unused(c,-1))
          if(c)link(c.id,unused(c,-1)!,current.links.length)
        }}><Plus size={12}/> Link</Tool>
        <span>Set the output at 0% and 100%</span>
        <Tool title="Remove macro" onClick={()=>remove(index)}><Trash2 size={12}/></Tool>
        <Tool title="Close macro links" onClick={()=>choose(-1)}><X size={14}/></Tool>
      </div>
      {current.links.map((l,i)=>{
        const c=channels.get(l.target)!
        const list=destinations(p,c)
        if(!list.some(([k])=>k===l.field))list.push([l.field,'Empty FX slot'])
        return <div key={i} style={tint(c)}>
          <i/>
          <select aria-label={'Link '+(i+1)+' generator'} value={l.target} onChange={e=>{
            const c=channels.get(e.target.value)!
            const first=unused(c,i)
            if(first)link(c.id,first,i)
          }}>{choices.map(c=><option key={c.id} value={c.id} disabled={!unused(c,i)}>{c.name}</option>)}</select>
          <select aria-label={'Link '+(i+1)+' parameter'} value={l.field} onChange={e=>link(l.target,e.target.value as LayerField,i)}>
            {list.map(([k,label])=><option key={k} value={k} disabled={taken(c.id,k,i)}>{label}</option>)}
          </select>
          {(['from','to'] as const).map(key=><label key={key}>{key==='from'?'From':'To'}
            <Knob title={'Link '+(i+1)+' '+key} value={l[key]} reset={key==='from'?0:1} size={18}
              set={(v,g)=>change((r,d)=>{
                const m=r.macros[index]!
                m.links[i]![key]=v
                setLayerMacro(d,r,index,m.value)
              },g)}/>
            <small>{percent(l[key])}</small>
          </label>)}
          <Tool title={'Remove link '+(i+1)} onClick={()=>change(r=>{r.macros[index]!.links.splice(i,1)})}><X size={14}/></Tool>
        </div>
      })}
    </div>}
  </div>
}
