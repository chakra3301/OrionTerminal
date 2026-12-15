import { activeTarget, controllable, decodeTarget, fxTarget, targets, type Target } from './automation'
import { controllerId } from './controllerBus'
import { mixerOutputs, portNames } from './controllerPorts'
import { effects } from './effectNames'
import { controls } from './fx'
import type { InternalLink, Project } from './model'
import { noteOutputs } from './noteController'
import { isPercussion, isPercussionParameter, percussionControls, percussionIndex } from './percussion'
import { busId, channelId, fxId, type Point } from './routingGraph'
import { isSurfaceKey, surfaceLabel } from './surface'

export type Origin=Pick<InternalLink,'channel'|'slot'|'source'|'output'>
export type Output={id:string;name:string;origin:Origin}
export type Input={id:string;name:string;target:Target}
export type Module={
  id:string;insert:number;slot?:number;channel?:string
  name:string;label:string;on:boolean
}
export type ControlNode=Module&Point&{inputs:Input[];outputs:Output[];height:number;rows:number}
export type Connection={id:string;from:string;to:string;link:InternalLink;out:number;input:number}
export const nodeWidth=162
export const step=18
export const parameterY=(n:ControlNode,port:number)=>n.y+39+step*Math.min(port,n.rows-1)
export const controlSource=(o:Origin)=>o.channel?channelId(o.channel):fxId(o.source,o.slot)
export function controlDestination(t:Target) {
  const d=decodeTarget(t.target)
  return d?.kind==='channel'?channelId(d.id):d?.kind==='effect'?fxId(t.insert,d.slot):busId(t.insert)
}

export function moduleList(p:Project){
  const rows=new Map<string,Module>()
  for(const c of p.channels) {
    const id=channelId(c.id)
    rows.set(id,{id,insert:c.insert,channel:c.id,name:c.name,label:'Channel · '+(c.insert||'Master'),on:!c.muted})
  }
  p.inserts.forEach((track,insert)=>{
    const id=busId(insert)
    rows.set(id,{id,insert,name:track.name,label:insert?'Insert '+insert:'Mixer',on:!track.muted})
    track.effects.forEach((f,slot)=>{
      if(!f)return
      const id=fxId(insert,slot)
      rows.set(id,{id,insert,slot,name:f.native?.name??effects[f.type],
        label:(insert||'M')+'.'+(slot+1)+' · '+(f.type==='formula'&&f.formula||track.name),on:f.enabled&&!track.bypass})
    })
  })
  return rows
}

export function inputList(p:Project,m:Module){
  return targets(p,m.insert).flatMap(row=>{
    const target={target:row.target,insert:m.insert}
    if(controlDestination(target)!==m.id||!controllable(target))return []
    return [{id:controllerId(target),name:row.name.split(' · ').at(-1)!,target}]
  })
}

function label(p:Project,target:Target){
  const d=decodeTarget(target.target)
  if(!d)return ''
  if(d.kind==='effect'){
    const f=p.inserts[target.insert]?.effects[d.slot]
    if(f?.type==='surface'&&isSurfaceKey(d.key))return surfaceLabel(f,d.key)
    if(f&&d.key!=='enabled'&&d.key!=='mix')return controls(f.type,f.amount)[d.key]?.name??d.key
  }
  if(d.kind==='channel'&&isPercussionParameter(d.key)){
    const c=p.channels.find(c=>c.id===d.id),i=percussionIndex(d.key)
    if(c&&isPercussion(c.voice)){
      const pad=c.percussion?.pads?.[Math.floor(i/64)]
      return (pad?pad.key+' · ':'')+percussionControls[c.voice][i%64]
    }
  }
  return d.key[0]!.toUpperCase()+d.key.slice(1)
}
export function parameterGraph(p:Project,modules:Map<string,Module>,pins:ReadonlySet<string>,active:Target[],expanded:ReadonlySet<string>,hidden:ReadonlySet<string>=new Set()){
  const nodes=new Map<string,ControlNode>()
  const edges:Connection[]=[]
  const inputs=new Map<string,number>()
  const node=(id:string)=>{
    if(!nodes.has(id)){
      const m=modules.get(id)
      if(!m)return
      const c=m.channel?p.channels.find(ch=>ch.id===m.channel):undefined
      const f=m.slot!==undefined?p.inserts[m.insert]?.effects[m.slot]:undefined
      const outputs:Output[]=(c?noteOutputs(c.voice):mixerOutputs(f)).map(output=>({
        id:id+'|'+output,name:f&&isSurfaceKey(output)?surfaceLabel(f,output):portNames[output]??output,
        origin:{channel:c?.id,source:c?0:m.insert,slot:m.slot??0,output},
      }))
      nodes.set(id,{...m,inputs:[],outputs,x:0,y:0,rows:1,height:56})
    }
    return nodes.get(id)
  }
  const activate=(t:Target)=>{
    const id=controllerId(t)
    if(!inputs.has(id)){
      const m=node(controlDestination(t))
      if(m){
        inputs.set(id,m.inputs.length)
        m.inputs.push({id,name:label(p,t),target:{insert:t.insert,target:t.target}})
      }
    }
    return inputs.get(id)
  }
  for(const id of pins)node(id)
  for(const m of modules.values())if(m.slot!==undefined&&mixerOutputs(p.inserts[m.insert]?.effects[m.slot]).length)node(m.id)
  for(const c of p.channels)if(c.controller)node(channelId(c.id))
  for(const target of active)if(activeTarget(p,target))activate(target)
  for(const link of p.controllers??[]){
    const from=controlSource(link),to=controlDestination(link)
    const out=node(from)?.outputs.findIndex(port=>port.origin.output===link.output)
    const input=activate(link)
    if(out===undefined||out<0||input===undefined)continue
    edges.push({id:controllerId(link),link,from,to,out,input})
  }
  for(const m of nodes.values()){
    // Give a fresh module a ready-to-use input. Extra controls are exposed
    // on demand instead of creating hundreds of empty sockets.
    if(!m.inputs.length&&!hidden.has(m.id)) {
      const fx=m.slot!==undefined?p.inserts[m.insert]?.effects[m.slot]:undefined
      let target:Target['target']|undefined
      if(m.channel)target=`ch:${m.channel}:volume`
      else if(!fx)target='volume'
      else if(fx.type!=='surface')target=fxTarget(m.slot!,fx.type,fx.type==='formula'?'a':fx.type==='peak'?'peakAmount':
        fx.type==='xyctrl'||fx.type==='xyzctrl'?'x':'mix')
      if(target&&controllable({insert:m.insert,target})&&activeTarget(p,{insert:m.insert,target}))activate({insert:m.insert,target})
    }
    const count=Math.max(m.inputs.length,m.outputs.length,1)
    m.rows=expanded.has(m.id)?count:Math.min(6,count)
    m.height=36+step*m.rows
  }
  // Longest-path columns give readable flow even if the source occupies
  // a later mixer slot. Feedback islands are arranged as one final group.
  const fan=new Map<string,string[]>(),indegree=new Map<string,number>(),rank=new Map<string,number>()
  for(const edge of edges) {
    let list=fan.get(edge.from)
    if(!list)fan.set(edge.from,list=[])
    list.push(edge.to)
    indegree.set(edge.to,(indegree.get(edge.to)??0)+1)
  }
  const ready=[...nodes.values()].filter(m=>!indegree.has(m.id))
  for(const m of ready) {
    const i=rank.get(m.id)??0
    for(const to of fan.get(m.id)??[]){
      rank.set(to,Math.max(rank.get(to)??0,i+1))
      const n=indegree.get(to)!-1
      indegree.set(to,n)
      if(n===0)ready.push(nodes.get(to)!)
    }
  }
  const columns=new Map<number,number>()
  const ordered=[...nodes.values()].sort((a,b)=>Number(!fan.has(a.id))-Number(!fan.has(b.id)))
  for(const m of ordered) {
    const col=rank.get(m.id)??(m.outputs.length?0:1)
    m.x=col*(nodeWidth+72)
    m.y=columns.get(col)??0
    columns.set(col,m.y+m.height+28)
  }
  return {nodes,edges}
}

export function traceControl(edges:Connection[],focus:string){
  const all=new Set([focus])
  for(const upstream of [false,true]){
    const visit=new Set([focus])
    const from=upstream?'to':'from',to=upstream?'from':'to'
    for(const id of visit)for(const w of edges)if(w[from]===id){
      visit.add(w[to])
      all.add(w[to])
    }
  }
  return all
}
