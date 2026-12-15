import { cloneVisual, validVisual, visualSpecs, visualValue, visualAvailable } from './visualizer'
import { cloneBook, validBook } from './notebook'
import { validEdison } from './formatsEdison'
import { clamp, type Effect, type EffectType } from './model'
import { showSpaceParam,spacePrograms,spaceSpecs } from './fxSpace'
import { copySurface, surfacePresets, surfaceSpecs, surfaceWidget, validSurface } from './surface'
import { clonePad, isPad, padPresets, padSpecs, validPad } from './controllerPad'
import { decodeLimiterState, limiterKeys, limiterMs, panRate } from './fxDynamics'
import { studioAutomatable, studioPresets, studioSpecs, studioType } from './fxStudio'
import { restoreStatic } from './fxStudioState'
import { validImpulsePath, impulseFrames } from './fxImpulse'
import { cloneNativeFx, isNativeFx } from './unitNative'

export const filterNames = {
  peaking:'Peak', lowshelf:'Low shelf', highshelf:'High shelf',
  lowpass:'Low pass', highpass:'High pass', notch:'Notch', bandpass:'Band pass',
}
export interface EqBand {
  type: keyof typeof filterNames
  enabled: boolean
  frequency: number
  gain: number
  q: number
  /** Zero is a two-pole section. Negative orders use staggered poles. */
  order?: number
}

export interface Control {
  name: string
  min: number
  max: number
  initial: number
  unit: string
  log?: boolean
  step?: number
  choices?: string[]
  display?:(value:number)=>string
}
const dial = (name:string,min:number,max:number,initial:number,unit='',log=false):Control =>
  ({name,min,max,initial,unit,log})
const stepped=(name:string,min:number,max:number,initial:number):Control=>
  ({...dial(name,min,max,initial),step:1})
const choose = (name:string,choices:string[],initial=0):Control =>
  ({name,min:0,max:choices.length-1,initial,unit:'',choices})

const trim=dial('Output',-24,12,0,'dB')
const timeLevel=(name:string,initial:number):Control=>({...stepped(name,0,160,initial),display:x=>Math.round(100*x/128)+'%'})
const native=choose('Mode',['Orion','FL Studio'])
const sidechain=choose('Sidechain',['Internal',...Array.from({length:125},(_,i)=>'Send '+(i+1))])
const curve=(name:string,initial=2)=>choose(name,['1','2','3','4','5','6','7','8'],initial)
const time=(name:string,raw:number):Control=>({...dial(name,0,1000,limiterMs(raw),'ms'),log:true})
const release=dial('Release',10,1000,130,'ms',true)
const rate=dial('Rate',.04,9,.46,'Hz',true)
const lowCut=dial('Low cut',20,2000,20,'Hz',true)
const highCut=dial('High cut',450,20000,20000,'Hz',true)
export const divisions=['Free','1/16','1/8 T','1/8','1/8 D','1/4','1/4 D','1/2']
const beats=[0,.25,1/3,.5,.75,1,1.5,2]
export const dynamicsBands=['low','mid','high'] as const
export type DynamicsBand=typeof dynamicsBands[number]
export const gateSteps=Array.from({length:16},(_,i)=>'step'+(i+1))
export const gateRates=[.5,2/3,1,4/3,2,4]
export { impulseFrames } from './fxImpulse'

function multibandControls(amount:number) {
  const spec:Record<string,Control>={
    lowSplit:dial('Low split',40,600,185,'Hz',true),
    highSplit:dial('High split',700,15000,3450,'Hz',true),
  }
  for(const [i,id] of dynamicsBands.entries()){
    const name=['Low','Mid','High'][i]!
    spec[id+'Listen']=choose(name+' output',['On','Mute','Solo'])
    spec[id+'Mode']=choose(name+' mode',['Compress','Expand','Bypass'])
    spec[id+'Threshold']=dial(name+' threshold',-60,0,-10-22*amount-3*i,'dB')
    spec[id+'Ratio']=dial(name+' ratio',1,20,1.3+2*amount,':1',true)
    spec[id+'Attack']=dial(name+' attack',.25,200,[19,9,3][i]!,'ms',true)
    spec[id+'Release']=dial(name+' release',10,1500,[180,110,80][i]!,'ms',true)
    spec[id+'Knee']=dial(name+' knee',0,36,9,'dB')
    spec[id+'Gain']=dial(name+' gain',-24,18,0,'dB')
  }
  return {...spec,trim}
}

export function stepPattern(values:number[]) {
  return Object.fromEntries(gateSteps.map((key,i)=>[key,values[i%values.length]!]))
}

// Advertise only controls backed by schedulable AudioParams. Static routing
// switches, generated impulses and transfer curves are applied on edits.
export function automatable(type:EffectType,key:string,fx?:Effect) {
  if(key==='mix'||key==='enabled')return true
  if(type==='visualizer'&&fx)return visualAvailable(fx,key)
  if(type==='surface'&&fx)return !!surfaceWidget(fx,key)
  if(type==='limiter'&&limiterKeys.includes(key))return !fx||!!fx.params?.native
  if((type==='delay'||type==='reverb'||type==='compressor'||type==='chorus')&&fx&&!showSpaceParam(type,!!fx.params?.native,key))return false
  if(type==='compressor'&&key==='cStyle')return true
  if(type==='peak'&&key==='shape'||type==='delay'&&key==='dMode')return true
  if(type==='fastdist'&&(key==='threshold'||key==='mode'))return true
  if(type==='eq'&&fx&&(key==='trim'||key==='legacyVolume'))return (key==='legacyVolume')===(fx.params?.legacyVolume!==undefined)
  if(studioType(type)&&key!=='trim')return studioAutomatable(type,key)
  const spec=controls(type,.5)
  if(!spec||!Object.hasOwn(spec,key)||spec[key]!.choices)return false
  if(key==='trim')return true
  switch(type){
    case 'convolver':return ['pre','lowCut','highCut','irDry','irWet','irIn','irOut'].includes(key)
    case 'reverb':return Object.hasOwn(spaceSpecs.reverb,key)||['pre','lowCut','highCut','dryLevel','wetLevel'].includes(key)
    case 'clipper':return key==='threshold'&&(!fx||!!fx.params?.native)
    case 'fastdist':case 'waveshaper':return ['pre','blend','post'].includes(key)
    case 'drive':return key==='highCut'
    case 'limiter':return (!fx||!fx.params?.native)&&['gain','attack','release','knee'].includes(key)
    case 'gate':return key==='depth'
    case 'multiband':return /Split$|Attack$|Release$|Gain$|Threshold$/.test(key)
    default:return true
  }
}

export function delaySeconds(sync:number,timeMs:number,bpm:number) {
  return clamp(sync ? beats[sync]! * 60 / bpm : timeMs/1000, .001, 4)
}

// Legacy projects only have "amount". Derive the original control values
// until the player changes that specific parameter or selects a preset.
export function controls(type:EffectType, amount:number):Record<string,Control> {
  if(type==='visualizer')return visualSpecs
  if(type==='surface')return surfaceSpecs
  if(isPad(type))return padSpecs[type]
  if(studioType(type))return {...studioSpecs[type],trim}
  switch (type) {
    case 'peak':return {
      peakBase:dial('Peak base',0,1,0,'%'),peakAmount:dial('Peak volume',-2,2,179/128,'%'),
      peakTension:dial('Peak tension',-1,1,0,'%'),decay:dial('Decay',0,128,66),
      lfoBase:dial('LFO base',0,1,0,'%'),lfoAmount:dial('LFO volume',-1,1,0,'%'),
      lfoTension:dial('LFO tension',-1,1,0,'%'),speed:dial('Speed',0,65536,32950),
      shape:choose('Shape',['Sine','Triangle','Square','Saw','Random']),
      phase:dial('Phase',0,1,0,'%'),mute:choose('Audio',['Pass','Mute']),ramp:choose('Ramp',['Off','On']),
    }
    case 'formula':return {a:dial('A',0,1,0,'%'),b:dial('B',0,1,0,'%'),c:dial('C',0,1,0,'%')}
    case 'notebook':case 'notebook2':return {page:{...dial('Page',1,100,1),step:1}}
    case 'htmlnote':case 'edison':return {}
    case 'native':return {trim}
    case 'soundgoodizer':return {
      mode:choose('Mode',['A','B','C','D']),amount:dial('Amount',0,1000,Math.round(1000*amount)),trim,
    }
    case 'fastdist':return {
      pre:stepped('Pre',64,192,128),threshold:stepped('Threshold',1,10,5),mode:choose('Type',['A','B']),
      blend:stepped('Blend',0,128,128),post:stepped('Post',0,128,100),trim,
    }
    case 'waveshaper':return {
      pre:stepped('Pre',64,192,128),blend:stepped('Blend',0,128,128),post:stepped('Post',0,128,128),
      bipolar:choose('Polarity',['Unipolar','Bipolar']),dc:choose('DC filter',['Off','On'],1),
      oversample:choose('Oversample',['Off','2×','4×','8×','16×'],1),
      hq:choose('Quality',['Normal','High']),smooth:choose('Smooth',['Off','On']),trim,
    }
    case 'multiband':return multibandControls(amount)
    case 'gate':return {
      rate:choose('Step',['1/32','1/16 T','1/16','1/8 T','1/8','1/4'],2),
      width:dial('Length',.05,1,.85,'%'),attack:dial('Attack',.2,80,2,'ms',true),
      release:dial('Release',.5,160,14,'ms',true),swing:dial('Swing',0,.65,0,'%'),
      depth:dial('Depth',0,1,.6+.4*amount,'%'),trim,
      ...Object.fromEntries(gateSteps.map((key,i)=>[key,dial('Step '+(i+1),0,1,i%2?.1:1,'%')])),
    }
    case 'convolver':return {
      space:choose('Impulse',['Room','Plate','Hall','Cabinet']),reverse:choose('Direction',['Forward','Reverse']),
      time:dial('Length',.25,2,1,'%'),pre:dial('Pre-delay',0,500,8,'ms'),lowCut,highCut,trim,
      irDry:dial('Dry',0,1,0,'%'),irWet:dial('Wet',0,1,1,'%'),
      irIn:dial('Input sep.',-1,1,0,'%'),irOut:dial('Wet sep.',-1,1,0,'%'),
      irSelf:dial('Self',0,1,0,'%'),irEq:dial('EQ',0,1,1,'%'),
      irNorm:choose('Norm.',['Energy','Original','Loudness']),
      irPeak:dial('IR peak',0,64,1),irFlat:choose('Filters',['Tone','Flat']),
      irDuration:dial('IR span',1e-9,3600,1),
      irPdc:dial('Compensation',0,impulseFrames,0),
    }
    case 'eq': return eqSpec
    case 'balance': return {pan:dial('Pan',-1,1,0,'%'), volume:dial('Volume',0,1.25,1,'%')}
    case 'panomatic': return {
      pan:dial('Pan',-1,1,0,'%'), volume:dial('Volume',0,1.25,1,'%'),
      shape:choose('Wave',['Sine','Triangle','Square']),target:choose('Target',['Off','Pan','Volume'],1),
      depth:dial('Amount',0,1,amount,'%'),rate:dial('Speed',panRate(0),panRate(55000),.5,'Hz',true),
    }
    case 'lowpass':
    case 'highpass': return {
      cutoff:dial('Cutoff',20,20000,30*600**amount,'Hz',true),
      q:dial('Resonance',.35,12,10**(1.5/20),'Q',true),
      slope:choose('Slope',['12 dB/oct','24 dB/oct','36 dB/oct','48 dB/oct']), trim,
    }
    case 'delay': return {
      native,...spaceSpecs.delay,
      sync:choose('Time',divisions,4), time:dial('Free time',1,4000,375,'ms',true),
      feedback:dial('Feedback',0,.93,.09+.68*amount,'%'), spread:dial('Spread',-.48,.48,0,'%'),
      ping:choose('Mode',['Stereo','Ping pong']), lowCut, highCut,
      dryLevel:timeLevel('Dry',0),wetLevel:timeLevel('Input',128),trim,
    }
    case 'reverb': return {
      native,...spaceSpecs.reverb,
      decay:dial('Decay',.18,4.5,.34+2.5*amount,'s',true),
      pre:dial('Pre-delay',0,240,12,'ms'), size:dial('Size',0,1,.59,'%'),
      diffusion:dial('Diffusion',.05,1,.88,'%'), lowCut, highCut:{...highCut,name:'Damping'},
      dryLevel:timeLevel('Dry',0),wetLevel:timeLevel('Wet',128),trim,
    }
    case 'drive': return {
      gain:dial('Drive',0,36,20*Math.log10(1+18*amount),'dB'),
      curve:choose('Shape',['Warm','Hard','Fold']), bias:dial('Bias',-.8,.8,0,'%'),
      highCut:{...highCut,name:'Tone'}, trim,
    }
    case 'compressor': return {
      native,...spaceSpecs.compressor,
      threshold:dial('Threshold',-60,0,-4-35*amount,'dB'), ratio:dial('Ratio',1,20,2+12*amount,':1',true),
      attack:dial('Attack',.1,250,6,'ms',true), release, knee:dial('Knee',0,40,12,'dB'),
      trim:{...trim,name:'Make-up',max:18},
    }
    case 'limiter': return {
      native,
      gain:dial('Gain',-12,30,amount*12,'dB'), ceiling:dial('Ceiling',-18,0,-1,'dB'),
      attack:dial('Attack',0,15,.2,'ms'), release, knee:dial('Knee',0,12,1.5,'dB'),
      softness:dial('Soft clip',0,1,.15,'%'),
      limitGain:dial('Input',-80,18.1,0,'dB'),limitCeiling:dial('Ceiling',-80,12.1,0,'dB'),
      saturation:dial('Saturation',0,1,1,'%'),limitAttack:time('Lookahead',1115),
      attackCurve:curve('Attack shape'),limitRelease:time('Limit release',5000),releaseCurve:curve('Rel. shape'),
      hold:time('Peak hold',2882),compThreshold:dial('Threshold',-80,0,0,'dB'),
      compRatio:dial('Ratio',.25,20,1,':1',true),compKnee:dial('Knee',-1,1,0,'%'),
      compAttack:time('Comp attack',0),compRelease:time('Comp release',6666),
      compCurve:curve('Attack shape',0),compRms:time('RMS window',650),
      sidechain,
      gateThreshold:dial('Gate level',-80,0,-80,'dB'),gateGain:dial('Floor',0,1,1,'%'),
      gateRelease:time('Gate release',4187),safety:choose('Headroom',['−0.2 dB','Off']),
    }
    case 'clipper': return {
      native, threshold:dial('Threshold',-43,0,-amount*16,'dB'), softness:dial('Softness',0,1,.42,'%'), trim:{...trim,min:-60},
    }
    case 'chorus': return {
      native,...spaceSpecs.chorus,
      rate:{...rate,initial:.19+.86*amount}, depth:dial('Depth',.05,9,1.5+5*amount,'ms',true),
      time:dial('Delay',2,30,17,'ms'), spread:dial('Stereo',0,1,0,'%'),
      feedback:dial('Feedback',0,.78,0,'%'), trim,
    }
    case 'phaser': return {
      rate, center:dial('Center',80,5000,890,'Hz',true), depth:dial('Sweep',0,3.5,.3+2.9*amount,'oct'),
      q:dial('Resonance',.35,5,.8,'Q',true), stages:choose('Stages',['2','4','6','8'],1), trim,
    }
    case 'stereo': return {
      native,pre:choose('Delay order',['Post','Pre']),
      width:dial('Width',0,2,1+.8*amount,'%'), pan:dial('Balance',-1,1,0,'%'),
      delay:dial('L/R delay',-500,500,0,'ms'), swap:choose('Channels',['Normal','Swap']),
      polarity:choose('Invert',['Off','Left','Right','Both']), trim:{...trim,min:-60},
    }
  }
}

export const hz = (n:number) => n >= 1000 ? +(n/1000).toFixed(2)+' kHz' :
  n<.01?+(n*1000).toFixed(2)+' mHz':+n.toFixed(n<10?3:1)+' Hz'
export function format(control:Control,v:number) {
  if (control.display) return control.display(v)
  if (control.choices) return control.choices[v]!
  if (control.unit==='Hz') return hz(v)
  if (control.unit==='%') return Math.round(v*100)+'%'
  const val=+v.toFixed(Math.abs(v)<10 ? 2:1)
  if (control.unit===':1') return val+':1'
  if (control.unit==='Q') return 'Q '+val
  return val+' '+control.unit
}
export function normalize(c:Control,n:number) {
  if(c.log&&c.min===0)return Math.log1p(n/2)/Math.log1p(c.max/2)
  return c.log ? Math.log(n/c.min)/Math.log(c.max/c.min) : (n-c.min)/(c.max-c.min)
}
export function denormalize(c:Control,n:number) {
  if(c.log&&c.min===0)return clamp(2*Math.expm1(n*Math.log1p(c.max/2)),0,c.max)
  return clamp(c.log ? c.min * (c.max/c.min)**n : c.min+n*(c.max-c.min),c.min,c.max)
}

// Isolated FL peak sweeps measured 0.1..5 octaves between half-gain
// points. The bandwidth and frequency knobs use 0..65536 in FL files.
export function eqWidth(type:EqBand['type']) {
  if(type==='peaking')return {
    toQ:(n:number)=>1/(2*Math.sinh(Math.LN2*.5*(.1+4.9*n/65536))),
    fromQ:(q:number)=>clamp((2*Math.asinh(.5/q)/Math.LN2-.1)/4.9,0,1)*65536,
  }
  const shelf=type==='lowshelf'||type==='highshelf'
  const middle=shelf?40124:25412
  const q0=shelf?Math.SQRT1_2:1
  return {
    toQ:(n:number)=>n<middle?q0*(18/q0)**(1-n/middle):q0*(.1/q0)**((n-middle)/(65536-middle)),
    fromQ:(q:number)=>q>q0?middle*(1-Math.log(q/q0)/Math.log(18/q0)):middle+(65536-middle)*Math.log(q/q0)/Math.log(.1/q0),
  }
}

export const eqShapes:EqBand['type'][]=['peaking','lowpass','bandpass','highpass','notch','lowshelf','peaking','highshelf']
export const eqOrderNames=['Steep 8','Steep 6','Steep 4','Order 2','Gentle 4','Gentle 6','Gentle 8']
export const eqShape=(band:EqBand)=>!band.enabled?0:band.type==='peaking'?6:eqShapes.indexOf(band.type)
const eqPattern=/^(gain|frequency|width|filter|order)([0-6])$/
function eqControls() {
  const spec:Record<string,Control>={trim,legacyVolume:{...timeLevel('Output',128),max:256}}
  for(const [i,band] of initialBands().entries()) {
    const title='Band '+(i+1)+' '
    spec['gain'+i]=dial(title+'gain',-18,18,0,'dB')
    spec['frequency'+i]=dial(title+'frequency',20,20000,band.frequency,'Hz',true)
    spec['width'+i]=dial(title+'bandwidth',0,1,eqWidth(band.type).fromQ(band.q)/65536,'%')
    spec['filter'+i]={...stepped(title+'type',0,7,eqShape(band)),display:v=>
      Math.round(v)===0?'Disabled':filterNames[eqShapes[Math.round(v)]!]}
    spec['order'+i]={...stepped(title+'order',-3,3,0),display:v=>eqOrderNames[Math.round(v)+3]!}
  }
  return spec
}

export function eqChange(band:EqBand,key:string,value:number):Partial<EqBand> {
  if(key.startsWith('order'))return {order:clamp(Math.round(value),-3,3)}
  if(key.startsWith('filter')){
    const index=clamp(Math.round(value),0,7)
    if(!index)return {enabled:false}
    const type=eqShapes[index]!
    return {enabled:true,type,q:clamp(eqWidth(type).toQ(eqWidth(band.type).fromQ(band.q)),.1,18)}
  }
  if(key.startsWith('width'))return {q:clamp(eqWidth(band.type).toQ(value*65536),.1,18)}
  return key.startsWith('gain')?{gain:value}:{frequency:value}
}
export function setEq(fx:Effect,key:string,value:number) {
  const hit=eqPattern.exec(key)
  if(!hit)return false
  fx.bands=bandsOf(fx).map((band,i)=>i===Number(hit[2])?{...band,...eqChange(band,key,value)}:band)
  return true
}

export function settings(fx:Effect) {
  const definitions = controls(fx.type,fx.amount)
  return (name:string) => {
    const hit=fx.type==='eq'&&eqPattern.exec(name)
    if(hit) {
      const b=bandsOf(fx)[Number(hit[2])]!
      if(hit[1]==='filter')return eqShape(b)
      if(hit[1]==='order')return b.order??0
      return hit[1]==='gain'?b.gain:hit[1]==='frequency'?b.frequency:eqWidth(b.type).fromQ(b.q)/65536
    }
    return fx.params?.[name] ?? (fx.type==='visualizer'?visualValue(fx,name):fx.type==='surface'?surfaceWidget(fx,name)?.initial:undefined) ?? definitions[name]!.initial
  }
}

export function initialBands(amount=.5):EqBand[] {
  return [65,140,295,650,1350,2100,7300].map((frequency,i)=>({
    type:i===0?'lowshelf':i===6?'highshelf':'peaking', frequency,
    q:i===5?.72:1, gain:i===5 ? amount*24-12 : 0, enabled:true,
  }))
}
export function bandsOf(fx:Effect) { return fx.bands ?? initialBands(fx.amount) }
export function defaultWaveCurve():NonNullable<Effect['curve']> {
  return [{x:0,y:0,tension:0,shape:0},{x:1,y:1,tension:.32,shape:0}]
}

export function cloneEffect(fx:Effect):Effect {
  return {...fx,visual:fx.visual&&cloneVisual(fx.visual),book:fx.book&&cloneBook(fx.book),edison:fx.edison&&{...fx.edison},surface:fx.surface&&copySurface(fx.surface),pad:fx.pad&&clonePad(fx.pad),params:fx.params&&{...fx.params},bands:fx.bands?.map(b=>({...b})),impulse:fx.impulse&&{...fx.impulse},
    eqCompare:fx.eqCompare&&{...fx.eqCompare,bands:fx.eqCompare.bands.map(b=>({...b}))},
    maps:fx.maps&&Object.fromEntries(Object.entries(fx.maps).map(([key,values])=>[key,values.map(v=>({...v}))])),
    mapNames:fx.mapNames&&{...fx.mapNames},
    grossSlots:fx.grossSlots&&Object.fromEntries(Object.entries(fx.grossSlots).map(([key,s])=>[key,{...s}])),
    native:fx.native&&cloneNativeFx(fx.native),curve:fx.curve?.map(point=>({...point}))}
}

export function isValidEffect(value:unknown): value is Effect {
  const fx=value as Effect
  const inRange=(n:number,min=0,max=1)=>Number.isFinite(n)&&n>=min&&n<=max
  if (!fx || typeof fx.type!=='string' || !inRange(fx.amount) || !inRange(fx.mix) ||
      typeof fx.enabled!=='boolean') return false
  const specs=controls(fx.type,fx.amount)
  if (!specs) return false
  if(fx.visual!==undefined&&(fx.type!=='visualizer'||!validVisual(fx.visual)))return false
  if(fx.book!==undefined&&!validBook(fx.type,fx.book))return false
  if(fx.edison!==undefined&&(fx.type!=='edison'||!validEdison(fx.edison)))return false
  if(fx.surface!==undefined&&(fx.type!=='surface'||!validSurface(fx.surface)))return false
  if(fx.pad!==undefined&&(!isPad(fx.type)||fx.pad?.kind!==fx.type||!validPad(fx.pad)))return false
  if(fx.formula!==undefined||fx.formulaInfo!==undefined||fx.formulaPage!==undefined||fx.formulaVersion!==undefined){
    if(fx.type!=='formula'||fx.formula!==undefined&&(typeof fx.formula!=='string'||fx.formula.length>1024)
      ||fx.formulaInfo!==undefined&&(typeof fx.formulaInfo!=='string'||fx.formulaInfo.length>65536)
      ||fx.formulaPage!==undefined&&(!Number.isInteger(fx.formulaPage)||!inRange(fx.formulaPage,0,2))
      ||fx.formulaVersion!==undefined&&(!Number.isInteger(fx.formulaVersion)||!inRange(fx.formulaVersion,1,4)))return false
  }
  if(fx.native!==undefined&&(fx.type!=='native'||!isNativeFx(fx.native)))return false
  if(fx.curve!==undefined) {
    if(fx.type!=='waveshaper'||!Array.isArray(fx.curve)||fx.curve.length<2||fx.curve.length>2048)return false
    let last=0
    for(const point of fx.curve) {
      if(!point||!inRange(point.x,last,1)||!inRange(point.y)||!inRange(point.tension,-1,1)
        ||!Number.isInteger(point.shape)||!inRange(point.shape,0,12))return false
      last=point.x
    }
  }
  if(fx.grossSlots!==undefined){
    const slots=fx.grossSlots
    if(fx.type!=='grossbeat'||!slots||typeof slots!=='object'||Array.isArray(slots)||Object.keys(slots).length>72)return false
    for(const [key,s] of Object.entries(slots)){
      if(!/^(time|volume)([0-9]|[12][0-9]|3[0-5])$/.test(key)||!s||typeof s!=='object'||Object.keys(s).length!==6||
        ![s.trigger,s.position,s.hold].every(v=>Number.isInteger(v)&&inRange(v,0,5))||s.hold>2||
        ![s.linked,s.keyHeld,s.oneShot].every(v=>typeof v==='boolean'))return false
    }
  }
  if(fx.maps!==undefined||fx.mapNames!==undefined){
    if(!['maximus','grossbeat','lovephilter','convolver','vocoder','vocodex','equo'].includes(fx.type))return false
    const validKey=(key:string)=>/^[a-zA-Z][a-zA-Z0-9]{0,47}$/.test(key)&&!Object.hasOwn(Object.prototype,key)
    let count=0
    if(fx.maps!==undefined){
      if(!fx.maps||typeof fx.maps!=='object'||Array.isArray(fx.maps)||Object.keys(fx.maps).length>1024)return false
      for(const [k,map] of Object.entries(fx.maps)){
        if(!validKey(k)||!Array.isArray(map)||map.length<2||map.length>2048||(count+=map.length)>65536)return false
        if(fx.type==='equo'&&(map.length!==31||!/^((gain|pan|send)[0-8]|(current|state)[0-2])$/.test(k)))return false
        let last=0
        for(const point of map){
          if(!point||!inRange(point.x,last,1)||!inRange(point.y)||!inRange(point.tension,-1,1)
            ||!Number.isInteger(point.shape)||!inRange(point.shape,0,12))return false
          last=point.x
        }
      }
    }
    if(fx.mapNames!==undefined&&(!fx.mapNames||typeof fx.mapNames!=='object'||Array.isArray(fx.mapNames)||
      Object.keys(fx.mapNames).length>1024||Object.entries(fx.mapNames).some(([k,v])=>
        !validKey(k)||typeof v!=='string'||v.length>160)))return false
  }
  if(fx.nativeState!==undefined&&!(fx.type==='limiter'?decodeLimiterState(fx.nativeState):restoreStatic(fx.type,fx.nativeState)))return false
  if (fx.params!==undefined) {
    if (!fx.params || typeof fx.params!=='object' || Array.isArray(fx.params)) return false
    for (const [key,v] of Object.entries(fx.params)) {
      if (!Object.hasOwn(specs,key)||fx.type==='eq'&&eqPattern.test(key)) return false
      const c=specs[key]!
      if (!inRange(v,c.min,c.max) || ((c.choices||key==='midiPort'||key==='irPdc') && !Number.isInteger(v))) return false
    }
  }
  const embedded=fx.type==='convolver'||fx.type==='scratcher'
  if(fx.impulsePath!==undefined&&(!embedded||fx.impulse!==undefined||!validImpulsePath(fx.impulsePath)))return false
  if(fx.impulse!==undefined){
    const ir=fx.impulse
    if(!embedded||!ir||typeof ir.name!=='string'||ir.name.length>180||
       !Number.isInteger(ir.frames)||!inRange(ir.frames,1,impulseFrames)||typeof ir.pcm!=='string'||
       ir.pcm.length!==4*Math.ceil(ir.frames*4/3)||!validPcm(ir.pcm,ir.frames))return false
  }
  const validBands=(bands:EqBand[])=>fx.type==='eq' && Array.isArray(bands) && bands.length===7 &&
    bands.every(b=>!!b && typeof b.enabled==='boolean' && typeof b.type==='string'
      && Object.hasOwn(filterNames,b.type) && inRange(b.frequency,20,20000)
      && (b.order===undefined || Number.isInteger(b.order)&&inRange(b.order,-3,3))
      && inRange(b.gain,-18,18) && inRange(b.q,.1,18))
  if(fx.eqQuality!==undefined&&(fx.type!=='eq'||!Number.isInteger(fx.eqQuality)||!inRange(fx.eqQuality,0,3)))return false
  const compare=fx.eqCompare
  if(compare!==undefined&&(!compare||!validBands(compare.bands)||!inRange(compare.trim,-24,12)||
    compare.active!=='a'&&compare.active!=='b'))return false
  return fx.bands===undefined || validBands(fx.bands)
}

function validPcm(pcm:string,frames:number) {
  const padding=(3-frames%3)%3
  return !/[^A-Za-z0-9+/]/.test(pcm.slice(0,pcm.length-padding))&&pcm.endsWith('='.repeat(padding))
}

type Preset = {name:string; pad?:Effect['pad']; surface?:Effect['surface']; formula?:string; formulaInfo?:string; params:Record<string,number>; mix:number; bands?:EqBand[];curve?:Effect['curve'];maps?:Effect['maps']}
export function presets(type:EffectType):Preset[] {
  if(type==='surface')return surfacePresets()
  if(isPad(type))return padPresets(type)
  if(studioType(type))return studioPresets(type)
  const preset=(name:string,params:Record<string,number>,mix=1)=>({name,params,mix})
  switch (type) {
    case 'peak':return [
      preset('Envelope follower',{}),preset('Ducking',{peakBase:.8,peakAmount:-1.5,decay:78,peakTension:-.18}),
      preset('Pulse',{peakAmount:0,lfoAmount:.8,shape:2}),preset('Slow sweep',{peakAmount:0,lfoAmount:1,shape:0,speed:22000}),
    ]
    case 'formula':return [
      {...preset('Addition',{a:0,b:0,c:0}),formula:'a+b+c',formulaInfo:'Adds all three inputs.'},
      {...preset('Crossfade',{a:.5,b:.2,c:.8}),formula:'(1-a)*b+a*c',formulaInfo:'A blends between B and C.'},
      {...preset('Bar wave',{a:.45,b:.5,c:.25}),formula:'b+a*Sin(2*Pi*SongTime*c)',formulaInfo:'A controls depth, B sets the center and C controls cycles per beat.'},
      {...preset('Step hold',{a:.2,b:.9,c:.5}),formula:'Map(SeededRand(Int(SongTime*8*c)),a,b)',formulaInfo:'Changes at regular intervals between A and B. C sets the rate.'},
      {...preset('Gate',{a:.5,b:0,c:.8}),formula:'If(IfL(Frac(SongTime),a),c,b)',formulaInfo:'A sets the duty cycle. B and C are the low and high outputs.'},
      {...preset('Threshold',{a:.25,b:.5,c:1}),formula:'IfGE(a,b)*c',formulaInfo:'Pass C when A reaches B.'},
    ]
    case 'visualizer':case 'notebook':case 'notebook2':case 'htmlnote':case 'edison':case 'native':return []
    case 'soundgoodizer':return ['A · Bass and air','B · Vocal focus','C · Density','D · Full band']
      .map((name,mode)=>preset(name,{amount:500,mode}))
    case 'fastdist':return [preset('Warm',{pre:116,threshold:8,mode:0,blend:95,post:104}),
      preset('Bass crunch',{pre:145,threshold:10,mode:0,blend:124,post:112}),
      preset('Overdrive',{pre:142,threshold:4,mode:1,blend:114,post:88}),
      preset('Hot parallel',{pre:185,threshold:9,mode:1,blend:79,post:97})]
    case 'waveshaper':{
      const point=(x:number,y:number,tension=0,shape=0)=>({x,y,tension,shape})
      return [
        {...preset('Straight',{oversample:0,dc:0}),curve:[point(0,0),point(1,1)]},
        {...preset('Contour',{pre:128,blend:128,post:128}),curve:defaultWaveCurve()},
        {...preset('Soft knee',{pre:151,post:111,oversample:2}),curve:[point(0,0),point(.46,.72),point(1,1,.84,9)]},
        {...preset('Fold',{pre:158,blend:106,oversample:3}),curve:[point(0,0),point(.45,.91,.6,9),point(.85,.23,0,10),point(1,.74,-.55,9)]},
        {...preset('Asymmetric',{bipolar:1,dc:1,oversample:2}),curve:[point(0,.16),point(.5,.5,-.13),point(1,1,.05)]},
        {...preset('Staircase',{blend:98,oversample:3}),curve:[point(0,0),point(1,1,-.55,3)]},
      ]
    }
    case 'multiband':return [
      preset('Neutral split',{lowRatio:1,midRatio:1,highRatio:1}),
      preset('Bus glue',{lowThreshold:-17,midThreshold:-20,highThreshold:-24,lowRatio:1.6,midRatio:1.5,highRatio:1.8,trim:1}),
      preset('Bass control',{lowSplit:130,lowRatio:5,lowThreshold:-23,lowAttack:10,lowRelease:180,midRatio:1,highRatio:1}),
      preset('Presence',{midRatio:2.2,midThreshold:-24,midGain:2.5,highGain:1.8,lowGain:-1}),
      preset('De-ess',{highSplit:5400,highRatio:6,highThreshold:-32,highAttack:.5,highRelease:60,lowRatio:1,midRatio:1}),
      preset('Noise expander',{lowMode:1,midMode:1,highMode:1,lowThreshold:-43,midThreshold:-51,highThreshold:-48,lowRatio:1.4,midRatio:1.3,highRatio:2}),
      preset('Drum punch',{lowAttack:40,midAttack:22,highAttack:12,lowRatio:5,midRatio:4,highRatio:3,trim:2.5},.76),
    ]
    case 'convolver':return [
      preset('Small studio',{space:0,time:.85,lowCut:92},.29),
      preset('Chrome plate',{space:1,time:1,pre:21,highCut:9200},.36),
      preset('Long hall',{space:2,time:1.25,pre:40,lowCut:200,highCut:6500},.34),
      preset('Reverse wash',{space:1,time:.6,pre:0,reverse:1},.56),
      preset('Small cabinet',{space:3,pre:0,lowCut:90,highCut:5200},1),
    ]
    case 'gate':return [
      preset('Offbeat',{...stepPattern([0,.1,1,.8]),depth:1}),
      preset('Trance',{...stepPattern([1,1,.08,1,.3,.15,.94,.08]),width:.83,depth:1}),
      preset('Pumping',{...stepPattern([0,.4,.82,1]),width:1,attack:55,release:110}),
      preset('Double time',{...stepPattern([1,0,.7,.12]),rate:0,swing:.14,depth:1}),
      preset('Shuffle',{...stepPattern([1,.25,.8,.58,.24,1,.6,.25]),swing:.43,width:.75}),
      preset('Triplets',{...stepPattern([1,.5,.85]),rate:3,release:45}),
    ]
    case 'eq': {
      const eq=(name:string,changes:Record<number,Partial<EqBand>>) => ({
        name,params:{},mix:1,bands:initialBands().map((b,i)=>({...b,...changes[i+1]})),
      })
      return [
        eq('Flat',{}),
        eq('Vocal clarity',{1:{type:'highpass',frequency:83,q:.71},3:{gain:-3},6:{frequency:3300,gain:2.8},7:{frequency:10200,gain:2}}),
        eq('Low end',{1:{frequency:92,gain:4},3:{gain:-3},5:{gain:1.5}}),
        eq('Air',{2:{frequency:175,gain:-1.5},7:{frequency:8300,gain:4}}),
        eq('Telephone',{1:{type:'highpass',frequency:400,q:.8},5:{gain:4,q:1.5},7:{type:'lowpass',frequency:3200,q:.72}}),
      ]
    }
    case 'lowpass': return [preset('Soft edge',{cutoff:7600,q:.707}),preset('Underwater',{cutoff:520,q:1.5,slope:1}),preset('Resonant',{cutoff:1800,q:4.6,trim:-5})]
    case 'highpass': return [preset('Sub cleanup',{cutoff:32,q:.707,slope:1}),preset('Voice',{cutoff:115,q:.8}),preset('Thin air',{cutoff:2300,q:1.3,slope:1})]
    case 'compressor': return [
      preset('Glue',{threshold:-18,ratio:2,attack:25,release:180,knee:9}),preset('Drum punch',{threshold:-23,ratio:5,attack:16,release:85,knee:3}),
      preset('Vocal level',{threshold:-25,ratio:3.5,attack:5,release:135,knee:16}),
      preset('Vintage bus',{native:1,cThreshold:-170,cRatio:21,cAttack:250,cRelease:170,cStyle:2,cGain:24}),
      preset('Tight drums',{native:1,cThreshold:-190,cRatio:38,cAttack:132,cRelease:96,cStyle:4,cGain:36}),
      preset('Parallel crush',{native:1,cThreshold:-275,cRatio:90,cAttack:12,cRelease:145,cStyle:1,cGain:86},.38)]
    case 'delay': return [preset('Dotted eighth',{sync:4,feedback:.36,highCut:8300},.31),preset('Wide ping pong',{sync:5,ping:1,feedback:.61,lowCut:130,highCut:6400},.42),preset('Slapback',{sync:0,time:102,feedback:.12,spread:.075,highCut:4800},.28),
      ...spacePrograms.delay.map(([name,p,mix])=>preset(name,{native:1,...p},mix))]
    case 'reverb': return [preset('Tight room',{size:.2,decay:.57,diffusion:.63,pre:5,lowCut:75,highCut:7800},.25),preset('Plate',{size:.45,decay:1.8,diffusion:.95,pre:20,lowCut:240,highCut:9600},.32),preset('Dark hall',{size:.97,decay:4.1,pre:46,lowCut:185,highCut:3900},.4),
      ...spacePrograms.reverb.map(([name,p,mix])=>preset(name,{native:1,...p},mix))]
    case 'drive': return [preset('Warm tape',{gain:8,bias:.09,highCut:11400},.74),preset('Edge',{curve:1,gain:15,highCut:8300},.85),preset('Foldback',{curve:2,gain:13,highCut:6600},.51)]
    case 'chorus': return [
      preset('Wide double',{rate:.25,depth:2.5,time:16,spread:1},.48),preset('Ensemble',{rate:.8,depth:5,time:23,spread:.7,feedback:.22},.41),
      preset('Flange',{time:3,depth:2.6,feedback:.63,rate:.17,spread:.6},.5),
      preset('Three voices',{native:1,hDelay:427,hDepth:2340,hStereo:423,hRate1:1278,hRate2:1654,hRate3:2110},.54),
      preset('Slow strings',{native:1,hDelay:756,hDepth:4160,hStereo:621,hRate1:712,hRate2:912,hRate3:1173,hWave2:512,hWave3:768},.48),
      preset('Shimmer return',{native:1,hDelay:289,hDepth:1790,hStereo:1024,hWave2:1024,hCut:3256,hWet:1024},1)]
    case 'limiter': return [
      preset('Safe peaks',{gain:0,ceiling:-1,release:115}),
      preset('Loud',{gain:9,ceiling:-.5,release:72,softness:.34}),
      preset('Bass control',{gain:5,ceiling:-1.5,release:360,knee:4}),
      preset('Clean limiter',{native:1,limitGain:3,limitCeiling:-.5,limitAttack:4,limitRelease:80}),
      preset('Vocal channel',{native:1,limitGain:6,limitCeiling:-1,compThreshold:-19,compRatio:3,compAttack:10,compRelease:100,gateThreshold:-50,gateGain:.14}),
      preset('Parallel drums',{native:1,limitGain:8,limitCeiling:-.3,compThreshold:-22,compRatio:6,compAttack:18,compRelease:65,saturation:.72},.66),
      preset('Noise gate',{native:1,gateThreshold:-36,gateGain:0,gateRelease:80}),
    ]
    case 'clipper': return [preset('Gentle',{threshold:-4,softness:.62,trim:1}),preset('Drum crunch',{threshold:-10,softness:.28,trim:4}),
      preset('Hard clip',{threshold:-14,softness:0,trim:6}),preset('Soft peaks',{native:1,threshold:-5.5,trim:0}),
      preset('Snare rounder',{native:1,threshold:-12,trim:2})]
    case 'phaser': return [preset('Four stage',{rate:.34,depth:1.5,center:850}),preset('Slow sweep',{rate:.09,depth:2.8,center:1100,stages:3}),preset('Fast spin',{rate:3.4,depth:1.2,center:520,stages:2})]
    case 'balance': return [preset('Center',{pan:0,volume:1}),preset('Left',{pan:-1,volume:1}),preset('Right',{pan:1,volume:1})]
    case 'panomatic': return [
      preset('Slow arc',{shape:0,target:1,depth:.72,rate:.175}),
      preset('Pendulum',{shape:1,target:1,depth:.96,rate:.5}),
      preset('Alternating',{shape:2,target:1,depth:1,rate:2}),
      preset('Tremolo',{shape:0,target:2,depth:.9,rate:5.3,volume:.89}),
      preset('Soft pulse',{shape:1,target:2,depth:.42,rate:1}),
    ]
    case 'stereo': return [preset('Mono',{width:0}),preset('Spread',{width:1.6,trim:-1}),preset('Haas',{delay:13,width:1}),preset('Swap L/R',{swap:1,width:1})]
  }
}

const eqSpec=eqControls()
