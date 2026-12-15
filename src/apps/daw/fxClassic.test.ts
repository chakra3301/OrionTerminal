import { describe,expect,it } from 'vitest'
import { emptyProject,makeChannel,type Effect } from './model'
import { stepNote } from './project'
import { settings,isValidEffect,eqShape,initialBands,eqShapes,setEq } from './fx'
import { eqSections } from './fxEq'
import { createEqProcessor } from './fxEqDsp'
import { classicReduction,makeCompressor,makeSoftClipper,makeChorus,chorusShape } from './fxClassic'
import { makeCenter } from './fxStudioDsp'
import { MixerEffects,readEffect,writeEffect } from './formatsFlEffects'
import { legacyWrapperDials,readWrapper } from './unitWrapper'
import { patchParameter } from './formatsFlAutomation'
import { importSequence,exportFlp } from './formats'
import { parseProject } from './persistence'

const text=(s:string)=>new TextEncoder().encode(s)
const join=(...rows:Uint8Array[])=>{
  const bytes=new Uint8Array(rows.reduce((n,row)=>n+row.length,0))
  let i=0
  for(const row of rows){bytes.set(row,i);i+=row.length}
  return bytes
}
const words=(...numbers:number[])=>{
  const b=new Uint8Array(numbers.length*4)
  numbers.forEach((n,i)=>new DataView(b.buffer).setInt32(4*i,n,true))
  return b
}
const view=(bytes:Uint8Array)=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
const chunk=(key:number,data:Uint8Array)=>join(words(key,data.length,0),data)
const wrapper=(name:string,id:string,values:number[],mode=-2,kind=0)=>{
  const dials=words(...values)
  values.forEach((x,i)=>view(dials).setFloat32(4*i,x,true))
  return join(words(8),chunk(50,words(kind,0,0,0)),chunk(51,text(id)),
    chunk(53,join(words(-9),Uint8Array.of(5),words(mode),mode===-2?words(0,0,0):words(0),
      words(values.length),dials,words(1),new Uint8Array(25))),
    chunk(54,text(name)),chunk(55,text('/discard/untrusted.dll')))
}
const parse=(bytes:Uint8Array)=>readEffect('Fruity Wrapper',view(bytes),120)
const bank=(count:number)=>Array.from({length:count},()=>.5)
describe('Legacy internal effect banks',()=>{
  it.each([
    ['Fast LP','PLFF',2,'fastlp'],['Free Filter','tFFF',4,'eq'],['Filter','tlFF',6,'filter'],
    ['Balance','laBF',2,'balance'],['Mute 2','peoP',2,'mute2'],['Bass Boost','CDnF',2,'bassboost'],
    ['Center','CDnF',1,'center'],['Phase Inverter','IHPF',1,'stereoshaper'],['Flanger','0AMS',12,'flanger'],
    ['Phaser','x413',9,'flphaser'],['Compressor','CFfU',6,'compressor'],['Chorus','CURF',12,'chorus'],
    ['Reeverb','eRfU',10,'reverb'],
  ] as const)('converts %s to numeric controls, without restoring external state',(label,id,count,type)=>{
    for(const mode of [0,-2]){
      const bytes=wrapper('Fruity '+label,id,bank(count),mode)
      const fx=parse(bytes)!
      expect(fx.type).toBe(type)
      expect(isValidEffect(fx)).toBe(true)
      expect(JSON.stringify(fx)).not.toContain('discard')
      expect(fx.native).toBeUndefined()
      expect(readWrapper(bytes)?.state).toBeUndefined()
      const encoded=writeEffect(fx,120)!
      expect(encoded.name).not.toMatch(/wrapper/i)
      expect(readEffect(encoded.name,view(encoded.state),120)?.type).toBe(type)
    }
  })
  it('rejects collisions, programs, external chunks, duplicate fields, truncation and invalid dials',()=>{
    const make=(values:number[]=bank(2))=>wrapper('Fruity Bass Boost','CDnF',values)
    const b=make()
    expect(legacyWrapperDials(b)?.id).toBe('CDnF')
    for(const bytes of [
      wrapper('Fruity Center','CDnF',bank(2)),wrapper('Fruity Bass Boost','xxxx',bank(2)),
      wrapper('Fruity Bass Boost','CDnF',bank(2),1),wrapper('Fruity Bass Boost','CDnF',bank(2),0,4),
      make([0,NaN]),make([1,1.2]),make([-.1,.2]),join(b,chunk(56,text('foreign'))),
      join(b,chunk(54,text('Fruity Bass Boost'))),join(words(9),b.subarray(4)),b.subarray(0,-1),
    ])expect(parse(bytes)).toBeUndefined()
  })
  it('reports the conversion and retains the original bypass and blend',()=>{
    const mixer=new MixerEffects(),p=emptyProject(),warnings=new Set<string>()
    mixer.begin('Fruity Wrapper')
    mixer.state(view(wrapper('Fruity Balance','laBF',[.25,.8])),120)
    mixer.finish(1,2)
    mixer.control(0x2042,0x1f00,0)
    mixer.control(0x2042,0x1f01,3200)
    mixer.apply(p,125,warnings)
    expect(p.inserts[1]!.effects[2]).toMatchObject({enabled:false,mix:.25,type:'balance',params:{pan:-.5,volume:1}})
    expect([...warnings].join(' ')).toContain('No external plugins')
  })
})

const effect=(type:Effect['type'],params:Record<string,number>):Effect=>({type,mix:1,enabled:true,amount:.5,params})
const pair=(n:number)=>[new Float32Array(n),new Float32Array(n)] as const
describe('Classic effects and project controls',()=>{
  it('decodes Love Philter controls by 44-address banks and resolves switched Patcher destinations',()=>{
    const p=emptyProject()
    const to=(type:Effect['type'],id:number)=>{
      p.inserts[1]!.effects[0]=effect(type,{native:1})
      return patchParameter(p,{insert:1,slot:0},id)?.target
    }
    for(let i=0;i<8;i++){
      expect(to('lovephilter',9+i*44)).toBe('fx:0:lovephilter:b'+i+'Cutoff')
      expect(to('lovephilter',15+i*44)).toBe('fx:0:lovephilter:b'+i+'Mix')
      expect(to('lovephilter',17+i*44)).toBe('fx:0:lovephilter:b'+i+'Volume')
      expect(to('lovephilter',24+i*44)).toBe('fx:0:lovephilter:b'+i+'VolumeSpeed')
      expect(to('lovephilter',27+i*44)).toBe('fx:0:lovephilter:b'+i+'VolumePhase')
      if(i<7)expect(to('lovephilter',19+i*44)).toBe('fx:0:lovephilter:b'+i+'Send')
    }
    expect(to('peak',8)).toBe('fx:0:peak:shape')
    expect(to('transient',8)).toBe('fx:0:transient:on')
    expect(to('splitter',2)).toBe('fx:0:splitter:lowSlope')
    expect(to('splitter',3)).toBe('fx:0:splitter:highSlope')
    expect(to('frequencys',1)).toBe('fx:0:frequencys:mode')
    expect(to('stereo',3)).toBe('fx:0:stereo:delay')
    expect(to('delay',6)).toBe('fx:0:delay:dMode')
  })
  it('routes EQ 2 type and order changes through switched-off filters and reordered racks',()=>{
    const p=emptyProject()
    const eq=effect('eq',{})
    const chain=effect('distructor',{order0:1,order1:0,d3HQ:4})
    p.inserts[1]!.effects.splice(0,3,eq,chain,effect('fastdist',{}))
    const to=(slot:number,id:number)=>patchParameter(p,{insert:1,slot},id)?.target
    expect(to(0,21)).toBe('fx:0:eq:filter0')
    expect(to(0,34)).toBe('fx:0:eq:order6')
    expect(to(1,37)).toBe('fx:1:distructor:d0Blend')
    expect(to(1,89)).toBe('fx:1:distructor:d1Res')
    expect(to(1,186)).toBe('fx:1:distructor:d3Cut')
    expect(to(2,1)).toBe('fx:2:fastdist:threshold')
    expect(to(2,2)).toBe('fx:2:fastdist:mode')
    expect(isValidEffect(chain)).toBe(true)
    for(const n of [0,1,2,3,4,5,6,7]){
      expect(setEq(eq,'filter0',n)).toBe(true)
      expect(eqShape(eq.bands![0]!)).toBe(n)
      expect(isValidEffect(eq)).toBe(true)
    }
    const processor=createEqProcessor(44100,eqSections,eqShapes)
    processor.setup({double:false,bands:initialBands().map(()=>null)})
    const signal=Float32Array.of(1,0,0,0,0,0,0,0)
    const [left,right]=pair(8)
    for(const n of [0,1,3,0]){
      processor.run([signal],[left,right],{
        filter0:Float32Array.of(n),order0:Float32Array.of(-2),width0:Float32Array.of(.47),
        gain0:Float32Array.of(6),frequency0:Float32Array.of(750),
      })
      if(!n)expect(left).toEqual(signal)
      else expect(left.some((x,i)=>i>0&&x!==0)).toBe(true)
      expect(left.every(Number.isFinite)).toBe(true)
    }
  })
  it('preserves EQ 1 volume, clipper dials, compressor and three independent Chorus LFOs',()=>{
    const project=emptyProject(),c=makeChannel('osc3','Test',1)
    project.channels.push(c)
    const pattern=project.patterns[0]!
    pattern.notes.push(stepNote(c.id,0,60,16,.75))
    project.clips.push({id:'first',pattern:pattern.id,start:0,length:16,track:1})
    const fx=[
      effect('eq',{legacyVolume:0}),effect('clipper',{native:1,threshold:-6,trim:0}),
      effect('compressor',{native:1,cThreshold:-240,cRatio:31,cAttack:210}),
      effect('chorus',{native:1,hRate1:120,hRate2:1200,hRate3:2200}),
    ]
    project.inserts[1]!.effects.splice(0,fx.length,...fx)
    const entries=[[0,28],[1,0],[1,1],[2,0],[2,5],[3,3],[3,4],[3,5]] as const
    const targets=entries.map(([slot,id])=>patchParameter(project,{insert:1,slot},id)!.target)
    expect(targets.map(t=>t.split(':').at(-1))).toEqual(['legacyVolume','threshold','trim','cThreshold','cStyle','hRate1','hRate2','hRate3'])
    const lanes=targets.map(target=>({id:target,target,insert:1,points:[{step:0,value:.5},{step:8,value:.7}]}))
    project.automation=lanes
    pattern.events=lanes
    const back=parseProject(importSequence(exportFlp(project),'dials.flp').project)
    const saved=back.inserts[1]!.effects
    for(const [i,row] of fx.entries())expect(saved[i]?.type).toBe(row.type)
    expect(saved[0]?.params?.legacyVolume).toBe(0)
    expect(saved[3]?.params).toMatchObject({hRate1:120,hRate2:1200,hRate3:2200})
    for(const group of [back.automation,back.patterns[0]!.events!]){
      expect(group.map(a=>a.target).sort()).toEqual([...targets].sort())
      for(const lane of group)expect(Math.abs(lane.points[0]!.value-.5)).toBeLessThan(lane.target.endsWith('Style')?.08:.02)
    }
  })
  it('matches compressor latency and transfer and removes DC only when requested',()=>{
    const n=44100,l=new Float32Array(n).fill(.5),[a,b]=pair(n),meter=new Float32Array(1)
    const run=makeCompressor(44100,classicReduction,meter)
    run([l],[a,b],settings(effect('compressor',{cThreshold:-180,cRatio:40,cAttack:0,cGain:0,cStyle:0})))
    expect(a.findIndex(Boolean)).toBe(64)
    expect(a[64]).toBeCloseTo(.5*10**(-.75*(18+20*Math.log10(.5))/20),3)
    expect(a[64]).toBe(b[64])
    expect(meter[0]).toBeGreaterThan(8.9)
    makeCenter(44100)([l],[a,b],()=>1,120,0)
    expect(a[0]).toBeCloseTo(.5,4)
    expect(a[n-1]).toBeCloseTo(.5*Math.exp(-5),4)
    makeCenter(44100)([l],[a,b],()=>0,120,0)
    expect(a[n-1]).toBe(.5)
  })
  it('preserves chorus phase across arbitrary blocks and clips symmetrically',()=>{
    const n=44100,l=Float32Array.from({length:n},(_,i)=>Math.sin(i*.1)),[a,b]=pair(n),[x,y]=pair(n)
    const p=settings(effect('chorus',{hWet:1024,hStereo:640}))
    makeChorus(n,chorusShape)([l],[a,b],p)
    const run=makeChorus(n,chorusShape)
    for(let i=0;i<n;i+=233)run([l.subarray(i,i+233)],[x.subarray(i,i+233),y.subarray(i,i+233)],p)
    expect(x.every((v,i)=>v===a[i]&&Number.isFinite(v))).toBe(true)
    expect(y.every((v,i)=>v===b[i]&&Number.isFinite(v))).toBe(true)
    expect(y.some((v,i)=>v!==x[i])).toBe(true)
    const [left,right]=pair(4)
    makeSoftClipper()([Float32Array.of(.25,-.25,1,-1)],[left,right],()=>20*Math.log10(.5))
    expect(left[0]).toBe(.25)
    expect(left[2]).toBeCloseTo(1-.5*Math.exp(-1),5)
    expect(left[3]).toBe(-left[2]!)
  })
})
