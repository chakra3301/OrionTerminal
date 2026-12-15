// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { fxTarget, setController } from './automation'
import { approachPad, newXY, newXYZ, padKeys, padSpecs, padUnits, validPad, type PadKind, type PadState } from './controllerPad'
import { exportFlp, importSequence } from './formats'
import { readPad, writePad } from './formatsPad'
import { cloneEffect, isValidEffect, presets } from './fx'
import type { Effect } from './model'
import { padMotion, padTable, padTables } from './padMotion'
import { parseProject } from './persistence'
import { cloneProject, newProject } from './project'

const effect=(pad:PadState,params:Record<string,number>={}):Effect=>({type:pad.kind,pad,params,enabled:true,mix:1,amount:.5})
const view=(data:Uint8Array)=>new DataView(data.buffer,data.byteOffset,data.byteLength)
function parameter(type:PadKind,values:Record<string,number>) {
  return Object.fromEntries(['tempo',...padKeys(type)].map(k=>[k,Float32Array.of(values[k]??padSpecs[type][k]!.initial)]))
}

describe('pad state',()=>{
  it('preserves both joystick formats and upgrades only for multiple devices',()=>{
    for(const version of [1,2] as const){
      const pad={...newXY(),version,background:'Grid',device:0,selected:1,axes:[0,1,2,0,54]}
      const data=writePad(effect(pad,{x:1/65536,y:.75,xTension:-.125,acc:.25}))
      const parsed=readPad('xyctrl',view(data))
      expect(parsed?.pad).toEqual(pad)
      expect(parsed?.params).toMatchObject({x:1/65536,y:.75,xTension:-.125,acc:.25})
      expect(view(data).getInt32(16,true)).toBe(-16)
      expect(view(data).getInt32(40,true)).toBe(256)
      expect(writePad(parsed!)).toEqual(data)
      expect(writePad(effect({...pad,device:2}))[0]).toBe(2)
    }
  })
  it('checks six separate maps, word and delta lengths before accepting data',()=>{
    const p=newXYZ()
    p.maps[5]!.points.splice(1,0,{x:.375,y:.9,tension:.125,flags:0x1000004})
    const bytes=writePad(effect(p,{z:.125,externalSpeed:.25}))
    expect(bytes.length).toBe(584)
    expect(readPad('xyzctrl',view(bytes))?.pad).toEqual(p)
    for(const len of [0,45,56,65,100,560,583])
      expect(readPad('xyzctrl',view(bytes.subarray(0,len)))).toBeUndefined()
    for(const [offset,n]of [[0,4],[44,4097],[64,2],[72,65536]] as const){
      const v=view(bytes.slice())
      v.setInt32(offset,n,true)
      expect(readPad('xyzctrl',v)).toBeUndefined()
    }
    p.maps[5]!.points[0]!.x=.5
    expect(validPad(p)).toBe(false)
    expect(()=>writePad(effect(p))).toThrow()
  })
  it('reopens each factory choice and keeps an editable, independent copy',()=>{
    for(const type of ['xyctrl','xyzctrl'] as const)for(const preset of presets(type)){
      const fx:Effect={...preset,type,enabled:true,amount:.5}
      const copy=cloneEffect(fx)
      expect(isValidEffect(copy)).toBe(true)
      if(fx.pad)expect(copy.pad).not.toBe(fx.pad)
      const loaded=readPad(type,view(writePad(copy)))!
      for(const k of padKeys(type)){
        const v=copy.params![k]??padSpecs[type][k]!.initial
        expect(Math.abs(loaded.params![k]!-v)).toBeLessThanOrEqual(.5/padUnits(type,k))
      }
    }
  })
  it('restores the three outputs and signed tension automation from FLP',()=>{
    const p=newProject()
    const pad=newXYZ()
    p.inserts[1]!.effects[3]=effect(pad)
    p.inserts[1]!.effects[4]=effect(newXY())
    for(const [j,output]of (['x','y','z'] as const).entries()){
      expect(setController(p,{insert:j+2,target:'volume'},{source:1,slot:3,output})).toBe(true)
    }
    const target=fxTarget(4,'xyctrl','xTension')
    p.patterns[0]!.events=[{insert:1,target,id:'pad',points:[{step:0,value:.125},{step:3,value:.875}]}]
    const copy=cloneProject(p)
    const current=copy.inserts[1]!.effects[3]!.pad
    if(current?.kind!=='xyzctrl')throw Error()
    current.maps[0]!.points[0]!.y=.75
    expect(pad.maps[0]!.points[0]!.y).toBe(0)
    const q=importSequence(exportFlp(parseProject(copy)),'Pads.flp').project
    expect(parseProject(q).controllers?.map(x=>x.output).sort()).toEqual(['x','y','z'])
    const lane=q.patterns[0]?.events?.find(x=>x.target===target)
    expect(lane?.points[0]?.value).toBe(.125)
    expect(lane?.points.at(-1)?.value).toBe(.875)
  })
})

describe('pad movement',()=>{
  it('limits a joystick gesture by elapsed time and lands without oscillation',()=>{
    expect(approachPad(.1,.9,20,.25)).toBeGreaterThan(.1)
    expect(approachPad(.1,.9,20,.25)).toBeLessThan(approachPad(.1,.9,20,.75))
    expect(approachPad(1,0,5,1)).toBe(0)
    expect(approachPad(.4,.401,30,.25)).toBe(.401)
  })
  it('travels equal distances per beat, reversing the output interval when required',()=>{
    const run=(tempo:number,n:number)=>{
      const d=padMotion('xyctrl',48000)
      const update=(x:number)=>d.update(parameter('xyctrl',{tempo,x,xMin:1,xMax:0,speed:.75}))
      update(0);update(1)
      for(let i=0;i<n;i++)d.frame()
      return d.frame()[0]!
    }
    const v=run(120,12000)
    expect(v).toBeGreaterThan(.4)
    expect(v).toBeLessThan(.99)
    expect(run(240,6000)).toBeCloseTo(v,5)
  })
  it('runs the input curve before smoothing and the output curve after',()=>{
    const p=newXYZ()
    expect(padTable(p.maps[1]!)).toBeNull()
    p.maps[0]!.points[1]!.y=.5
    p.maps[1]!.points[0]!.y=1
    p.maps[1]!.points[1]!.y=0
    const d=padMotion('xyzctrl',44100,padTables(p))
    d.update(parameter('xyzctrl',{tempo:120,x:1}))
    expect(d.current[0]).toBeCloseTo(.5)
    d.update(parameter('xyzctrl',{tempo:120,x:0}))
    expect(d.frame()[0]).toBeLessThan(.51)
    for(let i=0;i<48000;i++)d.frame()
    expect(d.frame()[0]).toBeCloseTo(1,4)
    d.setMaps([])
    expect(d.frame()[0]).toBeCloseTo(0,4)
  })
  it('keeps the original destination until an instant axis starts sending',()=>{
    const d=padMotion('xyzctrl',44100)
    const update=(x:number)=>d.update(parameter('xyzctrl',{tempo:120,x,speed:0}))
    update(0);expect(d.frame()[0]).toBe(-1)
    update(.5);expect(d.frame()[0]).toBe(.5)
    update(0);expect(d.frame()[0]).toBe(0)
  })
})
