// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { automatable, cloneEffect, isValidEffect, presets, settings } from './fx'
import { shapeBetween } from './fxShapeMath'
import { readEffect, writeEffect } from './formatsFlStudioFx'
import { studioSpecs, tuneScale,voiceCarriers, type StudioType } from './fxStudio'
import { makeChain } from './fxStudioChain'
import { phaseHz,phaseRate } from './fxStudioPedals'
import { makePedals,makeVintagePhase } from './fxStudioPedalAudio'
import { makeTransporter,makeShortLimiter,makeScratch } from './fxStudioLoopAudio'
import { storeImpulse,decodeImpulse } from './fxImpulse'
import { scratchLeaf,scratchWav } from './formatsFlScratch'
import { makeLifter,makeEmphasis,makeSqueeze,bassCut,bassGain,emphasisDelay,squeezeStep,punchTime } from './fxStudioMaster'
import { studioTables } from './fxStudioAudio'
import { spectrum } from './fxAnalyzer'
import { processorFrames } from './fxLatency'
import { makePitchShift } from './fxStudioPitch'
import { makeCenter, makeFlangus, makeStereoShaper, type StudioRun } from './fxStudioDsp'
import { makeMaximus } from './fxStudioMax'
import { makeDelay3, echoSeconds } from './fxStudioDelay'
import { makeFilter, makeDelayBank, makeLovePhilter, makeStudioFilter } from './fxStudioBanks'
import { makeGrossBeat, makePitcher } from './fxStudioTime'
import { makeMultiComp, compressorCutoff } from './fxStudioComp'
import { makeSpreader, makeTransient, makeBlood, bypassHz } from './fxStudioColor'
import { makeVocoder } from './fxStudioVoice'
import { makeEffector,padBeats } from './fxStudioPad'
import { graphicMap,makeEquo } from './fxStudioGraphic'
import { luxeGain,luxeTime,luxeDecay,makeLuxe } from './fxStudioLuxe'
import { flangeTime,flangeRate,vintageDelay,vintageRate,makeFlanger,makeVintage,makeHyper } from './fxStudioMod'
import { splitGain,splitHz,splitDelay,makeSplitter } from './fxStudioSplit'
import { makeBassBoost,makeSend,makeMute,makeClassicDelay,classicTempo,makeShift,shiftHz,makePhase,phaserRate } from './fxStudioClassic'
import type { Effect } from './model'

const rate=44100
const passthrough:StudioRun=(input,output)=>output.forEach((channel,i)=>channel.set(input[i]!))
const fx=(type:StudioType,params:Record<string,number>={},maps?:Effect['maps']):Effect=>
  ({type,params,maps,mix:1,enabled:true,amount:.5})
const points=(...nodes:number[][])=>nodes.map(([x=0,y=0,shape=0,tension=0])=>({x,y,shape,tension}))
const impulse=(n=40000)=>{const a=new Float32Array(n);a[0]=1;return a}
const sine=(hz:number,level=.125,n=rate)=>Float32Array.from({length:n},(_,i)=>level*Math.sin(2*Math.PI*hz*i/rate))
const pair=(n:number)=>[new Float32Array(n),new Float32Array(n)] as const
function render(effect:Effect,source:Float32Array,other=new Float32Array(source.length),bpm=120){
  const config={values:{},tables:studioTables(effect)}
  const processors:Record<StudioType,()=>StudioRun>={
    center:()=>makeCenter(rate),
    hardcore:()=>makePedals(rate),vintagephaser:()=>makeVintagePhase(rate,phaseHz,phaseRate),
    transporter:()=>makeTransporter(rate),emphasizer:()=>makeShortLimiter(rate),scratcher:()=>makeScratch(rate,config),
    distructor:()=>makeChain(rate),squeeze:()=>makeSqueeze(rate,squeezeStep,punchTime),
    lowlifter:()=>makeLifter(rate,bassCut,bassGain),emphasis:()=>makeEmphasis(rate,emphasisDelay),
    wavecandy:()=>passthrough,spectroman:()=>passthrough,dbmeter:()=>passthrough,
    pitchshift:()=>makePitchShift(rate),
    flsend:()=>makeSend(rate),bassboost:()=>makeBassBoost(rate),mute2:()=>makeMute(rate),
    delay1:()=>makeClassicDelay(rate,classicTempo),frequencys:()=>makeShift(rate,shiftHz),flphaser:()=>makePhase(rate,phaserRate),
    flanger:()=>makeFlanger(rate,flangeTime,flangeRate),vintagechorus:()=>makeVintage(rate,vintageRate,vintageDelay),
    hyperchorus:()=>makeHyper(rate),splitter:()=>makeSplitter(rate,splitGain,splitHz,splitDelay),
    equo:()=>makeEquo(rate,config),luxeverb:()=>makeLuxe(rate,luxeGain,luxeTime,luxeDecay),
    vocoder:()=>makeVocoder(rate,config,false),vocodex:()=>makeVocoder(rate,config,true),effector:()=>makeEffector(rate,padBeats),
    multicomp:()=>makeMultiComp(rate,compressorCutoff),spreader:()=>makeSpreader(rate,bypassHz),
    blood:()=>makeBlood(rate),transient:()=>makeTransient(rate),
    flangus:()=>makeFlangus(rate),stereoshaper:()=>makeStereoShaper(rate),maximus:()=>makeMaximus(rate,config),
    delay3:()=>makeDelay3(rate,echoSeconds),delaybank:()=>makeDelayBank(rate,makeFilter),
    lovephilter:()=>makeLovePhilter(rate,config,makeFilter),grossbeat:()=>makeGrossBeat(rate,config),
    pitcher:()=>makePitcher(rate),filter:()=>makeStudioFilter(rate,false),fastlp:()=>makeStudioFilter(rate,true),
  }
  const kernel=processors[effect.type as StudioType]()
  const wet=pair(source.length),dry=pair(source.length)
  const p=settings(effect)
  for(let j=0;j<source.length;j+=128){
    const block=(a:Float32Array)=>a.subarray(j,j+128)
    kernel([block(source),block(other)],wet.map(block),p,bpm,j*bpm/(rate*60),dry.map(block))
  }
  return {l:wet[0],r:wet[1],dry:dry[0]}
}

describe('studio effects and project safety',()=>{
  it('matches the bipolar shelf and peak controls and applies band and shaper modulation',()=>{
    const x=new Float32Array(4096).fill(.01)
    for(const gain of [0,32,64,96,128]){
      const shelf=render(fx('lovephilter',{b0Type:8,b0Low:gain}),x)
      expect(shelf.l.at(-1)).toBeCloseTo(.01*2**((gain-64)*6/64),5)
    }
    for(const b0Type of [8,9,10]){
      const flat=render(fx('lovephilter',{b0Type,b0Low:64}),x)
      expect(flat.l.every(n=>Math.abs(n-.01)<1e-6)).toBe(true)
    }
    const off=points([0,0],[1,0])
    const silent=render(fx('lovephilter',{b0Band:128,b0Low:0},{b0P5X:off}),x)
    expect(silent.l.every(n=>n===0)).toBe(true)
    const dry=render(fx('lovephilter',{b0Mode:0,b0Shape:1},{b0Shape:off,b0P7X:off}),x)
    expect(dry.l).toEqual(x)
  })
  it('validates, clones and renders all built-in patches',()=>{
    for(const type of Object.keys(studioSpecs) as StudioType[])for(const preset of presets(type)){
      const effect={...fx(type),...preset}
      expect(isValidEffect(JSON.parse(JSON.stringify(effect))),type+' / '+preset.name).toBe(true)
      const copy=cloneEffect(effect)
      expect(copy).toEqual(effect)
      if(effect.maps)for(const key in effect.maps)expect(copy.maps![key]![0]).not.toBe(effect.maps[key]![0])
      const source=sine(391,.13,6000)
      const {l,r}=render(copy,source)
      expect(l.every(Number.isFinite)&&r.every(Number.isFinite)).toBe(true)
    }
  })
  it('rejects out-of-bounds, malformed or oversized maps and malformed native envelopes',()=>{
    const valid=fx('maximus',{}, {low:points([0,0],[1,1])})
    for(const map of [points([0,0]),points([.5,.5],[.4,.5]),points([0,1],[1,-1]),points([0,1],[1,0,13]),
      points([0,0],[1,1,0,2]),Array(2049).fill({x:0,y:0,shape:0,tension:0})])
      expect(isValidEffect({...valid,maps:{low:map}})).toBe(false)
    expect(isValidEffect({...valid,mapNames:{low:'x'.repeat(161)}})).toBe(false)
    expect(isValidEffect({...valid,nativeState:'AAAA'})).toBe(false)
    expect(isValidEffect({...valid,type:'stereoshaper'})).toBe(false)
    expect(automatable('grossbeat','timeSlot')).toBe(true)
    expect(automatable('lovephilter','pattern')).toBe(true)
    expect(automatable('lovephilter','b0CutoffLength0')).toBe(false)
  })
  it('round-trips original FL payloads, including fractional map tension, switched fields and edits',()=>{
    for(const type of ['stereoshaper','delaybank','flangus','delay3','maximus','blood','transient','spreader','multicomp'] as const)
    for(const patch of presets(type)){
      const source={...fx(type),...patch}
      const {state,name}=writeEffect(source,128)!
      const restored=readEffect(name,new DataView(state.buffer),128)!
      expect(isValidEffect(restored),name).toBe(true)
      expect(writeEffect(restored,128)!.state).toEqual(state)
      expect(readEffect(name,new DataView(state.buffer,0,state.length-1),128)).toBeUndefined()
      if(type==='maximus'){
        restored.maps!.master=points([0,0],[.5,.35,0,.22],[1,.39])
        const edited=writeEffect(restored,128)!.state
        const result=readEffect(name,new DataView(edited.buffer),128)!
        expect(result.maps!.master![1]!.y).toBe(.35)
        expect(result.maps!.master![1]!.tension).toBeCloseTo(.22,5)
      }
    }
  })
  it('upgrades legacy Delay Bank only when new time precision requires it',()=>{
    const {state,name}=writeEffect(fx('delaybank'),120)!
    const d=new DataView(state.buffer)
    d.setInt32(0,15,true)
    for(let i=0;i<8;i++)d.setInt32(52+64*i,144,true)
    const original=readEffect(name,d,120)!
    expect(original.params!.bank0time).toBe(1440)
    expect(writeEffect(original,120)!.state).toEqual(state)
    original.params!.bank0time=1441
    expect(writeEffect(original,120)!.state[0]).toBe(16)
  })
})

// Golden numbers below come from original synthetic mono pulses,
// stereo sines, fixed-gain ramps and beat grids through the installed
// renderer. No FL assets, presets or executables are needed by the tests.
describe('measured studio DSP',()=>{
  it('retains independent dry and wet controls inside the slot mix',()=>{
    for(const type of ['delay','reverb'] as const){
      const source={...fx('emphasizer'),type}
      expect(settings(source)('wetLevel')).toBe(128)
      expect(settings(source)('dryLevel')).toBe(0)
      for(const key of ['wetLevel','dryLevel']){
        expect(automatable(type,key)).toBe(true)
        expect(isValidEffect({...source,params:{[key]:160}})).toBe(true)
        expect(isValidEffect({...source,params:{[key]:161}})).toBe(false)
      }
    }
  })
  it('aligns a two-millisecond peak detector and calibrates Emphasizer input gain and level matching',()=>{
    const x=impulse(1000)
    x[0]=.1
    const boosted=render(fx('emphasizer',{input:2500}),x)
    expect(boosted.dry.findIndex(Boolean)).toBe(88)
    expect(boosted.l.findIndex(Boolean)).toBe(88)
    expect(boosted.l[88]).toBeCloseTo(.1*10**.3,6)
    expect(render(fx('emphasizer',{input:2500,match:1}),x).l[88]).toBeCloseTo(.1,6)
    expect(render(fx('emphasizer',{input:10000,bypass:1}),x).l[88]).toBeCloseTo(.1,6)
    expect(render(fx('emphasizer',{input:10000,intensity:10000}),x).l[88]).toBeCloseTo(.9999,6)
    expect(processorFrames(fx('emphasizer'),48000)).toBe(96)
  })
  it('aligns Transporter history and sends both loop heads to an isolated stereo return',()=>{
    const x=sine(437,.18,12000)
    const effect=fx('transporter',{dry:0,mode:3,minimum:2,trigger:2,skip:1,sendOut:1})
    const wet=[...pair(x.length)],send=[...pair(x.length)],dry=[...pair(x.length)]
    makeTransporter(rate)([x,x],wet,settings(effect),120,0,dry,[],[],send)
    expect(wet[0]!.some(Boolean)).toBe(false)
    expect(dry[0]!.findIndex(Boolean)).toBe(221)
    expect(send[0]!.findIndex(Boolean)).toBe(5514)
    expect(send[0]![6000]).toBeCloseTo(x[487]!,6)
    expect(send[1]).toEqual(send[0])
    expect(automatable('transporter','sendOut')).toBe(false)
    expect(processorFrames(fx('transporter',{look:0}),rate)).toBe(0)
  })
  it('uses a loaded stereo record, restores its gain and writes only a portable file name',()=>{
    const record=storeImpulse('One / two.wav',sine(440,.25),sine(880,.125))
    const effect={...fx('scratcher',{speed:.75,hold:0,irPeak:.25}),impulse:record}
    const silence=new Float32Array(12000)
    expect(isValidEffect(effect)).toBe(true)
    const played=render(effect,silence)
    expect(Math.max(...played.l.slice(-1000))).toBeCloseTo(.25,4)
    expect(Math.max(...played.r.slice(-1000))).toBeCloseTo(.125,4)
    const held=render({...effect,params:{hold:1,position:.5}},silence)
    expect(held.l.some(Boolean)).toBe(false)
    expect(render(fx('scratcher'),impulse(1024)).l[0]).toBe(1)
    const {state,name}=writeEffect(effect,120)!
    const restored=readEffect(name,new DataView(state.buffer),120)!
    expect(restored.impulsePath).toMatch(/^_two-[0-9a-f]+\.wav$/)
    expect(restored.impulsePath).toBe(scratchLeaf(effect))
    const decoded=decodeImpulse(restored.impulsePath!,scratchWav(effect).buffer)
    expect(decoded.peak).toBeCloseTo(.25,4)
    expect(decoded.impulse.frames).toBe(rate)
    expect(isValidEffect({...effect,impulse:{...record,frames:rate*8+1}})).toBe(false)
    expect(isValidEffect({...restored,impulsePath:'../test.wav'})).toBe(false)
    expect(automatable('scratcher','position')).toBe(true)
    expect(automatable('scratcher','irPeak')).toBe(false)
  })
  it('uses measured pan-matrix gain, delay polarity and phase all-pass response',()=>{
    const l=impulse(4000),r=impulse(4000)
    const matrix=render(fx('stereoshaper',{ll:6400,lr:3200}),l)
    expect(matrix.l[0]).toBeCloseTo(.366025,5)
    expect(matrix.r[0]).toBeCloseTo(.158036,5)
    const lag=render(fx('stereoshaper',{delay:2048}),l,r)
    expect(lag.l.indexOf(1)).toBe(0)
    expect(lag.r.indexOf(1)).toBe(676)
    const phase=render(fx('stereoshaper',{phase:2048}),l,r)
    expect(phase.r[0]).toBeCloseTo(.9137,2)
    expect(phase.r[1]).toBeCloseTo(-.16498,2)
    expect(phase.r.reduce((a,b)=>a+b*b,0)).toBeCloseTo(1,5)
  })
  it('sums Stereo Shaper wet plus difference to the untouched source in pre and post order',()=>{
    const input=[impulse(2048),sine(440,.09,2048)]
    for(const post of [0,1]){
      const output=[...pair(2048)],send=[...pair(2048)]
      const p=settings(fx('stereoshaper',{diff:2,post,phase:-2048,delay:2048,rl:-6400,lr:6400}))
      makeStereoShaper(rate)(input,output,p,120,0,undefined,undefined,undefined,send)
      expect(send[0]![0]).toBeGreaterThan(.05)
      for(const [c,data] of input.entries()){
        const err=data.reduce((m,v,i)=>Math.max(m,Math.abs(output[c]![i]!+send[c]![i]!-v)),0)
        expect(err).toBeLessThan(1e-7)
      }
    }
  })
  it('matches Delay Bank taps and applies stereo offsets once per train',()=>{
    const source=impulse()
    const a=render(fx('delaybank',{dry:0,bank0time:1440}),source)
    expect(a.l[16538]).toBeCloseTo(.5,5)
    expect(a.l[33076]).toBeCloseTo(.25,5)
    const b=render(fx('delaybank',{dry:0,bank0time:144,bank0offset:128}),source,source)
    expect(b.r[1756]).toBeCloseTo(.5,5)
    expect(b.r[3410]).toBeCloseTo(.25,5)
    const c=render(fx('delaybank',{dry:0,bank0time:144,bank0fbLevel:96,bank0mode:3}),source)
    expect(c.r[1654]).toBeCloseTo(.75,5)
    expect(c.l[3308]).toBeCloseTo(.5625,5)
    const d=render(fx('delaybank',{dry:0,bank0time:384,bank0sync:0}),source)
    expect(d.l[4410]).toBeCloseTo(.5,5)
  })
  it('tracks bank filter topology, resonance, panning and oversampling delay',()=>{
    const x=impulse(4096)
    const knobs={dry:0,bank0mode:0,bank0cut:32768,bank0q:32768}
    const band=render(fx('delaybank',{...knobs,bank0type:2}),x)
    expect(band.l[0]).toBeCloseTo(.11253,3)
    expect(band.l[1]).toBeCloseTo(.19883,3)
    const triple=render(fx('delaybank',{...knobs,bank0type:2,bank0slope:2}),x)
    expect(triple.l[0]).toBeCloseTo(.17656,3)
    const pan=render(fx('delaybank',{...knobs,bank0pan:128}),x)
    expect(pan.l[0]).toBeCloseTo(0,5)
    expect(pan.r[0]).toBeCloseTo(Math.SQRT1_2,5)
    const effect=fx('delaybank',{dry:0,bank0time:144,oversample:1})
    const sampled=render(effect,x)
    expect(sampled.dry.indexOf(1)).toBe(3)
    expect(processorFrames(effect,rate)).toBe(3)
    expect(sampled.l[1657]).toBeCloseTo(.28833,3)
  })
  it('recreates sync and free delay offsets, bypass and feedback',()=>{
    for(const [time,frames] of [[0,44],[24,64],[48,106],[96,276],[192,1155],[384,6572],[550,17376],[768,44100]] as const)
      expect(Math.floor(echoSeconds(time,false,120)*rate)).toBe(frames)
    const x=impulse()
    const a=render(fx('delay3',{dry:0,filter:3,distortion:0,time:96}),x)
    expect(a.l.indexOf(1)).toBe(11025)
    expect(a.l[22050]).toBeCloseTo(.625,5)
    const b=render(fx('delay3',{dry:0,filter:3,distortion:0,time:96}),x,undefined,60)
    expect(b.l.indexOf(1)).toBe(22050)
    const c=render(fx('delay3',{dry:0,filter:3,distortion:0,model:3}),x)
    expect(c.l[0]).toBe(1)
  })
  it('models Delay 3 tone, the early dispersion tap and dynamic drive',()=>{
    const knobs={model:3,dry:0,feedback:0,filter:3,distortion:0}
    const x=impulse(4096)
    expect(render(fx('delay3',{...knobs,tone:-1500}),x).l[0]).toBeCloseTo(.08498,4)
    expect(render(fx('delay3',{...knobs,tone:3000}),x).l[0]).toBeCloseTo(.76427,4)
    const diffuse=render(fx('delay3',{...knobs,model:1,time:16,diffusion:6000,spread:3000}),x)
    expect(diffuse.l[1477]).toBeCloseTo(.499,5)
    expect(diffuse.l[1837]).toBeCloseTo(.751,5)
    expect(diffuse.l[2197]).toBeCloseTo(-.37475,4)
    const clip=render(fx('delay3',{...knobs,distortion:1,asymmetry:6000}),x,x.map(n=>-n))
    expect(clip.l[0]).toBeCloseTo(.875,5)
    expect(clip.r[0]).toBe(0)
    const held=new Float32Array(4096).fill(.78037)
    const limit=render(fx('delay3',{...knobs,level:3000}),held)
    expect(limit.l[100]).toBeCloseTo(.42035,4)
    expect(limit.l[4095]).toBeCloseTo(.17228,5)
    const bits=render(fx('delay3',{...knobs,bits:0}),held)
    expect(bits.l[0]).toBe(.75)
  })
  it('places the shortest Flangus delay at 8 samples and offsets the opposite side',()=>{
    const a=render(fx('flangus',{dry:0,wet:128,order:1,speed:0,depth:0,delay:0,spread:0}),impulse(512),impulse(512))
    expect(a.l.findIndex(n=>Math.abs(n)>.001)).toBe(8)
    expect(a.r.findIndex(n=>Math.abs(n)>.001)).toBe(28)
    expect(a.l[8]).toBeCloseTo(.96936,4)
  })
  it('staggered voices cross at progressively lower gains',()=>{
    const x=impulse(1024)
    const a=render(fx('flangus',{dry:0,wet:128,order:4,spread:0,cross:128}),x,x)
    const pair=(v:Float32Array,i:number)=>v[i]!+v[i+1]!
    expect(pair(a.l,71)).toBeCloseTo(1.6506,3)
    expect(pair(a.r,71)).toBeCloseTo(1.0316,3)
    expect(pair(a.l,218)).toBeCloseTo(.1032,3)
    expect(pair(a.r,218)).toBeCloseTo(.4127,3)
    const b=render(fx('flangus',{dry:0,wet:128,order:1,spread:128}),x,x)
    expect(b.l.findIndex(Boolean)).toBe(593)
    expect(b.r.findIndex(Boolean)).toBe(77)
  })
  it('aligns Maximus lookahead, maps the master knee and keeps unity through all bands',()=>{
    const x=impulse(8192),a=render(fx('maximus'),x)
    expect(a.l.findIndex(Boolean)).toBe(176)
    expect(a.dry.findIndex(Boolean)).toBe(176)
    expect(a.dry[176]).toBe(1)
    expect(a.dry.subarray(177).some(Boolean)).toBe(false)
    expect(a.l[176]).toBeCloseTo(.4962,2)
    const signal=sine(898)
    const off=render(fx('maximus',{safety:0}),signal)
    expect(Math.max(...off.l.subarray(22050))).toBeCloseTo(.125,4)
    for(const [value,peak] of [[.1,.11975],[.25,.35674],[.5,.97465]] as const){
      const m=render(fx('maximus',{lowMode:1,midMode:1,highMode:1},{master:points([0,value],[1,value])}),sine(440,.5))
      expect(Math.max(...m.l.subarray(22050))).toBeCloseTo(peak,2)
    }
  })
  it('syncs Gross Beat tape and level slots and aligns the dry signal',()=>{
    const a=render(fx('grossbeat',{timeSlot:1},{time1:points([0,.96875],[1,.96875])}),impulse())
    // 5,512.5 frames of delay and 15 frames of filter latency. A
    // fractional tap has a symmetric impulse instead of linear smearing.
    expect(a.l.findIndex(Boolean)).toBe(5520)
    expect(a.l[5527]).toBeCloseTo(.62275,5)
    expect(a.l[5528]).toBeCloseTo(.62275,5)
    expect(a.l[5526]).toBeCloseTo(-.173365,5)
    expect(a.dry.indexOf(1)).toBe(15)
    const b=render(fx('grossbeat',{volumeMix:128,attack:0,release:0},{volume0:points([0,.25],[1,.25])}),impulse(512))
    expect(b.l[15]).toBeCloseTo(.625,5)
  })
  it('uses the measured Gross Beat attack, release, slope and discrete gate edge',()=>{
    const source=new Float32Array(30000).fill(1)
    const gate=points([0,1],[.125,0,2],[.25,1,2],[1,1,2])
    const a=render(fx('grossbeat',{attack:1000,release:1000},{volume0:gate}),source)
    expect(a.l[11023]).toBe(1)
    expect(a.l[11024]).toBeCloseTo(.99326,4)
    expect(a.l[11025]).toBeCloseTo(.98089,4)
    expect(a.l[22049]).toBeCloseTo(.02478,4)
    for(const [tension,expected] of [[-256,.03536],[-128,.16416],[32,.62565]] as const){
      const b=render(fx('grossbeat',{tension,attack:0,release:0},{
        volume0:points([0,1],[.125,.04],[1,1]),
      }),source)
      expect(b.l[5510]).toBeCloseTo(expected,4)
    }
  })
  it('aligns step automation, queues playback to the chosen grid and releases a one-shot',()=>{
    const effect=fx('grossbeat',{volumeSlot:0,attack:0,release:0},{volume4:points([0,.125],[1,.5])})
    effect.grossSlots={volume4:{trigger:1,position:0,oneShot:true,linked:false,hold:0,keyHeld:false}}
    const tables=studioTables(effect),meter=new Float32Array(8)
    const run=makeGrossBeat(rate,{tables,values:{},meter})
    const n=110000,input=new Float32Array(n).fill(1),output=new Float32Array(n)
    const p=settings(effect)
    for(const [start,end] of [[0,16308],[16308,16538],[16538,n]] as const){
      const block=output.subarray(start,end)
      run([input.subarray(start,end)],[block,new Float32Array(block.length)],
        k=>k==='volumeSlot'&&start?4:p(k),120,start/22050)
      if(start===16308)expect(meter[4]).toBe(4)
    }
    expect(output[16537]).toBe(1)
    expect(output[16538]).toBeCloseTo(.125,4)
    expect(output[104736]).toBeCloseTo(.5,4)
    expect(output[104737]).toBeCloseTo(.125,4)
    expect(output[104738]).toBe(1)
    expect(meter[3]).toBe(0)
    expect(isValidEffect(effect)).toBe(true)
    expect(cloneEffect(effect).grossSlots!.volume4).not.toBe(effect.grossSlots.volume4)
    effect.grossSlots.volume4!.trigger=6
    expect(isValidEffect(effect)).toBe(false)
  })
  it('retunes voiced sines with key masks and leaves frequencies below the minimum untouched',()=>{
    function frequency(hz:number,params:Record<string,number>={}){
      const {l}=render(fx('pitcher',params),sine(hz))
      const crossings=[]
      for(let i=rate/2;i<l.length;i++)if(l[i-1]!<=0&&l[i]!>0)crossings.push(i-l[i]!/(l[i]!-l[i-1]!))
      return (crossings.length-1)*rate/(crossings.at(-1)!-crossings[0]!)
    }
    for(const [hz,goal] of [[431,439],[447,442],[239,234],[91,91]] as const)
      expect(Math.abs(frequency(hz)-goal)).toBeLessThan(1.8)
    expect(frequency(91,{minimum:4})).toBeGreaterThan(91.8)
    expect(frequency(431,{bypass9:1})).toBeCloseTo(431,1)
    expect(frequency(414,tuneScale(0,1))).toBeLessThan(401)
  })
  it('handles the pattern wrap and multiplicative volume controls of Love Philter',()=>{
    const a=render(fx('lovephilter',{b0Mode:0,b0VolumeLength0:1},{b0Volume0:points([0,0],[.5,.5],[1,1]),
      b0VolumeX:points([0,0],[1,1])}),new Float32Array(rate).fill(1))
    expect(a.l[0]).toBeCloseTo(0,4)
    expect(a.l[11025]).toBeCloseTo(.25,3)
    expect(a.l[22056]).toBeCloseTo(.5,3)
    expect(a.l[33075]).toBeCloseTo(.25,3)
  })
  it('runs per-bank drive, input gain and waveshaper sends separately from filter order',()=>{
    const source=new Float32Array(512).fill(-.4)
    const maps={b0Shape:points([0,0],[1,.25])}
    for(const [b0Amp,gain] of [[64,.5625],[128,.625],[192,.6875]] as const){
      const p={b0Mode:0,b0Shape:1,b0Amp,b0Mix:64}
      expect(render(fx('lovephilter',p,maps),source).l[77]).toBeCloseTo(-.4*gain,5)
      expect(render(fx('lovephilter',{...p,b0Shape:0},maps),source).l[77]).toBeCloseTo(-.4,5)
      const send={...p,b0Send:-128,b0Volume:0,b1Enabled:1,b1Input:0,b1Mode:0}
      expect(render(fx('lovephilter',send,maps),source).l[77]).toBeCloseTo(.4*gain,5)
    }
    for(const [sampling,delay] of [[0,0],[1,4],[2,5]] as const){
      const effect=fx('lovephilter',{sampling,b0Mode:0})
      expect(processorFrames(effect,rate)).toBe(delay)
      expect(render(effect,impulse(256)).dry.indexOf(1)).toBe(delay)
    }
  })
  it('uses the stereo input envelope and tempo-synchronized LFO independently on each destination',()=>{
    const p={b0Mode:0,followerAttack:0,followerRelease:0,b0VolumeSpeed:55674}
    const a=new Float32Array(rate).fill(.5),b=new Float32Array(rate).fill(.9)
    const {l}=render(fx('lovephilter',p,{b0VolumeInput:points([0,0],[1,1])}),a,b)
    expect(l[4096]).toBeCloseTo(.45,5)
    const mod=fx('lovephilter',p,{b0VolumeLFO:points([0,1],[1,1])})
    for(const bpm of [90,120,150]){
      const {l}=render(mod,a,b,bpm)
      const period=rate*60/(bpm*4)
      for(const i of [0,2,4]){
        expect(l[Math.round((i+.25)*period)+16]).toBeCloseTo(1,2)
        expect(l[Math.round((i+.75)*period)+16]).toBeCloseTo(0,2)
      }
    }
    expect(automatable('lovephilter','b0VolumeSpeed')).toBe(true)
    expect(automatable('lovephilter','b0VolumePeriod')).toBe(false)
  })
  it('reconstructs filter coefficients and resonance without hidden feedback',()=>{
    const a=render(fx('filter',{low:1024,band:0,high:0,center:0,cutoff:512}),impulse(256))
    expect(a.l[0]).toBe(0)
    expect(a.l[1]).toBeCloseTo(((Math.sqrt(26)-1)/25)**2,6)
    const b=render(fx('fastlp',{cutoff:0,reso:0}),impulse(256))
    expect(b.l[0]).toBeCloseTo(.00017,6)
  })
  it('routes the four processors through their native control domains and rejects malformed fields',()=>{
    for(const [type,key] of [['blood','preAmp'],['transient','gain'],['multicomp','highAttack'],['spreader','lowBypass']] as const){
      expect(automatable(type,key)).toBe(true)
      expect(automatable(type,'uiSpeed')).toBe(false)
      const {state,name}=writeEffect(fx(type),120)!
      const view=new DataView(state.buffer)
      view.setInt32(4,20000000,true)
      expect(readEffect(name,view,120)).toBeUndefined()
    }
    const legacy=new Float32Array([.25,.75,.5,1,.5,1])
    const restored=readEffect('Fruity Blood Overdrive',new DataView(legacy.buffer),120)!
    expect(restored.params).toMatchObject({preBand:2500,color:7500,preAmp:5000,x100:1,postFilter:5000,postGain:10000})
    legacy[1]=NaN
    expect(readEffect('Fruity Blood Overdrive',new DataView(legacy.buffer),120)).toBeUndefined()
  })
  it('drives low, band and high separately, with a two-pole filter and squared output gain',()=>{
    const x=impulse(512)
    x[0]=.453711
    const a=render(fx('blood'),x)
    expect(a.l[0]).toBeCloseTo(.587278,3)
    expect(a.l[1]).toBeCloseTo(.186501,3)
    const b=render(fx('blood',{postFilter:10000}),x)
    expect(b.l[0]).toBeCloseTo(.009176,4)
    const c=render(fx('blood',{postGain:5000}),x)
    expect(c.l[0]).toBeCloseTo(.14682,3)
    expect(render(fx('blood',{x100:1,preAmp:5000}),x).l[0]).toBeCloseTo(.64,3)
  })
  it('preserves the transient bypass, isolates the bottom and reshapes peaks',()=>{
    const x=impulse(2048)
    x[0]=.067347
    const bypass=render(fx('transient',{on:0,drive:160}),x)
    expect(bypass.l).toEqual(x)
    expect(render(fx('transient',{balance:0}),x).l[1]).toBeCloseTo(.002349,5)
    for(const [attack,expected] of [[0,.02625],[120,1.55],[160,3.1998]] as const)
      expect(render(fx('transient',{attack}),x).l[0]!/x[0]).toBeCloseTo(expected,2)
  })
  it('preserves the mono sum through stereo diffusion without spreading low frequencies',()=>{
    const compare=(freq:number)=>{
      const x=sine(freq)
      const mono=render(fx('spreader',{spread:0,lowBypass:500000}),x,x)
      const wide=render(fx('spreader',{spread:10000,lowBypass:500000}),x,x)
      expect(wide.l.every((l,i)=>Math.abs(l+wide.r[i]! - 2*mono.l[i]!)<1e-6)).toBe(true)
      return Math.max(...wide.l.subarray(rate/2).map((l,i)=>Math.abs(l-wide.r[i+rate/2]!)))
    }
    expect(compare(100)).toBeLessThan(.001)
    expect(compare(3000)).toBeGreaterThan(.24)
    const dry=render(fx('spreader',{spread:0,separation:-4000}),impulse(256))
    expect(dry.r[0]).toBeCloseTo(.1996,4)
  })
  it('uses the measured IIR impulse and compensates the 52-frame FIR crossover',()=>{
    const x=impulse(2048),bypass={highMode:2,midMode:2,lowMode:2}
    const iir=render(fx('multicomp',bypass),x)
    expect(iir.l[0]).toBeCloseTo(.091618/.45371,4)
    expect(iir.l[2]).toBeCloseTo(.400838/.45371,3)
    const fir=render(fx('multicomp',{...bypass,fir:1}),x)
    expect(fir.dry.indexOf(1)).toBe(52)
    expect(fir.l[52]).toBeCloseTo(1,4)
    expect(fir.l.every((v,i)=>i===52||Math.abs(v)<1e-6)).toBe(true)
    const high=render(fx('multicomp',{fir:1,lowMode:1,midMode:1,highMode:2}),x)
    expect(high.l[52]).toBeCloseTo(.581104,4)
    expect(high.l[53]).toBeCloseTo(-.305214,4)
    expect(high.l[51]).toBe(high.l[53])
    const compressed=render(fx('multicomp',{midRatio:65536,midKnee:65536,midThreshold:45875}),sine(1000,.5))
    expect(Math.max(...compressed.l.subarray(22050))).toBeCloseTo(.13,2)
  })
  it('tracks fast stereo-linked attacks and the independent release of the peak detector',()=>{
    const x=Float32Array.from({length:25000},(_,i)=>(i%2?1:-1)*(i<11025||i>=22050?.02271:.453711))
    const hard={lowMode:1,midMode:1,highKnee:65536,highThreshold:43691,highRatio:65536,highRelease:1000}
    const index=[5,20,100,400,1600],right=x.map(v=>.24*v)
    for(const [highAttack,measurements] of [[1,[.08518,.08786,.08945,.09575,.10002]],
      [52,[.44417,.20065,.09472,.09497,.10001]],[1000,[.44417,.45377,.4537,.19989,.10982]]] as const){
      const {l,r}=render(fx('multicomp',{...hard,highAttack}),x,right)
      for(const [j,t] of index.entries()){
        const k=11025+t
        expect(Math.abs(l[k]!)).toBeCloseTo(measurements[j]!,3)
        expect(r[k]).toBeCloseTo(.24*l[k]!,5)
      }
      expect(Math.abs(l[24499]!)).toBeLessThan(.02)
    }
  })
  it('limits an overloaded channel without attenuating its quieter neighbor',()=>{
    const x=Float32Array.from({length:14000},(_,i)=>(i%2?1:-1)*(.7+i/10000))
    const {l,r}=render(fx('multicomp',{lowMode:2,midMode:2,highMode:2,limiter:1,fir:1}),x,x.map(v=>v*.1))
    expect(Math.max(...l.map(Math.abs))).toBeLessThanOrEqual(1)
    for(const [n,target] of [[1000,.7902],[3000,.8984],[8000,.9732],[13000,1]] as const){
      expect(Math.abs(l[n+52]!)).toBeCloseTo(target,2)
      expect(r[n+52]).toBeCloseTo(x[n]!*.1,4)
    }
  })
  it('bounds fast alternating crossovers and only writes the active automation span',()=>{
    const config={meter:new Float32Array(3073),begin:13,end:113}
    const input=[...pair(128)],out=[...pair(128)]
    const run=makeMultiComp(48000,compressorCutoff,config)
    input[0]!.set(sine(314,.1,128))
    const p=settings(fx('multicomp'))
    for(let n=0;n<80;n++){
      out[0]!.fill(9)
      run(input,out,key=>key==='lowCut'||key==='midLow'?(n%2?20000:20):p(key),120,0)
      expect(out[0]!.every((v,i)=>i<13||i>=113?v===9:Math.abs(v)<1)).toBe(true)
    }
    expect(config.meter[0]).toBe(16)
    expect(config.meter.every(Number.isFinite)).toBe(true)
    expect(config.meter[10]).toBeGreaterThan(.09)
  })
  it('matches density and polarity of step, staircase, pulse and triangle segment families',()=>{
    const y=(shape:number,tension:number,x:number)=>shapeBetween({x:1,y:1,shape,tension},x)
    expect(y(3,.5,.99)).toBe(1)
    expect(y(3,-.5,.99)).toBeCloseTo(17/18,6)
    expect(y(3,.8,.6)).toBe(.5)
    expect(y(4,.8,.125)).toBeCloseTo(.03125,6)
    expect(y(5,.8,.3)).toBe(1)
    expect(y(5,-.8,.3)).toBe(0)
    expect(y(6,.8,.25)).toBeCloseTo(.75,6)
    expect(y(12,.5,.25)).toBeGreaterThan(.4)
    expect(y(12,.5,.75)).toBeCloseTo(1-y(12,.5,.25),7)
  })
})

describe('studio EQ, ambience, modulation, vocal and performance effects',()=>{
  it('round-trips built-in patches and rejects truncated or corrupt effect states',()=>{
    for(const type of ['equo','luxeverb','vocoder','vocodex','effector','flanger','vintagechorus','hyperchorus','splitter',
      'delay1','flphaser','flsend','bassboost','mute2','frequencys','pitchshift',
      'distructor','lowlifter','squeeze','emphasis','hardcore','vintagephaser','transporter','emphasizer','scratcher'] as const)
    for(const item of presets(type)){
      const source={...fx(type),...item}
      const {name,state}=writeEffect(source,120)!
      const copy=readEffect(name,new DataView(state.buffer),120)!
      expect(isValidEffect(copy)).toBe(true)
      expect(copy.type).toBe(type)
      expect(writeEffect(copy,120)!.state).toEqual(state)
      for(const n of [0,11,Math.floor(state.length/2),state.length-1]){
        expect(readEffect(name,new DataView(state.buffer,0,n),120)).toBeUndefined()
      }
      const corrupt=new DataView(state.slice().buffer)
      if(type==='effector')corrupt.setFloat32(272,NaN,true)
      else if(type==='vintagephaser')corrupt.setInt32(4,-1,true)
      else if(type==='scratcher')corrupt.setFloat32(4,NaN,true)
      else if(type==='equo')corrupt.setFloat32(4,NaN,true)
      else if(type==='splitter')corrupt.setUint32(4,65537,true)
      else corrupt.setUint32(type==='vocodex'?12:4,0xffff,true)
      expect(readEffect(name,corrupt,120)).toBeUndefined()
    }
  })
  it('respects independent bypass bytes, resonant cutoff and double-rate filter phases',()=>{
    const params={d0On:1,d0Kind:1,d0Filter:2,d0Cut:6500,d0Res:1180,d0Flag:0,uiLength:1}
    const {name,state}=writeEffect(fx('distructor',params),120)!
    expect(state[25]).toBe(0)
    expect(state[30]).toBe(0)
    const bytes=state.slice()
    bytes[25]=1
    bytes[30]=1
    const off=readEffect(name,new DataView(bytes.buffer),120)!
    expect(off.params).toMatchObject({d0On:0,d0Flag:1})
    expect(writeEffect(off,120)!.state).toEqual(bytes)
    const x=impulse(256)
    x[0]=.5
    expect(render(off,x).l).toEqual(x)
    for(const [hq,peak,amp] of [[0,5,.14826],[1,8,.15046],[2,9,.14984],[4,9,.14984]] as const){
      const y=render(fx('distructor',{...params,d0HQ:hq}),x).l
      expect(y.indexOf(Math.max(...y))).toBe(peak)
      expect(y[peak]!*2).toBeCloseTo(amp,3)
    }
  })
  it('preserves old chain layouts and upgrades only when new features are used',()=>{
    const params={uiVersion:3,d0Revision:3,d1Revision:3,d2Revision:3,d3Revision:3}
    const {name,state}=writeEffect(fx('distructor',params),120)!
    expect(state.length).toBe(921)
    const copy=readEffect(name,new DataView(state.buffer),120)!
    expect(writeEffect(copy,120)!.state).toEqual(state)
    expect(writeEffect(fx('distructor',{...params,order0:1,order1:0}),120)!.state[0]).toBe(4)
    expect(writeEffect(fx('distructor',{...params,d2Spread:2}),120)!.state[0]).toBe(5)
    for(const [uiVersion,n] of [[6,60],[7,64],[8,64],[10,67]] as const){
      const raw=writeEffect(fx('emphasis',{uiVersion}),120)!
      expect(raw.state.length).toBe(n)
      expect(writeEffect(readEffect(raw.name,new DataView(raw.state.buffer),120)!,120)!.state).toEqual(raw.state)
    }
  })
  it('renders the full pedalboard, with native gain range and switchable modules in signal order',()=>{
    const wave=sine(550,.11,24000)
    const clean=render(fx('hardcore',{p0Kind:0}),wave)
    const bypass=render(fx('hardcore',{p0On:0}),wave)
    expect(bypass.l).toEqual(clean.l)
    const boost=render(fx('hardcore',{p0On:0,input:.75}),wave)
    expect(boost.l[23839]!/clean.l[23839]!).toBeCloseTo(10**.6,4)
    for(let kind=1;kind<=11;kind++){
      const input=kind===6?impulse(26000):wave
      const y=render(fx('hardcore',{p0Kind:kind,p0A:.42,p0B:.4,p0C:.35,p0D:.58}),input)
      expect(y.l.every(Number.isFinite)).toBe(true)
      if(kind===6){
        expect(y.l.subarray(18000,19100).some(n=>Math.abs(n)>.04)).toBe(true)
      }else expect(y.l.some((n,i)=>Math.abs(n-clean.l[i]!)>.0001),'Pedal '+kind).toBe(true)
    }
    const a=render(fx('hardcore',{p0Kind:3,p1Kind:1}),wave)
    const b=render(fx('hardcore',{p0Kind:1,p1Kind:3}),wave)
    expect(a.l.some((n,i)=>Math.abs(n-b.l[i]!)>.01)).toBe(true)
    const {name,state}=writeEffect(fx('hardcore'),120,true)!
    expect(state.length).toBe(472)
    const view=new DataView(state.buffer)
    view.setFloat32(12+49*4,.5,true)
    expect(writeEffect(readEffect(name,view,120)!,120)!.state).toEqual(state)
    view.setFloat32(12,NaN,true)
    expect(readEffect(name,view,120)).toBeUndefined()
  })
  it('tracks the two static phaser notches, true dry delay and a synchronized stereo echo',()=>{
    expect(phaseHz(1200000)).toBeCloseTo(368.38,2)
    const common={manual:1,frequency:1200000,feedback:0,inputHP:0}
    for(const hq of [0,1]){
      const input=fx('vintagephaser',{...common,hq}),n=hq?48:44
      const {dry}=render(input,impulse(1024))
      expect(dry[n]).toBe(1)
      expect(processorFrames(input,rate)).toBe(n)
    }
    const rms=(hz:number)=>Math.sqrt(render(fx('vintagephaser',common),sine(hz,.04,12000))
      .l.subarray(4000).reduce((s,v)=>s+v*v,0)/8000)
    expect(rms(151)).toBeLessThan(.002)
    expect(rms(894)).toBeLessThan(.002)
    expect(rms(368)).toBeGreaterThan(.024)
    const echo=render(fx('vintagephaser',{...common,echo:1,echoMix:3000,time:96,echoSync:1,blend:0}),impulse())
    expect(echo.l[48+11025]).toBeCloseTo(.5,5)
    const data=writeEffect(fx('vintagephaser'),120)!
    const legacy=new Uint8Array(132);legacy[0]=1
    const copy=readEffect(data.name,new DataView(legacy.buffer),120)!
    expect(writeEffect(copy,120)!.state).toEqual(legacy)
    copy.params!.phase=2500
    expect(writeEffect(copy,120)!.state.length).toBe(149)
  })
  it('keeps drive, filter, chorus and cabinet independent through swaps, bypass and oversampling',()=>{
    const x=sine(325,.21,6100)
    for(let j=0;j<22;j++){
      const input=fx('distructor',{d0Drive:j%18,d1On:1,d1Filter:j,d1Cut:5620,d1Res:7150,d2On:1,d3On:1,d0HQ:1,d1HQ:1})
      const y=render(input,x)
      expect(processorFrames(input,rate)).toBe(8)
      expect(y.dry[22]).toBe(x[14])
      expect(y.l.every(v=>Number.isFinite(v)&&Math.abs(v)<=1)).toBe(true)
      expect(y.l.some(v=>Math.abs(v)>.00001)).toBe(true)
    }
    const route={d0Drive:14,d0Fold:3020,d1On:1,d1Cut:3712}
    const a=render(fx('distructor',route),x),b=render(fx('distructor',{...route,order0:1,order1:0}),x)
    expect(a.l.some((v,i)=>Math.abs(v-b.l[i]!)>.01)).toBe(true)
    expect(render(fx('distructor',{d0On:0}),x).l[42]).toEqual(x[42])
  })
  it('retains limiter headroom, calibrated timing, bass crossover and fractional punch periods',()=>{
    const input=sine(110,1.6,18000)
    for(const quality of [0,1,2,3,4]){
      const effect=fx('emphasis',{quality,ceiling:5000,input:1400})
      const y=render(effect,input),frames=processorFrames(effect,rate)
      expect(y.dry[frames+6]).toBe(input[6])
      expect(Math.max(...y.l)).toBeCloseTo(.231662,4)
      expect(Math.min(...y.l)).toBeCloseTo(-.231662,4)
    }
    const y=render(fx('lowlifter'),impulse(1000))
    expect(y.dry[441]).toBe(1)
    expect(render(fx('lowlifter',{lookahead:0}),impulse(1000)).dry[0]).toBe(1)
    const bass=render(fx('lowlifter',{lowOn:0}),sine(55,.1))
    expect(Math.max(...bass.l.subarray(11025))).toBeCloseTo(.0084,3)
    expect(punchTime(2892,rate)).toBeCloseTo(2.01639,5)
    expect(punchTime(4684,rate)).toBeCloseTo(3.11387,5)
    expect(squeezeStep(28417)).toBeCloseTo(.251437,6)
    const gated=render(fx('squeeze',{bits:1,filterOn:0,gain:127,blend:128}),new Float32Array(1000).fill(.5))
    expect(gated.l.reduce((v,w)=>v+w,0)/1000).toBeCloseTo(.3035,3)
  })
  it('uses calibrated FFT amplitudes and retains validated display state',()=>{
    const n=4096,fft=spectrum(n)
    const source=sine(180*rate/n,.25,n),output=new Float32Array(n/2)
    for(const windowing of [false,true]){
      fft(source,output,windowing)
      expect(output[180]).toBeCloseTo(.25,6)
      expect(output[179]).toBeCloseTo(windowing?.125:0,6)
    }
    for(const type of ['wavecandy','spectroman'] as const)for(const item of presets(type)){
      const {state,name}=writeEffect({...fx(type),...item},120)!
      const decoded=readEffect(name,new DataView(state.buffer),120)!
      expect(isValidEffect(decoded)).toBe(true)
      expect(writeEffect(decoded,120)!.state).toEqual(state)
      expect(readEffect(name,new DataView(state.buffer,0,state.length-1),120)).toBeUndefined()
      if(type==='wavecandy'){
        state[680]=255
        expect(readEffect(name,new DataView(state.buffer),120)).toBeUndefined()
      }
    }
  })
  it('shifts normalized grains, follows a single voice and keeps the dry reference aligned',()=>{
    const source=sine(400,.06),signal=source.slice()
    for(const algorithm of [0,1]){
      const out=render(fx('pitchshift',{algorithm,pitch:1200,duration:15000}),source,signal)
      const crossings=out.l.slice(rate/2).reduce((n,x,i,v)=>n+Number(i>0&&x>=0&&v[i-1]!<0),0)
      expect(crossings).toBeGreaterThan(395)
      expect(crossings).toBeLessThan(405)
      expect(out.l.every((x,i)=>x===out.r[i])).toBe(true)
      expect(out.dry[124]).toBe(source[120])
    }
    const unity=render(fx('pitchshift'),source)
    expect(unity.l.slice(10000).every((x,i)=>Math.abs(x-source[9996+i]!)<1e-5)).toBe(true)
    const tail=render(fx('pitchshift',{delayMode:2,sync:1,delay:192,feedback:50}),impulse())
    expect(tail.l[11029]).toBeCloseTo(1,5)
    expect(tail.l[22058]).toBeCloseTo(.5,5)
  })
  it('matches legacy delay echoes, stereo bounce and low-pass impulse coefficients',()=>{
    const single=render(fx('delay1',{steps:1,input:1024,mode:1024}),impulse())
    expect(single.r[5512]).toBe(1)
    expect(single.l[11024]).toBeCloseTo(.495,6)
    expect(single.r[16536]).toBeCloseTo(.495**2,6)
    expect(render(fx('delay1',{steps:3,input:1024,cutoff:512}),impulse()).l[16536]).toBeCloseTo(.179123,4)
    expect(render(fx('delay1',{steps:1,input:1024,speed:96}),impulse()).l[8167]).toBe(1)
    const boost=render(fx('bassboost',{amount:1024}),impulse(6000))
    expect(boost.l.reduce((a,b)=>a+b)).toBeCloseTo(6,4)
    const phaser=render(fx('flphaser',{stages:3,feedback:0,low:500,high:500}),impulse(500))
    expect(phaser.l[0]).toBeCloseTo(.5**4,6)
    expect(phaser.l.reduce((n,x)=>n+x*x,0)).toBeCloseTo(1,6)
  })
  it('preserves mute masks and independent, pre-fader send levels',()=>{
    const x=impulse(8)
    for(const channel of [0,342,682,683,1024]){
      const y=render(fx('mute2',{mute:0,channel}),x,x)
      expect(y.l[0]).toBe(channel<683?0:1)
      expect(y.r[0]).toBe(channel>=342?0:1)
    }
    const main=[...pair(8)],send=[...pair(8)]
    makeSend(rate)([x,x],main,settings(fx('flsend',{pan:-256,dry:128})),120,0,undefined,undefined,undefined,send)
    expect(main[0]![0]).toBeCloseTo((Math.sqrt(11)-1)/10,6)
    expect(send[0]![0]).toBe(1)
    expect(send[1]![0]).toBe(0)
  })
  it('shifts upper and lower sidebands with carrier rejection and accepts external ring input',()=>{
    const x=sine(400)
    const out=render(fx('frequencys',{mode:0,frequency:51542,right:0}),x,x.slice())
    const component=(samples:Float32Array,hz:number)=>{
      let c=0,s=0
      for(let i=rate/2;i<rate;i++){
        c+=samples[i]!*Math.cos(i*2*Math.PI*hz/rate)
        s+=samples[i]!*Math.sin(i*2*Math.PI*hz/rate)
      }
      return 4*Math.hypot(c,s)/rate
    }
    expect(component(out.l,1200.247)).toBeCloseTo(.125,3)
    expect(component(out.l,400.247)).toBeLessThan(.001)
    expect(component(out.r,400.247)).toBeCloseTo(.125,3)
    const ring=[...pair(rate)]
    makeShift(rate,shiftHz)([x,x],ring,settings(fx('frequencys',{mode:2,sidechain:1})),120,0,undefined,[x,x])
    expect(component(ring[0]!,800)).toBeCloseTo(.125**2/2,5)
  })
  it('sums three independent splitter sends at every slope and linear phase precision',()=>{
    const l=sine(430,.065,6000),r=sine(8700,.084,6000)
    const full=[...pair(l.length)],lo=[...pair(l.length)],mid=[...pair(l.length)],hi=[...pair(l.length)]
    for(let mode=-8;mode<3;mode++){
      const linear=mode>=0
      const source=fx('splitter',linear?{linear:1,precision:mode}:{lowSlope:8+mode,highSlope:-mode-1})
      const run=makeSplitter(rate,splitGain,splitHz,splitDelay)
      run([l,r],full,settings(source),120,0,undefined,undefined,undefined,lo,mid,hi)
      for(let i=0;i<2;i++){
        const ref=i?r:l
        expect(full[i]!.every((v,j)=>Math.abs(v-lo[i]![j]! - mid[i]![j]! - hi[i]![j]!)<1e-6)).toBe(true)
        if(linear)expect(full[i]!.every((v,j)=>Math.abs(v-(ref[j-splitDelay(mode)]??0))<1e-6)).toBe(true)
      }
    }
    expect(splitGain(259)).toBeCloseTo(2,2)
    expect(splitGain(-1800)).toBe(0)
    expect(splitHz(19800)).toBeCloseTo(200,0)
    const solo=render(fx('splitter',{flags:48}),impulse(800))
    // The measured low-pass peak occupied frames 106–108 at 44.1 kHz.
    expect(Math.abs(solo.l.indexOf(Math.max(...solo.l))-107)).toBeLessThanOrEqual(1)
  })
  it('preserves flanger delay, feedback polarity and vintage chorus sweep endpoints',()=>{
    const v=render(fx('flanger',{delay:512,depth:0,dry:0,wet:5000,feed:50,cross:2500}),impulse(1024))
    expect(v.l[147]).toBeCloseTo(-1,4)
    expect(v.r[147]).toBeCloseTo(-.5,4)
    expect(v.l[295]).toBeCloseTo(.49,4)
    for(const [time,delay] of [[0,13],[3000,229],[6000,445]] as const){
      const w=render(fx('vintagechorus',{mode:2,time1:time,time2:time,blend:6000}),impulse(1024))
      expect(Math.abs(w.l.indexOf(Math.max(...w.l))-delay)).toBeLessThan(3)
    }
  })
  it('separates the graphic EQ auxiliary return while preserving dry audio, band morph and pan',()=>{
    const x=impulse(9000)
    const band=graphicMap(i=>i===15?1:0)
    const effect=fx('equo',{morph:1000,sendBus:0,sendOnly:1},{gain1:graphicMap(()=>0),gain2:band,pan2:graphicMap(()=>0)})
    const run=makeEquo(rate,{values:{},tables:studioTables(effect)})
    const wet=[...pair(x.length)],send=[...pair(x.length)]
    run([x,x],wet,settings(effect),120,0,[],[],[],send)
    expect(wet[0]).toEqual(x)
    expect(send[1]!.some(Boolean)).toBe(false)
    const norm=(a:Float32Array)=>Math.sqrt(a.reduce((s,v)=>s+v*v,0))
    expect(20*Math.log10(norm(send[0]!))).toBeCloseTo(-24.59,1)
    expect(render(fx('equo',{morph:0},effect.maps),x).l.some(Boolean)).toBe(false)
    const flat=render(fx('equo'),x)
    expect(20*Math.log10(norm(flat.l))).toBeCloseTo(-1.25,1)
    expect(isValidEffect({...effect,maps:{pan1:band.slice(1)}})).toBe(false)
    expect(isValidEffect({...effect,maps:{gain9:band}})).toBe(false)
  })
  it('preserves calibrated dry gain, reverb timing and external detector input',()=>{
    const x=impulse(24000),v=sine(440,.2,x.length)
    const wet=(pre:number,sidechain=0)=>{
      const fxv=fx('luxeverb',{pre,sidechain,modDepth:0,detector:1,useKey:1,scale:-1000,offset:0})
      const run=makeLuxe(rate,luxeGain,luxeTime,luxeDecay)
      const y=[...pair(x.length)]
      run([x,x],y,settings(fxv),120,0,[],[v,v])
      return y[0]!
    }
    const a=wet(0),b=wet(2500),c=wet(0,1)
    const onset=(y:Float32Array)=>y.findIndex((v,i)=>i>0&&Math.abs(v)>1e-6)
    expect(a[0]).toBeCloseTo(1.00509,3)
    expect(onset(b)-onset(a)).toBeGreaterThan(5511)
    expect(onset(b)-onset(a)).toBeLessThan(5515)
    const energy=(x:Float32Array)=>x.subarray(11025).reduce((s,v)=>s+v*v,0)
    expect(energy(a)).toBeGreaterThan(energy(c)*8)
    expect(energy(c)).toBeGreaterThan(0)
  })

  it('keeps carrier patches distinct, stores a zero-note chord, and preserves unknown safe names',()=>{
    const check=(voice:number,voices:number,label?:string)=>{
      const source=fx('vocodex',{wave:voice,carrierBus:-1,voices,note0:53,note1:68})
      if(label)source.mapNames={carrier:label}
      const {name,state}=writeEffect(source,120)!
      const copy=readEffect(name,new DataView(state.buffer),120)!
      expect(isValidEffect(copy)).toBe(true)
      expect(copy.params?.wave).toBe(voice)
      expect(copy.params?.voices).toBe(voices)
      expect(copy.mapNames?.carrier).toBe(voice===27?undefined:label??voiceCarriers[voice])
      expect(writeEffect(copy,120)?.state).toEqual(state)
    }
    for(let i=0;i<voiceCarriers.length;i++)check(i,2)
    check(0,0,'Classic strings')
    const muted=render(fx('vocodex',{wave:0,carrierBus:-1,voices:0,carDry:12800,enhance:0}),sine(220,.03,2048))
    expect(muted.l.every(n=>n===0)).toBe(true)
  })
  it('isolates missing routes, interlaced inputs, and independently filtered pass-through pairs',()=>{
    const x=impulse(4096),silence=new Float32Array(x.length)
    const dry=(params:Record<string,number>)=>fx('vocodex',{wet:0,enhance:0,contour:0,...params})
    expect(render(dry({modBus:1,modDry:12800}),x).l.every(n=>!n)).toBe(true)
    expect(render(dry({carrierBus:1,carDry:12800}),x).l.every(n=>!n)).toBe(true)
    const c=render(dry({interlace:1,modBus:1,carDry:12800,carCut:55000}),silence,x)
    expect(c.l[0]).toBeCloseTo(.01204,4)
    expect(c.l[1]).toBeCloseTo(.07083,4)
    expect(c.l[4]).toBeCloseTo(.29943,4)
    expect(c.r[4]).toBe(c.l[4])
    const d=render(dry({modDry:12800,modCut:32768}),x)
    expect(d.l[0]).toBeCloseTo(.86632,4)
    expect(d.r.every(n=>!n)).toBe(true)
    const stereo=render(dry({modDry:12800,modCut:0}),x)
    expect(stereo.l[0]).toBe(1)
    expect(stereo.r[0]).toBe(0)
    const split=render(dry({modDry:12800,modCut:0,modBus:1,interlace:1}),x)
    expect(split.l[0]).toBe(1)
    expect(split.r[0]).toBe(1)
  })
  it('aligns enhancer latency and follows the measured wet bank response',()=>{
    const x=impulse(4096)
    const e=fx('vocodex',{enhance:500,carDry:12800,carCut:65536,wet:0})
    const y=render(e,x)
    expect(processorFrames(e,rate)).toBe(153)
    expect(y.l.findIndex(v=>Math.abs(v)>1e-6)).toBe(153)
    expect(y.dry.findIndex(Boolean)).toBe(153)
    const mod=sine(440,.014*1.814846,12000),carrier=sine(440,.015*1.814846,12000)
    const rms=(params:Record<string,number>)=>{
      const v=render(fx('vocodex',{interlace:1,enhance:0,...params}),mod,carrier).l
      return Math.sqrt(v.subarray(7590).reduce((sum,a)=>sum+a*a,0)/4410)
    }
    expect(rms({})).toBeCloseTo(.03838,3)
    expect(rms({wet:500})).toBeCloseTo(.01053,3)
    expect(rms({shift:120})).toBeCloseTo(.00874,3)
    expect(rms({stretch:3000})).toBeCloseTo(.02496,3)
  })
  it('holds the bank on reload and uses independent high-frequency filter histories',()=>{
    const left=new Float32Array(640),right=new Float32Array(640)
    right[127]=1.814846/256
    const constant=(y:number)=>points([0,y],[1,y])
    const patch=fx('vocodex',{interlace:1,enhance:0,bands:5,order:1},
      {distribution:constant(.95),bandOffset:constant(1)})
    const result=render(patch,left,right)
    expect(result.l[128]).toBeCloseTo(.00325,4)
    expect(result.l[130]).toBeCloseTo(-.01253,4)
    expect(result.r[132]).toBeCloseTo(.01816,4)
    const block=[...pair(640)]
    makeVocoder(rate,{tables:studioTables(patch),values:{}},true)([left,right],block,settings(patch),120,0)
    expect(block[0]).toEqual(result.l)
    const held=fx('vocodex',{interlace:1,enhance:0,freeze:1})
    const {name,state}=writeEffect(held,120)!
    const copy=readEffect(name,new DataView(state.buffer),120)!
    expect(copy.params?.freeze).toBe(1)
    const signal=sine(440,.03,2048)
    expect(render(copy,signal,signal).l.every(x=>x===0)).toBe(true)
    expect(automatable('vocodex','bands')).toBe(true)
  })
  it('maps the two independent sidechains and follows the band gain envelope',()=>{
    const a=sine(440,.15,8000),b=sine(455,.21,8000)
    const control=(amount:number,signal:Float32Array,carrier:Float32Array)=>{
      const effect=fx('vocodex',{modBus:1,carrierBus:2,enhance:0,noise:0},{bandGain:points([0,amount],[1,amount])})
      const run=makeVocoder(rate,{values:{},tables:studioTables(effect)},true)
      const out=[new Float32Array(a.length),new Float32Array(a.length)]
      run([],out,settings(effect),120,0,[],[signal,signal],[carrier,carrier])
      return out[0]!.reduce((s,x)=>s+x*x,0)
    }
    const silence=new Float32Array(a.length)
    expect(control(.5,a,b)).toBeGreaterThan(1)
    expect(control(0,a,b)).toBe(0)
    expect(control(.5,silence,b)).toBe(0)
    expect(control(.5,a,silence)).toBe(0)
  })
  it('retains measured vocoder faders and standalone carrier notes',()=>{
    const a=sine(438,.13,10000),b=sine(440,.16,10000)
    const x=render(fx('vocoder'),a,b)
    const y=render(fx('vocoder',{wet:64}),a,b)
    expect(x.l.some(v=>Math.abs(v)>.002)).toBe(true)
    expect(y.l[9095]).toBeCloseTo(x.l[9095]!*.231662,4)
    const z=render(fx('vocoder',{wet:0,modDry:128,carDry:128}),a,b)
    expect(z.l[9095]).toBeCloseTo(a[9095]!+b[9095]!,5)
    const chord=render(fx('vocodex',{carrierBus:-1,voices:3}),a)
    expect(chord.l.some(v=>Math.abs(v)>.002)).toBe(true)
    const narrow=fx('vocodex',{stretch:0})
    const {name,state}=writeEffect(narrow,120)!
    const decoded=readEffect(name,new DataView(state.buffer),120)!
    expect(isValidEffect(decoded)).toBe(true)
    expect(decoded.params?.stretch).toBe(0)
    expect(render(decoded,a,b).l.every(Number.isFinite)).toBe(true)
  })
  it('uses calibrated XY gain, phase delay and synchronized beat lengths',()=>{
    const a=sine(440,.125,8192)
    const bypass=render(fx('effector',{blend:0,input:.5,output:.75}),a,a)
    expect(bypass.l[500]).toBeCloseTo(a[500]!*.9952679,5)
    const phase=render(fx('effector',{mode:7,x:0,input:.5}),a,a)
    expect(phase.l[503]).toBeCloseTo(a[500]!*.25,5)
    expect(phase.r[589]).toBeCloseTo(a[500]!*.235,5)
    expect([0,.125,.25,.375,.5,.625,.75,.875,1].map(padBeats)).toEqual([.125,.25,.375,.5,.75,1,2,4,8])
    const tap=render(fx('effector',{mode:5,sync:.375,x:.4}),impulse(20000))
    expect(tap.l.findIndex((v,i)=>i>0&&v>.001)).toBe(11027)
  })
})
