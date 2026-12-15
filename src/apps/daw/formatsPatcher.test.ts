import { describe, expect, it } from 'vitest'
import { writeController } from './formatsController'
import { writeNoteController } from './formatsNoteController'
import { writePad } from './formatsPad'
import { writeSurface } from './formatsSurface'
import { needsMemory } from './controllerBus'
import { insertWidget, newSurface } from './surface'
import { defaultEnvelope } from './noteController'
import { newProject, change, startHistory } from './project'
import { exportFlp, importSequence, importVfxPreset, preparePatcher } from './formats'
import { writeOsc3 } from './formatsOsc3'
import { envelopeData } from './formatsFlSampler'
import { patchBudget, patcherPlan } from './formatsPatchBay'
import { readPatcher } from './formatsPatcher'
import { FLWriter, writeAutomation, writeSlot } from './formatsFlWriter'
import { automationLink, type AutomationClip } from './formatsFlAutomation'
import { FlLayout } from './formatsFlLayout'
import { importFL } from './formatsFlReader'
import { openFlSource, exportFlEdits } from './formats'
import { emptyProject, makeChannel, type Effect } from './model'
import { parseProject } from './persistence'
import { layerPreview } from './routingLayers'
import { effectReturns } from './mixerReturns'
import { sidechainSources } from './audioRouting'
import { writeEffect } from './formatsFlEffects'
import { writeFlex } from './formatsFlex'
import { defaultFlex } from './flex'
import { writeDirectWave } from './formatsWaveWriter'

const words=(...values:number[])=>values.flatMap(n=>[n&255,n>>>8&255,n>>>16&255,n>>>24])
const label=(s:string)=>[...s+'\0'].flatMap(c=>[c.charCodeAt(0),0])
const tlv=(tag:number,body:number[])=>[...words(tag,body.length,0),...body]
const row=(...fields:number[][])=>tlv(0,fields.flat())
const graph=(...rows:number[][])=>Uint8Array.from([...words(4),...rows.flat()])
const host=(id:number,kind:number,input:boolean)=>row(tlv(1400,words(id,0,kind,input?7:6,0,0,0)))
const wire=(src:number,dest:number,level=0x3f800000)=>row(tlv(1300,words(dest,0,src,0,level,2,0,0)))
const port=(id:number,kind:number,input:boolean,index=0)=>tlv(5009,words(kind,index,id,0,input?3:2,0,0))
const vfx=(id:number,name:string,data:number[],output=1)=>row(
  tlv(5000,words(2,id)),tlv(5004,label(name)),tlv(5005,data),port(id,1,true),port(id+1,1,false,output))
const unit=(id:number,name='Fruity Balance',data=words(0,256),instrument=false)=>
  row(tlv(5000,words(instrument?3:2,id)),tlv(5004,label(name)),tlv(5007,words(0x3f800000)),
    tlv(5005,data),port(id,instrument?1:0,true),port(id+1,0,false))
const source=host(1,0,true),notes=host(1,1,true),sink=host(2,0,false)
const oscillator=(id:number)=>unit(id,'3x Osc',[...writeOsc3()],true)
function fixture(bytes:Uint8Array,preset=true,plugin='Patcher') {
  const header=[70,76,104,100,6,0,0,0,preset?48:0,0,1,0,96,0,70,76,100,116]
  const length=[]
  for(let n=bytes.length;n>127;n>>>=7)length.push(n&127|128)
  const name=label(plugin)
  const events=[199,7,...new TextEncoder().encode('20.9.0'),0,...preset?[]:[64,0,0,21,2],201,name.length,...name,
    213,...length,bytes.length>>>(length.length*7),...bytes]
  return Uint8Array.from([...header,...words(events.length),...events])
}
const original=():Effect=>({type:'balance',amount:.5,mix:.8,params:{pan:.4,volume:1},enabled:true})
const options={name:'Routing',index:1}

describe('Patcher project and preset imports',()=>{
  it('opens an empty surface template in a free mixer slot and keeps the active instrument',()=>{
    const p=emptyProject()
    p.channels.push(makeChannel('osc3','Tone',1))
    p.inserts[1]!.effects[0]=original()
    const body=[...words(0),...tlv(2000,words(1,...Array<number>(15).fill(0)))]
    const data=graph(unit(10,'Control Surface',body))
    const plan=patcherPlan(data,p,options)
    expect(plan.surface).toEqual({insert:1,slot:1})
    plan.apply(p)
    expect(p.inserts[1]!.effects[0]).toEqual(original())
    expect(parseProject(p).inserts[1]!.effects[1]).toMatchObject({type:'surface',surface:{items:[]}})
    expect(p.channels[0]?.voice).toBe('osc3')
    body[55]=1
    expect(()=>patcherPlan(graph(unit(10,'Control Surface',body)),p,options)).toThrow(/No supported/)
  })
  it('retains open mixer inputs and does not feed them from the selected channel',()=>{
    const p=emptyProject(),first=p.inserts.length
    p.channels.push(makeChannel('osc3','Tone',1))
    const data=graph(sink,unit(10),unit(20),unit(30),wire(11,30),wire(21,30),wire(31,2))
    expect(()=>patcherPlan(data,p,{...options,importing:true})).toThrow(/No supported/)
    const plan=patcherPlan(data,p,options)
    expect(plan.warnings.join(' ')).toContain('unconnected audio inputs')
    plan.apply(p)
    expect(p.channels[0]?.insert).toBe(1)
    expect(p.inserts[first]!.route).toBe(first+2)
    expect(p.inserts[first+1]!.route).toBe(first+2)
    expect(parseProject(p).inserts[first+2]!.route).toBe(1)
  })
  it('keeps auxiliary outputs isolated even when the saved socket is named after a real insert',()=>{
    const p=emptyProject(),first=p.inserts.length
    p.channels.push(makeChannel('osc3','Tone',1))
    const endpoint=row(tlv(1400,words(100,0,0,4,514,0,0)),tlv(1402,label('Insert 2')))
    const data=graph(source,sink,endpoint,unit(10),wire(1,2),wire(1,10),wire(11,100))
    const plan=patcherPlan(data,p,options)
    expect(plan.warnings.join(' ')).toContain('sidechain destinations')
    plan.apply(p)
    const back=parseProject(importSequence(exportFlp(parseProject(p)),'outputs.flp').project)
    expect(back.channels[0]?.insert).toBe(first)
    expect(back.inserts[first]!.route).toBe(1)
    expect(back.inserts[first+1]!.route).toBe(first+2)
    expect(back.inserts[first+2]).toMatchObject({noOutput:true,name:'Routing · Insert 2'})
  })
  it('retains passthrough audio while translating an internal clock to manual trigger keys',()=>{
    const p=emptyProject()
    p.channels.push(makeChannel('osc3','Original',1))
    const clock=row(tlv(5000,words(3,10)),tlv(5004,label('MIDI Out')),port(10,1,false))
    const data=graph(source,sink,clock,oscillator(20),wire(1,2),wire(10,20),wire(21,2))
    const plan=patcherPlan(data,p,options)
    expect(plan.kind).toBe('generator')
    expect(plan.warnings.join(' ')).toContain('manually on C5')
    plan.apply(p)
    expect(p.channels[0]!.insert).toBe(1)
    expect(p.channels.some(c=>c.midiOut)).toBe(false)
    expect(layerPreview(parseProject(p),p.channels[1]!,60,.7)).toHaveLength(1)
  })
  it('binds exposed E227 targets by socket number after generator routing and preserves source addresses',()=>{
    const expose=tlv(1100,words(110,0,5,0,0,0,0,0))
    const balance=row(tlv(5000,words(2,20)),tlv(5004,label('Fruity Balance')),tlv(5005,words(0,256)),
      port(20,0,true),port(21,0,false),port(110,2,true,1))
    const data=graph(expose,notes,sink,oscillator(10),balance,wire(1,10),wire(11,20),wire(21,2))
    expect(readPatcher(data).exposed?.get(5)).toEqual({module:20,parameter:1})
    expect(readPatcher(graph(expose,expose,balance)).exposed?.has(5)).toBeFalsy()
    const out=new FLWriter()
    const clip:AutomationClip={source:1,target:'volume',insert:1,track:1,beat:4,length:8,
      address:0,parameter:0x8005,scale:1,name:'Volume',points:[{step:0,value:0},{step:8,value:1}],clips:[]}
    out.blob(227,automationLink(clip))
    out.numeric(64,0)
    out.numeric(21,2)
    out.text(201,'Patcher')
    out.blob(213,data)
    writeAutomation(out,clip)
    const bytes=out.finish(0,2)
    const {project:p,source}=openFlSource(bytes,'linked.flp')
    const lane=p.automation[0]!
    expect(lane.target).toBe('fx:0:balance:volume')
    expect(p.inserts[lane.insert]!.effects[0]?.type).toBe('balance')
    expect(lane.points.map(v=>v.value)).toEqual([0,1])
    expect(exportFlEdits(source,p)).toEqual(bytes)
    const projected=parseProject(importSequence(exportFlp(p),'expanded.flp').project)
    expect(projected.automation[0]!.target).toBe(lane.target)
    const events:unknown[]=[]
    const trace=new FlLayout(bytes,{generator(){},effect(){},patch(){},link(...args){events.push(args)}})
    importFL(bytes,'linked.flp',undefined,trace)
    expect(events).toContainEqual(['clip',1,0x8005,true])
  })
  it('keeps a silent Patcher wrapper with a wet automation lane editable after expansion',()=>{
    const data=graph(source,sink,unit(10),unit(20),wire(1,10),wire(11,20),wire(21,2))
    const out=new FLWriter(),control=0x20401f01
    const clip:AutomationClip={source:1,target:'volume',insert:1,track:1,beat:4,length:8,
      address:0x2040,parameter:0x1f01,scale:1,name:'Mix',points:[{step:0,value:0},{step:8,value:1}],clips:[]}
    out.blob(227,automationLink(clip))
    out.numeric(65,1)
    out.blob(223,Uint8Array.from(words(0,control,3200,480,control,6400)))
    out.numeric(64,0)
    out.numeric(21,2)
    out.numeric(22,1)
    out.text(201,'3x Osc')
    out.blob(213,writeOsc3())
    writeAutomation(out,clip)
    for(let i=0;i<=2;i++){
      out.blob(236,Uint8Array.from(words(0,76,0)))
      if(i===1)writeSlot(out,{name:'Patcher',state:data},i,0)
      out.numeric(98,0)
    }
    out.blob(225,Uint8Array.from(words(0,control,0)))
    const bytes=out.finish(0,2)
    const doc=openFlSource(bytes,'blend.flp')
    const p=parseProject(doc.project)
    expect(exportFlEdits(doc.source,doc.project)).toEqual(bytes)
    const q=parseProject(importSequence(exportFlp(p),'blend-expanded.flp').project)
    for(const d of [p,q]){
      expect(d.automation[0]).toMatchObject({target:'fx:0:formula:a',insert:1})
      const event=d.patterns[0]!.events?.[0]!
      expect(event).toMatchObject({target:'fx:0:formula:a',insert:1})
      expect(event.points[0]!.value).toBeCloseTo(.25)
      expect(event.points.at(-1)!.value).toBeCloseTo(.5)
      expect(d.controllers).toHaveLength(2)
      const source=d.inserts[d.channels[0]!.insert]!
      const dry=source.sends![0]!.insert
      const series=d.inserts[source.route!]!
      expect(series.effects.filter(Boolean)).toHaveLength(2)
      const wet=series.route!
      for(const output of [dry,wet]){
        expect(d.inserts[output]!.route??0).toBe(1)
        const link=d.controllers!.find(l=>l.insert===output)!
        expect(link).toMatchObject({source:1,slot:0,output:'formula',target:'fx:0:balance:mix'})
        expect(link.mapping).toBe(output===dry?undefined:'1-Input')
        expect(d.inserts[output]!.effects[0]!.mix).toBe(output===dry?0:1)
      }
    }
  })
  it('places static dry and wet gains after a serial nonlinear patch',()=>{
    const data=graph(source,sink,unit(10),unit(20),wire(1,10),wire(11,20),wire(21,2))
    const p=emptyProject()
    p.channels.push(makeChannel('osc3','Input',1))
    patcherPlan(data,p,{...options,slot:2,mix:.75}).apply(p)
    const entrance=p.inserts[p.channels[0]!.insert]!
    const wet=p.inserts[p.inserts[entrance.route!]!.route!]!
    const dry=p.inserts[entrance.sends![0]!.insert]!
    expect(wet.effects[0]).toMatchObject({type:'balance',mix:.25,params:{volume:0}})
    expect(dry.effects[0]).toMatchObject({type:'balance',mix:.75,params:{volume:0}})
    expect(wet.route).toBe(1)
    expect(dry.route).toBe(1)
    expect(p.controllers).toBeUndefined()
  })
  it('exposes internal sequencer sources only as reversible manual keys for standalone presets',()=>{
    const pulse=(id:number)=>row(tlv(5000,words(3,id)),tlv(5004,label('MIDI Out')),tlv(5005,words(127)),port(id,1,false))
    const data=graph(sink,pulse(10),pulse(20),oscillator(30),oscillator(40),oscillator(50),
      wire(10,30),wire(10,40),wire(20,50),wire(31,2),wire(41,2),wire(51,2))
    const p=emptyProject()
    expect(()=>patcherPlan(data,p,{...options,importing:true})).toThrow(/No supported/)
    const raw=fixture(data),before=raw.slice()
    const plan=preparePatcher(raw,'Pulse.fst',p,1)!
    expect(raw).toEqual(before)
    expect(plan.warnings.join(' ')).toMatch(/C5, C#5.*external MIDI output/)
    plan.apply(p)
    const source=p.channels[0]!
    expect(source).toMatchObject({voice:'sample',source:'Patcher',name:'Manual triggers · Pulse'})
    expect(p.channels.some(c=>c.voice==='midiout'||c.midiOut)).toBe(false)
    expect(layerPreview(p,source,60,.7).map(x=>x.pitch)).toEqual([60,60])
    expect(layerPreview(p,source,61,.7).map(x=>x.pitch)).toEqual([60])
    expect(layerPreview(p,source,62,.7)).toEqual([])
    p.patterns[0]!.notes.push({id:'key',channel:source.id,pitch:61,velocity:.7,pan:0,start:0,length:1})
    const back=parseProject(importSequence(exportFlp(parseProject(p)),'manual.flp').project)
    expect(back.patterns[0]!.notes).toMatchObject([{channel:back.channels[3]!.id,pitch:60}])
  })
  it('preserves mapped first voices and composes input and output colors through converging VFX chains',()=>{
    const identity=Array.from({length:16},(_,i)=>i)
    const colors=(from:number,to:number)=>words(0,...identity,...identity.map(i=>i===from?to:i))
    const data=graph(notes,sink,vfx(10,'VFX Color Mapper',colors(1,2),2),
      vfx(20,'VFX Color Mapper',colors(2,4),3),oscillator(30),oscillator(40),
      wire(1,10),wire(11,20),wire(21,30),wire(1,40),wire(31,2),wire(41,2))
    const p=emptyProject()
    patcherPlan(data,p,options).apply(p)
    const input=p.channels[0]!
    expect(layerPreview(p,input,60,1,1)[1]?.note?.color).toBe(4)
    expect(layerPreview(p,input,60,1,2)).toHaveLength(1)
    p.patterns[0]!.notes.push({id:'n',channel:input.id,pitch:61,velocity:.8,start:0,length:4,color:1})
    const back=parseProject(importSequence(exportFlp(parseProject(p)),'colors.flp').project)
    expect(back.patterns[0]!.notes.map(n=>n.color)).toEqual([1,4])
    p.layers![0]!.branches[0]!.remapColors![4]=16
    expect(()=>parseProject(p)).toThrow()
  })
  it('keeps both Vocodex inputs and rebinds the auxiliary selector after summing its Patcher paths',()=>{
    for(const bus of ['carrierBus','modBus']){
      const raw=writeEffect({type:'vocodex',mix:1,amount:.5,enabled:true,
        params:{modBus:0,carrierBus:0,interlace:0,[bus]:2}})!
      const voice=row(tlv(5000,words(2,30)),tlv(5004,label(raw.name)),tlv(5005,[...raw.state]),
        port(30,0,true),port(31,0,false),port(32,0,true,1))
      const data=graph(notes,sink,voice,oscillator(10),oscillator(20),oscillator(40),wire(1,10),wire(1,20),
        wire(1,40),wire(11,30),wire(21,32),wire(41,32,0x3f000000),wire(31,2))
      const p=emptyProject()
      patcherPlan(data,p,options).apply(p)
      for(const doc of [parseProject(p),parseProject(importSequence(exportFlp(p),'detectors.flp').project)]){
        const destination=doc.inserts.findIndex(row=>row.effects[0]?.type==='vocodex')
        const incoming=sidechainSources(doc.inserts)
        const inputs=incoming[destination]!
        expect(inputs).toHaveLength(2)
        const params=doc.inserts[destination]!.effects[0]!.params!
        expect(params.interlace).toBe(0)
        const aux=inputs[params[bus]!-1]!
        expect(doc.inserts[aux]).toMatchObject({noOutput:true,sends:[{insert:destination,amount:0}]})
        expect(incoming[aux]).toHaveLength(2)
      }
    }
  })
  it('routes only the selected Stereo Shaper difference pin, including the Vocodex auxiliary input',()=>{
    for(const diff of [0,1,2]){
      const raw=writeEffect({type:'stereoshaper',mix:1,amount:.5,enabled:true,params:{diff,ll:8000,lr:-8000}})!
      const matrix=row(tlv(5000,words(2,10)),tlv(5004,label(raw.name)),tlv(5005,[...raw.state]),
        port(10,0,true),port(11,0,false),port(12,0,false,1),port(13,0,false,2))
      const voc=writeEffect({type:'vocodex',mix:1,amount:.5,enabled:true,
        params:{modBus:0,carrierBus:1,interlace:0}})!
      const voice=row(tlv(5000,words(2,30)),tlv(5004,label(voc.name)),tlv(5005,[...voc.state]),
        port(30,0,true),port(31,0,false),port(32,0,true,1))
      const data=graph(source,sink,matrix,voice,unit(20),
        wire(1,10),wire(11,30),wire(12,32),wire(13,20),wire(21,2),wire(31,2))
      const p=emptyProject()
      p.channels.push(makeChannel('osc3','Stereo input',1))
      patcherPlan(data,p,options).apply(p)
      for(const doc of [parseProject(p),parseProject(importSequence(exportFlp(p),'ss-out.flp').project)]){
        const head=doc.inserts[doc.channels[0]!.insert]!
        const shaper=head.effects[0]!
        expect(shaper.type).toBe('stereoshaper')
        const out=effectReturns(head,shaper,doc.channels[0]!.insert)
        if(!diff){
          expect(out).toEqual([])
          expect(shaper.params?.diff).toBe(0)
          continue
        }
        expect(shaper.params?.diff).toBe(2)
        expect(out).toEqual([{bus:1,insert:head.sends![0]!.insert}])
        const destination=doc.inserts[doc.inserts[out[0]!.insert]!.route!]!
        if(diff===1)expect(destination).toMatchObject({noOutput:true,sends:[{insert:head.route,amount:0}]})
        else expect(destination.effects[0]!.type).toBe('balance')
      }
    }
  })
  it('separates a two-band Frequency Splitter onto sorted mixer outputs without summing in the dry signal',()=>{
    const raw=writeEffect({type:'splitter',mix:1,amount:.5,enabled:true,params:{lowOut:1,midOut:2,highOut:3,three:0}})!
    const splitter=row(tlv(5000,words(2,10)),tlv(5004,label(raw.name)),tlv(5005,[...raw.state]),
      port(10,0,true),port(11,0,false,1),port(13,0,false,3))
    const data=graph(source,sink,splitter,unit(20),unit(30),wire(1,10),wire(13,30),wire(11,20),wire(21,2),wire(31,2))
    const p=emptyProject()
    p.channels.push(makeChannel('osc3','Split',1))
    patcherPlan(data,p,options).apply(p)
    for(const doc of [parseProject(p),parseProject(importSequence(exportFlp(p),'split.flp').project)]){
      const index=doc.channels[0]!.insert,head=doc.inserts[index]!
      expect(head.noOutput).toBe(true)
      expect(head.sends).toMatchObject([{amount:0},{amount:0}])
      const fx=head.effects[0]!
      expect(fx).toMatchObject({type:'splitter',params:{lowOut:1,midOut:0,highOut:2}})
      expect(effectReturns(head,fx,index)).toEqual([{bus:1,insert:index+3},{bus:3,insert:index+4}])
      for(const {insert} of head.sends!)expect(doc.inserts[doc.inserts[insert]!.route!]!.route).toBe(1)
    }
  })
  it('bounds nested DirectWave programs and recognizes only the observed extra FLEX flag without mutating input',()=>{
    const p=emptyProject()
    const wave=writeDirectWave({patch:{name:'Bank',volume:1,zones:[{filename:'Kit.flac',root:60,low:0,high:127,
      velMin:0,velMax:127,volume:1,pan:0,rate:44100,frames:8,channels:1,loopStart:0,loopEnd:0,envelope:[0,0,1,0]}]}})
    const flex=writeFlex(defaultFlex())
    flex[2075]=1
    const data=graph(notes,sink,unit(10,'DirectWave',[...wave],true),unit(20,'FLEX',[...flex],true),
      wire(1,10),wire(1,20),wire(11,2),wire(21,2))
    const before=data.slice()
    expect(()=>patcherPlan(data,p,{...options,budget:{...patchBudget(),zones:0}})).toThrow(/zones/)
    patcherPlan(data,p,options).apply(p)
    expect(data).toEqual(before)
    expect(p.channels[0]!.directWave?.zones[0]?.filename).toBe('Kit.flac')
    expect(p.channels[1]!.flex?.pack).toBe(defaultFlex().pack)
    expect(()=>parseProject(p)).not.toThrow()
    flex[2074]=1
    expect(()=>patcherPlan(graph(notes,sink,unit(10,'FLEX',[...flex],true),wire(1,10),wire(11,2)),p,options)).toThrow(/No supported/)
  })
  it('routes matching colors through a periodic chord map and flattens the transformed notes on export',()=>{
    const colors=words(0,...Array.from({length:32},(_,i)=>i%16))
    const keys=words(2,1,0,0,0,0,...Array.from({length:12},(_,i)=>[2,i|((i+7)<<16)]).flat())
    const data=graph(notes,sink,vfx(10,'VFX Color Mapper',colors,3),vfx(20,'VFX Key Mapper',keys),
      oscillator(30),wire(1,10),wire(11,20),wire(21,30),wire(31,2))
    const p=emptyProject()
    patcherPlan(data,p,options).apply(p)
    expect(p.layers).toMatchObject([{thru:false,branches:[{colors:4}]}])
    const source=p.channels[0]!
    expect(layerPreview(p,source,61,.8,1)).toHaveLength(0)
    expect(layerPreview(p,source,61,.8,2).map(x=>x.pitch)).toEqual([61,68])
    p.patterns[0]!.notes.push({id:'n',channel:source.id,pitch:61,velocity:.8,pan:0,start:0,length:4,color:2})
    const again=parseProject(importSequence(exportFlp(p),'vfx.flp').project)
    expect(again.patterns[0]!.notes.map(n=>n.pitch)).toEqual([61,68])
    const load=(data:number[])=>importVfxPreset(fixture(Uint8Array.from(data),true,'VFX Key Mapper'))
    expect(load(keys)?.outputs[0]?.keys?.[61]).toEqual([61,68])
    expect(load(keys.slice(0,-1))).toBeUndefined()
  })
  it('decodes sixteen split zones with transpose, key fades and absolute velocity',()=>{
    const double=(x:number)=>[...new Uint8Array(Float64Array.of(x).buffer)]
    const envelope=(a:number,b:number)=>[
      ...words(3,3,2),...double(0),...double(a),...words(0,0),...double(1),...double(b),...words(0,0),
      ...words(0,-1,-1,-1,-1),
    ]
    const state=Uint8Array.from([...words(3),...Array.from({length:16},(_,i)=>[
      ...envelope(0,i?0:1),...envelope(1,.5),...words(-12),1,0,0,
    ]).flat()])
    const result=importVfxPreset(fixture(state,true,'VFX Keyboard Splitter'))!
    expect(result.outputs).toHaveLength(16)
    expect(result.outputs[0]).toMatchObject({transpose:-12,absoluteVelocity:true})
    expect(result.outputs[0]?.keyGain?.[66]).toBe(.5)
    expect(result.outputs[0]?.velocityGain?.[64]).toBe(.75)
    expect(result.outputs.slice(1).every(x=>x===null)).toBe(true)
  })
  it('maps a pair of instrument paths, preserving the original channel ID and merging into one shared bus',()=>{
    const p=emptyProject()
    const c=makeChannel('keys','Original',2)
    p.channels.push(c)
    const data=graph(notes,sink,oscillator(10),oscillator(20),unit(30),wire(1,10),wire(1,20),
      wire(11,30),wire(21,30),wire(31,2))
    const plan=preparePatcher(fixture(data),'Layered.fst',p,1,c.id)!
    expect(plan.kind).toBe('generator')
    expect(p.channels).toEqual([c])
    expect(c.voice).toBe('keys')
    const n=p.inserts.length
    plan.apply(p)
    expect(p.channels).toHaveLength(2)
    expect(p.channels[0]).toMatchObject({id:c.id,name:'Layered',voice:'osc3'})
    expect(layerPreview(p,p.channels[0]!,60,1)).toHaveLength(2)
    expect(p.channels.map(ch=>p.inserts[ch.insert]!.route)).toEqual([n+2,n+2])
    expect(p.inserts[n+2]).toMatchObject({route:2})
    expect(p.inserts[n+2]!.effects[0]?.type).toBe('balance')
    expect(()=>parseProject(p)).not.toThrow()
    const read=importSequence(fixture(data,false),'test.flp')
    expect(read.project.channels.map(ch=>ch.voice)).toEqual(['osc3','osc3'])
    expect(read.project.layers).toHaveLength(1)
    expect(()=>parseProject(read.project)).not.toThrow()
  })
  it('places a supported serial FX chain in the requested free slots and bypasses unknown modules',()=>{
    const p=emptyProject()
    p.channels.push(makeChannel('keys','Input',1))
    const head=original(),tail=original()
    p.inserts[1]!.effects[0]=head
    p.inserts[1]!.effects[3]=tail
    const data=graph(source,sink,unit(10),unit(20,'path\\Wrapper.dll'),unit(30,'Fruity Balance',words(64,128)),
      wire(1,10),wire(11,20),wire(21,30),wire(31,2))
    const plan=preparePatcher(fixture(data),'Chain.fst',p,1,undefined,1)!
    expect(plan.kind).toBe('effect')
    expect(plan.warnings.join(' ')).toMatch(/Wrapper/)
    const n=p.inserts.length
    plan.apply(p)
    expect(p.inserts).toHaveLength(n)
    expect(p.inserts[1]!.effects.slice(0,4)).toMatchObject([head,{type:'balance'},{params:{pan:.5,volume:.5}},tail])
    expect(()=>parseProject(p)).not.toThrow()
  })
  it('retains pre/post processing and redirects incoming sends when extracting parallel buses',()=>{
    const p=emptyProject(),head=original(),tail=original()
    p.inserts[1]!.effects[0]=head
    p.inserts[1]!.effects[2]=tail
    p.inserts[2]!.route=1
    p.inserts[3]!.sends=[{insert:1,amount:.5}]
    p.automation.push({id:'aux',insert:3,target:'send:1',points:[{step:0,value:.5}]})
    p.patterns[0]!.events=[{id:'main',insert:2,target:'send:1',points:[{step:0,value:1}]}]
    p.channels.push(makeChannel('keys','Keyboard',1))
    const data=graph(source,sink,unit(10),unit(20),wire(1,10),wire(1,20,0x3f000000),wire(11,2),wire(21,2))
    const plan=preparePatcher(fixture(data),'Parallel.fst',p,1,undefined,1)!
    plan.apply(p)
    const entrance=p.channels[0]!.insert
    expect(entrance).not.toBe(1)
    expect(p.inserts[entrance]!.effects[0]).toEqual(head)
    expect(p.inserts[2]!.route).toBe(entrance)
    expect(p.inserts[3]!.sends).toEqual([{insert:entrance,amount:.5}])
    expect(p.automation[0]?.target).toBe('send:'+entrance)
    expect(p.patterns[0]!.events?.[0]?.target).toBe('send:'+entrance)
    expect(p.inserts[1]!.effects.slice(0,3)).toEqual([null,null,tail])
    expect(()=>parseProject(p)).not.toThrow()
  })
  it('preserves sampler volume ADSR on embedded 3x Osc and repeated FLP export',()=>{
    const c=makeChannel('osc3','Oscillator',1)
    c.attack=.24
    c.release=.41
    c.sampler={hold:.15,decay:.25,sustain:.5}
    const v14=new Uint8Array(460)
    v14.set(writeOsc3())
    v14[0]=14
    v14.set(envelopeData(c),164)
    const data=graph(notes,sink,unit(10,'3x Osc',[...v14],true),wire(1,10),wire(11,2))
    const p=emptyProject()
    patcherPlan(data,p,options).apply(p)
    for(const project of [p,importSequence(exportFlp(p),'level.flp').project]){
      const preset=project.channels[0]!
      expect(preset.attack).toBeCloseTo(.24,3)
      expect(preset.release).toBeCloseTo(.41,3)
      expect(preset.sampler?.hold).toBeCloseTo(.15,3)
      expect(preset.sampler?.decay).toBeCloseTo(.25,3)
      expect(preset.sampler?.sustain).toBe(.5)
    }
  })
  it('rejects oversized records, ambiguity, feedback, invalid gains and broken paths without touching a project',()=>{
    const p=emptyProject(),before=JSON.stringify(p)
    const plan=(data:Uint8Array)=>patcherPlan(data,p,options)
    expect(()=>readPatcher(graph(words(0,100,1)))).toThrow(/large/)
    expect(()=>plan(graph(source,sink,unit(10),unit(11)))).toThrow(/Duplicate/)
    expect(()=>plan(graph(source,sink,unit(10),wire(1,10),wire(11,10),wire(11,2)))).toThrow(/feedback/)
    expect(()=>plan(graph(source,sink,unit(10),wire(1,10),wire(11,2,0x7f800000)))).toThrow(/gain/)
    expect(()=>plan(graph(source,sink,unit(10),wire(1,10),...Array.from({length:65},()=>wire(11,2))))).toThrow(/gain/)
    expect(()=>plan(graph(source,sink,unit(10),wire(1,10),wire(12,2)))).toThrow(/path/)
    expect(()=>plan(graph(notes,sink,unit(10,'Patcher',[],true),wire(1,10),wire(11,2)))).toThrow(/instrument/)
    const data=graph(source,sink,unit(10),wire(1,10),wire(11,2))
    const budget=patchBudget()
    budget.modules=1
    patcherPlan(data,p,{...options,budget})
    expect(()=>patcherPlan(data,p,{...options,budget})).toThrow(/modules/)
    expect(JSON.stringify(p)).toBe(before)
  })
})

describe('Patcher control cables',()=>{
  const knob=()=>{
    const surface=newSurface()
    insertWidget(surface,'knob',16,16,'Drive').ports=[233]
    const bytes=writeSurface({...original(),type:'surface',surface,params:{s233:.25}})
    return row(tlv(5000,words(2,100)),tlv(5004,label('Control Surface')),tlv(5005,[...bytes]),
      port(100,2,false,0x10000000+233))
  }
  const balance=row(tlv(5000,words(2,20)),tlv(5004,label('Fruity Balance')),tlv(5005,words(0,256)),
    port(20,0,true),port(21,0,false),port(22,2,true,1),port(23,2,true,0))
  const formula=(text='1-a')=>row(tlv(5000,words(2,30)),tlv(5004,label('Fruity Formula Controller')),
    tlv(5005,[...writeController({...original(),type:'formula',formula:text,params:{a:.5}})]),
    port(30,2,true,0),port(30,2,false,0x10000000))
  const pad=row(tlv(5000,words(2,40)),tlv(5004,label('Fruity X-Y-Z Controller')),
    tlv(5005,[...writePad({...original(),type:'xyzctrl'})]),port(40,2,true,2),port(41,2,false,0x10000002))
  it('preserves sparse output numbers, bidirectional sockets and packed slot offsets across edits',()=>{
    const data=graph(source,sink,knob(),formula(),balance,wire(1,20),wire(21,2),wire(100,30),wire(30,22))
    expect(readPatcher(data).modulation).toEqual([{from:100,port:233,to:30,parameter:0,gain:1},
      {from:30,port:0,to:20,parameter:1,gain:1}])
    const p=newProject(),first=p.inserts.length
    const patch=patcherPlan(data,p,{...options,slot:4})
    expect(patch.surface).toEqual({insert:first,slot:0})
    const h=change(startHistory(p),patch.apply)
    const q=parseProject(h.current)
    expect(p.controllers).toBeUndefined()
    expect(q.inserts[1]!.effects[4]?.type).toBe('balance')
    expect(q.controllers).toMatchObject([
      {source:first,slot:1,output:'formula',insert:1,target:'fx:4:balance:volume'},
      {source:first,slot:0,output:'s233',insert:first,target:'fx:1:formula:a'},
    ])
    expect(q.controllers!.some(t=>needsMemory(q,t))).toBe(false)
    expect(parseProject(importSequence(exportFlp(q),'Knob.flp').project).controllers).toHaveLength(2)
  })
  it('routes a surface through a pad and preserves links when moving an existing chain',()=>{
    const data=graph(source,sink,knob(),pad,balance,wire(1,20),wire(21,2),wire(100,40),wire(41,23))
    const p=newProject()
    patcherPlan(data,p,options).apply(p)
    expect(p.controllers?.map(t=>t.output)).toEqual(['z','s233'])
    const added=graph(source,sink,unit(12),unit(16),wire(1,12),wire(1,16),wire(13,2),wire(17,2))
    const length=p.inserts.length
    patcherPlan(added,p,{...options,slot:3}).apply(p)
    const q=parseProject(p)
    expect(q.controllers).toHaveLength(2)
    expect(q.controllers![0]!.insert).toBeGreaterThanOrEqual(length)
    expect(q.inserts[q.controllers![0]!.insert]!.effects[0]?.type).toBe('balance')
  })
  it('connects note-routed envelopes without treating them as audible generators',()=>{
    const env=row(tlv(5000,words(3,50)),tlv(5004,label('Fruity Envelope Controller')),
      tlv(5005,[...writeNoteController(defaultEnvelope())]),port(50,1,true),port(51,2,false,0x10000002))
    const p=emptyProject()
    const data=graph(notes,sink,oscillator(10),balance,env,wire(1,10),wire(1,50),wire(11,20),wire(21,2),wire(51,22))
    patcherPlan(data,p,options).apply(p)
    expect(parseProject(p).channels.map(c=>c.voice)).toEqual(['osc3','envctrl'])
    expect(p.controllers).toMatchObject([{channel:p.channels[1]!.id,output:'art3',insert:17,target:'fx:0:balance:volume'}])
    expect(p.layers?.[0]?.branches[0]?.target).toBe(p.channels[1]!.id)
  })
  it('prunes unreachable or invalid controllers and leaves multiply driven parameters alone',()=>{
    const p=newProject(),n=p.inserts.length
    const data=graph(source,sink,knob(),formula('notAFormula()'),pad,balance,wire(1,20),wire(21,2),
      wire(100,22),wire(41,22),wire(30,23))
    const plan=patcherPlan(data,p,options)
    plan.apply(p)
    expect(plan.warnings.join(' ')).toMatch(/3 unsupported/)
    expect(p.controllers).toBeUndefined()
    expect(p.inserts).toHaveLength(n)
    expect(p.inserts[1]!.effects[0]?.type).toBe('balance')
  })
})
