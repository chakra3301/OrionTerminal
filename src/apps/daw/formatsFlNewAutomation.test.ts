import { describe, expect, it } from 'vitest'
import { exportFlEdits, exportFlp, importSequence, openFlSource } from './formats'
import { emptyProject, makeChannel, makeInsert, type Automation } from './model'
import { chTarget, fxTarget } from './automation'
import { Reader } from './formatsBinary'
import { flEvents } from './formatsFlReader'

function fixture(n:number) {
  const p=emptyProject()
  const c=makeChannel('osc3','Tone',n)
  p.inserts=Array.from({length:n+1},(_,i)=>makeInsert(i))
  p.inserts[n]!.effects[2]={type:'balance',amount:.5,mix:1,enabled:true,params:{pan:0,volume:1}}
  p.channels.push(c)
  p.patterns[0]!.notes.push({id:'a',channel:c.id,velocity:.75,pitch:69,start:0,length:12})
  p.clips.push({id:'clip',pattern:p.patterns[0]!.id,track:0,start:0,length:16})
  p.automation.push(lane('volume','volume',n))
  return exportFlp(p)
}
function lane(id:string,target:Automation['target'],insert:number):Automation {
  return {id,target,insert,points:[{step:0,value:.25,shape:'curve',tension:.5},{step:16,value:.75}],
    clips:[{id:id+'-a',start:2,track:1,length:8,offset:1},{id:id+'-b',start:14,track:1,length:4,muted:true}]}
}

describe('Adding FL automation to a source copy',()=>{
  for(const n of [8,500])it('appends timed rack, effect and mixer links while editing the score in layout '+n,()=>{
    const bytes=fixture(n)
    const {project:p,source}=openFlSource(bytes,'input.flp')
    const newPattern={...p.patterns[0]!,id:'another',name:'Another',notes:[]}
    p.patterns.push(newPattern)
    const pan=lane('new','pan',n)
    const channel=lane('channel',chTarget(p.channels[0]!.id,'pan'),n)
    const effect=lane('effect',fxTarget(2,'balance','volume'),n)
    const global=lane('tempo','tempo',0)
    delete global.clips
    p.automation.push(pan,channel,effect,global)
    const changed=exportFlEdits(source,p)
    expect(new DataView(changed.buffer).getUint16(10,true)).toBe(6)
    expect(new DataView(bytes.buffer).getUint16(10,true)).toBe(2)
    const q=importSequence(changed,'edited.flp').project
    expect(q.channels).toHaveLength(1)
    expect(q.patterns[1]!.name).toBe('Another')
    expect(q.automation).toHaveLength(5)
    for(const target of ['pan','volume',effect.target,chTarget(q.channels[0]!.id,'pan')]){
      const found=q.automation.find(a=>a.target===target)
      expect(found).toMatchObject({insert:n,points:pan.points})
      expect(found!.clips).toMatchObject([{start:2,length:8,offset:1},{start:14,length:4,muted:true}])
    }
    expect(q.automation.find(a=>a.target==='tempo')!.clips).toMatchObject([{start:0,length:16,track:2}])
    p.automation.push(lane('alias','volume',n))
    expect(()=>exportFlEdits(source,p)).toThrow(/existing control link/)
  })

  for(const n of [8,500])it('adds and extends pattern event blocks without altering other records in layout '+n,()=>{
    const {project:p,source}=openFlSource(fixture(n),'input.flp')
    const event=(id:string,target:Automation['target']):Automation=>({id,target,insert:n,points:[
      {step:0,value:.25,shape:'hold'},{step:8,value:.75,shape:'hold'},
    ]})
    const pan=event('pan','pan')
    p.patterns[0]!.events=[pan]
    const b=exportFlEdits(source,p)
    const saved=openFlSource(b,'one.flp')
    const q=saved.project
    expect(q.patterns[0]!.events).toMatchObject([{target:'pan',insert:n,points:pan.points}])
    const ctrl=event('instrument',chTarget(q.channels[0]!.id,'pan'))
    q.patterns[0]!.events!.push(ctrl)
    const fx=event('effect',fxTarget(2,'balance','pan'))
    q.patterns.push({...q.patterns[0]!,id:'added',name:'More events',notes:[],events:[fx,event('more','pan')]})
    const out=exportFlEdits(saved.source,q)
    const r=importSequence(out,'complete.flp').project
    expect(r.patterns[0]!.notes).toHaveLength(1)
    expect(r.patterns[0]!.events).toMatchObject([{target:'pan',points:pan.points},
      {target:chTarget(r.channels[0]!.id,'pan'),points:ctrl.points}])
    expect(r.patterns[1]!.events).toMatchObject([{target:fx.target,points:fx.points},{target:'pan',points:pan.points}])
    expect(r.automation).toMatchObject([{target:'volume',insert:n}])
    p.automation.push(lane('owner','pan',n))
    expect(()=>exportFlEdits(source,p)).toThrow(/existing control link/)
    p.patterns[0]!.events=[event('collision','volume')]
    expect(()=>exportFlEdits(source,p)).toThrow(/New pattern event/)
  })

  it('blocks hidden plugin aliases and out-of-range channel event values',()=>{
    const {project:p,source}=openFlSource(fixture(8),'input.flp')
    const target=fxTarget(2,'balance','pan')
    p.patterns[0]!.events=[{id:'fx',target,insert:8,points:[{step:0,value:.55}]}]
    const bytes=exportFlEdits(source,p)
    const reader=new Reader(bytes)
    reader.take(14)
    const field=[...flEvents(reader)].find(x=>x.id===223)!.view
    field.setInt32(0,-1,true) // an unsupported preroll event
    field.setUint16(4,0,true) // legacy alias for 0x8000
    const saved=openFlSource(bytes,'hidden.flp')
    expect(saved.project.patterns[0]!.events).toBeUndefined()
    saved.project.patterns[0]!.events=p.patterns[0]!.events
    expect(()=>exportFlEdits(saved.source,saved.project)).toThrow(/New pattern event/)
    p.patterns[0]!.events=[{id:'level',target:chTarget(p.channels[0]!.id,'volume'),insert:8,points:[{step:0,value:1}]}]
    expect(()=>exportFlEdits(source,p)).toThrow(/New pattern event/)
  })

  it('disconnects one automation target while preserving the source and every other rack index',()=>{
    const raw=fixture(8)
    const {project:p,source}=openFlSource(raw,'original.flp')
    p.automation.push(lane('pan','pan',8))
    const bytes=exportFlEdits(source,p)
    const fields=(bytes:Uint8Array)=>{
      const reader=new Reader(bytes)
      reader.take(14)
      return [...flEvents(reader)]
    }
    const {project:q,source:linked}=openFlSource(bytes,'with-links.flp')
    q.automation=q.automation.filter(l=>l.target==='pan')
    const edited=exportFlEdits(linked,q)
    const before=fields(bytes),after=fields(edited)
    const rack=(records:typeof after)=>records.filter(e=>[64,234].includes(e.id)).map(e=>e.payload)
    expect(rack(after)).toEqual(rack(before))
    expect(after.filter(e=>e.id===227)).toHaveLength(1)
    expect(importSequence(edited,'unlinked.flp').project.automation).toMatchObject([{target:'pan',insert:8}])
    expect(after.filter(e=>e.id===64).length).toBe(3)
    before.find(e=>e.id===227)!.view.setUint32(16,1234,true)
    const foreign=openFlSource(bytes,'custom.flp')
    foreign.project.automation=[]
    expect(()=>exportFlEdits(foreign.source,foreign.project)).toThrow(/ambiguous automation links/)
  })

  it('rejects new channels if a hidden index could be activated, keeping the original untouched',()=>{
    const bytes=fixture(4)
    const r=new Reader(bytes)
    r.take(14)
    const records=[...flEvents(r)]
    records.find(x=>x.id===227)!.view.setUint16(2,2,true)
    const {project:p,source}=openFlSource(bytes,'sparse.flp')
    const original=exportFlEdits(source,p)
    p.automation.push(lane('new','pan',4))
    expect(()=>exportFlEdits(source,p)).toThrow(/contiguous rack/)
    expect(original).toEqual(bytes)
  })
})
