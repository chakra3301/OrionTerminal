import { controls } from './fx'
import { isSend, isUnrouted, sendTarget, isValidRouting, sidechainSources } from './audioRouting'
import { auxiliary, differenceOutputs } from './mixerReturns'
import { mixerOrder } from './mixerTools'
import type { Insert, Project } from './model'

const incoming=['sidechain','modBus','carrierBus']
const outgoing=['sendBus','lowOut','midOut','highOut','sendOut']

type Patch={at:number;slot:number;key:string;value:number}
const same=(i:number)=>i

// FL's input selectors address the sorted list of connected buses. Track
// numbers can change without the referenced source changing, and vice versa.
function remap(changes:Patch[],row:Insert,at:number,before:number[],after:number[],keys:string[],index=same){
  if(before.length===after.length&&before.every((n,i)=>after[i]===index(n)))return
  for(const [slot,fx] of row.effects.entries()){
    if(!fx?.params)continue
    for(const key of keys){
      const previous:number|undefined=fx.params[key]
      if(previous===undefined||key==='diff'&&fx.type!=='stereoshaper')continue
      const base=key==='sendBus'?0:1
      const position:number=Math.round(previous)-base
      const old:number=key==='diff'&&before.length?Math.min(before.length-1,position):position
      const original=before[old]
      if(original===undefined&&after[old]===undefined)continue
      const spec=controls(fx.type,fx.amount)[key]
      if(!spec)continue
      if(original===undefined)return 'This routing would activate an unused sidechain or return on '+row.name+'.'
      const next=after.indexOf(index(original))
      if(next<0||next+base>spec.max)return 'This move would place a sidechain or return outside the effect’s supported range.'
      if(next!==position)changes.push({at,slot,key,value:next+base})
    }
  }
}

// Copy only outgoing audio routes. Existing inputs can feed the clone’s
// detectors through a zero-level send, without doubling their audio level.
// Every new edge projects onto a valid original connection, even if just
// one endpoint is included in the copied bank.
export function cloneBusRoutes(rows:Insert[],copies:Map<number,number>){
  const index=(i:number)=>copies.get(i)??i
  const original=sidechainSources(rows)
  const next=rows.map(row=>({...row}))
  for(const [from,to] of copies){
    const strip=rows[from]!
    next[to]={...strip,route:index(strip.route??0)||undefined,sends:strip.sends?.map(s=>({...s,insert:index(s.insert)}))}
  }
  let extra=0
  const changed=new Set<number>()
  for(const [from,to] of copies){
    const inputs=original[from]!
    const row=rows[from]!
    const wanted=new Set<number>()
    for(const fx of row.effects){
      if(fx?.native?.sidechain)wanted.add(fx.native.sidechain.insert)
      for(const key of incoming){
        const input=inputs[Math.round(fx?.params?.[key]??0)-1]
        if(input!==undefined)wanted.add(input)
      }
    }
    for(const id of inputs)if(!copies.has(id)&&(wanted.has(id)||rows[id]!.sends?.some(s=>s.insert===from&&!s.amount))){
      const src=next[id]!
      src.sends=[...src.sends??[],{insert:to,amount:0}]
      changed.add(id)
      extra++
    }
  }
  if(!isValidRouting(next))return 'The selected routes would cause feedback or duplicate a mixer path.'
  const modified=sidechainSources(next)
  const patches:Patch[]=[]
  for(const [i,source] of rows.entries()){
    if(!source.effects.some(fx=>fx?.params))continue
    for(const target of [i,copies.get(i)]){
      if(target===undefined)continue
      const mapper=target===i?same:index
      const issue=remap(patches,source,target,original[i]!,modified[target]!,incoming,mapper)||
        remap(patches,source,target,auxiliary(source),auxiliary(next[target]!),outgoing,mapper)||
        remap(patches,source,target,differenceOutputs(source),differenceOutputs(next[target]!),['diff'],mapper)
      if(issue)return issue+' Disable routing to copy only the main outputs.'
    }
  }
  function apply(p:Project){
    for(const id of changed)p.inserts[id]!.sends=next[id]!.sends?.map(s=>({...s}))
    for(const [from,to] of copies){
      const strip=p.inserts[to]!
      strip.sends=next[to]!.sends?.map(s=>({...s}))
      for(const [slot,fx] of strip.effects.entries()){
        const original=rows[from]!.effects[slot]?.native
        if(!fx?.native||!original)continue
        if(original.sidechain)fx.native.sidechain={...original.sidechain,insert:index(original.sidechain.insert)}
        fx.native.outputs=original.outputs?.map(s=>({...s,insert:index(s.insert)}))
      }
    }
    for(const {at,slot,key,value} of patches)p.inserts[at]!.effects[slot]!.params![key]=value
  }
  return {extra,apply}
}

// Moving a bank of tracks never permutes Master or crosses a dock. Keep the
// input and auxiliary send numbers pointing at their original audio buses.
export function moveBuses(rows:Insert[],selected:number[],amount:-1|1){
  const groups=mixerOrder(rows)
  const ids=rows.map((_,i)=>i)
  const picked=new Set(selected)
  for(const indices of [groups.left,groups.middle,groups.right]){
    const moved=indices.slice()
    let i=amount===1?moved.length-2:1
    for(;i>=0&&i<moved.length;i-=amount){
      const j=i+amount,a=moved[i]!,b=moved[j]!
      if(picked.has(a)&&!picked.has(b)){moved[j]=a;moved[i]=b}
    }
    for(const [k,from] of moved.entries())ids[from]=indices[k]!
  }
  if(ids.every((v,i)=>i===v))return
  const index=(i:number)=>ids[i]??i
  const detectors=sidechainSources(rows)
  const patches:Patch[]=[]
  for(const [at,t] of rows.entries()){
    if(!t.effects.some(fx=>fx?.params))continue
    const sorted=(numbers:number[])=>numbers.map(index).sort((a,b)=>a-b)
    const returns=auxiliary(t),outputs=differenceOutputs(t)
    const issue=remap(patches,t,at,detectors[at]!,sorted(detectors[at]!),incoming,index)||
      remap(patches,t,at,returns,sorted(returns),outgoing,index)||
      remap(patches,t,at,outputs,sorted(outputs),['diff'],index)
    if(issue)return issue
  }
  function apply(p:Project){
    const map=(t:{insert:number})=>{
      t.insert=index(t.insert)
      if(!('target' in t)||typeof t.target!=='string')return
      if(isUnrouted(t.target))t.target='unrouted:'+index(Number(t.target.slice(9)))
      else if(isSend(t.target))
        t.target=sendTarget(index(Number(t.target.slice(5))))
    }
    const inserts=p.inserts.slice()
    for(const {at,slot,key,value} of patches)inserts[at]!.effects[slot]!.params![key]=value
    for(const [i,t] of inserts.entries()){
      p.inserts[index(i)]=t
      if(index(i)!==i&&t.name==='Insert '+i)t.name='Insert '+index(i)
      if(t.route!==undefined)t.route=index(t.route)
      t.sends?.forEach(map)
      for(const fx of t.effects){
        if(fx?.native?.sidechain)map(fx.native.sidechain)
        fx?.native?.outputs?.forEach(map)
      }
    }
    for(const c of p.channels){
      map(c)
      c.native?.outputs?.forEach(map)
    }
    p.links?.forEach(map)
    for(const link of p.controllers??[]){map(link);link.source=index(link.source)}
    for(const song of [p,...p.alternates??[]]){
      for(const t of Object.values(song.tracks??{}))if(t.insert!==undefined)t.insert=index(t.insert)
      song.automation.forEach(map)
    }
    for(const a of p.patterns)a.events?.forEach(map)
  }
  return {index,apply}
}
