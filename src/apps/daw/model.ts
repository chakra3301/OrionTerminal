import { MAX_EFFECT_SLOTS } from './slotCount'
import type { VisualPatch } from './visualizer'
import type { BookState, NoteBookType } from './notebook'
import { defaultKeyboard, defaultEnvelope, type ControllerVoice, type NoteController, type NoteOutput } from './noteController'
import { defaultTransistor, type TransistorPatch, type TransistorParameter } from './transistor'
import { defaultClassic, isClassic, type ClassicPatch, type ClassicVoice, type ClassicParameter } from './classicSynth'
import { defaultPercussion, isPercussion, type PercussionPatch, type PercussionVoice, type PercussionParameter } from './percussion'
import { defaultGms, type GmsPatch, type GmsParameter } from './gms'
import { defaultOgun, type OgunPatch, type OgunParameter } from './ogun'
import { defaultKeys, type KeysPatch, type KeysParameter } from './keysSettings'
import { defaultMidiOut, type MidiOutPatch } from './midiOutSettings'
import { defaultFlex, type FlexParameter } from './flex'
import type { Surface, SurfaceKey } from './surface'
import type { PadAxis, PadState } from './controllerPad'
import type { GranularPatch, GranularParameter } from './granular'
import type { TravellerPatch } from './traveller'
import type { SlicePatch } from './formatsSlices'
import type { FmSettings } from './fm'
import type { LayerRack } from './routingLayers'
import type { Osc3Settings } from './synth'
import type { SoundFontPatch } from './font'
import type { DrumKit } from './drumKit'
import type { ChannelFunctions } from './channelFunctions'
import type { SamplerSettings } from './samplerSettings'
import type { EqBand } from './fx'
import type { NativePatch, NativeFxPatch, NativeParameter } from './unitNative'
import type { DirectWavePatch } from './formatsDirectWave'
export type { Osc3Settings } from './synth'

// Time is in sixteenth notes. Fractional steps preserve imported timing.
export type Voice = ControllerVoice | 'transistor' | ClassicVoice | PercussionVoice | 'kick' | 'clap' | 'hat' | 'snare' | 'openhat' | 'tom' | 'bass' | 'keys' | 'pluck' | 'pad' | 'saw' | 'sine' | 'sample' | 'osc3' | 'fm' | 'additive' | 'mini' | 'flex' | 'flkeys' | 'ogun' | 'gms' | 'midiout' | 'native'
export interface AdditivePart {
  image?:import('./spectralImage').SpectralImage
  ratio:number
  spacing:number
  amplitudes:number[]
  phases:number[] // fractions of a cycle, relative to sine
  pan:number
  volume:number
  attack:number
  decay:number
  sustain:number
  release:number
  unison:number
  width:number
  detune:number
  phaseRandom:number
  filter:'off'|'lowpass'|'bandpass'|'highpass'|'notch'
  cutoff:number
  resonance:number
  sweep:number
  fall:number
  subs:number[]
  below:boolean
}
export interface AdditiveOrigin {
  kind:'Harmor'|'Harmless'
  state:string
  bpm:number
  // Integer control values over the imported generator. Edits copy the map
  // while history can share the reference to a large spectral image.
  edits?:Record<string,number>
}
export interface AdditiveSettings { parts:AdditivePart[]; volume:number;origin?:AdditiveOrigin }
export type Mode = 'pattern' | 'song'
export interface Note {
  id: string
  rackStep?:string // shared by the editable retriggers of a single rack step
  group?: string
  channel: string
  start: number
  length: number
  pitch: number // MIDI, 60 = C5
  velocity: number // 0..1
  pan?: number // -1..1
  muted?: boolean
  slide?: boolean
  portamento?: boolean
  fine?: number // cents
  color?: number // zero-based group
  release?: number
  modX?: number
  modY?: number
}
export type LoopPoint='off'|'step'|'beat'|'bar'|number
export type RackLoop={enabled:boolean;mode:'steps'|'all'|'advanced';points:Record<string,LoopPoint>}
export interface Pattern { id: string; name: string; color: string; length: number; notes: Note[]; events?: Automation[]; rackLoop?:RackLoop }
export interface Clip {
  id: string; pattern: string; track: number; start: number; length: number; offset?: number; muted?: boolean
  group?: string
  take?:string
  takeLane?:number
  autoIn?:boolean
  autoOut?:boolean
  gain?: number // linear gain up to +36 dB, defaults to unity
  fadeIn?: number // steps
  fadeOut?: number // steps
  fadeInCurve?: number // signed tension, -1 to 1, default 0
  fadeOutCurve?: number
}
export interface TimeMarker {
  id:string; name:string; color:string; step:number; pattern?:string // no pattern = Playlist
  signature?:Project['signature']
  key?:{root:number;minor:boolean}
  songLoop?:boolean
}
export interface Channel {
  id: string
  name: string
  color: string
  voice: Voice
  icon?:number
  rackGroup?:string
  zipped?:boolean
  midiProgram?: number
  midiBank?: number
  ogun?:OgunPatch
  gms?:GmsPatch
  controller?:NoteController
  transistor?:TransistorPatch
  classic?:ClassicPatch
  percussion?:PercussionPatch
  piano?:KeysPatch
  midiOut?:MidiOutPatch
  midiThrough?:boolean
  keys?:Record<number,string> // labels for articulations and switches by MIDI key
  sample?: string // embedded data URL
  font?: SoundFontPatch
  drum?: DrumKit
  source?: string // unresolved import name
  insert: number // 1-based, 0 = direct to master
  volume: number // 0..1
  pan: number
  muted: boolean
  solo: boolean
  tune: number // semitones
  bend?: number // pitch wheel, in semitones independent of static tuning
  bendRange?:number
  ignoreMasterPitch?:boolean
  modX?:number
  modY?:number
  multiplier?:number // extra channel gain independent of the fader
  attack: number // seconds
  release: number // seconds
  cutoff: number // Hz
  reverse: boolean
  sampleStart?: number
  sampleEnd?: number
  peaks?: number[]
  duration?: number
  normalize?: boolean
  loopSample?: boolean
  audioClip?: boolean
  sampler?: SamplerSettings
  misc?:ChannelFunctions
  osc3?: Osc3Settings
  modulation?: number[]
  fm?: FmSettings
  mini?:number[]
  wheel?:number
  additive?: AdditiveSettings
  native?: NativePatch
  flex?: {pack:string;preset:string;variant:number;revision:number;values:number[];flags:number;mode:number}
  directWave?:DirectWavePatch
  traveller?:TravellerPatch
  granular?:GranularPatch
  slices?:SlicePatch
}
export type EffectType = 'visualizer' | NoteBookType | 'edison' | 'surface' | 'xyctrl' | 'xyzctrl' | 'peak' | 'formula' | 'lowpass' | 'highpass' | 'delay' | 'reverb' | 'drive' | 'compressor' | 'chorus' | 'eq'
  | 'limiter' | 'clipper' | 'phaser' | 'stereo' | 'balance'
  | 'multiband' | 'convolver' | 'gate' | 'panomatic' | 'native'
  | 'soundgoodizer' | 'fastdist' | 'waveshaper'
  | 'delay3' | 'stereoshaper' | 'flangus' | 'delaybank' | 'maximus' | 'lovephilter' | 'grossbeat' | 'pitcher'
  | 'filter' | 'fastlp' | 'center'
  | 'transient' | 'blood' | 'spreader' | 'multicomp'
  | 'vocoder' | 'vocodex' | 'effector'
  | 'equo' | 'luxeverb'
  | 'flanger' | 'vintagechorus' | 'hyperchorus' | 'splitter'
  | 'delay1' | 'flphaser' | 'frequencys' | 'flsend' | 'bassboost' | 'mute2'
  | 'wavecandy' | 'spectroman' | 'dbmeter' | 'pitchshift'
  | 'distructor' | 'lowlifter' | 'emphasis' | 'squeeze'
  | 'hardcore' | 'vintagephaser'
  | 'emphasizer' | 'transporter' | 'scratcher'
export interface Effect {
  type: EffectType
  name?:string
  color?:string
  visual?:VisualPatch
  book?:BookState
  edison?: {name:string;sample:string;version?:number;footer?:string}
  pad?:PadState
  surface?:Surface
  formula?:string
  formulaInfo?:string
  formulaPage?:number
  formulaVersion?:number
  enabled: boolean
  mix: number
  amount: number
  params?: Record<string, number>
  bands?: EqBand[]
  eqCompare?: { bands:EqBand[]; trim:number; active:'a'|'b' }
  eqQuality?: 0 | 1 | 2 | 3
  curve?:{x:number;y:number;tension:number;shape:number}[]
  maps?:Record<string,NonNullable<Effect['curve']>>
  mapNames?:Record<string,string>
  grossSlots?:Record<string,{trigger:number;position:number;hold:number;linked:boolean;keyHeld:boolean;oneShot:boolean}>
  nativeState?: string
  native?: NativeFxPatch
  impulse?: {name:string;pcm:string;frames:number}
  impulsePath?:string
}
export type MixerBand={gain:number;frequency:number;width:number}
export interface Insert {
  name: string
  color?: string
  icon?: number
  dock?: 'left'|'right'
  separator?: boolean
  group?: string // Named Mixer track group. Separators survive FLP exchange.
  volume: number // fader position, 1 = unity, 1.25 = +5.6 dB
  pan: number
  muted: boolean
  solo: boolean
  effects: (Effect | null)[]
  eq?: MixerBand[]
  invert?: boolean
  swap?: boolean
  bypass?: boolean
  separation?: number // -1 = separated, +1 = merged
  latency?: number // signed track delay in milliseconds
  route?: number // main output, defaults to master (0)
  noOutput?: boolean // disconnect just the main cable, retaining post-fader sends
  sends?: {insert: number; amount: number}[] // additional post-fader outputs
}
export type ChannelParameter='volume'|'pan'|'cutoff'|'bend'|'multiplier'|'modX'|'modY'
export type MixerParameter='volume'|'pan'|'separation'|`eq:${0|1|2}:${keyof MixerBand}`
export type GlobalParameter='tempo'|'masterPitch'|'swing'
export type MiniParameter=`mini${number}`|'wheel'
export type ChannelTarget=ChannelParameter|import('./directWaveControls').WaveParameter|'enabled'|import('./fmControl').FmParameter|import('./oscControls').OscTarget|import('./spectralControls').ImageTarget|import('./harmonicParams').HarmonicKey|MiniParameter|FlexParameter|KeysParameter|OgunParameter|GmsParameter|PercussionParameter|ClassicParameter|TransistorParameter|GranularParameter|NativeParameter
export type SendParameter=`send:${number}`
export type Parameter=GlobalParameter|MixerParameter|SendParameter|`unrouted:${number}`|`slot:${number}:${'mix'|'enabled'}`|`fx:${number}:${EffectType}:${string}`|`ch:${string}:${ChannelTarget}`
export interface AutomationPoint {
  step:number
  value:number // normalized 0..1
  dial?:import('./flControlScale').ControlDial
  shape?:import('./formatsCurve').CurveShape
  tension?:number
}
export interface AutomationLfo {
  enabled:boolean
  additive:boolean
  amount:number // 0..128
  speed:number  // 0..65536
  curve:number; skew:number; pulse:number // -128..128
  min:number; max:number // original automation rack output range
  points:AutomationPoint[] // LFO depth over time, 0.5 is neutral
  speedLink?:AutomationPoint[] // aligned automation, raw dial 512..65536
  amountLink?:AutomationPoint[] // aligned automation, bipolar amount -128..128
}
export interface AutomationPlacement {
  id:string;track:number;start:number;length:number;offset?:number;muted?:boolean;group?:string
  lfo?:AutomationLfo
  points?:AutomationPoint[] // A unique copy can override its shared source.
}
export interface Automation {
  id:string;insert:number;target:Parameter;points:AutomationPoint[]
  lfo?:AutomationLfo
  dialSteps?:number // discrete positions across a tick-driven plugin knob
  clips?:AutomationPlacement[] // absent = continuous song lane, [] = unplaced
}
export interface Arrangement {
  id:string
  name:string
  clips:Clip[]
  automation:Automation[]
  mutedTracks:number[]
  tracks?:Record<number,{
    name:string; color:string; grouped?:boolean; collapsed?:boolean; height?:number; heightLock?:boolean; muteLock?:boolean
    mode?:'instrument'|'audio'; insert?:number; channel?:string; pattern?:string; icon?:number; linkedMute?:boolean
  }>
  markers?:TimeMarker[]
}
export type ControllerOutput=SurfaceKey|PadAxis|NoteOutput|'sum'|'peak'|'lfo'|'formula'
export interface InternalLink {
  insert:number;target:Parameter;source:number;slot:number;output:ControllerOutput;channel?:string
  mapping?:string
}
export interface Project {
  version: 1
  name: string
  bpm: number
  masterPitch?: number
  keepSteps?: boolean
  autoCrossfade?:boolean
  chaseNotes?: boolean
  playTruncated?: boolean // resume sustained notes across a pattern clip cut (FL event 30)
  triggerPatterns?: boolean // one pass per Playlist clip, sustain across right trims
  ppq?: number // ticks per metrical beat in an imported timebase
  signature?: {numerator:number;denominator:1|2|4|8|16|32}
  swing: number // 0..1
  notes?: string
  channels: Channel[]
  patterns: Pattern[]
  clips: Clip[]
  markers?: TimeMarker[]
  mutedTracks: number[] // 0-based
  tracks?:Arrangement['tracks']
  arrangement?:{id:string;name:string;index?:number}
  alternates?:Arrangement[] // in order, excluding the active Playlist
  inserts: Insert[] // 0 = master
  layers?: LayerRack[]
  automation: Automation[]
  controllers?:InternalLink[]
  links?: {insert:number;target:Automation['target'];channel:number;cc:number}[]
}
export const uid = () => crypto.randomUUID() as string
export const stepsPerBeat=(p:Pick<Project,'signature'>)=>16/(p.signature?.denominator??4)
export const stepsPerBar=(p:Pick<Project,'signature'>)=>stepsPerBeat(p)*(p.signature?.numerator??4)
export const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))
export const palette = ['#9ac2a7','#d9a083','#93b8cf','#ba9dcc','#d5bb75','#81c1bd','#d88f9f','#a1addd']
export function makeChannel(voice: Voice, name: string, insert: number): Channel {
  const oscillator=voice==='transistor'||isClassic(voice)||isPercussion(voice)||voice==='osc3'||voice==='additive'||voice==='mini'||voice==='flex'||voice==='flkeys'||voice==='ogun'||voice==='gms'
  return {id: uid(), name, color: palette[Math.max(0,insert-1)%palette.length]!, voice, insert, volume: .78, pan: 0, muted: false, solo: false, tune: 0,
    ...(voice==='midiout'?{midiOut:defaultMidiOut()}:{}),
    ...(isClassic(voice)?{classic:defaultClassic(voice)}:{}),
    ...(isPercussion(voice)?{percussion:defaultPercussion(voice)}:{}),
    ...(voice==='keyctrl'?{controller:defaultKeyboard()}:voice==='envctrl'?{controller:defaultEnvelope()}:{}),
    ...(voice==='transistor'?{transistor:defaultTransistor()}:{}),
    ...(voice==='gms'?{gms:defaultGms()}:{}),
    ...(voice==='ogun'?{ogun:defaultOgun()}:{}),
    ...(voice==='flkeys'?{piano:defaultKeys()}:{}),
    ...(voice==='flex'?{flex:defaultFlex()}:{}),
    attack: oscillator?0:.004, release: voice==='additive'?1.5:oscillator?.01:voice==='fm'?.86:.18, cutoff:20000, reverse:false}
}
export function makePattern(index: number, length = 16): Pattern {
  return {id: uid(), name: 'Pattern '+index, color: palette[(index-1)%palette.length]!, length, notes: []}
}
export function makeInsert(i: number): Insert {
  return {name: i ? 'Insert '+i : 'Master', volume: i ? 1 : .8, pan: 0, muted: false, solo: false, effects: Array(MAX_EFFECT_SLOTS).fill(null)}
}
export function emptyProject(): Project {
  return {version: 1, name: 'Untitled', bpm: 130, swing: 0, channels: [], patterns: [makePattern(1)], clips: [], mutedTracks: [], inserts: Array.from({length: 17}, (_,i) => makeInsert(i)), automation: []}
}
export function songEnd(p:Project) {
  let end=p.clips.reduce((n,c)=>Math.max(n,c.start+c.length),0)
  for(const lane of p.automation)for(const clip of lane.clips??[])end=Math.max(end,clip.start+clip.length)
  for(const marker of p.markers??[])if(marker.songLoop&&!marker.pattern)end=Math.max(end,marker.step)
  return end>0?end:stepsPerBar(p)
}

// Editors expose the remainder of the final bar for selection and
// placement. Playback stops on the last clip boundary.
export function songLength(p: Project) {
  const bar=stepsPerBar(p)
  return Math.max(bar,Math.ceil(songEnd(p)/bar-1e-10)*bar)
}
