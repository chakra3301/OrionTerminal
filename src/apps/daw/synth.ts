import { panPair } from './levels'

export const waveNames = ['Sine','Triangle','Square','Saw','Rounded saw','Noise','Draw','Pulse'] as const
export type Shape = typeof waveNames[number]
export interface Oscillator {
  wave: Shape
  invert: boolean
  coarse: number // semitones
  fine: number // cents
  pan: number
  level: number
  phase: number // stereo separation in degrees
  detune: number // stereo separation in cents
  points?: number[]
}
export interface Osc3Settings {
  oscillators: Oscillator[]
  am: boolean
  phaseRandom: number
  highQuality?: boolean
  hiddenMix?: number // remembered oscillator 2 balance when oscillator 3 fills the mix
}

const tau = 2 * Math.PI
export const drawSize = 64
export const initialPoints = Array.from({length:drawSize}, (_,i) => Math.sin(tau * i / drawSize))

function osc(wave: Shape, coarse: number, level: number, settings: Partial<Oscillator> = {}): Oscillator {
  return {wave, coarse:Math.max(-24,coarse-12), level, invert:false, fine:0, pan:0, phase:0, detune:0, ...settings}
}

function preset(a: Oscillator, b: Oscillator, c: Oscillator, phaseRandom = 0, am = false): Osc3Settings {
  return {oscillators:[a,b,c], phaseRandom, am}
}

export const defaultOsc3 = preset(osc('Sine',0,.85), osc('Sine',12,.38), osc('Sine',24,.18))
export const osc3Presets: Record<string, Osc3Settings> = {
  'Default': defaultOsc3,
  'Low orbit': preset(osc('Sine',-12,1), osc('Triangle',0,.45), osc('Saw',0,.11,{fine:-4})),
  'Stereo stack': preset(osc('Saw',0,.62), osc('Saw',0,.58,{fine:7,phase:45,detune:10}), osc('Saw',0,.57,{fine:-6,phase:-45,detune:-9}),.36),
  'Arcade': preset(osc('Pulse',0,.65), osc('Square',-12,.38), osc('Triangle',12,.33)),
  'Glass fifth': preset(osc('Triangle',0,.85), osc('Sine',7,.46,{detune:6}), osc('Sine',19,.62,{phase:92}),.1,true),
  'Warm reeds': preset(osc('Square',0,.33), osc('Triangle',0,.78,{fine:6,detune:4}), osc('Triangle',-12,.43)),
  'Air': preset(osc('Sine',0,.76), osc('Sine',12,.44,{detune:12,phase:160}), osc('Noise',-24,.055,{phase:90}),.78),
  'Bell metal': preset(osc('Sine',0,1), osc('Sine',12,.53,{detune:5}), osc('Sine',18,1,{fine:41}),0,true),
  'Folded wire': preset(osc('Draw',0,.91,{points:initialPoints.map(v=>Math.sin(v*4.7))}), osc('Triangle',-12,.44), osc('Sine',12,.22,{phase:33})),
}

export function cloneOsc3(s: Osc3Settings): Osc3Settings {
  return {...s, oscillators:s.oscillators.map(o=>({...o, points:o.points?.slice()}))}
}

export function isOsc3Settings(value: unknown): value is Osc3Settings {
  const inRange = (v: number, min: number, max: number) => Number.isFinite(v) && v >= min && v <= max
  const s = value as Osc3Settings
  return !!s && typeof s.am === 'boolean' && inRange(s.phaseRandom,0,1)
    && (s.highQuality===undefined||typeof s.highQuality==='boolean')
    && (s.hiddenMix===undefined||inRange(s.hiddenMix,0,1))
    && Array.isArray(s.oscillators) && s.oscillators.length === 3
    && s.oscillators.every(o => !!o && waveNames.includes(o.wave) && typeof o.invert === 'boolean'
      && Number.isInteger(o.coarse) && inRange(o.coarse,-24,24) && inRange(o.fine,-100,100)
      && inRange(o.pan,-1,1) && inRange(o.level,0,1) && inRange(o.phase,-180,180)
      && inRange(o.detune,-100,100) && (o.points === undefined || (Array.isArray(o.points)
        && o.points.length === drawSize && o.points.every(v => inRange(v,-1,1)))))
}

const size = 2048
const sine = Float64Array.from({length:size}, (_,i) => Math.sin(tau * i / size))

// Each table contains one band-limited period. The drawing is a circular
// 64-sample signal. Removing the DC term makes one-sided drawings playable.
export function buildTable(osc: Oscillator, harmonics: number): Float32Array<ArrayBuffer> {
  if (osc.wave === 'Noise') {
    const noise = new Float32Array(65536)
    let seed = 0xf71a
    for (let i = 0; i < noise.length; ++i) {
      seed = Math.imul(seed, 1664525) + 1013904223 | 0
      noise[i] = seed / 0x80000000
    }
    return noise
  }
  const data = new Float32Array(size)
  const points = osc.points ?? initialPoints
  const max = Math.min(harmonics, osc.wave === 'Draw' ? drawSize/2 - 1 : 512)
  for (let n = 1; n <= max; n++) {
    let cos = 0, sin = 0
    const angle = Math.PI * n
    switch (osc.wave) {
      case 'Sine': if (n === 1) sin = 1; break
      case 'Saw': sin = -2 / angle; break
      case 'Rounded saw': sin = -2 / angle * Math.exp(-.22*(n-1)); break
      case 'Square': if (n % 2) sin = 4 / angle; break
      case 'Triangle': if (n % 2) sin = (n % 4 === 1 ? 8 : -8) / (angle * angle); break
      case 'Pulse':
        sin = 4 * (1 - Math.cos(angle/2)) / (3 * angle)
        cos = 4 * Math.sin(angle/2) / (3 * angle)
        break
      case 'Draw':
        for (let i = 0; i < points.length; i++) {
          const phase = tau * n * i / points.length
          sin += points[i]! * Math.sin(phase) * 2 / points.length
          cos += points[i]! * Math.cos(phase) * 2 / points.length
        }
    }
    if (Math.abs(sin) + Math.abs(cos) < 1e-10) continue
    for (let j = 0; j < size; j++) {
      const i = j * n
      data[j] = data[j]! + sin * sine[i & (size-1)]! + cos * sine[(i + size/4) & (size-1)]!
    }
  }
  let peak = 1
  for (const x of data) peak = Math.max(peak, Math.abs(x))
  for (let i = 0; i < size; ++i) data[i] = data[i]! / peak
  return data
}

const tables = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>()

// Integrate the piecewise-linear wave over one output sample. For a step
// straddling a discontinuity, the average follows the fraction on each
// side. This avoids the overshoot of a truncated Fourier series.
export function cycleTable(shape:'Saw'|'Triangle'|'Square',step:number) {
  const primitive=(phase:number)=>{
    const t=phase-Math.floor(phase)
    if(shape==='Square')return Math.min(t,1-t)
    if(shape==='Saw')return t*t-t
    if(t<=.25)return 2*t*t
    if(t>=.75)return 2*(t-1)**2
    return 2*t-2*t*t-.25
  }
  const table=new Float32Array(4096)
  for(let i=0;i<table.length;i++) {
    const phase=i/table.length-1/1024
    table[i]=(primitive(phase+step)-primitive(phase))/step
  }
  return table
}

function waveform(ctx: BaseAudioContext, o: Oscillator, hz: number) {
  const cache = tables.get(ctx) ?? new Map<string, AudioBuffer>()
  const limit = o.wave === 'Sine' || o.wave === 'Noise' ? 1 : o.wave === 'Draw' ? 31 : 512
  const harmonics = Math.min(limit, 2 ** Math.floor(Math.log2(.49 * ctx.sampleRate / hz)))
  const linear=o.wave==='Triangle'||o.wave==='Saw'||o.wave==='Square'?o.wave:undefined
  const key = [o.wave,linear?hz.toFixed(4):harmonics,o.wave === 'Draw' ? o.points?.join(',') : ''].join(':')
  const saved = cache.get(key)
  if (saved) return saved
  const data = linear?cycleTable(linear,hz/ctx.sampleRate):buildTable(o, harmonics)
  const buffer = ctx.createBuffer(1,data.length,ctx.sampleRate)
  buffer.getChannelData(0).set(data)
  if (cache.size >= 96) cache.delete(cache.keys().next().value!)
  cache.set(key,buffer)
  tables.set(ctx,cache)
  return buffer
}

export function oscillatorSide(s: Osc3Settings, index: number, right: boolean, hz: number, seed: string) {
  const osc = s.oscillators[index]!
  let hash = 0x811c9dc5
  for (const c of index + ':' + seed) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
  // In native 3x Osc the left oscillator is the reference. Stereo
  // phase and detune are added to the right side. Coarse -12 is unison.
  const phase = (hash >>> 0) / 0x100000000 * (osc.wave==='Noise'?1:s.phaseRandom)
    + (right ? osc.wave==='Noise'?.431:osc.phase/360 : 0)
  const frequency = hz * 2 ** ((12 + osc.coarse + (osc.fine + (right ? osc.detune : 0)) / 100) / 12)
  const sum = s.oscillators.reduce((n,o,i)=>n+(s.am&&i===2?0:o.level),0)
  const amount = osc.level * panPair(osc.pan)[right?1:0] / (s.am&&index===2?1:Math.max(1,sum))
  return {phase, frequency, amount, polarity:osc.invert ? -1 : 1}
}

// The two sides have independent frequency and phase. With AM enabled,
// oscillator 3 subtracts a bipolar signal from the carrier's unity gain.
export function playOsc3(ctx: BaseAudioContext, amp: AudioNode, settings: Osc3Settings, hz: number,
  start: number, stop: number, elapsed: number, seed: string) {
  const sources: AudioBufferSourceNode[] = []
  const stereo = ctx.createChannelMerger(2)
  stereo.connect(amp)
  for (let side = 0; side < 2; side++) {
    const carrier = ctx.createGain()
    carrier.connect(stereo,0,side)
    // Web Audio does not specify the summation order for three parallel
    // sources. Sum the first two explicitly for repeatable PCM rounding.
    const pair = ctx.createGain()
    pair.connect(carrier)
    settings.oscillators.forEach((osc, index) => {
      const {phase,frequency,amount,polarity} = oscillatorSide(settings,index,side === 1,hz,seed)
      if (!amount || frequency >= .49 * ctx.sampleRate) return
      const buffer = waveform(ctx,osc,frequency)
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const speed = osc.wave === 'Noise' ? 1 : frequency * buffer.duration
      source.playbackRate.value = speed
      const level = ctx.createGain()
      source.connect(level)
      if (index === 2 && settings.am) {
        carrier.gain.value = 1
        level.gain.value = -polarity * amount * Math.SQRT1_2
        level.connect(carrier.gain)
      } else {
        level.gain.value = .5 * polarity * amount
        level.connect(index < 2 ? pair : carrier)
      }
      source.start(start, ((phase + 1) * buffer.duration + elapsed * speed) % buffer.duration)
      source.stop(stop)
      sources.push(source)
    })
  }
  return sources
}
