import { MAX_EFFECT_SLOTS, isEffectSlot } from './slotCount'
import { canRoute, routingPlan } from './audioRouting'
import { decodeTarget, fxTarget, swapTargets } from './automation'
import { clamp, type Channel, type Insert, type Project } from './model'
import { effects } from './project'
import { nativeEnabled, nativeFxEnabled } from './unitNative'

export type Point={x:number;y:number}
export type Port='input'|'main'|'send'
export type RouteSource={channel:string}|{insert:number;send:boolean}
export type PatchNode=Point & {
  id:string; label:string; kind:'channel'|'insert'|'fx'|'output'; bus:number; slot?:number; source?:string
  dim:boolean; active:boolean
}
export type Cable={
  id:string; from:string; to:string; output:'main'|'send'; level:number; serial:boolean; dim:boolean
  source?:RouteSource; target:number
}
export type Graph={nodes:Map<string,PatchNode>; wires:Cable[]; first:Map<number,string>}
export const size={w:138,h:52,gap:46,row:72}
export const busId=(n:number)=>'bus:'+n
export const fxId=(n:number,slot:number)=>'fx:'+n+':'+slot
export const channelId=(id:string)=>'ch:'+id
export const wireId=(source:RouteSource,target:number)=>'channel' in source?
  'out:'+source.channel:(source.send?'send:':'route:')+source.insert+':'+target

// Kits and split-key instruments need not have a voice at middle C.
export function auditionNote(channel:Channel) {
  if(channel.drum) {
    const {pads}=channel.drum
    const solo=pads.some(p=>p.solo)
    for(const pad of pads) {
      if(!pad.volume || pad.muted || (solo&&!pad.solo))continue
      const layer=pad.layers.find(l=>l.volume && (l.voice!=='sample' || l.sample))
      if(layer)return {pitch:pad.pitch,velocity:clamp(107,layer.min,layer.max)/127}
    }
  } else if(channel.font) {
    const zones=channel.font.zones.filter(z=>z.volume && z.velMax)
    const zone=zones.find(z=>z.low<=60&&z.high>=60)??zones[0]
    if(zone)return {pitch:clamp(60,zone.low,zone.high),velocity:clamp(107,zone.velMin,zone.velMax)/127}
  }
  return {pitch:channel.sampler?.root??60,velocity:.84}
}

export function routingIssue(p:Project,source:RouteSource,target:number):string|undefined {
  if(!p.inserts[target])return 'Choose an existing mixer input.'
  if('channel' in source) {
    if (!p.channels.some(c=>c.id===source.channel))return 'This channel is no longer available.'
  } else {
    const {insert,send}=source
    const from=p.inserts[insert]
    if(!from || !insert)return 'Master is connected directly to the audio output.'
    if(!canRoute(p.inserts,insert,target))return 'This connection would cause feedback.'
    if(send && !from.noOutput && (from.route??0)===target)return 'The main output already feeds this input.'
    if(send && from.sends?.some(s=>s.insert===target))return 'A send to this input already exists.'
  }
  // AudioMixer validates only paths reachable from actual channel inputs.
  const count=p.inserts.reduce((sum,t)=>sum+(t.sends?.length??0),p.inserts.length)
  if (count>8192) {
    const trial={...p,inserts:p.inserts.slice(),channels:p.channels.slice()}
    if ('channel' in source) {
      const index=p.channels.findIndex(c=>c.id===source.channel)
      trial.channels[index]={...p.channels[index]!,insert:target}
    } else {
      trial.inserts[source.insert]={...p.inserts[source.insert]!}
      writeOutput(trial.inserts[source.insert]!,target,source.send)
    }
    const plan=routingPlan(trial.inserts,channelSources(trial))
    let active=0
    for(const index of plan.used)active+=plan.edges[index]!.length
    if(active>8192)return 'This would exceed 8,192 active mixer connections.'
  }
}

function writeOutput(from:Insert,target:number,send:boolean) {
  if (send)from.sends=[...(from.sends??[]),{insert:target,amount:.5}]
  else {
    delete from.noOutput
    from.route=target
    from.sends=from.sends?.filter(s=>s.insert!==target)
  }
}

export function connect(p:Project,source:RouteSource,target:number) {
  if(routingIssue(p,source,target))return false
  if('channel' in source)p.channels.find(c=>c.id===source.channel)!.insert=target
  else writeOutput(p.inserts[source.insert]!,target,source.send)
  return true
}
export function adjustSend(p:Project,from:number,to:number,amount?:number) {
  const node=p.inserts[from]
  if(!node)return
  const send=node.sends?.find(s=>s.insert===to)
  if(send && amount!==undefined)send.amount=clamp(amount,0,1.25)
  else if(send)node.sends=node.sends?.filter(s=>s.insert!==to)
}
export function emptySlot(track:Insert) {
  for(let i=0;i<MAX_EFFECT_SLOTS;i++)if(!track.effects[i])return i
  return -1
}
export function moveSlot(p:Project,from:number,slot:number,to:number,index:number) {
  const origin=p.inserts[from],target=p.inserts[to]
  if(!origin || !target || !origin.effects[slot] || !isEffectSlot(index))return false
  if (from!==to && target.effects[index])return false
  while(target.effects.length<=index)target.effects.push(null)
  const effect=origin.effects[slot]!
  origin.effects[slot]=target.effects[index]??null
  target.effects[index]=effect
  if(from===to)swapTargets(p,from,slot,index)
  else for(const t of [...p.controllers??[],...p.patterns.flatMap(a=>a.events??[]),...p.automation,...p.alternates?.flatMap(a=>a.automation)??[],...p.links??[]]) {
    if('source' in t&&'slot' in t&&(!('channel' in t)||!t.channel)&&t.source===from&&t.slot===slot){t.source=to;t.slot=index}
    if(t.insert!==from)continue
    const d=decodeTarget(t.target)
    if(d?.kind==='effect'&&d.slot===slot&&d.effect===effect.type) {
      t.insert=to
      t.target=fxTarget(index,d.effect,d.key)
    }
  }
  return true
}

export function portPosition(n:Point & {kind:PatchNode['kind'];bus:number},port:Port):Point {
  const two=n.kind==='insert' && !!n.bus
  return {x:n.x+(port==='input'?0:size.w),y:n.y+(port==='input'||!two?size.h/2:port==='send'?38:14)}
}
export function curve(a:Point,b:Point) {
  const dx=Math.max(24,Math.abs(b.x-a.x)*.46)
  return 'M'+a.x+' '+a.y+'C'+(a.x+dx)+' '+a.y+' '+(b.x-dx)+' '+b.y+' '+b.x+' '+b.y
}

// Keep the fader at the right of its FX chain. Inputs and other buses then
// connect to the first slot, just as they do in AudioMixer.
function channelSources(p:Project) {
  const tracks=p.channels.map(c=>c.insert)
  for(const channel of p.channels)for(const output of channel.native?.outputs??[])
    if(p.inserts[output.insert])tracks.push(output.insert)
  return tracks
}
export function patchGraph(p:Project,showAll:boolean,pinned:ReadonlySet<number>):Graph {
  const plan=routingPlan(p.inserts,channelSources(p))
  const soloChannel=p.channels.some(c=>c.solo)
  const visible=new Set(plan.used)
  p.inserts.forEach((t,i)=>{
    if(showAll || pinned.has(i) || t.effects.some(Boolean) || t.sends?.length || t.route || t.noOutput || t.solo ||
      t.name!==('Insert '+i) || t.pan || t.volume!==1 || t.muted)visible.add(i)
  })
  for (const i of visible)for (const edge of plan.edges[i]!)visible.add(edge.insert)
  const nodes=new Map<string,PatchNode>()
  const wires:Cable[]=[]
  const first=new Map<number,string>()
  const sourceRows=p.inserts.map(()=>[] as number[])
  const incoming=p.inserts.map(()=>0)
  const depths=p.inserts.map(()=>1)
  const layers=new Map<number,number[]>()
  const col=size.w+size.gap

  // MIDI channels are source modules. Keep channels feeding the same bus adjacent.
  const channels=[...p.channels].sort((a,b)=>a.insert-b.insert)
  channels.forEach((c,index)=>{
    const y=index*size.row
    const id=channelId(c.id)
    const dim=c.muted || (soloChannel&&!c.solo) || !plan.inputs.has(c.insert)
    nodes.set(id,{id,kind:'channel',label:c.name,bus:c.insert,source:c.id,x:0,y,active:!c.muted,dim})
    sourceRows[c.insert]!.push(y)
    for(const output of c.native?.outputs??[])sourceRows[output.insert]?.push(y)
  })
  for(const i of visible)for(const edge of plan.edges[i]!)incoming[edge.insert]!++
  const ready=[...visible].filter(i=>!incoming[i]).sort((a,b)=>a-b)
  let maxDepth=1
  for(const i of ready) {
    const level=depths[i]!
    const layer=layers.get(level)??[]
    layer.push(i)
    layers.set(level,layer)
    maxDepth=Math.max(maxDepth,level)
    for (const edge of plan.edges[i]!) {
      const j=edge.insert
      depths[j]=Math.max(depths[j]!,level+1)
      incoming[j]=incoming[j]!-1
      if(incoming[j]===0)ready.push(j)
    }
  }
  let column=1
  for(let depth=1;depth<=maxDepth;depth++) {
    const layer=layers.get(depth)??[]
    const width=layer.reduce((max,i)=>Math.max(max,p.inserts[i]!.effects.filter(Boolean).length+1),1)
    const middle=(i:number)=>{
      const rows=sourceRows[i]!
      return rows.length?rows.reduce((sum,y)=>sum+y,0)/rows.length:Infinity
    }
    layer.sort((a,b)=>(middle(a)-middle(b)) || a-b)
    let last=-size.row
    for(const i of layer) {
      const info=p.inserts[i]!
      const desired=middle(i)
      const y=last=Math.max(last+size.row,Number.isFinite(desired)?desired:0)
      const x=(column+width-1)*col
      const dim=info.muted || !plan.audible.has(i)
      const id=busId(i)
      nodes.set(id,{id,kind:'insert',label:info.name,bus:i,x,y,dim,active:!info.muted})
      let next=id,offset=0
      for(let k=info.effects.length-1;k>=0;k--) {
        const effect=info.effects[k]
        if (!effect)continue
        const fx=fxId(i,k)
        nodes.set(fx,{id:fx,kind:'fx',label:effect.name??effect.native?.name??effects[effect.type],bus:i,slot:k,x:x-col*(++offset),y,
          dim:dim||!effect.enabled,active:effect.enabled})
        wires.push({id:'serial:'+fx,from:fx,to:next,target:i,output:'main',level:1,serial:true,dim})
        next=fx
      }
      first.set(i,next)
      for(const edge of plan.edges[i]!)sourceRows[edge.insert]!.push(y)
    }
    column+=width
  }
  const master=nodes.get(busId(0))!
  nodes.set('output',{id:'output',kind:'output',label:'Audio output',bus:0,x:column*col,y:master.y,dim:master.dim,active:master.active})
  wires.push({id:'monitor',from:master.id,to:'output',target:0,output:'main',serial:true,level:1,dim:master.dim})
  for(const c of channels) {
    const source={channel:c.id}
    const from=channelId(c.id)
    wires.push({id:wireId(source,c.insert),from,to:first.get(c.insert)!,source,target:c.insert,output:'main',
      serial:false,level:1,dim:nodes.get(from)!.dim})
    for(const {bus,insert} of c.native?.outputs??[])if(first.has(insert))
      wires.push({id:'aux:'+from+':'+bus,from,to:first.get(insert)!,target:insert,output:'main',serial:true,level:1,
        dim:!nativeEnabled(c.native!)||c.muted||(soloChannel&&!c.solo)||!plan.inputs.has(insert)})
  }
  for(const i of visible) {
    const from=busId(i)
    const bus=p.inserts[i]!
    bus.effects.forEach((fx,k)=>{
      if(!fx?.native?.outputs)return
      const from=fxId(i,k)
      for(const out of fx.native.outputs)if(first.has(out.insert)&&bus.sends?.some(s=>s.insert===out.insert&&s.amount===0))
        wires.push({id:'aux:'+from+':'+out.bus,from,to:first.get(out.insert)!,target:out.insert,output:'main',
          level:fx.mix,serial:true,dim:!!bus.bypass||!nativeFxEnabled(fx.native)||nodes.get(from)!.dim||!plan.audible.has(out.insert)})
    })
    plan.edges[i]!.forEach((edge,n)=>{
      const start=bus.noOutput?0:1
      const send=n>=start
      const source={insert:i,send}
      const level=send ? bus.sends![n-start]!.amount : 1
      wires.push({id:wireId(source,edge.insert),from,to:first.get(edge.insert)!,source,target:edge.insert,
        output:send?'send':'main',level,serial:false,dim:nodes.get(from)!.dim || !edge.amount})
    })
  }
  return {nodes,wires,first}
}

// A single reverse walk identifies every target that can feed this bus. The
// actual mutation still goes through canRoute with the current project.
export function blockedBuses(inserts:Insert[],source:number) {
  const incoming=inserts.map(()=>[] as number[])
  inserts.forEach((node,i)=>{
    if(!i)return
    if(!node.noOutput)incoming[node.route??0]!.push(i)
    for (const send of node.sends??[])incoming[send.insert]!.push(i)
  })
  const blocked=new Set([source])
  for (const i of blocked)for (const next of incoming[i]!)blocked.add(next)
  return blocked
}

export function downstreamBuses(inserts:Insert[],target:number) {
  const blocked=new Set([target])
  for (const index of blocked) {
    if (!index)continue
    const t=inserts[index]!
    if(!t.noOutput)blocked.add(t.route??0)
    for (const send of t.sends??[])blocked.add(send.insert)
  }
  return blocked
}

export function traceModule(scene:Graph,id:string) {
  const active=new Set([id])
  const inputs=new Map<string,Cable[]>(),outputs=new Map<string,Cable[]>()
  for (const wire of scene.wires) {
    if(!inputs.has(wire.to))inputs.set(wire.to,[])
    if(!outputs.has(wire.from))outputs.set(wire.from,[])
    inputs.get(wire.to)!.push(wire)
    outputs.get(wire.from)!.push(wire)
  }
  for (const map of [inputs,outputs]) {
    const queue=new Set([id])
    for (const current of queue)for (const wire of map.get(current)??[]) {
      const next=map===inputs?wire.from:wire.to
      active.add(wire.id)
      active.add(next)
      queue.add(next)
    }
  }
  return active
}
