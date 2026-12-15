// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Unit, UnitDetails } from './unit'
import { exportStandard, presetExtension, standardPreset } from './unitStandard'
import { maxNativeState } from './unitNative'

const send=vi.hoisted(()=>vi.fn())
vi.mock('./unitTransport',()=>({unitCommand:send}))
const unit:Unit={format:'VST3',kind:'instrument',name:'Tone',id:'v3:'+'ba'.repeat(32),classIndex:2,v3:false,gm:false,version:'1'}
const au:Unit={...unit,format:undefined,classIndex:undefined,id:'61756d75646c73206170706c'}
const details:UnitDetails={parameters:[],presets:[],vstId:'AC'.repeat(16),classKey:'c1'.repeat(32)}
const encode=(s:string)=>new TextEncoder().encode(s)
const reply=(x:object)=>send.mockResolvedValueOnce(encode(JSON.stringify(x)).buffer)
const sound={name:'Tone',params:[[1,.33]] as [number,number][],fixedBlock:256,midi:{channel:1,sendRange:true,pressure:true,release:true}}
const state=details.classKey+':'+btoa('\x03\0\0\0ABCcontrol')
afterEach(()=>send.mockReset())

describe('standard plugin presets',()=>{
  it('writes component and controller chunks, retains offsets and parses without invoking a plugin',async()=>{
    reply({...details,state})
    const blob=await exportStandard(unit,details,sound)
    expect(send).toHaveBeenCalledWith({op:'inspect',exportPreset:true,id:unit.id,classIndex:2,presetName:'Tone',
      preset:undefined,state:undefined,params:sound.params,fixedBlock:256})
    const bytes=new Uint8Array(await blob.arrayBuffer())
    const text=(i:number,n:number)=>new TextDecoder().decode(bytes.subarray(i,i+n))
    expect(text(0,4)).toBe('VST3')
    expect(text(8,32)).toBe(details.vstId)
    expect(text(48,14)).toBe('ABCcontrolList')
    expect(text(66,4)).toBe('Comp')
    expect(text(86,4)).toBe('Cont')
    expect(bytes.length).toBe(106)
    expect(standardPreset(unit,details,bytes,'My patch.VSTPRESET')).toEqual({name:'My patch',state,params:[]})
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('rejects cross-class presets, duplicate or overlapping chunks, 64-bit overflows and invalid offsets',async()=>{
    reply({...details,state})
    const bytes=new Uint8Array(await (await exportStandard(unit,details,sound)).arrayBuffer())
    for(const [at,value] of [[0,0],[4,2],[8,48],[40,39],[47,1],[58,1],[62,129],[66,97],[70,47],[85,255],
      [90,50],[97,255],[98,20]] as const){
      const wrong=bytes.slice()
      wrong[at]=value
      expect(()=>standardPreset(unit,details,wrong,'test.vstpreset')).toThrow()
    }
    const duplicate=bytes.slice()
    duplicate.set(encode('Comp'),86)
    expect(()=>standardPreset(unit,details,duplicate,'test.vstpreset')).toThrow()
    reply({...details,state,vstId:'AA'.repeat(16)})
    await expect(exportStandard(unit,details,sound)).rejects.toThrow(/class/)
    reply({...details,state:details.classKey+':'+btoa('\x80\0\0\0a')})
    await expect(exportStandard(unit,details,sound)).rejects.toThrow(/component/)
  })
  it('defers XML or binary plist parsing to an explicitly approved AU restore and keeps CLAP separate',async()=>{
    const patch=standardPreset(au,details,encode('bplist00fixture'),'Unit.aupreset')
    expect(patch.state).toBe(au.id+':'+btoa('bplist00fixture'))
    expect(standardPreset(au,details,encode('<?xml version="1.0"?>'),'Test.aupreset').name).toBe('Test')
    expect(()=>standardPreset(au,details,encode('badfile'),'Bad.aupreset')).toThrow()
    expect(()=>standardPreset(au,details,encode('bplist00'+'x'.repeat(maxNativeState)),'Huge.aupreset')).toThrow()
    expect(()=>standardPreset(unit,details,encode('bplist00fixture'),'Unit.aupreset')).toThrow()
    expect(presetExtension({...unit,format:'CLAP'})).toBeUndefined()
    expect(send).not.toHaveBeenCalled()
    reply(patch)
    expect(await (await exportStandard(au,details,patch)).text()).toBe('bplist00fixture')
  })
})
