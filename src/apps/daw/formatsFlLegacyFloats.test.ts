import { describe, expect, it } from 'vitest'
import { readEffect } from './formatsFlEffects'

describe('pre-version mixer send presets',()=>{
  const variants=[
    ['Fruity Chorus',[1024,5000,1024,5000,5000,5000,1024,1024,1024,1024,5000,1024]],
    ['Fruity Reeverb',[65536,65536,250,65536,65536,40,65536,65536,65536,65536]],
    ['Fruity Flanger',[1024,5000,5000,360,5000,1024,100,1024,1024,5000,5000,5000]],
  ] as const
  for(const [name,scales] of variants)it(name+' translates normalized floats to the revision-1 control scale',()=>{
    const old=new DataView(new ArrayBuffer(scales.length*4))
    const revision=new DataView(new ArrayBuffer(old.byteLength+4))
    revision.setInt32(0,1,true)
    for(const [i,max] of scales.entries()){
      const n=(i%9)/8
      old.setFloat32(i*4,n,true)
      revision.setInt32(4+i*4,Math.round(n*max),true)
    }
    const expected=readEffect(name,revision,120)
    expect(expected).toBeDefined()
    expect(readEffect(name,old,120)).toEqual(expected)
    for(const n of [NaN,Infinity,-.01,1.01,1e-40]){
      old.setFloat32(0,n,true)
      expect(readEffect(name,old,120)).toBeUndefined()
    }
  })
})
