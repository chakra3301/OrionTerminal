import type { Effect } from './model'

// Only edits to the same plug-in keep its comparison buffer. Mixer and
// Patcher moves carry the object itself, ordinary copies create a new one.
// Weak keys keep project data portable and let discarded history expire.
const identities=new WeakMap<Effect,symbol>()
export function effectInstance(fx:Effect){
  let key=identities.get(fx)
  if(!key)identities.set(fx,key=Symbol())
  return key
}
export function continueEffect(previous:Effect|null|undefined,next:Effect){
  if(previous?.type===next.type)identities.set(next,effectInstance(previous))
  return next
}
