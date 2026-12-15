import { flexTone, type FlexTone } from './flex'
import { faderGain } from './levels'
import type { FlexSettings } from './formatsFlex'

export const flexLayerGain=(value:number)=>faderGain(1.6*value)/faderGain(1.6)

// Independently designed synth families. Registers and broad envelope
// characteristics were checked using single A2/A4 test notes. Only preset
// labels influence the selection. No sample data or pack states are used.
type Shape='warm'|'bright'|'hollow'|'tine'|'string'|'breath'|'sub'|'drawbar'|'vowel'|'classic'
type Family='midi'|'techno'|'trap'|'pluck'|'city'|'compendium'|'other'
export type FlexProfile={
  family:Family;tone:FlexTone;shape:Shape
  attack:number;decay:number;sustain:number;release:number
  register:number;slope:number;ratio:number;spread:number
  body:number;layer:number;edge:number;fall:number
}
export function gmBands(tone:FlexTone){
  switch(tone){
    case 'Brass':return [3.55,.35] as const
    case 'Organ':return [1.37,.14] as const
    case 'Reed':return [.43,.009] as const
    case 'Keys':return [.38,.08] as const
    case 'Pluck':return [.66,.039] as const
    case 'Bell':return [1.1,.41] as const
    default:return [.96,.19] as const
  }
}

const db=(n:number)=>10**(n/20)
const span=(hz:number)=>Math.max(0,Math.min(1.7,.5*Math.log2(Math.max(1,hz)/110)))

// The three GM faders are independent full-range sounds. The lowest
// register loses energy above A2 while the other two become stronger.
// Apply this before the faders so a muted layer stays silent as notes move.
export function gmRegisters(tone:FlexTone,hz:number,octaveUp=false) {
  const x=span(hz)
  const [mid,high]=gmBands(tone)
  const lowSlope=tone==='Keys'?6:tone==='Brass'?12:octaveUp?22:16
  const midSlope=tone==='Organ'||tone==='Brass'?2.5:tone==='Reed'?10:6
  const highSlope=tone==='Reed'?20:tone==='Bell'?2:tone==='Keys'?-4:tone==='Pluck'?11:7
  const trim=tone==='Bell'?2+6*Math.max(0,x-1):tone==='Pluck'?2.5:0
  const edge=tone==='Bell'||tone==='Reed'?-1:0
  return [db(-lowSlope*x-trim),mid*db(Math.min(8,midSlope*x)),high*db(Math.min(22,edge+highSlope*x))] as const
}

// Broad key tracking for independent synth patches. High bass notes have
// noticeably shorter filter transients. Limit the ranges for pitch bends
// or keys far outside the main register of each sound.
export function flexNote(p:FlexSettings,hz:number,velocity=100/128) {
  const v=flexProfile(p)
  const x=span(hz)
  const top=Math.min(1,Math.max(0,(x-1)*1.45))
  const cutoff=p.values[18]!
  let level=0
  if(v.family==='techno') {
    if(v.tone==='Bass'&&v.fall) {
      v.fall*=2**(-2.5*top+3.5*(cutoff-.5))
      level=1.7-2*x-7*top+6*p.values[13]!
    }else if(v.tone==='Pluck'){
      const bright=v.shape==='string'
      if(bright)level=5*x-1
      if(/diaco/i.test(p.preset))level=2+8*p.values[16]!**3
      if(/navid/i.test(p.preset))level=-6*x
      v.fall*=2**(-x*(bright?1.45:1.1)+2*(cutoff-.5))
    }else if(v.tone==='Pad')level=-14*x
    else if(v.body<.01)level=-7-9*x
    else if(v.attack>.1)level=-5*x
    else if(v.tone==='Lead'&&!v.sustain)level=2*x
  }else if(v.family==='compendium') {
    if(v.tone==='Drum')level=-Math.min(40,2+7*x+96*Math.max(0,x-1))
    if(v.tone==='Pad'&&v.attack>.5&&v.body>.1)level=-10*x
    // The vocal bass is less velocity-sensitive than a sampler. Compensate
    // for part of the channel fader response without reviving silent notes.
    if(v.shape==='vowel')level=3-4*x+Math.max(-4,Math.min(12,18*(1-velocity*1.28)))
  }else if(v.family==='city'&&/creeper|just strollin/i.test(p.preset))level=4*x
  const gain=db(level)
  v.body*=gain
  v.layer*=gain
  v.edge*=gain
  return v
}

const voices:Record<FlexTone,[Shape,number,number,number,number,number,number,number,number]>={
  Bass:    ['warm',.002,.32,.71,.11,1.5,2,0,.5],
  Organ:   ['drawbar',.003,.2,.94,.055,1.1,2,2,1],
  Bell:    ['tine',.002,.84,.04,.38,1.8,2.716,0,1],
  Keys:    ['classic',.003,1.2,.23,.18,1.6,2.005,3,1],
  Pluck:   ['string',.001,.26,.025,.08,1.26,2.008,2,1],
  Pad:     ['warm',.29,1.4,.8,.85,1.4,1,9,1],
  Strings: ['string',.12,.48,.82,.4,1.05,1,6,1],
  Brass:   ['bright',.04,.4,.76,.14,1.08,2,2,1],
  Reed:    ['breath',.018,.37,.84,.11,1.8,3,3,1],
  Drum:    ['classic',.001,.16,0,.021,1.8,1.826,0,.5],
  Lead:    ['classic',.009,.22,.81,.18,1.02,1,5,1],
}

export function flexProfile(p:Pick<FlexSettings,'pack'|'preset'>):FlexProfile {
  const tone=flexTone(p)
  const [shape,attack,decay,sustain,release,slope,ratio,spread,register]=voices[tone]
  const v:FlexProfile={tone,family:'other',shape,attack,decay,sustain,release,slope,ratio,spread,
    register,body:.29,layer:.105,edge:0,fall:0}
  const name=p.preset
  if(/midi/i.test(p.pack)){
    v.family='midi'
    v.body=.74
    v.spread=0
    v.release=.052
    if(/tinke|tinkle/i.test(name))Object.assign(v,{body:2.25,shape:'tine',decay:1.28,release:.14})
    else if(/cowbell/i.test(name))Object.assign(v,{body:1.98,decay:1.15,release:.16})
    else if(/agogo/i.test(name))Object.assign(v,{register:2,decay:.48,fall:.155})
    else if(/flute|recorder/i.test(name))Object.assign(v,{attack:.14,body:.48,sustain:.96,edge:.035})
    else if(/harp/i.test(name))Object.assign(v,{body:.94,attack:.009,decay:1.03,release:.45})
    else if(tone==='Keys')Object.assign(v,{body:.23,decay:.98,sustain:.1,release:.11,edge:.16})
    else if(tone==='Organ')Object.assign(v,{body:1.6,attack:.012})
    else if(tone==='Brass')Object.assign(v,{body:1.12,attack:.039,spread:4,layer:.31})
    return v
  }
  if(/808s?\b/i.test(p.pack+' '+name)&&!/(kick|hat|clap|snare)/i.test(name)){
    const gritty=/flatten|dirty|crunch|drive|distort/i.test(name)
    return {...v,family:'trap',tone:'Bass',shape:'sub',register:.25,body:1.34,
      ratio:3,layer:gritty?.27:.045,attack:.002,decay:1.12,sustain:.02,spread:0,
      release:/astronomic/i.test(name)?.58:.12,slope:gritty?1.1:2.15}
  }
  if(/Mobile Synth Pluck/i.test(p.pack)||/^synpluck/i.test(name)){
    const square=/square/i.test(name),dual=/dual/i.test(name),soft=/blip|plectrum/i.test(name)
    return {...v,family:'pluck',tone:'Pluck',shape:square||/blip/i.test(name)?'hollow':'bright',
      body:soft?.44:.74,layer:dual?.36:soft?.09:.19,ratio:dual?2:1.004,spread:0,attack:.001,
      decay:square?.52:.24,sustain:0,release:.03,fall:square?.14:soft?.069:.048,
      slope:soft?1.48:.97,edge:dual?.08:0}
  }
  if(/melodic techno/i.test(p.pack)) {
    v.family='techno'
    if(tone==='Bass') {
      Object.assign(v,{register:.25,spread:0,body:.34,layer:.13,shape:'sub',slope:1.3})
      if(/lottunma/i.test(name))Object.assign(v,{body:1.7,layer:.95,attack:.019,decay:.57,sustain:.03,release:.054,fall:.26})
      else if(/feddra/i.test(name))Object.assign(v,{body:.5,layer:.52,shape:'bright',decay:.69,sustain:.05})
    }
    if(tone==='Pluck'){
      Object.assign(v,{body:.38,layer:.061,shape:'bright',slope:1.03,fall:.11,decay:.52,release:.036})
      if(/diaco/i.test(name))Object.assign(v,{body:.27,layer:.046})
      if(/navid/i.test(name))Object.assign(v,{register:.5,body:.56,layer:.65,decay:.8,fall:0})
      if(/shirin/i.test(name))Object.assign(v,{shape:'string',slope:1.33,layer:.21,fall:.15})
      if(/sadaf/i.test(name))Object.assign(v,{body:1.05,layer:.39,spread:8,fall:.071})
    }
    if(/hannaneh/i.test(name))Object.assign(v,{decay:.38,sustain:0,release:.035,shape:'warm',body:.18,layer:.045})
    if(/arnika/i.test(name))Object.assign(v,{attack:.19,decay:.5,sustain:.78,shape:'warm',body:.3,layer:.06})
    if(/eligash/i.test(name))Object.assign(v,{shape:'bright',body:.63,layer:.57,sustain:.71})
    if(tone==='Pad')Object.assign(v,{attack:.16,body:.27,release:.11})
    if(/crasha|vut feda|kian/i.test(name))Object.assign(v,{body:.009,layer:.002,attack:.12})
  }
  if(/olbaid/i.test(p.pack)) {
    v.family='compendium'
    if(/crushspeak/i.test(name))Object.assign(v,{register:1,shape:'vowel',slope:.71,
      attack:.006,decay:.14,sustain:.81,release:.052,body:.61,layer:.24,spread:0})
    if(/driving through|driven distruct/i.test(name))Object.assign(v,{register:1,body:.27,layer:.062,decay:.34,sustain:0,fall:.21})
    if(/submarine/i.test(name))Object.assign(v,{shape:'sub',body:1.87,layer:.08,release:.18})
    if(tone==='Pad')Object.assign(v,{body:.15,layer:.046,attack:.61,release:1.18})
    if(/strung/i.test(name))Object.assign(v,{body:.05,layer:.02,attack:.62,release:1.12})
  }
  if(/arksun/i.test(p.pack)) {
    v.family='city'
    if(/dystopian/i.test(name))Object.assign(v,{attack:.55,release:.33,shape:'bright',body:.52,layer:.39,ratio:2,spread:8})
    if(/enlightenment/i.test(name))Object.assign(v,{attack:.03,body:1.33,layer:.58,release:.18})
    if(/capacitation/i.test(name))Object.assign(v,{attack:.002,shape:'warm',slope:2,body:1.92,release:.042})
    if(/creeper/i.test(name))Object.assign(v,{register:.5,attack:.035,body:.48,layer:.066,release:.054})
    if(/cruncher/i.test(name))Object.assign(v,{body:1.45,layer:.78,attack:.03,release:.036})
    if(/punch it/i.test(name))Object.assign(v,{body:.4,layer:.2,decay:.6,sustain:0})
    if(/phasic/i.test(name))Object.assign(v,{body:.15,layer:.065,attack:.38,release:.33})
    if(/tesla/i.test(name))Object.assign(v,{body:.71,attack:.006,shape:'hollow',decay:.7,sustain:.24})
    if(/phoenix/i.test(name))Object.assign(v,{body:.5,layer:.24})
    if(/fairy|alumin/i.test(name))Object.assign(v,{body:.35,layer:.23,shape:'bright',sustain:.5,decay:.6,release:.52})
  }
  return v
}
