import { describe, expect, it } from 'vitest'
import { exportFlEdits, exportFlp, importSequence, openFlSource } from './formats'
import { emptyProject, makeChannel, makeInsert } from './model'
import { Reader } from './formatsBinary'
import { flEvents } from './formatsFlReader'

function score(n:number){
  const p=emptyProject()
  p.inserts=Array.from({length:n+1},(_,i)=>makeInsert(i))
  p.inserts[n-1]!.name='Return'
  const strip=p.inserts[n]!
  strip.sends=[{insert:n-1,amount:.375}]
  strip.effects[0]={type:'balance',amount:.5,mix:.5,params:{pan:0,volume:.25},enabled:true}
  p.channels.push(makeChannel('osc3','Source',n))
  return exportFlp(p)
}

describe('Source-preserving mixer wiring',()=>{
  for(const n of [12,500])it('changes send levels and the primary output on insert '+n,()=>{
    const {source,project:p}=openFlSource(score(n),'send.flp')
    const strip=p.inserts[n]!
    const original=exportFlEdits(source,p)
    const check=()=>importSequence(exportFlEdits(source,p),'edited.flp').project.inserts[n]!
    strip.sends![0]!.amount=1.25
    expect(check()).toMatchObject({volume:strip.volume,route:0,sends:[{insert:n-1,amount:1.25}]})
    strip.sends![0]!.amount=.625
    strip.effects[0]!.mix=.25
    strip.volume=.75
    expect(check()).toMatchObject({volume:.75,sends:[{insert:n-1,amount:.625}]})
    strip.sends=[]
    expect(check().sends).toBeUndefined()
    strip.route=n-1
    strip.sends=[{insert:n-2,amount:.25}]
    const modified=check()
    expect(modified).toMatchObject({volume:.75,route:n-1,sends:[{insert:n-2,amount:.25}]})
    expect(modified.effects[0]!.mix).toBe(.25)
    strip.sends[0]!.amount=0
    expect(check().sends).toEqual([{insert:n-2,amount:0}])
    delete strip.route
    strip.noOutput=true
    expect(check()).toMatchObject({noOutput:true,volume:.75,sends:[{insert:n-2,amount:0}]})
    strip.sends=[]
    expect(check().noOutput).toBe(true)
    expect(importSequence(original,'output.flp').project.inserts[n]!.sends).toEqual([{insert:n-1,amount:.375}])
  })

  it('imports an active zero-gain cable and keeps its detector silent across unrelated source edits',()=>{
    const data=score(12)
    const reader=new Reader(data)
    reader.take(14)
    const records=[...flEvents(reader)]
    const sends=records.find(r=>r.id===225)!.view
    for(let at=0;at<sends.byteLength;at+=12){
      const address=sends.getUint16(at+6,true)
      const code=sends.getUint16(at+4,true)
      if(address===0x2000+12*64&&code===0x1f40+11)sends.setInt32(at+8,0,true)
    }
    const {project,source}=openFlSource(data,'input.flp')
    expect(project.inserts[12]!.sends).toEqual([{insert:11,amount:0}])
    project.inserts[12]!.pan=.125
    const check=()=>importSequence(exportFlEdits(source,project),'output.flp').project.inserts[12]!
    expect(check()).toMatchObject({pan:.125,sends:[{insert:11,amount:0}]})
    project.inserts[12]!.sends=[{insert:11,amount:.5}]
    expect(check().sends).toEqual([{insert:11,amount:.5}])
  })
  it('round trips detector-only and disconnected tracks through fresh and edited FLPs',()=>{
    const p=emptyProject()
    p.channels=[makeChannel('osc3','Source',1),makeChannel('osc3','Disconnected',2)]
    p.inserts[1]!.noOutput=true
    p.inserts[1]!.sends=[{insert:3,amount:0}]
    p.inserts[2]!.noOutput=true
    const {project,source}=openFlSource(exportFlp(p),'sidechain.flp')
    expect(project.inserts[1]).toMatchObject({noOutput:true,sends:[{insert:3,amount:0}]})
    expect(project.inserts[2]?.noOutput).toBe(true)
    delete project.inserts[1]!.noOutput
    const back=importSequence(exportFlEdits(source,project),'output.flp').project.inserts
    expect(back[1]?.noOutput).toBeFalsy()
    expect(back[1]?.sends).toEqual([{insert:3,amount:0}])
    expect(back[2]?.noOutput).toBe(true)
  })
  it('leaves detector gain independent when every output uses a reduced send level',()=>{
    const p=emptyProject()
    p.channels=[makeChannel('osc3','Detector',1)]
    const a=p.inserts[1]!
    a.noOutput=true
    a.volume=.75
    a.sends=[{insert:2,amount:.25}]
    const {project,source}=openFlSource(exportFlp(p),'key.flp')
    expect(project.inserts[1]).toMatchObject({noOutput:true,volume:.75,sends:[{insert:2,amount:.25}]})
    project.inserts[1]!.sends![0]!.amount=.5
    const back=importSequence(exportFlEdits(source,project),'key.flp').project
    expect(back.inserts[1]).toMatchObject({noOutput:true,volume:.75,sends:[{insert:2,amount:.5}]})
    project.inserts[1]!.sends![0]!.amount=1.125
    const boosted=importSequence(exportFlEdits(source,project),'key.flp').project
    expect(boosted.inserts[1]).toMatchObject({noOutput:true,volume:.75,sends:[{insert:2,amount:1.125}]})
  })
})
