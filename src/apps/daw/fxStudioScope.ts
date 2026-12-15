import type { Effect } from './model'

type Watch={get:()=>Float32Array|undefined}
const readers=new WeakMap<Effect,Watch>()
export function inspectSlot(effect:Effect){return readers.get(effect)?.get()}

// One reply in flight per open editor, no timer in the processor.
// Releasing an editor or replacing a slot stops polling automatically.
export function watchSlot(port:()=>MessagePort|undefined){
  let active:Effect|undefined,pending=false,last:Float32Array|undefined
  const source:Watch={get(){
    const channel=port()
    if(!pending&&channel){
      pending=true
      channel.onmessage=({data})=>{pending=false;last=data}
      channel.postMessage({inspect:true})
    }
    return last
  }}
  return (effect?:Effect)=>{
    if(active===effect)return
    if(active&&readers.get(active)===source)readers.delete(active)
    active=effect
    if(effect)readers.set(effect,source)
    else{
      const channel=port()
      if(channel)channel.onmessage=null
    }
  }
}
