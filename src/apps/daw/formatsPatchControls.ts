import { MAX_EFFECT_SLOTS } from './slotCount'
import { activeTarget, controllable, controllerLimit, setController } from './automation'
import { mixerOutputs } from './controllerPorts'
import { compileFormula } from './formula'
import { isValidEffect } from './fx'
import { safeName } from './formatsBinary'
import { patchParameter } from './formatsFlAutomation'
import { readEffect } from './formatsFlEffects'
import { readNoteController } from './formatsNoteController'
import type { Patch, PatchControl } from './formatsPatcher'
import type { VfxOutput } from './formatsVfx'
import { makeChannel, makeInsert, type Channel, type ControllerOutput, type Effect, type Project } from './model'
import { noteOutputs } from './noteController'
import { branchLimit } from './routingLayers'
import { surfaceKey } from './surface'

type Limits={modules:number;controls:number}
type Location={insert:number;slot:number}
type Wire=PatchControl&{output:ControllerOutput}

const standalone=/^(?:Control Surface|Fruity (?:X-Y(?:-Z)?|Formula) Controller)$/i
const noteModule=/^Fruity (Keyboard|Envelope) Controller$/i
const portKey=(w:PatchControl)=>w.to+':'+w.parameter

// Follow incoming modulation from audible instruments and effects. A large
// preset can contain inactive control banks with no path to the audio output.
// Preserve socket numbers, not the order of the controls in the display.
export function patchControls(g:Patch,p:Project,fx:Map<number,Effect>,voices:Map<number,Channel>,
    notes:Map<number,VfxOutput>,routes:Map<Channel,VfxOutput>,channels:Channel[],index:number,first:number,
    name:string,budget:Limits,freeEffects:number,replace:boolean,warnings:Set<string>) {
  const incoming=new Map<number,PatchControl[]>()
  const used=new Set<string>(),ambiguous=new Set<string>()
  for(const wire of g.modulation??[]) {
    const key=portKey(wire)
    if(used.has(key))ambiguous.add(key)
    used.add(key)
    let list=incoming.get(wire.to)
    if(!list)incoming.set(wire.to,list=[])
    list.push(wire)
  }

  const targets=new Set([...fx.keys(),...voices.keys()])
  const extras=new Map<number,Effect>(),detectors=new Map<number,Channel>()
  const attempted=new Set<number>()
  const wires:Wire[]=[]
  const spare=Math.max(0,Math.min(freeEffects,MAX_EFFECT_SLOTS*(501-first)))
  const limit=Math.min(branchLimit+1,512-p.channels.length+(replace?1:0))
  const maxLinks=controllerLimit-(p.controllers?.length??0)
  const probe=makeInsert(0)
  const project={...p,inserts:[probe],channels:[...voices.values()]}
  function parameter(w:PatchControl) {
    const f=fx.get(w.to)??extras.get(w.to)
    const ch=voices.get(w.to)
    probe.effects[0]=f??null
    if(!f&&!ch)return
    const target=patchParameter(project,ch??{insert:0,slot:0},w.parameter)
    if(target&&controllable(target)&&(ch||activeTarget(project,target)))return target
  }
  function decode(id:number) {
    if(attempted.has(id)||fx.has(id)||voices.has(id))return
    attempted.add(id)
    const m=g.modules.get(id)
    if(!m||!m.mix||(!standalone.test(m.name)&&!noteModule.test(m.name)))return
    if(budget.modules<=0)return
    --budget.modules
    const v=new DataView(m.data.buffer,m.data.byteOffset,m.data.byteLength)
    if(noteModule.test(m.name)){
      const route=notes.get(id)
      if(!route||channels.length+detectors.size>=limit)return
      const c=readNoteController(m.name,v)
      if(!c)return
      const ch=makeChannel(c.kind,safeName(name+' · '+(m.label||m.name)),index)
      ch.controller=c
      ch.source=m.name
      detectors.set(id,ch)
      routes.set(ch,route)
      return
    }
    if(extras.size>=spare)return
    let f:Effect|undefined
    try {
      f=readEffect(m.name,v,p.bpm)
      if(!f||!isValidEffect(f))return
      if(f.type==='formula')compileFormula(f.formula??'a+b+c')
    } catch {return}
    const size=Object.values(f.maps??{}).reduce((sum,a)=>sum+a.length,0)+(f.surface?.items.length??0)
    if(size>budget.controls)return
    budget.controls-=size
    extras.set(id,f)
  }

  for(const id of targets) {
    for(const w of incoming.get(id)??[]) {
      if(wires.length>=maxLinks)break
      if(w.gain!==1||ambiguous.has(portKey(w))||!parameter(w))continue
      decode(w.from)
      const f=fx.get(w.from)??extras.get(w.from)
      const detector=detectors.get(w.from)
      const ports=mixerOutputs(f)
      const output=detector?noteOutputs(detector.voice)[w.port]:
        f?.type==='surface'?ports.find(v=>v===surfaceKey(w.port)):ports[w.port]
      if(!output)continue
      wires.push({...w,output})
      if(f)targets.add(w.from)
    }
  }
  const linked=new Set(wires.map(w=>w.from))
  for(const [id,ch] of detectors)if(linked.has(id))channels.push(ch)
  const ordered=[...extras].filter(([id])=>linked.has(id)).reverse()
  ordered.sort(([,a],[,b])=>Number(b.type==='surface')-Number(a.type==='surface'))
  const strips=Array.from({length:Math.ceil(ordered.length/MAX_EFFECT_SLOTS)},(_,i)=>{
    const s=makeInsert(first+i)
    s.name=safeName(name+' · Controls'+(i?' '+(i+1):''))
    return s
  })
  ordered.forEach(([,f],i)=>strips[Math.floor(i/MAX_EFFECT_SLOTS)]!.effects[i%MAX_EFFECT_SLOTS]=f)
  const surface=ordered[0]?.[1].type==='surface'?{insert:first,slot:0}:undefined
  const missing=(g.modulation?.length??0)-wires.length
  if(missing)warnings.add('Restored '+wires.length+' Patcher control links. '+missing+' unsupported or overlapping links were skipped.')
  if(g.skipped)warnings.add('Some Patcher sockets, secondary audio ports or note routes were omitted.')
  const exposed=new Map<number,{owner:Channel|Effect;parameter:number}>()
  for(const [index,{module,parameter}] of g.exposed??[]){
    const owner=voices.get(module)??fx.get(module)??extras.get(module)
    if(owner&&!used.has(module+':'+parameter))exposed.set(index,{owner,parameter})
  }
  return {surface,exposed,extra:ordered.map(([,f])=>f),install(d:Project) {
    if(!wires.length)return
    d.inserts.push(...strips)
    const positions=new Map<Effect,Location>()
    d.inserts.forEach((strip,insert)=>strip.effects.forEach((f,slot)=>{if(f)positions.set(f,{insert,slot})}))
    const location=(id:number)=>positions.get((fx.get(id)??extras.get(id))!)
    for(const wire of wires) {
      const owner=voices.get(wire.to)??location(wire.to)
      const channel=detectors.get(wire.from)
      const source=channel?{insert:0,slot:0}:location(wire.from)
      if(!owner||!source)continue
      const t=patchParameter(d,owner,wire.parameter)
      if(t)setController(d,t,{source:source.insert,slot:source.slot,output:wire.output,channel:channel?.id})
    }
  }}
}
