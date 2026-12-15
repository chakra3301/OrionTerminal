// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { euclidean, scriptPlan, scriptScore, type ScriptInput, type ScriptMode } from './editorsScript'
import { factoryPrograms, maxSteps, program, readScript, scriptStep, scriptTools, type Script } from './editorsScriptData'
import { updateItems } from './editorsTimeline'
import { parseProject } from './persistence'
import { change, newProject, startHistory, stepNote, travel } from './project'

function score():ScriptInput {
  const project=newProject(),pattern=project.patterns[0]!,channel=project.channels[0]!.id
  pattern.length=16
  pattern.notes=[stepNote(channel,0,60,4,.5),stepNote(channel,0,64,4,.6),stepNote(channel,6,67,2,.8),stepNote(channel,8,72,3,.9)]
  return {project,pattern,notes:pattern.notes,selected:false,channel,root:0,scale:'Major',color:2,follow:true}
}
function render(input:ScriptInput,s:Script) {
  const out=scriptScore(input,s)
  if(typeof out==='string')throw Error(out)
  return out
}
function apply(input:ScriptInput,s:Script,mode:ScriptMode='Replace') {
  const plan=scriptPlan(input,render(input,s),s,mode)
  if(typeof plan==='string')throw Error(plan)
  const h=change(startHistory(input.project),d=>{
    if(plan.created)d.patterns.push(plan.created)
    else updateItems(d,input.pattern.id,plan.next,plan.remove)
  })
  expect(h.error).toBeUndefined()
  expect(travel(h,false).current).toEqual(input.project)
  return parseProject(JSON.parse(JSON.stringify(h.current)))
}
function strip(input:ScriptInput,s:Script) {
  return render(input,s).next.map(n=>({...n,id:undefined,group:undefined}))
}

describe('Piano roll scripts',()=>{
  it('runs every processor and factory chain without mutating the source, with one undo step',()=>{
    const input=score()
    const source=structuredClone(input.project)
    for(const s of [...factoryPrograms,...scriptTools.map(tool=>program(tool,scriptStep(tool)))]) {
      const copy=readScript(JSON.parse(JSON.stringify(s)))
      expect(copy).toEqual(s)
      expect(strip(input,copy)).toEqual(strip(input,s))
      expect(apply(input,copy).patterns[0]!.notes.length).toBeGreaterThan(0)
      expect(input.project).toEqual(source)
    }
  })
  it('distributes pulses evenly, rotates the cycle and handles prime counts without losing a hit',()=>{
    for(let n=1;n<=64;n++)for(let hits=1;hits<=n;hits++) {
      const ring=euclidean(n,hits,n-1)
      const on=ring.flatMap((v,i)=>v?[i]:[])
      expect(on.length).toBe(hits)
      expect(ring[n-1]).toBe(true)
      const intervals=on.map((v,i)=>(on[i+1]??on[0]!+n)-v)
      expect(Math.max(...intervals)-Math.min(...intervals)).toBeLessThanOrEqual(1)
    }
  })
  it('generates rhythms on an empty channel with a pattern meter and a bounded time selection',()=>{
    const input=score()
    input.notes=input.pattern.notes=[]
    input.project.markers=[{id:'meter',name:'Six',color:'#ddccbb',pattern:input.pattern.id,step:0,signature:{numerator:3,denominator:8}}]
    input.range={start:2,end:14}
    const s=program('Meter',scriptStep('Euclidean',{slots:6,pulses:3,pitch:41}))
    const result=render(input,s)
    expect(result.next.map(n=>n.start)).toEqual([2,4,6,8,10,12])
    expect(result.next.every(n=>n.pitch===41&&n.color===2)).toBe(true)
    const next=apply(input,s,'New pattern')
    expect(next.patterns[1]!.notes[0]!.start).toBe(0)
    expect(next.patterns[1]!.length).toBe(12)
  })
  it('applies a filtered chain and protects muted notes, slides and unselected colors',()=>{
    const input=score()
    const c=input.channel
    const extra=[{...stepNote(c,1),muted:true},{...stepNote(c,2),slide:true},{...stepNote(c,3),color:4}]
    input.notes.push(...extra)
    const s=program('Accent',scriptStep('Map levels',{start:100,end:100}))
    Object.assign(s.filter,{soft:60,color:1,every:2})
    const result=render(input,s)
    expect(result.original.map(n=>n.pitch)).toEqual([64,72])
    const next=apply(input,s).patterns[0]!.notes
    for(const n of extra)expect(next).toContainEqual(n)
    expect(next.filter(n=>n.velocity===1).map(n=>n.pitch)).toEqual([64,72])
  })
  it('retains chord timing for humanization, varies by seed and honors bypass',()=>{
    const input=score(),s=program('Humanize',scriptStep('Humanize'))
    const a=strip(input,s)
    expect(a[0]!.start).toBe(a[1]!.start)
    expect(strip(input,{...s,seed:s.seed+1})).not.toEqual(a)
    s.steps[0]!.bypass=true
    expect(render(input,s).next).toEqual(input.notes)
  })
  it('uses key markers for harmonies and layers with independent IDs and groups',()=>{
    const input=score()
    input.notes=input.pattern.notes=[{...input.notes[0]!,rackStep:'rack',group:'one'}]
    input.project.markers=[{id:'minor',name:'Minor',step:0,pattern:input.pattern.id,color:'#bbbbbb',key:{root:0,minor:true}}]
    const s=program('Harmony',scriptStep('Stack'))
    const layer=apply(input,s,'Layer').patterns[0]!.notes
    expect(layer.slice(1).map(n=>n.pitch)).toEqual([60,63,67])
    expect(layer.slice(1).every(n=>n.group!=='one'&&!n.rackStep)).toBe(true)
    expect(layer[0]!.group).toBe('one')
    expect(new Set(layer.map(n=>n.id)).size).toBe(4)
  })
  it('chains chord aware legato with pitched, attenuating repeats and preserves all originals in layer mode',()=>{
    const input=score()
    const s=program('Echo',scriptStep('Play to end',{to:1}),scriptStep('Note repeater',{pitch:12,repeats:2,decay:50}))
    const out=render(input,s)
    expect(out.counts).toEqual([4,12])
    expect(out.next[0]!.length).toBe(6)
    expect(out.next[1]!.length).toBe(6)
    expect(out.next[2]).toMatchObject({pitch:72,velocity:.25})
    expect(apply(input,s,'Layer').patterns[0]!.notes).toHaveLength(16)
  })
  it('rejects oversized chains, unknown operations and malformed preset data before editing',()=>{
    const input=score(),s=program('Bad',scriptStep('Euclidean'))
    expect(()=>readScript({...s,steps:Array(maxSteps+1).fill(s.steps[0])})).toThrow()
    expect(()=>readScript({...s,steps:[{tool:'constructor'}]})).toThrow()
    expect(()=>readScript({...s,steps:[{tool:'Euclidean',values:{pulses:1.2}}]})).toThrow()
    expect(()=>readScript({...s,steps:[{tool:'Humanize',values:JSON.parse('{"__proto__":0}')}]})).toThrow()
    expect(()=>readScript({...s,filter:{every:0}})).toThrow()
    const repeats=program('Loud',...Array.from({length:12},()=>scriptStep('Note repeater',{repeats:16})))
    expect(scriptScore(input,repeats)).toContain('40,000')
  })
})

describe('Script library score operations',()=>{
  it('isolates top and bass voices, including slightly strummed chords',()=>{
    const input=score()
    input.notes[1]!.start=.05
    const top=scriptStep('Extract voice')
    expect(render(input,program('Top',top)).next.map(n=>n.pitch)).toEqual([64,67,72])
    const bottom=scriptStep('Extract voice',{voice:1,octaves:-1})
    expect(render(input,program('Bass',bottom)).next.map(n=>n.pitch)).toEqual([48,55,60])
  })
  it('uses fill interval, velocity, accent and chord cycle on a bounded time range',()=>{
    const input=score()
    input.range={start:0,end:5}
    const operation=scriptStep('Fill each',{source:2,interval:3,accent:2})
    const hits=render(input,program('Fill',operation)).next
    expect(hits).toHaveLength(8)
    expect(hits[0]!.velocity).toBeGreaterThan(hits[2]!.velocity)
    expect(hits.every(n=>n.start+n.length<=5)).toBe(true)
  })
  it('filters by voice and duration before changing the selected level',()=>{
    const input=score(),s=program('Filter',scriptStep('Map levels'))
    s.filter.voice=1
    s.filter.shortest=3
    expect(render(input,s).original.map(n=>n.pitch)).toEqual([64,72])
  })
})
