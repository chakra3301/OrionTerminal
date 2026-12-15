import { isEffectSlot } from './slotCount'
import type { Insert, SendParameter } from './model'

export function isSend(key:string):key is SendParameter {
  return /^send:(0|[1-9]\d{0,2})$/.test(key)&&Number(key.slice(5))<=500
}
export function isUnrouted(target:string):target is `unrouted:${number}` {
  return target.startsWith('unrouted:')&&isSend('send:'+target.slice(9))
}
export const sendTarget=(to:number):SendParameter=>'send:'+to as SendParameter
export function sendValue(source:Insert,to:number) {
  if(!source.noOutput&&(source.route??0)===to)return 1
  return source.sends?.find(link=>link.insert===to)?.amount
}
// A unity main output in Orion and an explicit send in FL share the
// same controller. Keep every sidechain connected when moving its knob.
export function setSend(source:Insert,to:number,value:number) {
  const amount=Math.max(0,Math.min(1.25,value))
  const link=source.sends?.find(s=>s.insert===to)
  if(link)link.amount=amount
  else if(!source.noOutput&&(source.route??0)===to&&amount!==1){
    delete source.route
    source.noOutput=true
    ;(source.sends??=[]).push({insert:to,amount})
  }
}

type Link = {insert: number; amount: number}

function validIndex(inserts: Insert[], index: number) {
  return Number.isInteger(index) && index >= 0 && index < inserts.length
}

// Adding a path is safe iff its destination cannot already reach its source.
// Zero-level sends still count since the next fader adjustment can activate them.
export function canRoute(inserts: Insert[], from: number, to: number): boolean {
  if (!from || !validIndex(inserts, from) || !validIndex(inserts, to)) return false
  const destinations = new Set([to])
  for (const i of destinations) {
    if (i === from) return false
    if (!i) continue
    const node = inserts[i]
    if (!node) return false
    if(!node.noOutput)destinations.add(node.route ?? 0)
    for (const send of node.sends ?? []) destinations.add(send.insert)
  }
  return true
}

function graph(inserts: Insert[]): Link[][] | undefined {
  if (!Array.isArray(inserts) || !inserts.length) return
  const edges: Link[][] = []
  const incoming = new Uint32Array(inserts.length)
  for (let i = 0; i < inserts.length; ++i) {
    const node = inserts[i]
    if (!node || typeof node !== 'object') return
    const sends = node.sends === undefined ? [] : node.sends
    if(node.noOutput!==undefined&&typeof node.noOutput!=='boolean')return
    if(node.noOutput&&(!i||node.route!==undefined))return
    if (!Array.isArray(sends) || sends.length >= inserts.length) return
    if (!i) {
      if (node.route !== undefined || sends.length) return
      edges.push([])
      continue
    }
    const main = node.route === undefined ? 0 : node.route
    if (!validIndex(inserts, main)) return
    const outputs = node.noOutput ? sends.slice() : [{insert: main, amount: 1}, ...sends]
    const seen = new Set<number>()
    for (const output of outputs) {
      if (!output || !validIndex(inserts, output.insert) || seen.has(output.insert)) return
      if (!Number.isFinite(output.amount) || output.amount < 0 || output.amount > 1.25) return
      seen.add(output.insert)
      incoming[output.insert] = incoming[output.insert]! + 1
    }
    edges.push(outputs)
  }
  // Topological elimination also checks disconnected and muted subgraphs.
  const roots = edges.map((_, i) => i).filter(i => !incoming[i])
  for (const i of roots) {
    for (const {insert} of edges[i]!) {
      incoming[insert] = incoming[insert]! - 1
      if (incoming[insert] === 0) roots.push(insert)
    }
  }
  return roots.length === inserts.length ? edges : undefined
}

export function isValidRouting(inserts: Insert[]): boolean {
  return !!graph(inserts)
}

export function routingPlan(inserts: Insert[], sources: number[]) {
  const edges = graph(inserts)
  if (!edges) throw new Error('Invalid mixer routing. Check for feedback loops or duplicate paths.')
  const used = new Set([0, ...sources])
  for (const i of used) for (const edge of edges[i]!) used.add(edge.insert)
  const solos = inserts.map((_, i) => i).filter(i => i > 0 && inserts[i]!.solo)
  // An isolated path must remain silent even under send automation.
  const blocked=new Set<string>()
  if (!solos.length) return {used, inputs: used, audible: used, edges, blocked}

  // Solo on a return bus must hear its inputs through that return only.
  // Conversely, soloing a source keeps its downstream effects but silences
  // unrelated sources, even those feeding a shared downstream insert.
  const feeders = inserts.map(() => [] as number[])
  edges.forEach((outputs, from) => {
    for (const output of outputs) feeders[output.insert]!.push(from)
  })
  const inputs = new Set(solos)
  const returns = new Set(solos)
  for (const i of inputs) for (const from of feeders[i]!) inputs.add(from)
  for (const i of returns) for (const edge of edges[i]!) returns.add(edge.insert)
  edges.forEach((outputs, i) => {
    if (returns.has(i)) return
    edges[i] = outputs.map(edge => {
      if(inputs.has(edge.insert))return edge
      blocked.add(i+'>'+edge.insert)
      return {...edge, amount: 0}
    })
  })
  return {used, inputs, audible: new Set([...inputs, ...returns]), edges, blocked}
}

// Detector numbers follow the order of connected mixer tracks, even when a
// generator is muted, a send is at zero or only one stem is being rendered.
export function sidechainSources(inserts:Insert[]) {
  const sources=inserts.map(()=>[] as number[])
  for(let i=1;i<inserts.length;i++) {
    const row=inserts[i]!
    if(!row.noOutput)sources[row.route??0]?.push(i)
    for(const s of row.sends??[])sources[s.insert]?.push(i)
  }
  return sources
}

export function addSidechain(inserts:Insert[],from:number,to:number,slot?:number) {
  if(!canRoute(inserts,from,to))return
  const src=inserts[from]!,dest=inserts[to]!
  if(!src.noOutput&&(src.route??0)===to)return
  const sources=sidechainSources(inserts)[to]!
  const index=1+sources.filter(s=>s<from).length
  if(slot!==undefined&&(index>125||!isEffectSlot(slot)||dest.effects[slot]))return
  const existing=src.sends?.find(s=>s.insert===to)
  if(existing)existing.amount=0
  else (src.sends??=[]).push({insert:to,amount:0})
  if(slot!==undefined) {
    while(dest.effects.length<=slot)dest.effects.push(null)
    dest.effects[slot]={type:'limiter',enabled:true,mix:1,amount:.5,params:{
      native:1,sidechain:index,compThreshold:-24,compRatio:6,compAttack:1,compRelease:140,
      compRms:2,limitAttack:0,limitCeiling:-.2,
    }}
  }
  return index
}
