import { useMemo, useRef, type MouseEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, Plus } from 'lucide-react'
import { patternGroups } from './visualPatterns'
import { visualRaw, visualSteps } from './visualFields'
import { fxTarget } from './automation'
import { AutomateEffect, type MixerControls } from './MixerLevel'
import { Tool, Light, usePopup } from './controls'
import { drawsVisual } from './visualRender'
import { visualApps, visualLayer, visualOf, visualLimit, vizName, vizKey, vizEnable, vizId, vizLabel,
  vizLayer, vizLetter, vizParameter, visualValue, type VisualPatch, type VisualLayer } from './visualizer'
import type { Automation, Effect } from './model'

type Props={
  insert:number;slot:number;fx:Effect;controls?:MixerControls;lanes?:Automation[]
  patch:(v:Partial<Effect>,group?:string)=>void;message:(s:string)=>void
}
const categories=[...new Set(visualApps.map(app=>app.split('\\')[0]))].map(group=>({
  group,apps:visualApps.filter(app=>app.startsWith(group+'\\')),
}))
export function VisualControl({tag,props,children}:{
  tag:number;props:Props;children:(v:number,set:(n:number,g?:string)=>void,menu?:(e:MouseEvent)=>void)=>ReactNode
}){
  const {fx,controls,insert,slot,lanes,patch}=props,key=vizKey(tag)
  if(controls)return <AutomateEffect insert={insert} slot={slot} fx={fx} controls={controls} lanes={lanes} parameter={key}>
    {children}
  </AutomateEffect>
  return children(fx.params?.[key]??visualValue(fx,key),(v,g)=>patch({params:{...fx.params,[key]:v}},g))
}
export function updateVisual(props:Props,p:VisualPatch,reset:number[]=[],group?:string,replace?:Effect){
  const {fx,insert,slot,patch,controls,message}=props,source=controls?.timeline?.source??controls?.project
  if(reset.length&&source){
    const prefix=fxTarget(slot,'visualizer','')
    const inUse=({target,insert:i}:{target:string;insert:number})=>i===insert&&target.startsWith(prefix+'v')&&reset.includes(vizLayer(vizId(target.slice(prefix.length))))
    if(source.automation.some(inUse)||source.patterns.some(p=>p.events?.some(inUse))||source.controllers?.some(inUse)){
      message('Remove the layer’s automation or controller links before replacing it.')
      return false
    }
  }
  const values:Partial<Effect>={visual:p}
  if(reset.length&&fx.params)values.params=Object.fromEntries(Object.entries(fx.params).filter(([key])=>!reset.includes(vizLayer(vizId(key)))))
  if(replace)values.params=replace.params??{}
  patch(values,group)
  return true
}
const nextId=(layers:VisualLayer[])=>{
  let id=0
  while(id<visualLimit&&layers.some(l=>l.id===id))id++
  return id
}
export function addVisualLayer(props:Props,kind:string,img?:number,index?:number,clone?:VisualLayer){
  const p=visualOf(props.fx)
  const id=nextId(p.layers)
  if(id>=visualLimit){props.message('All 100 layers are in use.');return}
  const n=visualLayer(id,visualApps.find(app=>vizName(app)===kind)??visualApps[4]!)
  if(clone){
    Object.assign(n,clone,{id})
    n.enabled=(props.fx.params?.[vizKey(vizEnable(clone.id))]??Number(clone.enabled))>=.5
    n.values=clone.values.map((raw,i)=>{
      const pos=props.fx.params?.[vizKey(vizParameter(clone.id,i))]
      return pos===undefined?raw:visualRaw(vizName(clone.app),i,pos)
    })
  }
  if(img!==undefined)n.image=img
  const layers=p.layers.slice()
  layers.splice(index??layers.length,0,n)
  updateVisual(props,{...p,layers})
  return id
}
export const revealVisual=(root:HTMLElement|null,id:number|undefined)=>{
  if(id!==undefined)requestAnimationFrame(()=>root?.querySelector('[data-visual="'+id+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'}))
}

export function VisualLayers(props:Props){
  const {fx,controls}=props,p=visualOf(fx)
  const root=useRef<HTMLDivElement>(null)
  const {menu,rename}=usePopup()
  const current=controls?.timeline?.source??controls?.project
  const inputs=useMemo(()=>current?.inserts.map((ins,i)=><option key={i} value={i}>
    {i?i+' · '+ins.name:'Slot input'}
  </option>),[current?.inserts])
  function edit(l:VisualLayer,part:Partial<VisualLayer>,reset=false){
    updateVisual(props,{...p,layers:p.layers.map(old=>old===l?{...l,...part}:old)},reset?[l.id]:[])
  }
  function add(i?:number,clone?:VisualLayer){
    revealVisual(root.current,addVisualLayer(props,'Linear',undefined,i,clone))
  }
  function move(index:number,delta:number){
    const layers=p.layers.slice()
    const [layer]=layers.splice(index,1)
    layers.splice(index+delta,0,layer!)
    updateVisual(props,{...p,layers})
    revealVisual(root.current,layer!.id)
  }
  function layerMenu(e:MouseEvent,l:VisualLayer,i:number){
    menu(e,[
      {text:'Insert layer',run:()=>add(i)},
      {text:'Clone layer',run:()=>add(i+1,l)},
      {text:'Move layer left',disabled:!i,run:()=>move(i,-1)},
      {text:'Move layer right',disabled:i===p.layers.length-1,run:()=>move(i,1)},
      {text:'Delete layer',run:()=>updateVisual(props,{...p,layers:p.layers.filter(x=>x!==l)},[l.id])},
      null,
      {text:'Rename layer',run:()=>rename({title:'Layer name',value:l.name??'',save:name=>edit(l,{name:name.replace(/\p{Cc}/gu,'').slice(0,192)})})},
      {text:'Collapse layer',checked:l.collapsed,run:()=>edit(l,{collapsed:!l.collapsed})},
      {text:'Reset controls',disabled:!visualApps.includes(l.app),run:()=>edit(l,{values:visualLayer(l.id,l.app).values},true)},
    ])
  }
  return <div className="dv-layers" ref={root}>
    {p.layers.map((l,i)=>{
      const title=vizLetter(l.id),name=vizName(l.app),index=visualApps.indexOf(l.app)
      const previous=p.layers.slice(0,i).filter(layer=>layer.buffer)
      const next=(by:number)=>{
        const app=visualApps[((index<0?0:index)+by+visualApps.length)%visualApps.length]!
        edit(l,{app,values:visualLayer(l.id,app).values},true)
      }
      return <section key={l.id} data-visual={l.id} className={'dv-layer'+(l.collapsed?' folded':'')}>
        <div className="dv-layer-title" onContextMenu={e=>layerMenu(e,l,i)}>
          <VisualControl tag={vizEnable(l.id)} props={props}>{(v,set,context)=>
            <Light title={'Enable layer '+title} active={v>=.5} menu={context} onClick={()=>set(v>=.5?0:1)}/>}
          </VisualControl>
          <button title={(l.collapsed?'Expand':'Collapse')+' layer '+title} onClick={()=>edit(l,{collapsed:!l.collapsed})}>{title} {l.name}</button>
          {!l.collapsed&&<>
            <Tool title={'Previous effect on '+title} onClick={()=>next(-1)}><ChevronLeft size={12}/></Tool>
            <Tool title={'Next effect on '+title} onClick={()=>next(1)}><ChevronRight size={12}/></Tool>
            <Tool title={'Layer '+title+' menu'} onClick={e=>layerMenu(e,l,i)}><ChevronDown size={13}/></Tool>
          </>}
        </div>
        {l.collapsed?<button className="dv-vertical" onClick={()=>edit(l,{collapsed:false})}>{name}</button>:<>
          <select aria-label={'Effect on layer '+title} value={l.app} onChange={e=>{
            const app=e.target.value
            edit(l,{app,values:visualLayer(l.id,app).values},true)
          }}>
            {index<0&&<option value={l.app}>{name}</option>}
            {categories.map(({group,apps})=><optgroup key={group} label={group}>
              {apps.map(app=><option key={app} value={app}>{vizName(app)}</option>)}
            </optgroup>)}
          </select>
          <div className="dv-sources">
            <label>Audio src<select aria-label={'Audio source '+title} value={l.input} onChange={e=>edit(l,{input:+e.target.value})}>
              {(l.input<0||l.input>=(inputs?.length??0))&&<option value={l.input}>{l.input>0?'Insert '+l.input:'Slot input'}</option>}
              {inputs}
            </select></label>
            <label>Image src<select aria-label={'Image source '+title} value={l.image} onChange={e=>edit(l,{image:+e.target.value})}>
              <option value={-1}>(none)</option>
              {l.image>=p.media.length+previous.length&&<option value={l.image}>(none)</option>}
              {p.media.map((m,i)=><option key={i} value={i}>{m.name}</option>)}
              {previous.map((layer,i)=><option key={'b'+layer.id} value={p.media.length+i}>Buffer {vizLetter(layer.id)}</option>)}
            </select></label>
            <div><Light title={'Layer '+title+' to buffer'} active={l.buffer} onClick={()=>edit(l,{buffer:!l.buffer})}/> To buffer</div>
          </div>
          <div className="dv-params">
            {patternGroups.has(name)&&<small>Orion interpretation</small>}
            {!drawsVisual(l.app)&&<small>State retained. No renderer for {name}.</small>}
            {l.values.map((_,j)=>{
              const label=vizLabel(l,j)
              const tag=vizParameter(l.id,j),ticks=visualSteps(name,j)
              return <VisualControl key={tag} tag={tag} props={props}>{(value,set,context)=>
                <label title={label+' · '+(ticks?String(Math.round(value*ticks)):Math.round(value*1000)/10+'%')} onContextMenu={context}>
                  <span>{label}</span>
                  <input type="range" aria-label={title+' '+label} value={ticks?Math.round(value*ticks):value} min={0} max={ticks??1} step={ticks?1:.001}
                    style={{background:'linear-gradient(to right,#e8b14d '+value*100+'%,#313e45 '+value*100+'%)'}}
                    onDoubleClick={()=>set(visualValue(fx,vizKey(tag)))} onChange={e=>set(Number(e.target.value)/(ticks??1),'visual-'+tag)}/>
                </label>}
              </VisualControl>
            })}
          </div>
        </>}
      </section>
    })}
    <Tool title="Add visual layer" className="dv-plus" onClick={()=>add()}><Plus size={14}/></Tool>
  </div>
}
