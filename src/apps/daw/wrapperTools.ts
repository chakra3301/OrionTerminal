import { useRef } from 'react'
import { canExportChannelPreset } from './presets'
import { plugins, type Pick as Entry } from './catalog'
import { generatorId, SpareStates, type WrapperLocation } from './wrapperState'
import { factoryTones, userTones, type Tone } from './tones'
import type { Channel, EffectType, Project } from './model'
import type { Edit } from './project'
import type { MenuItem } from './controls'
import { useFavorites } from './useFavorites'

type Params={
  project:Project; edit:Edit; report:(s:string)=>void
  parameters:(location:WrapperLocation,link:boolean)=>void
  replace:(item:Entry,channel:Channel)=>void
  load:(id:string)=>void;save:(id:string,kind:'fst'|'tbio'|'dmpatch')=>void
}

function categorized(rows:Entry[],favorites:string[],active:string|undefined,select:(item:Entry)=>void){
  const item=(entry:Entry)=>({text:entry.name,checked:entry.id===active,run:()=>select(entry)})
  const populated=[...new Set(rows.map(e=>e.category))].sort()
  const starred=rows.filter(e=>favorites.includes(e.id))
  const categories:MenuItem[]=populated.map(category=>({
    text:category,children:rows.filter(e=>e.category===category).map(item),
  }))
  if(starred.length)categories.unshift(...starred.slice(0,10).map(item),null)
  return categories
}

const generators=plugins(false).filter(e=>e.group==='Generators'&&e.voice!=='font'&&e.voice!=='patcher')
const effects=plugins(true).filter(e=>e.group==='Effects')
export function effectChoices(native:boolean,favorites:string[],active:EffectType|undefined,select:(type:EffectType)=>void){
  return categorized(effects.filter(e=>native||e.fx!=='native'),favorites,active,
    e=>{if(e.group==='Effects')select(e.fx)})
}

function sounds(c:Channel,items:Tone[]){
  return items.filter(t=>t.voice===c.voice&&(t.voice!=='sample'||
    (c.granular&&t.instrument==='Granulizer')||(c.traveller&&t.instrument==='Wave Traveller')))
}
export function useWrapperTools({project,edit,report,parameters,replace,load,save}:Params){
  const {favorites,toggleFavorite}=useFavorites()
  const buffers=useRef<SpareStates|null>(null)
  const spare=buffers.current??(buffers.current=new SpareStates())
  const last=useRef(new Map<string,string>())
  function step(c:Channel,by:number){
    const items=sounds(c,[...factoryTones,...userTones()])
    const index=items.findIndex(t=>t.id===last.current.get(c.id))
    const item=items[((index<0&&by<0?0:index)+by+items.length)%items.length]
    if(item)apply(c,item)
  }
  function apply(c:Channel,tone:Tone){
    const patch=tone.patch()
    edit(d=>{
      const target=d.channels.find(ch=>ch.id===c.id)
      if(target&&generatorId(target)===generatorId(c))Object.assign(target,patch)
    })
    last.current.set(c.id,tone.id)
    report(tone.instrument+' · '+tone.name)
  }
  function presets(c:Channel):MenuItem[]{
    const item=(t:Tone)=>({text:t.name,run:()=>apply(c,t)})
    const factory=sounds(c,factoryTones), user=sounds(c,userTones())
    return [
      {text:'Open preset…',run:()=>load(c.id)},
      ...(canExportChannelPreset(c)?[{text:'Export FL preset (beta)…',hint:'FST',run:()=>save(c.id,'fst')}]:[]),
      ...(c.classic?.kind==='toxic'?[{text:'Export Toxic Biohazard preset…',run:()=>save(c.id,'tbio')}]:[]),
      ...(c.percussion?.kind==='drumpad'?[{text:'Export drum patch…',run:()=>save(c.id,'dmpatch')}]:[]),
      ...(user.length?[{text:'User presets',children:user.map(item)}]:[]),
      ...(factory.length?[null,...factory.map(item)]:[]),
    ]
  }
  function common(loc:WrapperLocation):MenuItem[]{
    const fx='insert' in loc?project.inserts[loc.insert]?.effects[loc.slot]:undefined
    const row='channel' in loc?project.channels.find(c=>c.id===loc.channel):undefined
    const id=row?generatorId(row)==='native'?'instrument.native':generatorId(row):fx?.type
    const saved=spare.available(project,loc)
    return [
      {text:'Browse parameters…',run:()=>parameters(loc,false)},
      {text:'Link all parameters…',hint:'MIDI',run:()=>parameters(loc,true)},
      ...(id?[{text:'Favorite in plugin picker',checked:favorites.includes(id),run:()=>toggleFavorite(id)}]:[]),
      ...(saved?[null,
        {text:'Store in spare state',hint:'A/B',run:()=>{spare.store(project,loc);report('Stored current plugin settings for comparison')}},
        {text:'Flip with spare state',disabled:!saved.ready,hint:'A ↔ B',run:()=>{
          const action=spare.flip(project,loc)
          if(typeof action==='string')report(action)
          else if(action){edit(action);report('Swapped plugin settings with the spare state')}
        }},
      ]:[]),
    ]
  }
  function generator(c:Channel):MenuItem[]{
    return [
      {text:'Replace',children:categorized(generators,favorites,generatorId(c),item=>replace(item,c))},
      {text:'Presets',children:presets(c)},
      ...common({channel:c.id}),
    ]
  }
  return {common,generator,presets,step,hasSteps:(c:Channel)=>!!sounds(c,factoryTones).length,favorites}
}
export type WrapperTools=ReturnType<typeof useWrapperTools>
