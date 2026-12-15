// GMS controls use normalized panel positions. No paths or opaque native
// state are kept in a channel. This also bounds presets copied into history.
export type GmsPatch={
  name:string
  waves:string[]
  values:number[]
  syncLfo:boolean
  syncEnv:boolean
  page?:number
}
export const gmsWaves=[
  'Saw','Saw Mean','Saw Retro','Sine','Triangle','Square','Square Retro','Square Smooth','Smooth Sub',
  'Beast','Crunch','Devils Horn','Digital','Dirt','Double Spike','Electro','Filth','Fox','Funky','Grubby',
  'Keys','Liquid','Ogre','Rhodes','Silk','Strat','String','Throat','Troll','Vocal',
]
export const gmsNames=[
  'Output','Pan','Pitch',,'Attack','Decay','Sustain','Release','Amp level',,,,
  'Cutoff','Resonance','Key tracking','Filter type','EG 1 level','EG 2 level','EG 1 invert','EG 2 invert',
  'EG 1 attack','EG 2 attack','EG 1 decay','EG 2 decay','EG 1 target','EG 2 target','LFO 1 retrigger',
  'LFO 2 retrigger','LFO 1 level','LFO 2 level','LFO 1 invert','LFO 2 invert','LFO 1 wave','LFO 2 wave',
  'LFO 1 rate','LFO 2 rate','LFO 1 sync','LFO 2 sync','LFO 1 target','LFO 2 target','Stereo',
  'Voices','Unison detune','Unison stereo','Octave','Noise','Oscillator phase','Invert oscillator 2',
  'Oscillator 2','Oscillator 3','Modulation','Modulation type','Unison phase','Reset phase',,
  'Osc 1 coarse','Osc 1 fine','Osc 2 coarse','Osc 2 fine','Osc 3 coarse','Osc 3 fine',
]
export type GmsParameter=`gms${number}`
export const gmsIndex=(key:GmsParameter)=>Number(key.slice(3))
export const isGmsParameter=(key:string):key is GmsParameter=>/^gms(?:[1-5]?\d|60)$/.test(key)&&!!gmsNames[Number(key.slice(3))]

// Isolated note and event sweeps. The two volume controls cover 80 dB and
// 50 dB respectively. Pitch is truncated toward zero, fine-tune continuous.
export const gmsOutput=(x:number)=>10**(4*(x-.75))
export const gmsLevel=(x:number)=>.14*10**(2.5*(x-.5))
export const gmsPitch=(x:number)=>Math.trunc((x-.5)*48)
export const gmsOctave=(x:number)=>Math.floor(4*x)-2
export const gmsVoices=(x:number)=>Math.min(16,1+Math.floor(x*16))
export const gmsCoarse=(x:number)=>Math.trunc((x-.5)*72)
export const gmsAttack=(x:number)=>.001+1.225*x**3
export const gmsDecay=(x:number)=>.001+2.9*x**4
export const gmsRelease=(x:number)=>.001+.41*x**2.2
export const gmsCutoff=(x:number)=>8*2000**x
export const gmsFx=['Drive','Crush','Flange','Phaser','Low pass','High pass','Echo','Reverb','Pan','Trance']
export const gmsTargets=['Cutoff','Resonance','Modulation','Pitch']
export const gmsWavesLfo=['Sine','Triangle','Saw','Square']
export const gmsModes=['Sync','FM','RM']

export function defaultGms():GmsPatch {
  const values=Array<number>(212).fill(0)
  values.splice(0,9,.74,.5,.5,4/9,.012,.4,.88,.26,.59)
  values[12]=.9
  values[22]=values[23]=1
  values[42]=.25
  values[44]=.5
  values.fill(.5,55,61)
  values.fill(.5,117,137)
  values.fill(.5,137,147)
  values.fill(.5,177,187)
  values.splice(198,9,.5,0,1,.5,0,.5,0,1/6,0)
  values.fill(.5,207)
  return {name:'Orion saw',waves:['Saw','Square','Sine'],values,syncLfo:false,syncEnv:false}
}
export function cloneGms(p:GmsPatch):GmsPatch {
  return {...p,waves:p.waves.slice(),values:p.values.slice()}
}
export function isGmsPatch(value:unknown):value is GmsPatch {
  const p=value as GmsPatch
  return !!p&&typeof p.name==='string'&&p.name.length<=100&&!/[\u0000-\u001f]/.test(p.name)
    &&typeof p.syncLfo==='boolean'&&typeof p.syncEnv==='boolean'
    &&(p.page===undefined||Number.isInteger(p.page)&&p.page>=0&&p.page<=9)
    &&Array.isArray(p.waves)&&p.waves.length===3&&Array.from(p.waves).every(x=>gmsWaves.includes(x))
    &&Array.isArray(p.values)&&p.values.length===212&&Array.from(p.values).every(x=>Number.isFinite(x)&&x>=0&&x<=1)
}
