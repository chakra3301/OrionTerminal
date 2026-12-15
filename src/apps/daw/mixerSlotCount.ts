import { useSyncExternalStore } from 'react'
import type { MenuItem } from './controls'
import { decodeTarget } from './automation'
import type { Effect, Project } from './model'
import { LEGACY_EFFECT_SLOTS, MAX_EFFECT_SLOTS } from './slotCount'

const storageKey='orion.daw.mixer.initialSlots'
const eventName='orion:mixer-slots'
export function initialSlots(value:unknown){
  const n=typeof value==='number'?value:typeof value==='string'?Number(value):NaN
  return Number.isInteger(n)&&n>0&&n<=MAX_EFFECT_SLOTS?n:LEGACY_EFFECT_SLOTS
}
function load(){
  try{return initialSlots(localStorage.getItem(storageKey))}
  catch{return LEGACY_EFFECT_SLOTS}
}
let preference=load()
function save(n:number){
  preference=initialSlots(n)
  try{localStorage.setItem(storageKey,String(preference))}catch{/* current window only */}
  window.dispatchEvent(new Event(eventName))
}
function subscribe(refresh:()=>void){
  const storage=(e:StorageEvent)=>{
    if(e.key===storageKey){preference=load();refresh()}
  }
  window.addEventListener(eventName,refresh)
  window.addEventListener('storage',storage)
  return ()=>{
    window.removeEventListener(eventName,refresh)
    window.removeEventListener('storage',storage)
  }
}
const read=()=>preference
export function useSlotCount(){return useSyncExternalStore(subscribe,read,read)}
export function slotCountMenu(current:number):NonNullable<MenuItem>{
  return {text:'Initial mixer effect slots',hint:String(current),children:Array.from({length:MAX_EFFECT_SLOTS},(_,i)=>({
    text:(i+1)+(i?' slots':' slot'),checked:current===i+1,hint:i+1===LEGACY_EFFECT_SLOTS?'Default':undefined,run:()=>save(i+1),
  }))}
}

// A view preference never hides a loaded effect or expands a saved track.
// A sparse imported preset may use only slot 25.
export function visibleSlots(rows:(Effect|null)[],size:number){
  let n=initialSlots(size)
  for(let i=Math.min(rows.length,MAX_EFFECT_SLOTS)-1;i>=n;i--)if(rows[i]){n=i+1;break}
  return n
}

// Imported automation can exist before the first effect is assigned to a
// slot. These rows stay accessible without growing the insert or creating
// a lane. Once a plug-in is loaded, normal control automation takes over.
export function pendingSlots(p:Project,pattern:string|undefined,insert:number){
  const pending=new Map<number,'mix'|'enabled'>()
  const effects=p.inserts[insert]?.effects
  if(!effects)return pending
  const events=pattern?p.patterns.find(row=>row.id===pattern)?.events:undefined
  for(const rows of [p.automation,events])for(const lane of rows??[]){
    if(lane.insert!==insert||!lane.target.startsWith('slot:'))continue
    const dest=decodeTarget(lane.target)
    if(dest?.kind==='slot'&&!effects[dest.slot])pending.set(dest.slot,dest.key)
  }
  return pending
}
