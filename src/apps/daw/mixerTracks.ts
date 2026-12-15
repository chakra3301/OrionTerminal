import { useEffect, useState, type PointerEvent } from 'react'
import { drag, usePopup, type MenuItem } from './controls'
import type { MixerControls } from './MixerLevel'
import { type Insert, type Project } from './model'
import type { Edit } from './project'
import { icons } from './editorsTrackIcon'
import { moveBuses } from './mixerMove'
import { addSubmix, busLinks, groupBuses, layouts, mixerDefaults, mixerGesture, mixerKey, mixerOrder, mixerRange,
  readMixerView, saturations, trackGroup, type Layout, type LinkedField, type LinkMode } from './mixerTools'

function loadView(){
  try{return readMixerView(JSON.parse(localStorage.getItem(mixerKey)??'null'))}
  catch{return mixerDefaults}
}
type Options={
  project:Project;edit:Edit;index:number;select:(i:number)=>void;enabled:boolean;controls:MixerControls
  saveState?:()=>void;record:()=>void;wave?:()=>void
  armed?:number[];armMany?:(buses:number[])=>void
  typing:boolean;recording:boolean;recordBus?:number;arm:(i?:number)=>void;render?:(ids:number[])=>void
  nameTrack:(i:number)=>void;color:(i:number)=>string|undefined;linkChannel:(i:number,consecutive?:boolean)=>void;selectChannels:(i:number)=>void
}
export function useMixerTracks({project:p,edit,index,select,enabled,controls,nameTrack,color,linkChannel,selectChannels,
  typing,recording,recordBus,armed,armMany,arm,render,saveState,record,wave}:Options) {
  const {rename,message}=usePopup()
  const [v,save]=useState(loadView)
  const [selection,mark]=useState([index])
  const [locks,lock]=useState(new Set<number>())
  const chosen=selection.includes(index)?selection.filter(i=>p.inserts[i]):[index]
  const highlighted=new Set(chosen)
  const {order,left,right}=mixerOrder(p.inserts)
  const choose=(ids:number[],at:number)=>{
    const next=[...new Set(ids)]
    const primary=next.includes(at)?at:next[0]??index
    mark(next.length?next:[primary])
    if(primary!==index)select(primary)
  }
  useEffect(()=>{
    if(!selection.includes(index))mark([index])
    else if(chosen.length<selection.length)mark(chosen)
  },[index,p.inserts.length,selection])
  function focus(i:number){
    if(!highlighted.has(i))choose([i],i)
    else if(i!==index)select(i)
  }
  function selectGroup(i:number){
    choose(trackGroup(p.inserts,i),i)
  }
  function pointer(e:PointerEvent<HTMLElement>,i:number) {
    const target=e.target as Element
    if(target.closest('.dw-send,.dw-strip-divider,.dw-mix-group'))return
    if(e.button===1&&target.closest('.dw-strip-top,.dw-strip-name')){
      e.preventDefault()
      return nameTrack(i)
    }
    if(e.button!==0)return
    if(!target.closest('.dw-strip-top,.dw-strip-name,.dw-meter-outer'))return focus(i)
    const mod=e.ctrlKey||e.metaKey
    if(!mod&&!e.shiftKey)return choose([i],i)
    e.preventDefault()
    const anchor=mod?i:index
    const base=mod?chosen:[]
    const add=mod&&!highlighted.has(i)
    const apply=(to:number)=>{
      const range=mixerRange(order,anchor,to)
      if(to!==i||add||!mod)choose([...base,...range],mod?index:i)
      else if(chosen.length>1)choose(chosen.filter(j=>j!==i),index)
    }
    apply(i)
    let last=i
    drag(e,(_,__,event)=>{
      const bus=document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-strip]')
      if(bus&&bus.dataset.strip!==undefined&&+bus.dataset.strip!==last){
        last=+bus.dataset.strip
        apply(last)
      }
    })
  }
  function set(patch:Partial<typeof v>) {
    const next={...v,...patch}
    save(next)
    try{localStorage.setItem(mixerKey,JSON.stringify(next))}catch{/* settings remain in memory */}
  }
  const toggle=(key:keyof Omit<typeof v,'width'|'tint'>)=>set({[key]:!v[key]})
  const layoutItems:MenuItem[]=(Object.keys(layouts) as Layout[]).map(text=>({text,checked:text===v.width,run:()=>set({width:text})}))
  const item=(text:string,k:Parameters<typeof toggle>[0],hint?:string)=>({text,hint,checked:v[k],run:()=>toggle(k)})
  const viewItems:MenuItem[]=[
    {text:'Mixer layout',children:layoutItems},
    item('Waveforms','history','Alt+W'),item('Selected track meter','meter'),item('Meter scale','scale'),
    item('Extra track properties','properties','Ctrl+Enter'),item('Names at top','names'),
    item('Routing cables','cables'),item('Compact plugin list','compact'),
    item('Show effects rack','panel'),item('Track inspector on left side','leftPanel'),
    {text:'Colorful mixer',children:(Object.keys(saturations) as (keyof typeof saturations)[]).map(text=>({
      text,checked:text===v.tint,run:()=>set({tint:text}),
    }))},
    item('Alternative highlighting','highlight'),item('Lines between tracks','lines'),
    null,{text:'Restore view defaults',run:()=>set(mixerDefaults)},
  ]
  function at(i:number){return highlighted.has(i)?chosen:[i]}
  function move(amount:1|-1,i=index) {
    if(recording)return
    const ids=at(i)
    const change=moveBuses(p.inserts,ids,amount)
    if(!change)return
    if(typeof change==='string')return message('Move mixer tracks',change)
    edit(change.apply)
    choose(ids.map(change.index),change.index(i))
    lock(new Set([...locks].map(change.index)))
    if(armed?.length&&armMany)armMany(armed.map(change.index))
    else if(recordBus!==undefined&&change.index(recordBus)!==recordBus)arm(change.index(recordBus))
  }
  function bounce(selection:boolean,i=index){
    if(!render||recording)return
    if(selection)return render(at(i))
    if(armed?.length&&armed.every(n=>p.inserts[n]))return render(armed)
    if(recordBus!==undefined&&p.inserts[recordBus])return render([recordBus])
    message('Render mixer audio','Arm a mixer track for recording first, or press Shift+Alt+R to render your selection.')
  }
  function renderItems(i:number):MenuItem[]{
    return [
      {text:armed&&armed.length>1?'Render armed tracks to WAV…':'Render armed track to WAV…',hint:'Alt+R',disabled:recording||recordBus===undefined,run:()=>bounce(false,i)},
      {text:'Render selected tracks to WAV…',hint:'Shift+Alt+R',disabled:recording,run:()=>bounce(true,i)},
    ]
  }
  function update(i:number,values:Partial<Insert>,skip:(j:number)=>boolean=()=>false){
    edit(d=>{for(const j of at(i))if(!skip(j))Object.assign(d.inserts[j]!,values)})
  }
  function gesture(i:number,key:LinkedField,value:number,group?:string) {
    if(!highlighted.has(i)||chosen.length<2)return controls.change({insert:i,target:key},value,group)
    const changes=mixerGesture(p.inserts,chosen,i,key,value)
    if(controls.changeMany)controls.changeMany(changes,group)
    else for(const c of changes)controls.change(c.target,c.value,group)
  }
  const enableAll=()=>edit(d=>d.inserts.forEach((t,i)=>{if(!locks.has(i)){t.solo=false;t.muted=false}}))
  function mute(i:number,shiftKey=false){
    if(shiftKey){
      const next=new Set(locks)
      if(next.has(i))next.delete(i)
      else next.add(i)
      return lock(next)
    }
    if(!locks.has(i))update(i,{muted:!p.inserts[i]!.muted,solo:false},j=>locks.has(j))
  }
  function solo(i:number,add=false,network=false){
    if(!i||locks.has(i))return
    const selected=network?new Set([...related(i,'inputs'),...related(i,'outputs')]):new Set(at(i))
    const on=[...selected].some(j=>j&&!locks.has(j)&&!p.inserts[j]!.solo)
    edit(d=>d.inserts.forEach((row,j)=>{
      if(!j||locks.has(j))return
      if(selected.has(j)){row.solo=on;if(on)row.muted=false}
      else if(!add)row.solo=false
    }))
  }
  function define(i=index,submix=false){
    const members=at(i).filter(Boolean)
    if(!members.length||submix&&p.inserts.length>=501)return
    const bus=members[0]!,first=p.inserts[bus]!
    rename({title:submix?'New submix and track group':'Group name and color · name saved in Orion only',
      value:submix?'Submix '+p.inserts.length:first.group??first.name,color:color(bus)??'#809099',save:(name,tint)=>{
        if(!submix)return edit(d=>groupBuses(d.inserts,members,name,tint))
        edit(d=>{addSubmix(d.inserts,members,name,tint)})
        choose([p.inserts.length],p.inserts.length)
      }})
  }
  function related(i:number,kind:'inputs'|'outputs') {
    const feeds=(bus:number,to:number)=>!!bus&&(!p.inserts[bus]!.noOutput&&(p.inserts[bus]!.route??0)===to||
      p.inserts[bus]!.sends?.some(s=>s.insert===to))
    return order.filter(j=>i===j||(kind==='inputs'?feeds(j,i):feeds(i,j)))
  }
  function selectAll(){choose(order.filter(Boolean),index)}
  function selectMenu(i:number):MenuItem[]{
    const tint=color(i)
    return [
      {text:'All inserts',hint:'Ctrl+A',run:selectAll},
      {text:'This track only',run:()=>choose([i],i)},
      {text:'Group',disabled:!i,run:()=>selectGroup(i)},
      {text:'Same color',color:tint,disabled:!tint,run:()=>choose(order.filter(j=>color(j)===tint),i)},
      {text:'Channels routed here',hint:'Alt+L',disabled:!p.channels.some(c=>c.insert===i),run:()=>selectChannels(i)},
      {text:'Tracks routed here',hint:'Ctrl+Alt+L',run:()=>choose(related(i,'inputs'),i)},
      {text:'Tracks this one routes to',disabled:!i,run:()=>choose(related(i,'outputs'),i)},
      {text:'Tracks with effects',run:()=>choose(order.filter(j=>p.inserts[j]!.effects.some(Boolean)),i)},
    ]
  }
  function grouping(i:number):MenuItem[]{
    const t=p.inserts[i]!
    const members=at(i).filter(Boolean)
    const linked=t.group?trackGroup(p.inserts,i):members
    return [
      {text:'Create group…',hint:'Ctrl+G',disabled:!members.length,run:()=>define(i)},
      {text:'Select group',disabled:!i,run:()=>selectGroup(i)},
      {text:'Auto color group',disabled:!i||!color(i),run:()=>edit(d=>{
        for(const n of trackGroup(p.inserts,i))d.inserts[n]!.color=color(i)
      })},
      {text:'Ungroup',disabled:!linked.length,run:()=>edit(d=>groupBuses(d.inserts,linked))},
      null,
      {text:'Create submix…',disabled:!members.length||p.inserts.length>=501,run:()=>define(i,true)},
      {text:'Separator',checked:!!t.separator,disabled:!i,run:()=>update(i,{separator:!t.separator},j=>!j)},
      null,
      {text:'Move left',hint:'Alt+←',disabled:recording||!members.length,run:()=>move(-1,i)},
      {text:'Move right',hint:'Alt+→',disabled:recording||!members.length,run:()=>move(1,i)},
    ]
  }
  function routes(i:number):MenuItem[]{
    const other=chosen.filter(n=>n!==i)
    function connect(text:string,mode:LinkMode,reverse=false):MenuItem {
      const apply=busLinks(p.inserts,reverse?[i]:other,reverse?other:[i],mode)
      return {text,disabled:!apply,run:()=>{if(apply)edit(d=>apply(d.inserts))}}
    }
    return [
      {text:'Route selected channels here',hint:'Ctrl+L',run:()=>linkChannel(i)},
      {text:'Route selected channels starting here',hint:'Ctrl+Shift+L',run:()=>linkChannel(i,true)},null,
      connect('Route selected to this track','send'),connect('Set as main output for selected tracks','main'),
      connect('Sidechain selected to this track','sidechain'),connect('Disconnect selected sends here','disconnect'),
      null,
      connect('Route this track to selected','send',true),connect('Sidechain this track to selected','sidechain',true),
      connect('Disconnect sends to selected','disconnect',true),null,
      {text:'Create submix…',disabled:!at(i).some(Boolean)||p.inserts.length>=501,run:()=>define(i,true)},
      {text:'Disconnect main output',disabled:!i,run:()=>update(i,{noOutput:true,route:undefined},j=>!j)},
      {text:'Reset selected routing to Master',run:()=>update(i,{sends:undefined,route:undefined,noOutput:undefined})},
    ]
  }
  function iconMenu(i:number):MenuItem[]{
    const icon=p.inserts[i]!.icon
    return [{text:'None',checked:!icon,run:()=>update(i,{icon:undefined})},null,
      ...icons.map(([id,text])=>({text,checked:id===icon,run:()=>update(i,{icon:id})}))]
  }
  useEffect(()=>{
    if(!enabled)return
    function key(e:KeyboardEvent){
      if(e.defaultPrevented||e.isComposing||(e.target as Element)?.closest?.('input,textarea,select,[contenteditable=true],[role=dialog],[role=menu],.dw-browser'))return
      const k=e.key.toLowerCase(),mod=e.metaKey||e.ctrlKey
      if(mod&&!e.altKey&&k==='a')selectAll()
      else if(mod&&!e.altKey&&e.shiftKey&&k==='s'&&saveState){if(!e.repeat)saveState()}
      else if(mod&&!e.altKey&&!e.shiftKey&&k==='e'&&wave){if(!e.repeat)wave()}
      else if(!mod&&!e.altKey&&!typing&&e.shiftKey&&e.code==='KeyE'){if(!recording&&!e.repeat)record()}
      else if(mod&&!e.altKey&&k==='enter')toggle('properties')
      else if(mod&&e.altKey&&e.code==='KeyL')choose(related(index,'inputs'),index)
      else if(!mod&&e.altKey&&(k==='arrowleft'||k==='arrowright'))move(k==='arrowleft'?-1:1)
      else if(!mod&&(e.altKey||!typing)&&e.code==='KeyS'){if(!e.repeat)solo(index,false,e.altKey)}
      else if(!mod&&e.altKey&&e.code==='KeyR'&&render){if(!e.repeat)bounce(e.shiftKey)}
      else if(mod&&!e.altKey&&k==='g')define()
      else if(mod&&!e.altKey&&k==='l')linkChannel(index,e.shiftKey)
      else if(!mod&&e.altKey&&e.code==='KeyL')selectChannels(index)
      else if(!mod&&!e.altKey&&k==='f2')nameTrack(index)
      else if(!mod&&e.altKey&&e.code==='KeyW')toggle('history')
      else if(!mod&&!e.altKey&&(k==='arrowleft'||k==='arrowright')){
        const to=order[order.indexOf(index)+(k==='arrowleft'?-1:1)]
        if(to!==undefined)choose(e.shiftKey?[...chosen,to]:[to],to)
      }else return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  return {v,toggle,selected:highlighted,choose,focus,pointer,selectGroup,order,left,right,at,layoutItems,viewItems,
    update,mute,solo,locks,enableAll,gesture,selectMenu,grouping,routes,iconMenu,move,renderItems}
}
