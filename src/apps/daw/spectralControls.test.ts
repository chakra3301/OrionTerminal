// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { additivePart } from './additive'
import { activeTarget, changeMixer, chTarget, setController, targetValue, targets } from './automation'
import { parseProject } from './persistence'
import { emptyProject, makeChannel } from './model'
import { change, startHistory, travel } from './project'
import { imageControl, imageKey, imageParameter, imageParams, imageScale, isImageTarget } from './spectralControls'
import { blankImage, imageTransform, paintImage } from './spectralPaint'
import { unpackPlanes } from './spectralImage'

function make(){
  const p=emptyProject()
  const c=makeChannel('additive','Two parts',2)
  p.channels.push(c)
  c.additive={parts:[additivePart(undefined,{image:blankImage()}),additivePart(undefined,{image:blankImage()})],volume:.8}
  p.inserts[1]!.effects[0]={type:'formula',formula:'a',enabled:true,mix:1,amount:.5}
  return p
}
describe('Image control links and drawing',()=>{
  it('offers and records all 22 independent controls',()=>{
    const p=make()
    const all=targets(p,2)
    const wants=new Set<string>()
    for(const part of [0,1])for(const key of imageParams){
      const id=imageKey(part,key)
      expect(isImageTarget(id)).toBe(true)
      expect(imageParameter(id)).toEqual({part,key})
      const t={insert:2,target:chTarget(p.channels[0]!.id,id)}
      expect(activeTarget(p,t)).toBe(true)
      expect(all.some(row=>row.target===t.target)).toBe(true)
      wants.add(id)
      for(const x of [0,.125,.5,.75,1]){
        expect(imageControl(key,imageScale(key,x))).toBeCloseTo(x,7)
        changeMixer(p,t,x,4*x)
        expect(targetValue(p,t)).toBeCloseTo(x,6)
      }
    }
    expect(wants.size).toBe(22)
    expect(parseProject(p).automation).toHaveLength(22)
    expect(['image','image11','image15','image27','image+1','image01'].some(isImageTarget)).toBe(false)
  })
  it('prunes links to removed images, undo restores the wiring and bytes',()=>{
    const p=make()
    const t={insert:2,target:chTarget(p.channels[0]!.id,'image16')}
    expect(setController(p,t,{source:1,slot:0,output:'formula'})).toBe(true)
    changeMixer(p,t,.75,1)
    const next=change(startHistory(p),d=>{delete d.channels[0]!.additive!.parts[1]!.image})
    expect(next.current.automation).toHaveLength(0)
    expect(next.current.controllers??[]).toHaveLength(0)
    expect(travel(next,false).current).toEqual(p)
  })
  it('fills skipped columns during a stroke and reverses without mutating the original plane',()=>{
    const image=blankImage(),bytes=unpackPlanes(image)!
    paintImage(bytes,image.width,image.height,[0,0],[255,63],100,0)
    expect(bytes.filter(x=>x===100)).toHaveLength(256)
    const reversed=imageTransform(image,bytes,'reverse')
    const copy=unpackPlanes(reversed)!
    expect(copy[63]).toBe(100)
    expect(bytes[63]).toBe(0)
    const bright=imageTransform(reversed,copy,'normalize')
    expect(unpackPlanes(bright)![63]).toBe(255)
    expect(copy[63]).toBe(100)
  })
})
