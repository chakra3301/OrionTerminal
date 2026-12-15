import type { FlexSettings } from './formatsFlex'

export type FlexParameter=`flex${number}`
export const flexNames=[
  'Attack','Hold','Decay','Sustain','Release',
  'Filter attack','Filter hold','Filter decay','Filter sustain','Filter release',
  ...Array.from({length:8},(_,i)=>'Macro '+(i+1)),
  'Filter cutoff','Filter resonance','Filter amount','Master cutoff','Master resonance','Master type',
  'Delay mode','Delay mix','Delay time','Delay feedback','Delay modulation','Delay color',
  'Reverb mix','Reverb decay','Reverb size','Reverb modulation','Reverb rate',
  'Drive','Output','Delay','Reverb','Pitch','Master filter','Limiter','Limiter mix','Limiter mode','Reverb color',
]
export const isFlexParameter=(key:string):key is FlexParameter=>/^flex(?:[1-3]?\d|4[0-4])$/.test(key)
export const flexIndex=(key:FlexParameter)=>Number(key.slice(4))

// The name is an exchange reference to a factory patch. Orion builds its
// own sound from a neutral control layout, without loading pack payloads.
export function defaultFlex(pack='Arksun Cityscape',preset='Dystopian Lead'):FlexSettings {
  const values=Array<number>(128).fill(0)
  values.fill(.5,0,10)
  if(/midi/i.test(pack))values[10]=.92
  const controls=[.5,.5,.5,1,.5,2/31,2/3,.32,.25,.5,.15,.35,.5,.5,.65,.12,.16,.5,1,0,0,.5,1,1,1,1/15,0]
  values.splice(18,controls.length,...controls)
  return {pack,preset,revision:2,variant:0,mode:0,flags:0,values}
}

export type FlexPack={pack:string;presets:string[]}
export type FlexTone = 'Bass'|'Organ'|'Bell'|'Keys'|'Pluck'|'Pad'|'Strings'|'Brass'|'Reed'|'Drum'|'Lead'
export function flexTone(s:Pick<FlexSettings,'pack'|'preset'>):FlexTone {
  const name=s.preset||s.pack
  if(/kick|snare|cymbal|clap|hat\b|bongo|drum|tom \d|crasha|impact/i.test(name))return 'Drum'
  if(/^(?:Crushspeak|Driven Distruct|Driving Through|Submarine|Punch It|Cruncher)/i.test(name))return 'Bass'
  if(/^(?:Enlightenment|Simmering|Phasic|Strung)/i.test(name))return 'Pad'
  if(/^(?:Alumin|Fairy Sparkle)/i.test(name))return 'Bell'
  if(/\bBAS |\bSUB |bass|808|contrabass/i.test(name))return 'Bass'
  if(/org\.|organ|accordion|harmonica/i.test(name))return 'Organ'
  if(/bell|mallet|agogo|chime|vibra|xyloph|celest|marimb|glock|kalimba|tinkle/i.test(name))return 'Bell'
  if(/\bKEY |keys|piano|clav|epiano|rhodes|hps\./i.test(name))return 'Keys'
  if(/pizz|harp|guitar|sitar|banjo|mandolin/i.test(name))return 'Pluck'
  if(/strings|violin|viola|cello|orchestr|fiddle/i.test(name))return 'Strings'
  if(/\bPLK |pluck/i.test(name))return 'Pluck'
  if(/horn|sax|trombone|brass|trumpet|tuba/i.test(name))return 'Brass'
  if(/reed|flute|oboe|clarinet|whistle|ocarina|pipe|bassoon/i.test(name))return 'Reed'
  if(/\bSFX |pad|air|cloud|sky|choir|voice|dream|ambien|space|atmos|warm|drone|wind|rain|sweep/i.test(name))return 'Pad'
  return 'Lead'
}
export function flexMode(s:Pick<FlexSettings,'pack'|'preset'>) {
  if(/midi/i.test(s.pack))return 'midi'
  if(/melodic techno/i.test(s.pack))return 'techno'
  if(/olbaid/i.test(s.pack)&&/crushspeak/i.test(s.preset))return 'vowel'
  return 'general'
}
export function flexMacros(s:FlexSettings) {
  switch(flexMode(s)){
    case 'midi':return ['Low','Mid','High','Body','Release','Spread','Metal','Motion']
    case 'techno':return ['Tone','Color','Octave','Body','Punch','Spread','Drive','Motion']
    case 'vowel':return ['Low cut','Vowel','Drive','Color','Release','Spread','Metal','Motion']
    default:return ['Tone','Color','Space','Body','Release','Spread','Metal','Motion']
  }
}
export const flexPitch=(x:number)=>(x-.5)*48
export const flexFrequency=(x:number)=>20*1000**x
export const flexGain=(x:number)=>10**(1.2*(2*x-1))
export function flexLabelAt(i:number,x:number) {
  if(i===39)return (+flexPitch(x).toFixed(2))+' st'
  if(i===35)return +(48*x-24).toFixed(1)+' dB'
  if(i===21)return Math.round(flexFrequency(x))+' Hz'
  if(i===23)return flexFilterNames[Math.round(31*x)]!
  if(i===24)return ['Mono','Stereo','Ping-pong','Stereo'][Math.round(x*3)]!
  if([37,38,40,41].includes(i))return x>=.5?'On':'Off'
  return Math.round(100*x)+'%'
}
export const flexFilterNames=[
  'LP 6','LP 12','LP 12B','LP 18','LP 24','LP 24B','HP 6','HP 12','HP 12B','HP 18',
  'HP 24','HP 24B','BP','Notch','Peak','Phaser 1','Phaser 2','Phaser 3','Vowel','Comb +',
  'Comb −','All-pass',...Array.from({length:10},(_,i)=>'Mode '+(23+i)),
]
