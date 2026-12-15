// FL Studio 26.2 added slots on demand. Saved projects keep sparse slot
// indexes, independently of how many rows are visible in the mixer.
export const MAX_EFFECT_SLOTS = 25
export const LEGACY_EFFECT_SLOTS = 10

export function isEffectSlot(slot:number){
  return Number.isInteger(slot)&&slot>=0&&slot<MAX_EFFECT_SLOTS
}
