// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import type { Unit, UnitDetails } from './unit'
import { maxNativeState } from './unitNative'
import { openFlSource, originalPluginRows } from './formatsFlEdits'
import { readWrapper, wrapperWarning } from './unitWrapper'
import { wrapperMatches, wrapperRows, wrapperSound } from './unitWrapperFile'

// Parsing a project must never start a plugin or pass an untrusted path to IPC.
const send=vi.hoisted(()=>vi.fn(()=>{throw new Error('Unexpected plugin invocation')}))
vi.mock('./unitTransport',()=>({unitCommand:send}))

const text=(s:string)=>new TextEncoder().encode(s)
const num=(n:number)=>Uint8Array.of(n,n>>>8,n>>>16,n>>>24)
function join(...parts:Uint8Array[]){
  const result=new Uint8Array(parts.reduce((n,p)=>n+p.length,0))
  let at=0
  for(const p of parts){result.set(p,at);at+=p.length}
  return result
}
const chunk=(id:number,b:Uint8Array)=>join(num(id),num(b.length),num(0),b)
const event=(id:number,b:Uint8Array)=>join(
  b.length<128?Uint8Array.of(id,b.length):Uint8Array.of(id,128+b.length%128,b.length>>>7),b)
const name=event(201,text('Fruity Wrapper\0'))
const project=(body:Uint8Array,kind=0)=>join(text('FLhd'),num(6),Uint8Array.of(kind,0,1,0,96,0),text('FLdt'),num(body.length),body)
const id=Uint8Array.from({length:16},(_,i)=>i)
const component=(bytes:Uint8Array)=>join(num(1),chunk(1,join(num(1),new Uint8Array(60))),chunk(3,bytes))
const wrapper=(n:number,state:Uint8Array,key=id)=>join(num(10),chunk(50,num(n)),chunk(54,text('/home/private/My\u202etone\0')),
  chunk(55,text('/never/execute/this.vst3')),chunk(56,text('Maker')),chunk(n===11||n===12?58:52,key),chunk(53,state))
const unit:Unit={format:'VST3',kind:'unknown',name:'Tone',id:'v3:'+'ba'.repeat(32),v3:false,gm:false,version:'1'}
const details:UnitDetails={parameters:[],presets:[],vstId:'000102030405060708090A0B0C0D0E0F',classKey:'c1'.repeat(32),kind:'instrument'}
const clapHash='e8c3e4faa6b27058ee06d25eabe8643618863a992a216ed57d9f6a58021e01c4'

describe('passive FLP / FST plugin state extraction',()=>{
  it('accepts only verified VST3 classes in either GUID order and does not retain the original project or its paths',async()=>{
    const patch=wrapper(8,join(component(text('ABC')),chunk(4,join(num(1),num(77)))))
    const file=project(join(Uint8Array.of(64,3,0),name,event(213,patch)))
    const row=(await wrapperRows(file))[0]!
    file.fill(0)
    expect(row).toMatchObject({position:'Channel 4',family:'VST3',vendor:'Maker',name:'Mytone',instrument:true})
    expect(row.state!.data.buffer.byteLength).toBe(3)
    expect(wrapperMatches(row,unit,details)).toBe(true)
    expect(wrapperMatches(row,unit,{...details,vstId:'030201000504070608090A0B0C0D0E0F'})).toBe(true)
    expect(wrapperMatches(row,unit,{...details,vstId:'f0'.repeat(16)})).toBe(false)
    expect(wrapperMatches(row,unit,{...details,kind:'effect'})).toBe(false)
    expect(wrapperMatches(row,unit,{...details,classKey:''})).toBe(false)
    expect(wrapperSound(row,unit,details)).toEqual({name:'Mytone',params:[],state:details.classKey+':'+btoa('\x03\0\0\0ABC')})
    const warning=wrapperWarning(patch)
    expect(warning).toMatch(/Mytone \(VST3 instrument\)/)
    expect(warning).not.toMatch(/private|execute/)
    expect(readWrapper(patch,true)?.state).toBeUndefined()
    expect(send).not.toHaveBeenCalled()
  })
  it('requires the exact CLAP class hash and role for mixer or standalone states',async()=>{
    const patch=wrapper(11,join(num(0),text('SOUND')),text('synth'))
    const body=join(name,event(212,join(num(5),num(3),new Uint8Array(12))),event(213,patch))
    const row=(await wrapperRows(project(body)))[0]!
    expect(row.position).toBe('Insert 5 · slot 4')
    expect((await wrapperRows(project(body,48)))[0]!.position).toBe('Preset')
    const target:Unit={...unit,format:'CLAP',id:'cp:'+'bb'.repeat(32)}
    const correct:UnitDetails={...details,classKey:clapHash,kind:'effect'}
    expect(wrapperMatches(row,target,correct)).toBe(true)
    expect(wrapperMatches(row,target,{...correct,kind:undefined})).toBe(false)
    expect(wrapperMatches(row,unit,correct)).toBe(false)
    expect(()=>wrapperSound(row,target,{...correct,classKey:details.classKey})).toThrow(/class/)
    expect(wrapperSound(row,target,correct).state).toBe(clapHash+':'+btoa('SOUND'))
    expect(send).not.toHaveBeenCalled()
  })
  it('reads a retained FLP without mutating it and prefers mixer slot-end addresses to stale wrapper positions',async()=>{
    const plugin=event(201,Uint8Array.from(Array.from(text('Fruity Wrapper\0')).flatMap(n=>[n,0])))
    const body=join(event(199,text('25.2.1\0')),Uint8Array.of(64,3,0,21,2),plugin,
      event(213,wrapper(8,component(text('ABC')))),Uint8Array.of(0,1),event(236,new Uint8Array(8)),event(236,new Uint8Array(8)),
      plugin,event(212,join(num(5),num(3),new Uint8Array(12))),event(213,wrapper(7,component(text('FX')))),
      Uint8Array.of(98,7,0))
    const file=project(body)
    const opened=openFlSource(file,'Test.flp')
    file.fill(0)
    const {number,rows}=await originalPluginRows(opened.source,opened.project.channels[0]!.id)
    expect(number).toBe(3)
    expect(rows[0]).toMatchObject({channel:3,position:'Channel 4'})
    expect(rows[1]).toMatchObject({insert:1,slot:7,position:'Insert 1 · slot 8'})
    rows[0]!.state!.data.fill(0)
    const again=await originalPluginRows(opened.source,'unknown')
    expect(again.number).toBeUndefined()
    expect(again.rows[0]!.state!.data).toEqual(text('ABC'))
    await expect(originalPluginRows({...opened.source},'unknown')).rejects.toThrow(/original/)
    expect(send).not.toHaveBeenCalled()
  })
  it('validates both identifiers in nested Steinberg presets',async()=>{
    const preset=join(text('VST3'),num(1),text(details.vstId!),num(51),num(0),text('ABCList'),num(1),text('Comp'),
      num(48),num(0),num(3),num(0))
    const read=async()=>(await wrapperRows(project(join(name,event(213,wrapper(8,component(preset)))),32)))[0]!
    expect(wrapperSound(await read(),unit,details).state).toBe(details.classKey+':'+btoa('\x03\0\0\0ABC'))
    preset[8]=65
    const wrong=await read()
    expect(()=>wrapperSound(wrong,unit,details)).toThrow(/class/)
    preset[8]=48
    preset[40]=52
    const malformed=await read()
    expect(()=>wrapperSound(malformed,unit,details)).toThrow(/table/)
    expect(send).not.toHaveBeenCalled()
  })
  it('reports unsupported variants without attempting to infer VST2 to VST3 conversion',async()=>{
    const legacy=wrapper(4,text('unsupported'))
    const data=component(text('x'))
    expect(wrapperWarning(legacy)).toContain('VST2 instrument')
    for(const patch of [
      legacy,wrapper(6,data),wrapper(8,data,new Uint8Array(16)),wrapper(8,text('opaque')),
      wrapper(8,join(data,chunk(7,num(0)))),wrapper(8,join(data,chunk(4,num(1)))),
      wrapper(8,component(new Uint8Array(maxNativeState))),wrapper(12,num(0),text('synth')),
      wrapper(12,join(num(1),text('SOUND')),text('synth')),wrapper(12,join(num(0),text('SOUND')),text('bad name'))
    ]){
      expect(readWrapper(patch)?.state).toBeUndefined()
      expect(readWrapper(patch)?.reason).toBeTruthy()
    }
    expect(readWrapper(join(legacy,chunk(53,data)))).toBeUndefined()
    expect(readWrapper(legacy.subarray(0,-1))).toBeUndefined()
    const tooLong=legacy.slice()
    tooLong[12]=1
    expect(readWrapper(tooLong)).toBeUndefined()
    await expect(wrapperRows(project(join(name,Uint8Array.of(98,1,0),event(213,legacy))))).rejects.toThrow(/No top-level/)
    await expect(wrapperRows(project(join(name,event(213,legacy))).subarray(0,-1))).rejects.toThrow(/Truncated/)
    await expect(wrapperRows(project(join(...Array(257).fill(join(name,event(213,legacy))))))).rejects.toThrow(/256/)
    expect(send).not.toHaveBeenCalled()
  })
})
