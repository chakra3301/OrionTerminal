import { sampleKey } from './channelFunctions'
import { playKeys, prepareKeys } from './keysTone'
import { loadKeys } from './keysBank'
import type { KeysStrip } from './keysStrip'
import { miniLimit, miniTail, playMini, type MiniStrip } from './miniWorklet'
import type { FlexStrip } from './flexAudio'
import { isClassic } from './classicSynth'
import { isPercussion } from './percussion'
import { preparePercussion, type PercussionStrip } from './percussionAudio'
import { playGranular,type GranularStrip } from './granularAudio'
import { prepareTraveller } from './travellerAudio'
import { playTransistor,type TransistorStrip } from './transistorAudio'
import { gmsChannel,playGms,type GmsStrip } from './gmsAudio'
import { classicChannel,playClassic,type ClassicStrip } from './classicAudio'
import { ogunChannel,playOgun,type OgunStrip } from './ogunAudio'
import { flexChannel,playFlex } from './flexTone'
import type { AxisSource } from './fmMod'
import { clamp, type Channel, type Voice } from './model'
import { defaultFm, playFm } from './fm'
import { fmRelease } from './fmMotion'
import type { HarmonicStrip } from './harmonicStrip'
import { harmonicTail } from './harmonicBank'
import { harmonicLoaded, playHarmonic, prepareHarmonic } from './harmonicWorklet'
import type { SpectralStrip } from './spectralStrip'
import type { OscStrip } from './oscStrip'
import { modulatedVoice, oscPlan, prepareOsc } from './oscWorklet'
import { prepareSpectral } from './spectralWorklet'
import { defaultAdditive, playAdditive } from './additive'
import { defaultOsc3, playOsc3 } from './synth'
import { channelBalance, velocityGain } from './levels'
import { zoneEnvelope, type WaveControls } from './directWaveControls'
import { waveEnvelope, waveGain, wavePan, waveVelocityKey } from './directWaveVoice'
import { bend, modulate, motionWindow, playbackTime, sampleTime, type Expression } from './expression'
import { envelope, lfoAt, lfoHz, sampleRates, type SamplerSettings } from './samplerSettings'
import { StretchCache } from './audioStretch'
import type { SoundFontSample } from './font'
import { drumSources, drumVoices } from './drumKit'
import { sliceVoice, waveLoop } from './formatsSlices'
import { clipEdgesFor, clipSlope, SampleProcessingCache } from './samplerPre'

type Context = BaseAudioContext
type Drum = 'kick' | 'snare' | 'hat' | 'openhat' | 'clap' | 'tom' | 'click'

export function noiseSequence() {
  let seed = 0x5a71
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x80000000 - 1
  }
}

const tau = 2 * Math.PI
const durations: Record<Drum, number> = {
  kick: .62, tom: .48, snare: .32, clap: .35, hat: .135, openhat: .64, click: .06,
}

// Deterministic one-shots keep the realtime and offline drum transients aligned.
export function percussion(kind: Drum, rate: number) {
  const length = durations[kind]
  const data = new Float32Array(Math.ceil(rate * length))
  const random = noiseSequence()
  let mid = 0
  let low = 0
  for (let i = 0; i < data.length; ++i) {
    const t = i / rate
    const noise = random()
    mid += .54 * (noise - mid)
    low += .15 * (mid - low)
    const band = mid - low
    let y: number
    switch (kind) {
      case 'kick': {
        const phase = tau * (48 * t + 3.4 * (1 - Math.exp(-35 * t)) + .32 * (1 - Math.exp(-420 * t)))
        y = .87 * Math.tanh(1.65 * Math.sin(phase) * Math.exp(-9 * t) + .43 * noise * Math.exp(-330 * t))
        break
      }
      case 'tom':
        y = .75 * Math.sin(tau * (119 * t + 1.2 * (1 - Math.exp(-60 * t)))) * Math.exp(-11 * t)
          + .26 * band * Math.exp(-70 * t)
        break
      case 'snare':
        y = .43 * Math.sin(tau * (183 * t + .5 * (1 - Math.exp(-87 * t)))) * Math.exp(-24 * t)
          + .17 * Math.sin(tau * 334 * t) * Math.exp(-32 * t)
          + .76 * (noise - low) * Math.exp(-17 * t)
        break
      case 'clap':
        y = .92 * band * (t < .032 ? Math.exp(-185 * (t % .0107)) : .89 * Math.exp(-20 * (t-.032)))
        break
      case 'click':
        y = .26 * Math.sin(tau * t * 1250) * Math.exp(-92 * t)
        break
      default: {
        const ring = Math.sin(tau * t * 6183) * Math.sin(tau * t * 1391) + .52 * Math.sin(tau * t * 8351)
        y = (.59 * (noise - mid) + .068 * ring) * Math.exp(-(kind === 'hat' ? 45 : 8) * t)
      }
    }
    data[i] = y * Math.min(1, t * 3200, (length - t) * 400)
  }
  return data
}

function reverseAudio(ctx: Context, forward: AudioBuffer) {
  const reverse = ctx.createBuffer(forward.numberOfChannels, forward.length, forward.sampleRate)
  for (let i = 0; i < forward.numberOfChannels; i++) {
    const dest = reverse.getChannelData(i)
    dest.set(forward.getChannelData(i))
    dest.reverse()
  }
  return reverse
}

function decode(ctx: Context, url: string,cache:SampleProcessingCache) {
  // Do not fetch an imported project URL. Only embedded binary audio is allowed.
  if (!/^data:[^,]*;base64,/i.test(url)) throw new Error('Expected embedded audio')
  const raw = atob(url.slice(url.indexOf(',') + 1))
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; ++i) bytes[i] = raw.charCodeAt(i)
  const loop=waveLoop(bytes)
  return ctx.decodeAudioData(bytes.buffer).then(buffer=>{
    if(loop&&loop.end<=buffer.duration+1/buffer.sampleRate)cache.points.set(buffer,loop)
    return buffer
  })
}

export class SampleBank {
  private samples = new Map<string, AudioBuffer>()
  private pending = new Map<string, Promise<void>>()
  private reversed = new WeakMap<AudioBuffer, AudioBuffer>()
  private peaks = new WeakMap<AudioBuffer, Map<string, number>>()
  private drums = new Map<Drum, AudioBuffer>()
  private modulation = new Map<string,AudioBuffer>()
  readonly stretch: StretchCache
  readonly processing:SampleProcessingCache
  private revision=0
  constructor(readonly ctx: Context) {this.stretch=new StretchCache(ctx);this.processing=new SampleProcessingCache(ctx)}

  decodedBytes() {
    let bytes=0
    for(const cache of [this.samples,this.drums,this.modulation])for(const audio of cache.values()) {
      bytes+=audio.length*audio.numberOfChannels*4
      const reversed=this.reversed.get(audio)
      if(reversed)bytes+=reversed.length*reversed.numberOfChannels*4
    }
    return bytes+this.processing.bytes()
  }

  // A single-cycle control buffer allows seeking to the correct modulation
  // phase and keeps square-wave tremolo within the selected depth.
  lfo(s:SamplerSettings,bpm:number,start:number,elapsed:number) {
    const wave=s.lfoWave??'sine'
    let period=this.modulation.get(wave)
    if(!period) {
      period=this.ctx.createBuffer(1,4096,this.ctx.sampleRate)
      const pcm=period.getChannelData(0)
      for(let i=0;i<pcm.length;i++)pcm[i]=lfoAt(wave,i/pcm.length)
      this.modulation.set(wave,period)
    }
    const source=this.ctx.createBufferSource()
    const rate=lfoHz(s,bpm)
    source.buffer=period
    source.loop=true
    source.playbackRate.value=rate*period.duration
    source.start(start,elapsed*rate%1*period.duration)
    return source
  }

  normalization(audio: AudioBuffer, first: number, last: number) {
    const cache = this.peaks.get(audio) ?? new Map<string, number>()
    const key = first + ':' + last
    const previous = cache.get(key)
    if (previous !== undefined) return previous
    let peak = 0
    for (let i = 0; i < audio.numberOfChannels; i++) {
      const data = audio.getChannelData(i)
      for (let j = first; j < last; ++j) peak = Math.max(peak, Math.abs(data[j]!))
    }
    const scalar = peak > 1e-6 ? 1 / peak : 1
    if (cache.size >= 16) cache.clear()
    cache.set(key, scalar)
    this.peaks.set(audio, cache)
    return scalar
  }

  async prepare(channels: Channel[], prune = false, bpm = 120) {
    if(channels.some(c=>c.drum))channels=channels.flatMap(c=>c.drum?drumSources(c):[c])
    const revision=prune?++this.revision:0
    if(channels.some(c=>c.voice==='osc3'||c.voice==='sample')){
      await prepareOsc(this.ctx)
      if(revision&&revision!==this.revision)return []
    }
    if(channels.some(c=>c.additive?.origin)){
      await prepareHarmonic(this.ctx)
      if(revision&&revision!==this.revision)return []
    }
    if(channels.some(c=>c.additive?.parts.some(p=>p.image?.pixels))) {
      await prepareSpectral(this.ctx)
      if(revision&&revision!==this.revision)return []
    }
    const names=new Set(channels.filter(c=>c.voice==='flkeys').map(c=>c.piano?.name??'Grand Piano'))
    if(names.size){
      await Promise.all([...names].map(loadKeys))
      if(revision&&revision!==this.revision)return []
    }
    const changed:string[]=[]
    const urls = new Map<string, string>()
    for (const channel of channels) {
      if (channel.font) for(const s of channel.font.samples)urls.set(s.sample,channel.name)
      else if (channel.voice === 'sample' && channel.sample) urls.set(channel.sample, channel.name)
      else if (Object.hasOwn(durations, channel.voice)) this.get(channel.voice, undefined, channel.reverse)
    }
    if (prune) {
      for (const url of this.samples.keys()) if (!urls.has(url)) this.samples.delete(url)
      const ids=new Set(channels.filter(ch=>ch.sample&&!ch.font).map(ch=>ch.id))
      this.stretch.prune(ids)
      this.processing.prune(ids)
    }
    for (const [url, name] of urls) {
      if (this.samples.has(url)) continue
      try {
        let task = this.pending.get(url)
        if (!task) {
          task = decode(this.ctx,url,this.processing).then(audio => { this.samples.set(url, audio) })
            .finally(() => this.pending.delete(url))
          this.pending.set(url, task)
        }
        await task
        if (revision && revision!==this.revision) return changed
      } catch {
        throw new Error('Cannot decode the audio for “' + name + '”. Try a PCM WAV file.')
      }
    }
    for (const ch of channels) {
      if (!ch.sample || ch.font || ch.voice!=='sample')continue
      const source=this.get(ch.voice,ch.sample)
      if(!source)continue
      const edits=await this.processing.prepare(ch,source)
      if(revision&&revision!==this.revision)break
      const ready=this.processing.get(ch.id)
      const buffer=ready??(!ch.slices&&ch.reverse?this.reverse(source):source)
      // Prepare one continuous loop. A slice's original frame fractions
      // then address the same transients at independent pitch and duration.
      const {first,last}=ch.slices||ready?{first:0,last:buffer.length}:sampleRegion(ch,buffer.length)
      const stretch=ch.slices?ch.slices.fit*2**(ch.slices.tune/12):sampleRates(ch,60,bpm).stretch
      if(await this.stretch.prepare(ch.id,buffer,first,last,stretch)||edits)changed.push(ch.id)
      if (revision && revision!==this.revision) break
    }
    return changed
  }

  get(voice: Voice | 'click', url?: string, reverse = false) {
    let audio: AudioBuffer | undefined
    if (voice === 'sample' && url) audio = this.samples.get(url)
    if (Object.hasOwn(durations, voice)) {
      const kind = voice as Drum
      audio = this.drums.get(kind)
      if (!audio) {
        const hit = percussion(kind, this.ctx.sampleRate)
        audio = this.ctx.createBuffer(1, hit.length, this.ctx.sampleRate)
        audio.getChannelData(0).set(hit)
        this.drums.set(kind, audio)
      }
    }
    if (!audio || !reverse) return audio
    return this.reverse(audio)
  }

  reverse(audio:AudioBuffer) {
    let copy = this.reversed.get(audio)
    if (!copy) {
      copy = reverseAudio(this.ctx, audio)
      this.reversed.set(audio, copy)
    }
    return copy
  }
}

export type PlayingVoice = {
  start: number
  end: number
  pitched?:AudioScheduledSourceNode[]
  clipId?: string
  channel?: string
  cutBy?: number
  step?:boolean
  oneShot?:boolean
  padCut?: number
  padCutBy?: number
  keyRelease?: number
  keyUp?: (now:number)=>void
  release: (now: number, fade?: number) => void
}

export function constrainVoices(voices:Iterable<PlayingVoice>,ch:Channel,time:number,padCut?:number) {
  const {polyphony:requested=0,cut=0}=ch.sampler??{}
  const polyphony=ch.misc?.mono||ch.voice==='boobass'||ch.voice==='transistor'?1:ch.voice==='mini'?Math.min(requested||8,miniLimit(ch)):requested
  if(!polyphony && !cut && !padCut)return
  const active:PlayingVoice[]=[]
  for(const v of voices) {
    if(v.start>time||v.end<=time)continue
    if((cut&&v.cutBy===cut&&(v.channel!==ch.id||v.step!==false||v.oneShot))||(padCut && v.channel===ch.id && v.padCutBy===padCut))v.release(time,.004)
    else if(polyphony && v.channel===ch.id)active.push(v)
  }
  active.sort((a,b)=>a.start-b.start)
  for(let i=0;i<=active.length-polyphony && polyphony;i++)active[i]!.release(time,.004)
}

// Trim coordinates refer to the forward sample even when its playback is reversed.
export function sampleRegion(ch: Channel, frames: number) {
  const start = clamp(Math.round((ch.sampleStart ?? 0) * frames), 0, frames - 1)
  const end = clamp(Math.round((ch.sampleEnd ?? 1) * frames), start + 1, frames)
  return ch.reverse ? {first: frames - end, last: frames - start} : {first: start, last: end}
}

export function tick(bank: SampleBank, output: AudioNode, at: number, accent: boolean): PlayingVoice {
  const src = bank.ctx.createBufferSource()
  src.buffer = bank.get('click')!
  src.playbackRate.value = accent ? 1.5 : 1
  src.connect(output)
  src.start(at)
  return {start: at, end: at + .06, release: t => src.stop(t)}
}

export function sound(
  bank: SampleBank, output: AudioNode, ch: Channel, pitch: number, velocity: number, pan: number,
  start: number, duration: number, elapsed: number, oneShot: boolean, seed = String(start), bpm = 120,
  expression?:Expression, axes?:AxisSource & {oscillator?:OscStrip;spectral?:SpectralStrip;harmonic?:HarmonicStrip;mini?:MiniStrip;flex?:FlexStrip;ogun?:OgunStrip;gms?:GmsStrip;transistor?:TransistorStrip;granular?:GranularStrip;classic?:ClassicStrip;directWave?:WaveControls;percussion?:PercussionStrip;piano?:KeysStrip},
  masterPitch=0,
): PlayingVoice | undefined {
  if(ch.voice==='native'||ch.voice==='midiout'||ch.controller)return
  if(ch.slices||ch.drum||ch.font||ch.traveller){
    const mapped=sampleKey(ch,pitch,masterPitch)
    if(mapped.key<0||mapped.key>127)return
    pitch=mapped.key
    if(mapped.tune||ch.sampler?.fine)ch={...ch,tune:ch.tune+mapped.tune,sampler:{...ch.sampler,fine:0}}
  }
  if(ch.slices) {
    const source=bank.get('sample',ch.sample)
    if(!source)return
    const slice=sliceVoice(ch,pitch,source.duration)
    if(!slice)return
    return voice(bank,output,slice,pitch,velocity,pan,start,duration,elapsed,false,seed,bpm,undefined,1,expression,velocity,axes)
  }
  if (ch.drum) {
    const hits=drumVoices(ch,pitch,velocity)
    const layers:PlayingVoice[]=[]
    for(const h of hits) {
      const v=voice(bank,output,h.channel,h.pitch,h.velocity,pan+h.pan,start,duration,elapsed,true,seed,bpm,undefined,h.gain,expression,velocity)
      if(v)layers.push(v)
    }
    if(!layers.length)return
    const groups=hits[0]!.channel.sampler
    return {
      start,channel:ch.id,end:Math.max(...layers.map(v=>v.end)),cutBy:ch.sampler?.cutBy,
      pitched:layers.flatMap(v=>v.pitched??[]),
      padCut:groups?.cut,padCutBy:groups?.cutBy,
      release(now,fade=.008){for(const v of layers)v.release(now,fade);this.end=Math.min(this.end,now+fade)},
    }
  }
  if(ch.voice==='flex')ch=flexChannel(ch,start,axes?.flex)
  if(ch.voice==='gms')ch=gmsChannel(ch,start,axes?.gms)
  if(isClassic(ch.voice))ch=classicChannel(ch,start,axes?.classic)
  if(ch.voice==='ogun')ch=ogunChannel(ch,start,axes?.ogun)
  if (!ch.font) return voice(bank,output,ch,pitch,velocity,pan,start,duration,elapsed,oneShot,seed,bpm,undefined,1,expression,velocity,axes)
  const layers:PlayingVoice[]=[]
  const stages=axes?.directWave?.snapshot(start)
  const midi=ch.directWave?waveVelocityKey(velocity):clamp(Math.round(velocity*127),1,127)
  for(const z of ch.font.zones) {
    if(z.low>pitch||z.high<pitch||z.velMin>midi||z.velMax<midi||z.volume===0)continue
    const src=ch.font.samples[z.source]!
    const key=src.root+(pitch-src.root)*(z.scale??1)
    const wave=ch.directWave?.zones.find(zone=>zone.linked===z.source)
    const env=wave?zoneEnvelope(wave,stages):z
    const layer:Channel={
      ...ch,voice:'sample',font:undefined,sample:src.sample,reverse:false,normalize:false,
      sampleStart:0,sampleEnd:1,loopSample:src.loopEnd!==undefined,
      tune:ch.tune+src.tune+z.tune,attack:env.attack,release:env.release,
      sampler:{root:src.root,decay:env.decay,sustain:env.sustain},
    }
    const strength=wave?waveGain(wave,velocity):velocity
    const v=voice(bank,output,layer,key,strength*z.volume,pan+(wave?wavePan(z.pan):z.pan),start,duration,elapsed,false,seed,bpm,src,1,expression,velocity)
    if(v) {
      v.keyRelease=env.release
      layers.push(v)
    }
    if(layers.length>=8)break
  }
  if(!layers.length)return
  return {
    start,channel:ch.id,end:Math.max(...layers.map(v=>v.end)),cutBy:ch.sampler?.cutBy,
    pitched:layers.flatMap(v=>v.pitched??[]),
    keyRelease:Math.max(...layers.map(v=>v.keyRelease!)),
    keyUp(now){for(const v of layers)v.release(now,Math.max(.006,v.keyRelease!))},
    release(now,fade=.008){for(const v of layers)v.release(now,fade);this.end=Math.min(this.end,now+fade)},
  }
}

function voice(
  bank:SampleBank,output:AudioNode,ch:Channel,pitch:number,velocity:number,pan:number,
  start:number,duration:number,elapsed:number,oneShot:boolean,seed:string,bpm:number,font?:SoundFontSample,layerGain=1,
  expression?:Expression,noteVelocity=velocity,axes?:AxisSource & {oscillator?:OscStrip;spectral?:SpectralStrip;harmonic?:HarmonicStrip;mini?:MiniStrip;flex?:FlexStrip;ogun?:OgunStrip;gms?:GmsStrip;transistor?:TransistorStrip;granular?:GranularStrip;classic?:ClassicStrip;directWave?:WaveControls;percussion?:PercussionStrip;piano?:KeysStrip},
):PlayingVoice|undefined {
  const ctx = bank.ctx
  const stretched = !font && !ch.traveller && !ch.granular && ch.voice==='sample' ? bank.stretch.current(ch.id) : undefined
  const processed = !font && !ch.traveller && !ch.granular && !ch.slices && ch.voice==='sample' ? bank.processing.get(ch.id) : undefined
  const generated = isPercussion(ch.voice)?preparePercussion(ctx,ch,pitch,velocity,start,axes?.percussion,duration+elapsed):undefined
  if(isPercussion(ch.voice)&&!generated)return
  if(generated)oneShot=true
  const raw = generated?.buffer ?? (stretched&&ch.slices&&ch.reverse ? bank.reverse(stretched) : stretched ?? processed ?? bank.get(ch.voice, ch.sample, ch.reverse))
  const buffer=ch.granular?undefined:raw&&ch.traveller?prepareTraveller(ctx,raw,ch,pitch,bpm):raw
  if (ch.voice==='sample'&&!(ch.granular?raw:buffer)) return
  if(ch.traveller||ch.granular)oneShot=false
  const s=ch.sampler
  const key = clamp(pitch + ch.tune + (s?.fine??0)/100 + 60 - (s?.root??60), -24, 145)
  const speed = clamp(ch.traveller?2**((ch.tune+(s?.fine??0)/100)/12):generated?.speed??sampleRates(ch,pitch,bpm).rate,1/1024,1024)
  const hz = 440 * 2 ** ((key - 69) / 12)
  const mod=!font&&!generated?oscPlan(ctx,ch,bpm,axes?.oscillator):undefined
  if(mod?.envelope)oneShot=false
  let dynamic:ReturnType<typeof modulatedVoice>|undefined
  const sensitivity=ch.voice==='osc3'?1:2**(4*((expression?.release??.5)-.5))
  const piano=ch.voice==='flkeys'?prepareKeys(ch,key,velocity,start,sensitivity,axes?.piano):undefined
  const direct=!!(font&&ch.directWave)
  const fm=ch.voice==='fm'?(axes?.fm?.snapshot(ch.fm??defaultFm,start)??ch.fm??defaultFm):undefined
  const harmonic=ch.voice==='additive'&&harmonicLoaded(ctx,ch.additive)?ch.additive:undefined
  const gateTail=harmonic?harmonicTail(harmonic,expression?.release):fm?.native?Math.max(ch.release,fmRelease(fm,bpm)):ch.release
  const tail = direct?Math.min(30,.001+ch.release*sensitivity):ch.traveller?Math.max(.001,(ch.traveller.keys[Math.round(pitch)]?.release??1)/1000):mod?.tail??piano?.tail??(ch.voice==='mini'?miniTail(ch):clamp(gateTail*(harmonic?.origin?.kind==='Harmless'?1:sensitivity), .006, 30))
  const source=buffer&&!font&&!ch.traveller&&!ch.slices&&ch.voice==='sample'?bank.get('sample',ch.sample):undefined
  const {first:regionStart,last}=buffer&&(ch.traveller||processed||stretched&&!ch.slices)?{first:0,last:buffer.length}:
    buffer ? sampleRegion(ch, buffer.length) : {first: 0, last: 0}
  const first=regionStart+(source?Math.round((s?.preOffset??0)*(last-regionStart)):0)
  if(buffer&&first>=last)return
  const loop=source?bank.processing.loop(ch,source,first,last):undefined
  const looping = !!buffer && !ch.traveller && ch.voice === 'sample' && (!!ch.loopSample||!!loop)
  const span = buffer ? (last - first) / buffer.sampleRate : Infinity
  const played=expression?sampleTime(expression.points,elapsed):elapsed
  const available = looping||!buffer ? Infinity :
    (expression?playbackTime(expression.points,span/speed):span/speed)-elapsed
  if (available <= 0 || velocity <= 0) return
  const edges=source&&clipEdgesFor(ch)
  // An audio region may run past the last available source frame. Preserve
  // its final edge without holding a nonzero frame for a whole empty bar.
  const pad=edges&&!expression&&!stretched&&!looping
  const sustain = pad?Math.min(duration,available+.2):buffer&&oneShot&&!looping&&!edges?available:duration
  const total = Math.min(pad?Infinity:available, sustain + (edges?.fall??tail))
  const stop = start + total
  const motion=expression&&motionWindow(expression,elapsed,total)
  const edge=edges?0:Math.min(total*.5,s?.declick??.005)
  const release = start + (direct?Math.min(sustain,total):mod?.envelope||piano||harmonic||ch.voice==='mini'||ch.voice==='fm'&&ch.fm?.native?total-edge:Math.min(sustain,total-edge))
  const wave=direct?ctx.createGain():undefined
  const env=wave?waveEnvelope(ch.attack,s?.decay??0,s?.sustain??1):
    envelope(mod?.envelope?{...ch,attack:0,sampler:undefined}:ch.traveller?{...ch,attack:0}:ch)
  const endRamp=wave?release+tail*env.level(elapsed+release-start):stop
  const levelAt=(t:number)=>env.level(elapsed+Math.max(0,Math.min(t,release)-start))*
    (t>release&&endRamp>release?Math.max(0,endRamp-t)/(endRamp-release):1)
  const amp = ctx.createGain()
  // Parallel FM outputs share the note's gain envelope and stop events.
  // The common effect network remains alive to play out the final echo.
  const fxOutput=fm?axes?.fm?.send:undefined
  const wet=fxOutput&&ctx.createGain()
  const shared=wet&&ctx.createConstantSource()
  if(fxOutput&&wet&&shared){
    amp.gain.value=wet.gain.value=0
    shared.connect(amp.gain)
    shared.connect(wet.gain)
    shared.start(start);shared.stop(stop)
    if(motion&&expression)modulate(wet,motion,pan-expression.points[0]!.pan,noteVelocity,start,stop,!!mod).connect(fxOutput)
    else if(pan)channelBalance(ctx,wet,pan).output.connect(fxOutput)
    else wet.connect(fxOutput)
  }
  const amplitude=shared?.offset??amp.gain
  const scale = ch.normalize && buffer && !processed ? bank.normalization(buffer, regionStart, last) : 1
  const gain = layerGain * scale * (piano||generated||ch.voice==='transistor'||harmonic?.origin?.kind==='Harmless' ? 1 : font ? velocity : ch.voice==='mini'?velocity*1.28:velocityGain(velocity)) * (ch.voice === 'sample' ? Math.SQRT1_2 : 1)
    * (ch.audioClip&&ch.voice==='sample'?1.25:1)
  amplitude.setValueAtTime(gain*(source&&!ch.attack&&elapsed===0?1:levelAt(start)),start)
  wave?.gain.setValueAtTime(levelAt(start),start)
  for(const t of [env.attack,env.hold,env.decay]) {
    if(t>elapsed && t<elapsed+release-start){
      amplitude.linearRampToValueAtTime(gain*env.level(t),start+t-elapsed)
      wave?.gain.linearRampToValueAtTime(env.level(t),start+t-elapsed)
    }
  }
  amplitude.linearRampToValueAtTime(gain*levelAt(release),release)
  wave?.gain.linearRampToValueAtTime(levelAt(release),release)
  if(release<endRamp){
    if(edges) {
      const value=gain*levelAt(release)
      for(let i=1;i<=40;i++) {
        const dt=Math.min(endRamp-release,edges.fall*i/40)
        amplitude.linearRampToValueAtTime(value*clipSlope(s!.preEdge!,dt/edges.fall,false),release+dt)
        if(dt===endRamp-release)break
      }
    } else amplitude.linearRampToValueAtTime(0,endRamp)
    wave?.gain.linearRampToValueAtTime(0,endRamp)
  }
  const nodes: AudioScheduledSourceNode[] = []
  if(shared)nodes.push(shared)
  let stage:AudioNode=wave?amp.connect(wave):amp
  if(ch.slices&&(ch.slices.fadeIn||ch.slices.fadeOut)) {
    // Slicer fades are in milliseconds and follow the source boundaries,
    // independent of shorter gates or chasing from the middle of a note.
    for(const [index,ms] of [ch.slices.fadeIn,ch.slices.fadeOut].entries()) {
      if(!ms)continue
      const seconds=Math.min(ms/1000,.1)
      const origin=index?available-seconds:-elapsed
      const phase=(t:number)=>clamp((t-origin)/seconds,0,1)
      const level=(v:number)=>.5+.5*Math.cos(Math.PI*(index?v:1-v))
      const fade=ctx.createGain()
      fade.gain.setValueAtTime(level(phase(0)),start)
      if(origin>0)fade.gain.setValueAtTime(level(0),start+origin)
      for(let i=1;i<=16;i++) {
        const t=origin+i*seconds/16
        if(t>0)fade.gain.linearRampToValueAtTime(level(i/16),start+t)
      }
      stage=stage.connect(fade)
    }
  }
  if(edges&&elapsed>0&&edges.rise){
    const antiClick=ctx.createGain()
    antiClick.gain.setValueAtTime(0,start)
    for(let i=1;i<=40;i++)antiClick.gain.linearRampToValueAtTime(clipSlope(s!.preEdge!,i/40,true),start+edges.rise*i/40)
    stage=stage.connect(antiClick)
  }else if(edge>0 && (elapsed>0 || s?.declick!==undefined)) {
    const antiClick=ctx.createGain()
    antiClick.gain.setValueAtTime(0,start)
    antiClick.gain.linearRampToValueAtTime(1,start+edge)
    stage=stage.connect(antiClick)
  }
  if(s && (s.lfoVolume||s.lfoPan)) {
    const osc=bank.lfo(s,bpm,start,elapsed)
    osc.stop(stop)
    nodes.push(osc)
    const modulate=(dest:AudioParam,depth:number)=>{
      const control=ctx.createGain()
      control.gain.value=depth
      osc.connect(control).connect(dest)
    }
    if(s.lfoVolume) {
      const tremolo=ctx.createGain()
      tremolo.gain.value=1-s.lfoVolume*.5
      modulate(tremolo.gain,s.lfoVolume*.5)
      stage=stage.connect(tremolo)
    }
    if(s.lfoPan) {
      const sweep=ctx.createStereoPanner()
      modulate(sweep.pan,s.lfoPan)
      stage=stage.connect(sweep)
    }
  }
  if(motion&&expression) {
    modulate(stage,motion,pan-expression.points[0]!.pan,noteVelocity,start,stop,!!mod).connect(output)
  } else if (pan) {
    channelBalance(ctx,stage,pan).output.connect(output)
  } else stage.connect(output)
  const firstTone=nodes.length
  const fixed=new Set<AudioScheduledSourceNode>()
  let mini:ReturnType<typeof playMini>|undefined
  let keys:ReturnType<typeof playKeys>|undefined
  if(ch.granular&&raw){
    nodes.push(...playGranular(ctx,amp,ch,raw,pitch,start,stop,elapsed,seed,bpm,motion,axes?.granular))
  }else if(piano){
    keys=playKeys(ctx,amp,piano,key,start,stop,duration,elapsed,played,motion,axes?.piano)
    if(!keys.notes.length)return
    nodes.push(...keys.notes)
  }else if(ch.voice==='mini') {
    mini=playMini(ctx,amp,ch,key,pitch,velocity,start,duration,stop,elapsed,played,seed,bpm,motion,axes?.mini)
    nodes.push(mini.source)
  } else if(ch.voice==='flex') {
    nodes.push(...playFlex(ctx,amp,ch,hz,start,stop,elapsed,duration,motion,axes?.flex,velocity))
  } else if(ch.voice==='transistor') {
    nodes.push(...playTransistor(ctx,amp,ch,hz,pitch,noteVelocity,start,stop,elapsed,duration,played,bpm,motion,axes?.transistor))
  } else if(ch.voice==='gms') {
    nodes.push(...playGms(ctx,amp,ch,hz,start,stop,elapsed,duration,played,motion,axes?.gms))
  } else if(isClassic(ch.voice)) {
    nodes.push(...playClassic(ctx,amp,ch,hz,start,stop,elapsed,duration,played,motion,axes?.classic))
  } else if(ch.voice==='ogun') {
    nodes.push(...playOgun(ctx,amp,ch,hz,start,stop,elapsed,duration,played,motion,axes?.ogun))
  } else if(mod?.osc){
    dynamic=modulatedVoice(ctx,ch,amp,mod,bpm,hz,start,stop,sustain,elapsed,played,seed,motion)
    nodes.push(dynamic.source)
  } else if (ch.voice === 'osc3') {
    const sides=playOsc3(ctx, amp, ch.osc3 ?? defaultOsc3, hz, start, stop, played, seed)
    for(const side of sides)if(side.buffer?.length===65536)fixed.add(side)
    if(motion)for(const part of sides)if(part.buffer?.length!==65536)bend(part,motion,start)
    nodes.push(...sides)
  } else if (ch.voice === 'fm') {
    nodes.push(...playFm(ctx, amp, fm!, hz, start, stop, elapsed, seed, duration, motion,played,fixed,ch,axes,pitch,noteVelocity,bpm,wet))
  } else if(harmonic){
    nodes.push(...playHarmonic(ctx,amp,harmonic,{key,hz,start,elapsed,played,velocity:noteVelocity,gate:duration,bpm,releaseVelocity:expression?.release},
      stop,seed,motion,axes?.harmonic?.bind,axes?.spectral?.bind)??[])
  } else if (ch.voice === 'additive') {
    nodes.push(...playAdditive(ctx,amp,ch.additive??defaultAdditive,hz,start,stop,elapsed,seed,duration,motion,played,axes?.spectral?.bind))
  } else if (buffer) {
    const src = ctx.createBufferSource()
    src.buffer = buffer
    src.playbackRate.value = speed
    if(motion)bend(src,motion,start)
    src.loop = looping
    src.loopStart = font?.loopStart ?? (loop?regionStart+loop.start*(last-regionStart):first) / buffer.sampleRate
    src.loopEnd = font?.loopEnd ?? (loop?regionStart+loop.end*(last-regionStart):last) / buffer.sampleRate
    if(!looping&&edges&&(s!.preEdge!<=1&&total>sustain||total>available)&&!motion) {
      const end=s!.preEdge!<=1?clamp(first+Math.round((played+sustain)*speed*buffer.sampleRate),first+1,last):last
      src.loop=true
      src.loopStart=(end-1)/buffer.sampleRate
      src.loopEnd=end/buffer.sampleRate
    }
    if(mod)dynamic=modulatedVoice(ctx,ch,amp,mod,bpm,hz,start,stop,sustain,elapsed,played,seed,motion,src)
    else src.connect(amp)
    let offset=first/buffer.sampleRate+played*speed
    if(looping && offset>=src.loopEnd)offset=src.loopStart+(offset-src.loopStart)%(src.loopEnd-src.loopStart)
    src.start(start,offset)
    src.stop(stop)
    nodes.push(src)
  } else {
    let target: AudioNode = amp
    const filter = (brightness: number, floor: number, decay: number) => {
      const lop = ctx.createBiquadFilter()
      lop.type = 'lowpass'
      lop.Q.value = 1.5
      const base = Math.min(hz * floor, 16000)
      lop.frequency.setValueAtTime(Math.min(18000, base + hz * brightness * Math.exp(-elapsed / decay)), start)
      lop.frequency.setTargetAtTime(base, start, decay)
      lop.connect(amp)
      target = lop
    }
    const partial = (type: OscillatorType, ratio: number, volume: number, cents = 0, decay?: number) => {
      if (hz * ratio >= .49 * ctx.sampleRate) return
      const osc = ctx.createOscillator()
      osc.type = type
      osc.frequency.value = hz * ratio
      osc.detune.value = cents
      if(motion)bend(osc,motion,start)
      const weight = ctx.createGain()
      weight.gain.setValueAtTime(decay ? volume * Math.exp(-elapsed/decay) : volume, start)
      if (decay) weight.gain.setTargetAtTime(0, start, decay)
      osc.connect(weight).connect(target)
      osc.start(start)
      osc.stop(stop)
      nodes.push(osc)
    }
    switch (ch.voice) {
      case 'keys':
        partial('sine', 1, .32, 0, 1.9)
        partial('sine', 2.004, .13, 1, .52)
        partial('sine', 3.01, .072, 0, .18)
        partial('sine', 6.06, .038 * velocity, 0, .072)
        break
      case 'pluck':
        filter(13, 1.5, .055)
        partial('triangle',1,.43,0,.23)
        partial('sawtooth',2,.16,6,.115)
        break
      case 'pad':
        filter(3, 3, .8)
        partial('sawtooth', 1, .16, -8)
        partial('sawtooth', 1, .16, 7)
        partial('triangle', .5, .12)
        break
      case 'bass':
        filter(8, 1.9, .071)
        partial('sawtooth', 1, .23)
        partial('sine', 1, .39)
        partial('triangle', 2, .07, 1)
        break
      case 'saw':
        partial('sawtooth', 1, .22, -4)
        partial('sawtooth', 1, .22, 4)
        break
      default: partial('sine', 1, .4)
    }
  }
  return {
    start, end: stop,channel:ch.id,cutBy:s?.cutBy,
    oneShot:!!(source&&oneShot&&s?.oneShot&&!looping&&!edges&&!ch.audioClip),
    pitched:nodes.slice(firstTone).filter(source=>!fixed.has(source)),
    keyRelease:mod?.envelope||ch.granular||ch.traveller||keys||mini||ch.voice==='flex'||ch.voice==='ogun'||ch.voice==='gms'||ch.voice==='transistor'||isClassic(ch.voice)?tail:undefined,
    keyUp:dynamic&&mod?.envelope?function(this:PlayingVoice,now:number){
      if(now>=this.end)return
      if(now<=start){this.release(now);return}
      this.end=Math.min(this.end,now+tail)
      dynamic!.release(now)
      for(const source of nodes)source.stop(this.end)
    }:keys?function(this:PlayingVoice,now:number) {
      if(now>=this.end)return
      if(now<=start){this.release(now);return}
      this.end=Math.min(this.end,now+tail)
      keys!.keyUp(now,this.end)
      for(const source of nodes)source.stop(this.end)
    }:mini?function(this:PlayingVoice,now:number) {
      if(now>=this.end)return
      if(now<=start){this.release(now);return}
      this.end=Math.min(this.end,now+tail)
      mini!.release(now,this.end)
      if(!('offset' in mini!.source)){
        this.release(now,tail)
        return
      }
      for(const source of nodes)source.stop(this.end)
    }:undefined,
    release(now, fade = .008) {
      if (now >= this.end) return
      mini?.release(now,Math.min(this.end,now+fade))
      if (now <= start) {
        for (const source of nodes) source.stop(now)
        this.end=now
        return
      }
      const until = this.end = Math.min(this.end, now + fade*(wave?levelAt(now):1))
      if(wave){
        if(typeof wave.gain.cancelAndHoldAtTime==='function')wave.gain.cancelAndHoldAtTime(now)
        else {
          wave.gain.cancelScheduledValues(now)
          wave.gain.linearRampToValueAtTime(levelAt(now),now)
        }
        wave.gain.linearRampToValueAtTime(0,until)
      }
      if(typeof amplitude.cancelAndHoldAtTime==='function')amplitude.cancelAndHoldAtTime(now)
      else {
        amplitude.cancelScheduledValues(now)
        amplitude.linearRampToValueAtTime(gain*levelAt(now),now)
      }
      amplitude.linearRampToValueAtTime(0, until)
      for (const source of nodes) source.stop(until)
    },
  }
}
