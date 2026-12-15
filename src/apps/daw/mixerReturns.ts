import type { Effect, Insert } from './model'

export const auxiliary=(t:Insert)=>(t.sends??[]).filter(s=>!s.amount).map(s=>s.insert).sort((a,b)=>a-b)

// Stereo Shaper's difference selector includes every connected output,
// including a main output to Master and ordinary level-adjustable sends.
export const differenceOutputs=(row:Insert)=>[
  ...row.noOutput?[]:[row.route??0],...(row.sends??[]).map(s=>s.insert)
].sort((a,b)=>a-b)

type Return={bus:number;insert:number}
const empty:readonly Return[]=[]

// A zero-level send normally carries only a detector signal. A plug-in
// output can also feed this path with audio. Native plug-ins use absolute
// insert numbers, built-ins address the sorted list of sidechain routes.
export function effectReturns(row:Insert,effect:Effect,index?:number):readonly Return[] {
  if(!effect.enabled||row.bypass)return empty
  if(effect.type==='stereoshaper'&&effect.params?.diff&&index!==0){
    const outputs=differenceOutputs(row)
    const insert=outputs[Math.min(outputs.length,Math.round(effect.params.diff))-1]
    return insert===undefined||insert===index?empty:[{bus:1,insert}]
  }
  if(!row.sends?.length)return empty
  if(effect.type==='native')
    return effect.native?.outputs?.filter(t=>row.sends!.some(s=>s.insert===t.insert&&!s.amount))??empty
  const params=effect.params
  if(!params)return empty
  const ids=effect.type==='transporter'?[params.sendOut??0]:
    effect.type==='equo'||effect.type==='flsend'?[(params.sendBus??-1)+1]:
    effect.type==='splitter'?[params.lowOut??0,params.midOut??0,params.highOut??0]:undefined
  if(!ids)return empty
  const sends=auxiliary(row),taps:Return[]=[]
  for(const [i,id] of ids.entries()){
    const insert=sends[Math.round(id)-1]
    if(insert!==undefined)taps.push({bus:i+1,insert})
  }
  return taps
}
