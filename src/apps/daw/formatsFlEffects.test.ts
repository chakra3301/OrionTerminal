import { describe, expect, it } from 'vitest'
import { initialBands, isValidEffect } from './fx'
import { activeTarget, updateTargets, decodeTarget, changeMixer, chTarget, level, targetValue, targets } from './automation'
import { canExportMixerPreset, exportFlp, exportFlEdits, openFlSource, exportFsc, exportMixerPreset, importMixerPreset, importSequence } from './formats'
import { automationClips, automationEnvelope, automationLink, patchParameter } from './formatsFlAutomation'
import { isEffectPath, MixerEffects, readEffect, writeEffect } from './formatsFlEffects'
import { emptyProject, makeChannel, type Effect } from './model'
import { parseProject } from './persistence'
import { stepNote } from './project'

function score() {
  const project=emptyProject()
  const channel=makeChannel('osc3','Test',1)
  project.channels.push(channel)
  const pattern=project.patterns[0]!
  const note=stepNote(channel.id,0,60,16,.75)
  pattern.notes.push(note)
  project.clips.push({id:'first',pattern:pattern.id,start:0,length:16,track:1})
  return {project,channel,pattern,note}
}
const make=(type:Effect['type'],params:Record<string,number>={}):Effect=>({
  type,params,mix:1,amount:.5,enabled:true,
})
const balance=()=>make('balance',{pan:-.5,volume:.75})
describe('Native mixer effects',()=>{
  it('keeps a stateless dB Meter in either a project or a preset',()=>{
    const {project}=score()
    const meter:Effect={type:'dbmeter',mix:1,amount:.5,enabled:true}
    project.inserts[1]!.effects[4]=meter
    expect(importMixerPreset(exportMixerPreset(meter))).toMatchObject({name:'Fruity dB Meter',effect:meter})
    const bytes=exportFlp(project)
    const doc=openFlSource(bytes,'meter.flp')
    expect(parseProject(doc.project).inserts[1]!.effects[4]).toEqual(meter)
    expect(exportFlEdits(doc.source,doc.project)).toEqual(bytes)
    expect(readEffect('Fruity dB Meter',new DataView(new ArrayBuffer(1)),120)).toBeUndefined()
  })
  it('keeps dormant slot mix automation until this exact empty slot acquires an effect',()=>{
    const {project}=score()
    const row={id:'empty',insert:1,target:'slot:9:mix' as const,points:[{step:0,value:.2},{step:3,value:.9}]}
    project.automation=[row]
    expect(automationClips(project,canExportMixerPreset)[0]).toMatchObject({parameter:0x1f01,address:0x2049})
    const bytes=exportFlp(project)
    const doc=openFlSource(bytes,'empty.flp')
    expect(exportFlEdits(doc.source,doc.project)).toEqual(bytes)
    const p=parseProject(doc.project),lane=p.automation[0]!
    expect(lane.target).toBe(row.target)
    expect(activeTarget(p,lane)).toBe(true)
    expect(level(lane.target,.2)).toBe(.2)
    expect(targets(p,1)).toContainEqual(expect.objectContaining({target:row.target,initial:1}))
    const alternate={...lane,id:'other'}
    p.patterns[0]!.events=[alternate]
    p.inserts[1]!.effects[8]=balance()
    updateTargets(p)
    expect(p.automation[0]).toBe(lane)
    p.inserts[1]!.effects[9]=balance()
    expect(activeTarget(p,lane)).toBe(false)
    updateTargets(p)
    expect(p.automation[0]).toMatchObject({target:'fx:9:balance:mix',points:lane.points})
    expect(p.patterns[0]!.events?.[0]!.target).toBe('fx:9:balance:mix')
    expect(parseProject(importSequence(exportFlp(p),'filled.flp').project).automation[0]!.target).toBe('fx:9:balance:mix')
    p.inserts[1]!.effects[9]=null
    updateTargets(p)
    expect(p.automation).toEqual([])
  })
  it('round-trips a vacant 25th slot including a pattern event on the same control',()=>{
    const {project}=score()
    const row={id:'top',insert:1,target:'slot:24:mix' as const,points:[{step:0,value:.25},{step:3,value:.75}]}
    project.automation=[row]
    project.patterns[0]!.events=[{...row,id:'event'}]
    const bytes=exportFlp(project)
    const p=parseProject(importSequence(bytes,'high-slot.flp').project)
    expect(p.automation[0]!.target).toBe(row.target)
    expect(p.patterns[0]!.events?.[0]!.target).toBe(row.target)
    p.inserts[1]!.effects[24]=balance()
    updateTargets(p)
    expect(p.automation[0]!.target).toBe('fx:24:balance:mix')
    expect(p.patterns[0]!.events?.[0]!.target).toBe('fx:24:balance:mix')
  })
  it('keeps bypass events dormant on a vacant slot without changing the mix lane',()=>{
    const {project}=score()
    const event={id:'led',target:'slot:2:enabled' as const,insert:1,
      points:[{step:0,value:0,shape:'hold' as const},{step:3,value:1}]}
    project.patterns[0]!.events=[event]
    const p=parseProject(importSequence(exportFlp(project),'slot.flp').project)
    expect(p.patterns[0]!.events?.[0]!.target).toBe(event.target)
    p.inserts[1]!.effects[2]=balance()
    updateTargets(p)
    expect(p.patterns[0]!.events?.[0]!.target).toBe('fx:2:balance:enabled')
  })
  it('restricts vacant targets to unambiguous slot-end records, excluding unsupported wrappers',()=>{
    const f=new MixerEffects()
    f.finish(1,24)
    f.finish(1,7)
    f.finish(1,7)
    f.begin('Unknown effect')
    f.finish(1,4)
    f.wrapper()
    f.finish(1,6)
    f.finish(1,25)
    expect([...f.vacant]).toEqual([64+24])
    expect(decodeTarget('slot:24:mix')).toMatchObject({kind:'slot',slot:24})
    expect(decodeTarget('slot:25:mix')).toBeUndefined()
    expect(decodeTarget('slot:01:mix')).toBeUndefined()
    expect(decodeTarget('fx:24:balance:mix')).toMatchObject({kind:'effect',slot:24})
    expect(decodeTarget('fx:25:balance:mix')).toBeUndefined()
  })
  it('round-trips slot aliases and colors with the original plug-in identity in presets and project edits',()=>{
    const {project}=score()
    const style={name:'合唱 · '+ 'c'.repeat(117),color:'#c0626d'}
    const fx=project.inserts[1]!.effects[4]=balance()
    const original=exportFlp(project)
    Object.assign(fx,style)
    expect(importMixerPreset(exportMixerPreset(fx))).toEqual({name:'Fruity Balance',effect:fx})
    const bytes=exportFlp(project)
    const doc=openFlSource(original,'mix.flp')
    Object.assign(doc.project.inserts[1]!.effects[4]!,style)
    const edited=exportFlEdits(doc.source,doc.project)
    expect(edited).toEqual(bytes)
    const back=openFlSource(edited,'edited.flp')
    const slot=back.project.inserts[1]!.effects[4]!
    expect(slot).toMatchObject(style)
    expect(exportFlEdits(back.source,back.project)).toEqual(edited)
    delete slot.name
    delete slot.color
    expect(exportFlEdits(back.source,back.project)).toEqual(original)
  })
  it('distinguishes the slot enable switch from its wet mix in patterns and the playlist',()=>{
    const {project,pattern}=score()
    const fx=project.inserts[1]!.effects[4]={...balance(),mix:.25}
    const t={insert:1,target:'fx:4:balance:enabled'} as const
    changeMixer(project,t,level(t.target,.5))
    expect(fx.enabled).toBe(true)
    changeMixer(project,t,level(t.target,.499))
    expect(targetValue(project,t)).toBe(0)
    expect(targetValue(project,t,true)).toBe(1)
    expect(fx.enabled).toBe(false)
    expect(targets(project,1)).toContainEqual(expect.objectContaining({target:t.target,initial:0}))
    const row={id:'switch',...t,points:[{step:0,value:0,shape:'hold' as const},{step:2,value:1}]}
    project.automation=[row]
    pattern.events=[row]
    const [clip]=automationClips(project,canExportMixerPreset)
    expect(clip).toMatchObject({parameter:0x1f00,address:0x2044})
    const back=parseProject(importSequence(exportFlp(project),'bypass.flp').project)
    expect(back.inserts[1]!.effects[4]).toMatchObject({enabled:false,mix:.25})
    for(const lane of [back.automation[0],back.patterns[0]!.events?.[0]]){
      expect(lane).toMatchObject(t)
      expect(lane!.points[0]!.value).toBe(0)
      expect(lane!.points.at(-1)!.value).toBe(1)
    }
  })
  it('describes external effects without loading them or exposing installation paths',()=>{
    const fx=new MixerEffects(),warnings=new Set<string>(),p=emptyProject()
    const name=new TextEncoder().encode('/discard/Test plug')
    const bytes=new Uint8Array(32+name.length)
    bytes.set([10],0)
    bytes.set([50,0,0,0,4],4)
    bytes[16]=7
    bytes.set([54,0,0,0,name.length],20)
    bytes.set(name,32)
    fx.begin('Fruity Wrapper')
    fx.state(new DataView(bytes.buffer),120)
    fx.finish(1,2)
    fx.apply(p,125,warnings)
    expect([...warnings].join(' ')).toContain('Test plug (VST3 effect)')
    expect([...warnings].join(' ')).not.toContain('discard')
    expect(p.inserts[1]!.effects[2]).toBeNull()
  })
  it('keeps Delay 2 and Reeverb 2 levels separate from slot mix in projects and controller lanes',()=>{
    const {project,pattern}=score()
    project.inserts[1]!.effects.splice(0,2,...(['delay','reverb'] as const).map(type=>({
      ...make(type,{dryLevel:96,wetLevel:64}),mix:.375,
    })))
    const targets=['fx:0:delay:wetLevel','fx:0:delay:dryLevel','fx:0:delay:mix',
      'fx:1:reverb:wetLevel','fx:1:reverb:dryLevel','fx:1:reverb:mix'] as const
    const lanes=targets.map(target=>({id:target,target,insert:1,points:[{step:0,value:.5},{step:12,value:.8}]}))
    project.automation=lanes
    pattern.events=lanes
    expect(automationClips(project,canExportMixerPreset).map(l=>l.parameter)).toEqual([
      0x8001,0x8002,0x1f01,0x800c,0x800a,0x1f01,
    ])
    const back=parseProject(importSequence(exportFlp(project),'levels.flp').project)
    for(const effect of back.inserts[1]!.effects.slice(0,2)){
      expect(effect).toMatchObject({params:{dryLevel:96,wetLevel:64},mix:.375})
    }
    for(const group of [back.automation,back.patterns[0]!.events!]){
      expect(group.map(a=>a.target).sort()).toEqual([...targets].sort())
      for(const lane of group){
        expect(lane.points[0]!.value).toBeCloseTo(.5,5)
        expect(lane.points.at(-1)!.value).toBeCloseTo(.8,5)
      }
    }
  })
  it('converts Stereo Enhancer width and nonlinear limiter levels in automation and pattern events',()=>{
    const {project,pattern}=score()
    project.inserts[1]!.effects.splice(0,2,make('stereo',{native:1}),make('limiter',{native:1}))
    const targets=['fx:0:stereo:width','fx:0:stereo:trim','fx:0:stereo:pan','fx:0:stereo:delay','fx:1:limiter:limitGain',
      'fx:1:limiter:compThreshold','fx:1:limiter:gateThreshold','fx:1:limiter:limitRelease'] as const
    const lanes=targets.map(target=>({id:target,target,insert:1,points:[{step:0,value:.5},{step:12,value:.75}]}))
    project.automation=lanes
    pattern.events=lanes
    expect(automationClips(project,canExportMixerPreset).map(l=>l.parameter)).toEqual([
      0x8002,0x8001,0x8000,0x8003,0x8000,0x8008,0x8010,0x8005,
    ])
    const back=parseProject(importSequence(exportFlp(project),'levels.flp').project)
    for(const group of [back.automation,back.patterns[0]!.events!]){
      expect(group.map(a=>a.target).sort()).toEqual([...targets].sort())
      for(const lane of group){
        expect(lane.points[0]!.value).toBeCloseTo(.5,2)
        expect(lane.points.at(-1)!.value).toBeCloseTo(.75,2)
      }
    }
  })
  it('maps measured Free Filter controls, 7 Band EQ, legacy rooms and Chorus to editable effects',()=>{
    const words=(...v:number[])=>new DataView(Int32Array.from(v).buffer)
    const legacy=(name:string,...v:number[])=>readEffect('Fruity '+name,words(1,...v),120)
    const lp=legacy('Free Filter',100,512,169,676)!
    expect(lp.type).toBe('lowpass')
    expect(lp.params!.cutoff).toBeCloseTo(1457.07,0)
    expect(lp.params!.q).toBeCloseTo(3.219,2)
    const band=legacy('Free Filter',229,640,169,676)!
    expect(band.bands![3]).toMatchObject({type:'bandpass',enabled:true,gain:0})
    expect(band.bands!.filter(b=>b.enabled)).toHaveLength(1)
    expect(legacy('Free Filter',100,1025,169,676)).toBeUndefined()
    const eq=legacy('7 Band EQ',-300,400,650,500,300,200,150)!
    expect(eq.bands!.map(b=>b.frequency)).toEqual([63,250,500,1500,3000,5000,8000])
    expect(eq.bands![2]!.gain).toBe(6.5)
    const room=legacy('Reeverb',0,8192,10,65536,32768,20,6553,16384,65536,16384)!
    expect(room).toMatchObject({type:'reverb',mix:.2,params:{pre:10,highCut:3000,size:1,diffusion:.5}})
    const chorus=legacy('Chorus',512,5000,256,2500,2500,2500,0,0,0,0,2500,1024)!
    expect(chorus).toMatchObject({type:'chorus',mix:1,params:{rate:1.25,time:17.5,depth:2.5,spread:.25}})
    for(const fx of [chorus,eq,band,lp,room]){
      expect(isValidEffect(fx)).toBe(true)
      expect(importMixerPreset(exportMixerPreset(fx))?.effect.type).toBe(fx.type)
    }
    expect(importMixerPreset(exportMixerPreset(chorus))?.effect).toEqual(chorus)
    for(const name of ['Chorus','Free Filter','7 Band EQ','Reeverb'])
      expect(isEffectPath('Fruity '+name+'/Filter.fst')).toBe(true)
  })
  it('round trips low and high pass frequency and Q automation through nonlinear Free Filter tapers',()=>{
    const {project}=score()
    project.inserts[1]!.effects.splice(0,2,make('lowpass',{q:12}),make('highpass',{q:.35}))
    const targets=['fx:0:lowpass:cutoff','fx:1:highpass:q'] as const
    project.automation=targets.map(target=>({id:target,target,insert:1,points:[{step:0,value:.15},{step:6,value:.8}]}))
    const back=parseProject(importSequence(exportFlp(project),'test').project)
    expect(back.automation.map(lane=>lane.target)).toEqual(targets)
    for(const lane of back.automation){
      expect(lane.points[0]!.value).toBeCloseTo(.15,6)
      expect(lane.points[1]!.value).toBeCloseTo(.8,6)
    }
  })
  it('keeps Soundgoodizer amount local while writing verified host slot controllers',()=>{
    const {project}=score()
    const fx=project.inserts[1]!.effects[0]=make('soundgoodizer',{mode:3,amount:700})
    const amount={insert:1,target:'fx:0:soundgoodizer:amount'} as const
    changeMixer(project,amount,level(amount.target,.4))
    expect(fx.params?.amount).toBe(400)
    const points=[{step:0,value:.6},{step:4,value:.3}]
    project.automation=[
      {id:'amount',...amount,points},
      {id:'mix',insert:1,target:'fx:0:soundgoodizer:mix',points},
      {id:'enabled',insert:1,target:'fx:0:soundgoodizer:enabled',points},
    ]
    expect(patchParameter(project,{insert:1,slot:0},1)).toBeUndefined()
    expect(automationClips(project,canExportMixerPreset).map(c=>c.parameter)).toEqual([0x1f01,0x1f00])
    expect(parseProject(project).automation.map(l=>l.id)).toEqual(['amount','mix','enabled'])
  })
  it('round trips WaveShaper jumps, Fast Dist and Soundgoodizer with separate effect and slot blends',()=>{
    const {project}=score()
    const wave=make('waveshaper',{pre:96,blend:64,post:32,bipolar:1,dc:1,oversample:2,hq:1,smooth:0})
    wave.curve=[
      {x:0,y:0,tension:0,shape:0},{x:.5,y:1,tension:-.25,shape:10},
      {x:.5,y:0,tension:0,shape:0},{x:1,y:.625,tension:.25,shape:3},
    ]
    const plugins=[wave,make('fastdist',{pre:160,threshold:7,mode:1,blend:71,post:110}),
      make('soundgoodizer',{mode:3,amount:700})]
    for(const [i,plugin] of plugins.entries()){
      const fst=exportMixerPreset(plugin)
      expect(importMixerPreset(fst)?.effect).toEqual(plugin)
      project.inserts[1]!.effects[i]={...plugin,mix:.5}
    }
    const back=parseProject(importSequence(exportFlp(project),'test').project)
    expect(back.inserts[1]!.effects).toEqual(project.inserts[1]!.effects)
    const data=writeEffect(wave)!
    const view=new DataView(data.state.buffer)
    expect(view.getFloat64(82,true)).toBe(0)
    for(const offset of [30,34,42,50]){
      const bad=new DataView(data.state.slice().buffer)
      bad.setUint32(offset,0xffffffff,true)
      if(offset===34||offset===42)bad.setFloat64(offset,Infinity,true)
      expect(readEffect(data.name,bad,120)).toBeUndefined()
    }
  })
  it('encodes global, EQ2 and dynamics automation in signature beats',()=>{
    const {project}=score()
    project.signature={numerator:7,denominator:8}
    project.masterPitch=-3.25
    const row=project.inserts[1]!
    row.effects[0]={...make('eq'),bands:initialBands()}
    row.effects[1]=make('panomatic')
    row.effects[2]=make('waveshaper')
    const targets=['tempo','masterPitch','swing','fx:0:eq:gain2','fx:0:eq:frequency4',
      'fx:0:eq:width6','fx:0:eq:trim','fx:1:panomatic:rate','fx:2:waveshaper:post'] as const
    project.automation=targets.map((target,i)=>({
      id:target,insert:i>=3?1:0,target,points:[{step:0,value:.25},{step:6,value:.875}],
      clips:[{id:'placement'+i,track:i+3,start:4,length:4,offset:1.5}],
    }))
    const clips=automationClips(project,canExportMixerPreset)
    expect(clips.map(c=>c.parameter)).toEqual([5,2,1,0x8002,0x800b,0x8014,0x8023,0x8005,0x8002])
    const envelope=new DataView(automationEnvelope(clips[0]!).buffer)
    expect(envelope.getFloat64(45,true)).toBe(3)
    const back=parseProject(importSequence(exportFlp(project),'test').project)
    expect(back.signature).toEqual(project.signature)
    expect(back.masterPitch).toBe(-3.25)
    expect(back.automation.map(a=>a.target)).toEqual(targets)
    for(const lane of back.automation){
      expect(lane.points[0]!.value).toBeCloseTo(.25,6)
      expect(lane.points[1]!.value).toBeCloseTo(.875,6)
      expect(lane.points[1]!.step).toBe(6)
      expect(lane.clips![0]).toMatchObject({start:4,length:4,offset:1.5})
    }
  })
  it('reads strict intervals, source revisions and native Balance controls',()=>{
    const fx=balance()
    const data=writeEffect(fx)!
    expect(data.name).toBe('Fruity Balance')
    const view=new DataView(data.state.buffer,data.state.byteOffset,data.state.length)
    expect(view.getInt32(0,true)).toBe(-64)
    expect(view.getInt32(4,true)).toBe(192)
    expect(readEffect(data.name,view,120)).toEqual(fx)
    view.setInt32(0,-129,true)
    expect(readEffect(data.name,view,120)).toBeUndefined()
    for (const name of ['Fruity Balance','Fruity Delay 2','Fruity Compressor','Fruity Reeverb 2','Fruity Parametric EQ 2'])
      expect(readEffect(name,new DataView(new ArrayBuffer(6)),120)).toBeUndefined()
    expect(readEffect('Fruity Parametric EQ 2',new DataView(new ArrayBuffer(354)),120)).toBeUndefined()
    expect(isEffectPath('Packs/Fruity Parametric EQ 2/Nested/Cuts.fst')).toBe(true)
    expect(isEffectPath('Effects/Fruity Compressor.fst')).toBe(true)
    expect(isEffectPath('Packs/Other Fruity Balance.fst')).toBe(false)
    expect(isEffectPath('Packs/Fruity Delay 3/X.fst')).toBe(true)
    expect(isEffectPath('Effects/Vocodex/Presets/Singing.fst')).toBe(true)
    expect(isEffectPath('Effects/Vocodex/Synthesizer/Data/Presets/Carrier.fst')).toBe(false)
    expect(isEffectPath('Vocodex\\Synthesizer\\Data\\Presets\\Carrier.fst')).toBe(false)
    expect(isEffectPath('Packs/Fruity Delay Bank Demo/X.fst')).toBe(false)
  })
  it('handles slot mix, bypass and song initial values without multiplying the same control twice',()=>{
    const mixer=new MixerEffects()
    const s=writeEffect(balance())!
    mixer.begin(s.name)
    mixer.state(new DataView(s.state.buffer),120)
    mixer.finish(3,4)
    for(const address of [0x20c4,0x70c4]) {
      mixer.control(address,0x1f01,6400)
      mixer.control(address,0x1f00,0)
      mixer.control(address,0x8001,128)
      mixer.control(address,0x8000,96)
    }
    const p=emptyProject()
    mixer.apply(p,125,new Set())
    expect(p.inserts[3]!.effects[4]).toEqual({...balance(),enabled:false,mix:.5,params:{volume:.5,pan:.75}})
  })
  it('keeps plugin identity, enabled status and slot wet level in FLP',()=>{
    const {project}=score()
    const strip=project.inserts[1]!
    strip.effects[1]={...balance(),enabled:false,mix:.5}
    strip.effects[3]={...make('eq',{trim:-6}),bands:initialBands()}
    strip.effects[5]={...make('compressor',{threshold:-12,ratio:4,attack:6.5,release:130,knee:6,trim:0}),mix:.35}
    strip.effects[8]={...make('delay',{sync:5,feedback:.5,ping:1}),mix:.5}
    strip.effects[9]={...make('reverb',{pre:80,decay:1.5}),mix:.25}
    const loaded=parseProject(importSequence(exportFlp(project),'effects.flp').project)
    const effects=loaded.inserts[1]!.effects
    expect(effects.map(f=>f?.type)).toEqual(strip.effects.map(f=>f?.type))
    expect(effects[1]).toEqual(strip.effects[1])
    expect(effects[3]!.params!.trim).toBe(-6)
    expect(effects[5]).toEqual({...strip.effects[5],params:{...strip.effects[5]!.params,native:1,
      cThreshold:-120,cRatio:40,cAttack:65,cRelease:130,cStyle:1,cGain:0,uiRevision:2,uiMeter:1}})
    expect(effects[8]).toMatchObject(strip.effects[8]!)
    expect(effects[9]!.params!.pre).toBeCloseTo(31*500/192)
    expect(effects[9]!.params!.decay).toBe(1.5)
    expect(effects[9]!.mix).toBe(.25)
    expect(importMixerPreset(exportFlp(project))).toBeUndefined()
  })
  it('converts peak Q to the measured octave response, across both sides of the neutral point',()=>{
    const fx={...make('eq'),bands:initialBands()}
    const middle=fx.bands[3]!
    middle.frequency=440
    middle.gain=12
    middle.q=2/3
    const state=writeEffect(fx)!.state
    const view=new DataView(state.buffer)
    expect(view.getInt32(16,true)).toBe(1200)
    expect(view.getInt32(18*4,true)).toBeCloseTo(25412,0)
    const back=importMixerPreset(exportMixerPreset(fx))!.effect
    expect(back.bands![3]!.q).toBeCloseTo(2/3,4)
    expect(back.bands![3]!.frequency).toBeCloseTo(440,1)
    expect(back.bands![3]!.gain).toBe(12)
  })
  it('limits FST handling to supported native effects',()=>{
    for(const type of ['eq','balance','reverb','delay','compressor','clipper','stereo','limiter','panomatic'] as const) {
      const fx=make(type)
      expect(canExportMixerPreset(type)).toBe(true)
      const preset=exportMixerPreset(fx)
      const restored=importMixerPreset(preset)
      expect(restored?.effect.type).toBe(type)
      expect(isValidEffect(restored?.effect)).toBe(true)
      expect(()=>importMixerPreset(preset.slice(0,-1))).toThrow(/Truncated/)
    }
    expect(canExportMixerPreset('phaser')).toBe(false)
    expect(()=>exportMixerPreset(make('phaser'))).toThrow(/cannot be exported/)
    expect(importMixerPreset(new Uint8Array(44))).toBeUndefined()
  })
  it('preserves native separation, phase offset, clip threshold and fader mapping',()=>{
    const fx=make('stereo',{native:1,width:1.75,pre:1,polarity:2,pan:-.5,delay:-500,trim:0})
    const data=writeEffect(fx)!
    expect([...new Int32Array(data.state.buffer)]).toEqual([-64,256,-96,-512,0,2])
    expect(importMixerPreset(exportMixerPreset(fx))?.effect).toEqual(fx)
    const state=new Int32Array([64,64])
    const clipper=readEffect('Fruity Soft Clipper',new DataView(state.buffer),120)!
    expect(clipper.params?.threshold).toBeCloseTo(-6.0206)
    expect(clipper.params?.trim).toBeCloseTo(-12.703,1)
    expect([...new Int32Array(writeEffect(clipper)!.state.buffer)]).toEqual([64,64])
    state[0]=128
    expect(readEffect('Fruity Soft Clipper',new DataView(state.buffer),120)).toBeUndefined()
  })
})

describe('Automation clips and note properties',()=>{
  it('preserves shared clips, muted placements, independent curves and unplaced controllers',()=>{
    const {project}=score()
    const points=[{step:0,value:.1},{step:8,value:.9}]
    project.automation=[
      {id:'v',insert:1,target:'volume',points,clips:[
        {id:'a',start:1,track:2,offset:3,length:4},
        {id:'b',start:5,track:4,muted:true,length:6},
        {id:'c',start:11,track:4,length:4,points:[{step:0,value:.75,shape:'hold'},{step:3,value:.1}]},
      ]},
      {id:'p',insert:1,target:'pan',points,clips:[]},
    ]
    expect(automationClips(project)).toHaveLength(3)
    const back=parseProject(importSequence(exportFlp(project),'clips.flp').project)
    expect(back.automation).toHaveLength(2)
    expect(back.automation[0]!.points).toEqual(points)
    expect(back.automation[0]!.clips).toMatchObject([
      {track:2,start:1,offset:3,length:4},{track:4,start:5,length:6,muted:true},
      {track:4,start:11,length:4,points:project.automation[0]!.clips![2]!.points},
    ])
    expect(back.automation[1]!.clips).toEqual([])
  })
  it('emits a rack envelope, explicit parameter address and audible Playlist row',()=>{
    const {project}=score()
    project.mutedTracks=[2]
    project.automation=[
      {id:'v',insert:1,target:'volume',points:[{step:0,value:0},{step:8,value:.8},{step:16,value:0}]},
      {id:'p',insert:1,target:'pan',points:[{step:0,value:0},{step:16,value:1}]},
    ]
    const [clip,pan]=automationClips(project)
    expect(clip).toMatchObject({source:1,track:3,length:16})
    const link=new DataView(automationLink(pan!).buffer)
    expect(link.getUint32(8,true)).toBe(0x20401fc1)
    expect(link.getUint16(2,true)).toBe(2)
    const data=new DataView(automationEnvelope(clip!).buffer)
    expect(data.getUint32(17,true)).toBe(3)
    expect(data.getFloat64(45,true)).toBe(2)
    expect(data.getFloat64(53,true)).toBe(.8)
    const back=parseProject(importSequence(exportFlp(project),'a.flp').project)
    expect(back.clips).toHaveLength(1)
    expect(back.channels).toHaveLength(1)
    expect(back.automation.map(a=>a.points)).toEqual(project.automation.map(a=>a.points))
    expect(back.automation.map(a=>a.target)).toEqual(['volume','pan'])
  })
  it('preserves duplicate-time jumps and extends an isolated controller value',()=>{
    const {project}=score()
    project.automation=[
      {id:'v',insert:0,target:'volume',points:[{step:3,value:.5},{step:3,value:.7},{step:6.25,value:1}]},
      {id:'p',insert:0,target:'pan',points:[{step:0,value:.25}]},
    ]
    const back=importSequence(exportFlp(project),'a.flp').project
    expect(back.automation[0]!.points).toEqual([{step:0,value:.5},...project.automation[0]!.points])
    expect(back.automation[1]!.points.every(p=>p.value===.25)).toBe(true)
  })
  it('keeps segment shapes on outgoing points and skips unrecognized destinations',()=>{
    const {project}=score()
    project.automation=[
      {id:'v',insert:0,target:'volume',points:[
        {step:0,value:0,shape:'curve',tension:.5},{step:4,value:.75,shape:'hold'},
        {step:8,value:.25,shape:'smooth',tension:-.25},{step:16,value:.95},
      ]},
      {id:'u',insert:0,target:'fx:8:eq:missing',points:[{step:0,value:.1}]},
    ]
    const back=importSequence(exportFlp(project),'a.flp').project
    expect(back.automation.map(a=>a.target)).toEqual(['volume'])
    expect(back.automation[0]!.points).toEqual(project.automation[0]!.points)
  })
  it('binds channel and effect automation by rack index and slot, respecting their fader ranges',()=>{
    const {project,channel}=score()
    project.inserts[1]!.effects[2]=balance()
    project.inserts[1]!.effects[4]=make('eq')
    const points=[{step:0,value:.8},{step:1,value:.4}]
    project.automation=[
      {id:'a',insert:1,target:chTarget(channel.id,'volume'),points},
      {id:'b',insert:1,target:chTarget(channel.id,'pan'),points},
      {id:'c',insert:1,target:chTarget(channel.id,'cutoff'),points},
      {id:'d',insert:1,target:'fx:2:balance:volume',points},
      {id:'e',insert:1,target:'fx:2:balance:pan',points},
      {id:'f',insert:1,target:'fx:4:eq:mix',points},
    ]
    const clips=automationClips(project,canExportMixerPreset)
    expect(clips.map(c=>new DataView(automationLink(c).buffer).getUint32(8,true))).toEqual(
      [0,1,2,0x20428001,0x20428000,0x20441f01])
    expect(new DataView(automationEnvelope(clips[0]!).buffer).getFloat64(29,true)).toBe(1)
    const back=parseProject(importSequence(exportFlp(project),'a.flp').project)
    expect(back.automation.map(a=>a.target)).toEqual(project.automation.map(a=>a.target.replace(channel.id,back.channels[0]!.id)))
    expect(back.automation.every(a=>a.points.length===2&&a.points[0]!.value===.8)).toBe(true)
  })
  it('round-trips note controls without conflating note colors and mute flags',()=>{
    const {project,note,channel,pattern}=score()
    const fields={fine:-250,release:.75,slide:true,muted:true,color:11,modX:1,modY:.25}
    Object.assign(note,fields)
    pattern.notes.push({...stepNote(channel.id,4),portamento:true,color:2})
    for(const file of [exportFlp(project),exportFsc(project,pattern.id,channel.id)]) {
      const back=parseProject(importSequence(file,'slide').project)
      expect(back.patterns[0]!.notes).toMatchObject([fields,{portamento:true,color:2,muted:false}])
    }
  })
  it('retains the pitch wheel span and volume multiplier independently of rack levels',()=>{
    const {project,channel}=score()
    Object.assign(channel,{tune:12,bend:-4,bendRange:7,multiplier:1.5})
    const points=[{step:0,value:.25},{step:4,value:.75}]
    project.automation=[
      {id:'a',insert:1,target:chTarget(channel.id,'bend'),points},
      {id:'b',insert:1,target:chTarget(channel.id,'multiplier'),points},
    ]
    expect(automationClips(project).map(a=>a.parameter)).toEqual([4,17])
    const back=parseProject(importSequence(exportFlp(project),'wheel.flp').project)
    expect(back.channels[0]).toMatchObject({tune:0,bend:8,bendRange:7,multiplier:1.5})
    expect(back.automation[0]!.points.map(p=>p.value)).toEqual([.375,.875])
    expect(back.automation[1]!.points).toEqual(points)
    expect(points[0]!.value).toBe(.25)
  })
})
