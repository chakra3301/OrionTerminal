// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { changeMixer, fxTarget, projectedPoints, setController, targets } from './automation'
import { exportFlp, importSequence } from './formats'
import { readSurface, writeSurface } from './formatsSurface'
import { cloneEffect, isValidEffect, presets } from './fx'
import type { Effect } from './model'
import { performanceProject } from './patternEvents'
import { parseProject } from './persistence'
import { change, cloneProject, newProject, startHistory, travel } from './project'
import { insertWidget, newSurface, removeWidget, surfaceLabel, surfacePorts, surfaceWaiting, validSurface, widgetTypes } from './surface'

function read(bytes:Uint8Array) {
  return readSurface(new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength))
}
function layout():Effect {
  const surface=newSurface()
  const item=insertWidget(surface,'xy',16,48,'Pan & level')
  item.ports=[233,4]
  const knob=insertWidget(surface,'knob',208,50,'Cutoff')
  knob.ports=[39]
  return {type:'surface',enabled:true,amount:.5,mix:1,surface,params:{s233:.25,s4:.75,s39:.125}}
}
const source={source:1,slot:4,output:'s233'} as const
const fx={insert:1,target:fxTarget(4,'surface','s233')}

describe('Control Surface',()=>{
  it('round trips all object kinds, including horizontal sliders, text, colors and sparse port IDs',()=>{
    const a=layout()
    for(const [i,k]of widgetTypes.entries()){
      const item=insertWidget(a.surface!,k,28*i,12,'Fílter 🎚 '+k)
      item.color='#373222';item.vertical=false;item.hint='Surface #'+i
      if(k==='number')Object.assign(item,{min:-64,max:64,initial:.75,speed:5})
    }
    const b=read(writeSurface(a))!
    expect(isValidEffect(b)).toBe(true)
    expect(surfaceLabel(b,'s233')).toBe('Pan & level X')
    expect(surfacePorts(b)).toEqual(surfacePorts(a))
    expect(b.surface?.items.map(i=>i.name)).toEqual(a.surface!.items.map(i=>i.name))
    expect(b.params).toMatchObject(a.params!)
    expect(b.surface?.items.find(i=>i.kind==='number')).toMatchObject({min:-64,max:64,initial:.75,speed:5})
    expect(b.surface?.items.find(i=>i.kind==='slider')).toMatchObject({vertical:false,hint:'Surface #2',color:'#373222'})
  })
  it('preserves presets, rejects truncated chunks and duplicate or excessive ports',()=>{
    for(const desk of presets('surface')){
      const fx:Effect={...desk,type:'surface',amount:.5,enabled:true}
      const data=writeSurface(fx)
      expect(read(data)?.surface?.items).toHaveLength(desk.surface!.items.length)
      expect(read(data.slice(0,-1))).toBeUndefined()
      data[9]=0xff
      expect(read(data)).toBeUndefined()
    }
    const a=layout(),copy=cloneEffect(a)
    copy.surface!.items[0]!.ports[0]=4
    expect(validSurface(copy.surface!)).toBe(false)
    expect(isValidEffect(a)).toBe(true)
    const s=newSurface()
    for(let i=0;i<128;i++)insertWidget(s,'xy',0,0)
    expect(()=>insertWidget(s,'knob',0,0)).toThrow(/256/)
    removeWidget(s,50)
    expect(insertWidget(s,'slider',0,0).ports).toEqual([100])
  })
  it('separates captions and property syntax on export',()=>{
    const a=layout()
    const w=insertWidget(a.surface!,'button',12,24,'A')
    w.caption='one\r\n  StayDown = False\r\nend'
    const c=read(writeSurface(a))!.surface!.items.at(-1)!
    expect(c.latch).toBe(true)
    expect(c.caption).not.toMatch(/[\r\n]/)
  })
  it('restores port 233 and floating-point event values at their actual onset',()=>{
    const p=newProject()
    p.inserts[1]!.effects[4]=layout()
    p.patterns[0]!.events=[{...fx,id:'move',points:[{step:2,value:.625,shape:'hold'},{step:5,value:.25}]}]
    expect(setController(p,{insert:2,target:'volume'},source)).toBe(true)
    expect(setController(p,{insert:3,target:'pan'},{...source,output:'s222'})).toBe(false)
    expect(targets(p,1).filter(t=>t.target.startsWith('fx:4:surface:s')).length).toBe(3)
    const q=parseProject(importSequence(exportFlp(parseProject(p)),'Surface.flp').project)
    expect(q.controllers?.[0]).toMatchObject(source)
    expect(q.patterns[0]!.events?.[0]?.points.map(x=>[x.step,x.value])).toEqual([[2,.625],[5,.25]])
    const view=performanceProject(q,'pattern',q.patterns[0]!.id)
    expect(projectedPoints(view,view.automation[0]!)[0]?.value).toBe(-1)
    const copy=cloneProject(q)
    changeMixer(copy,fx,.875)
    expect(surfaceWaiting(copy.inserts[1]!.effects[4]!,'s233')).toBe(false)
    expect(surfaceWaiting(q.inserts[1]!.effects[4]!,'s233')).toBe(true)
    expect(surfaceWaiting(copy.inserts[1]!.effects[4]!,'s4')).toBe(true)
  })
  it('removes orphaned input and output links only for a deleted widget and restores them on undo',()=>{
    const p=newProject()
    p.inserts[1]!.effects[4]=layout()
    setController(p,{insert:2,target:'pan'},source)
    setController(p,{insert:3,target:'volume'},{...source,output:'s39'})
    p.links=[{...fx,channel:1,cc:43}]
    const h=change(startHistory(p),d=>{removeWidget(d.inserts[1]!.effects[4]!.surface!,0)})
    expect(h.current.controllers?.map(l=>l.output)).toEqual(['s39'])
    expect(h.current.links).toHaveLength(0)
    const before=travel(h,false).current
    expect(before.controllers).toHaveLength(2)
    expect(before.links).toHaveLength(1)
  })
})
