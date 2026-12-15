import type { Control } from './fx'
import type { Effect } from './model'
import { graphicMap } from './fxStudioGraphic'
import { chainControl, chainKeys, chainSpecs } from './fxStudioChain'
import { pedalSpecs,phaserSpecs } from './fxStudioPedals'
import { shortLimiter,scratchControls,loopControls,scratchWords } from './fxStudioLoop'

// Keep the saved knobs in their native, linearly automatable domains.
// Units and non-linear calibration live at the DSP/display boundary.
export const studioNames={
  delay3:'Fruity Delay 3',stereoshaper:'Fruity Stereo Shaper',flangus:'Fruity Flangus',
  delaybank:'Fruity Delay Bank',maximus:'Maximus',lovephilter:'Fruity Love Philter',
  grossbeat:'Gross Beat',pitcher:'Pitcher',
  filter:'Fruity Filter',fastlp:'Fruity Fast LP',center:'Fruity Center',
  transient:'Transient Processor',blood:'Fruity Blood Overdrive',spreader:'Spreader',
  multicomp:'Fruity Multiband Compressor',
  vocoder:'Fruity Vocoder',vocodex:'Vocodex',effector:'Effector',
  equo:'EQUO',luxeverb:'LuxeVerb',
  flanger:'Fruity Flanger',vintagechorus:'Vintage Chorus',hyperchorus:'Hyper Chorus',splitter:'Frequency Splitter',
  delay1:'Fruity Delay',flphaser:'Fruity Phaser',frequencys:'Frequency Shifter',
  flsend:'Fruity Send',bassboost:'Fruity Bass Boost',mute2:'Fruity Mute 2',
  wavecandy:'Wave Candy',spectroman:'Fruity Spectroman',dbmeter:'Fruity dB Meter',pitchshift:'Pitch Shifter',
  distructor:'Distructor',lowlifter:'Low Lifter',emphasis:'Emphasis',squeeze:'Fruity Squeeze',
  hardcore:'Hardcore',vintagephaser:'Vintage Phaser',
  transporter:'Transporter',emphasizer:'Emphasizer',scratcher:'Fruity Scratcher',
}
export type StudioType=keyof typeof studioNames
export function studioType(type:string):type is StudioType{return Object.hasOwn(studioNames,type)}
type Spec=Record<string,Control>
const dial=(name:string,initial:number,max=6000,min=0,step=1):Control=>
  ({name,min,max,initial,unit:'',step})
const choose=(name:string,choices:string[],initial=0):Control=>({...dial(name,initial,choices.length-1),choices})
const flag=(name:string,on=0)=>choose(name,['Off','On'],on)
const pan=(name:string)=>dial(name,0,128,-128)
const unit=(name:string,initial=.5)=>dial(name,initial,1,0,.001)
const fader=(name:string,initial=128)=>dial(name,initial,160,-160)
const cutoff=(name:string,initial=33145)=>dial(name,initial,65536)
const time=(name:string,initial:number)=>dial(name,initial,10000)
const levels=(name:string)=>dial(name,1000,2000)
const signed=(name:string)=>dial(name,0,1000,-1000)
const indexed=(prefix:string,slots:number,build:(i:number)=>Spec)=>{
  const result:Spec={}
  for(let i=0;i<slots;i++)for(const [k,c] of Object.entries(build(i)))result[prefix+i+k]=c
  return result
}
const delay3:Spec={
  input:dial('Input',6000),model:choose('Mode',['Mono','Stereo','Ping pong','Off'],1),
  sync:flag('Sync',1),keep:flag('Keep pitch'),time:dial('Time',192,768),
  offset:dial('Offset / pan',3000),smooth:dial('Smooth',500,1000),stereo:dial('Stereo',6000),
  rate:dial('LFO rate',3000),wow:dial('Time depth',0),sweep:dial('Cut depth',0),
  diffusion:dial('Diffusion',0),spread:dial('Spread',0),distortion:choose('Drive',['Limit','Saturate'],1),
  feedback:dial('Feedback',3000),filter:choose('Filter',['Low pass','High pass','Band pass','Off']),
  cutoff:dial('Cutoff',6000),resonance:dial('Resonance',0),
  level:dial('Drive',0),knee:dial('Knee',0),asymmetry:dial('Asymmetry',0),
  sampleRate:dial('Rate',60000,60000),bits:dial('Bits',6000),wet:dial('Wet',6000),
  tone:dial('Tone',0,3000,-3000),dry:dial('Dry',6000),
}
const matrix=(name:string,v:number)=>dial(name,v,25600,-25600)
const stereoshaper:Spec={
  rl:matrix('R → L',0),ll:matrix('L → L',12800),rr:matrix('R → R',12800),lr:matrix('L → R',0),
  delay:dial('Delay',0,4096,-4096),phase:dial('Phase',0,4096,-4096),
  diff:dial('Side output',0,500),post:choose('Delay position',['Pre','Post'],1),
}
const flangus:Spec={
  order:dial('Voices',4,9,1),depth:dial('Depth',512,1024),speed:dial('Speed',768,1024),
  delay:dial('Delay',8,128),spread:dial('Spread',128,128),cross:pan('Cross'),
  dry:dial('Dry',96,128,-128),wet:dial('Wet',96,128,-128),
}

const bankLevels:Spec={
  pan:pan('Input pan'),level:fader('Input'),cut:cutoff('Cutoff'),q:cutoff('Resonance',17500),
  gain:dial('Gain',0,256,-256),fbPan:pan('Echo pan'),fbLevel:fader('Feedback',64),
  separation:pan('Stereo'),time:dial('Time',1440,7680),offset:dial('Offset',0,512,-512),
  fbCut:cutoff('Cutoff'),fbQ:cutoff('Resonance',17500),fbGain:dial('Gain',0,256,-256),
  outPan:pan('Output pan'),out:fader('Output'),send:fader('To next',0),
}
const types=['Off','Low pass','Band pass','Notch','High pass','Low shelf','Peak','High shelf']
const slopes=['1×','2×','3×']
const bankSwitches=(i:number):Spec=>({
  type:choose('Filter',types),slope:choose('Order',slopes),fbType:choose('Echo filter',types),
  fbSlope:choose('Order',slopes),post:flag('Post'),mode:choose('Mode',['Off','Normal','Invert','Ping pong'],1),
  grain:dial('Grain',0,16384),shape:dial('Shape',0,128,-128),on:flag('Enable',i?0:1),
  first:flag('Clean first'),sync:flag('Sync',1),
})
export const bankFields=Object.keys(bankLevels)
export const bankSwitchFields=Object.keys(bankSwitches(0))
const delaybank:Spec={
  dry:fader('Dry'),wet:fader('Wet'),input:fader('Input'),feedback:fader('Feedback'),
  ...indexed('bank',8,()=>bankLevels),oversample:flag('2×'),
  ...indexed('bank',8,bankSwitches),
}

export const maxBands=['low','mid','high','master'] as const
const maxBand:Spec={
  Mode:choose('Mode',['On','Comp off','Mute','Off']),Pre:levels('Pre'),Post:levels('Post'),
  Width:signed('Stereo'),Saturation:signed('Saturation'),Ceiling:levels('Ceiling'),
  Attack:time('Attack',1115),Release2:time('Release 2',0),AttackCurve:dial('Curve A',2,8,1),
  Release:time('Release',5000),ReleaseCurve:dial('Curve B',3,8,1),Sustain:time('Sustain',2882),
  Detector:choose('Detect',['Peak','RMS']),
}
export const maxFields=Object.keys(maxBand)
const maximus:Spec={
  lowSplit:cutoff('Low split',19800),lowSlope:choose('Low slope',['12 dB','24 dB'],1),
  highSplit:cutoff('High split',48065),highSlope:choose('High slope',['12 dB','24 dB'],1),
  ahead:time('Lookahead',1115),blend:dial('LMH mix',1000,1000),lowCut:dial('Low cut',32768,65536,-1),
  ...Object.fromEntries(maxBands.flatMap(b=>maxFields.map(f=>[b+f,maxBand[f]!]))),
  solo:choose('Solo',['Off','Low','Mid','High']),safety:flag('Headroom',1),
}
const slots=Array.from({length:36},(_,i)=>String(i+1))
const grossbeat:Spec={
  midiPort:dial('MIDI port',-1,255,-1),
  timeSlot:choose('Time slot',slots),volumeSlot:choose('Level slot',slots),
  timeMix:dial('Time mix',256,256),volumeMix:dial('Level mix',256,256),attack:time('Attack',1765),
  release:time('Release',1674),tension:dial('Tension',0,256,-256),
  dc:flag('Remove DC'),advance:flag('Advance'),clicks:flag('De-click',1),
  uiOption0:flag('Option 1'),uiOption1:flag('Option 2',1),uiOption2:flag('Option 3',1),
}
export const pitchNotes=['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B']
const pitcher:Spec={
  midiPort:dial('MIDI port',-1,255,-1),
  speed:unit('Speed',1),stereo:unit('Stereo',1),gender:unit('Gender'),fine:unit('Fine'),
  bypassAll:flag('Bypass'),...indexed('bypass',12,i=>({'':flag('Bypass '+pitchNotes[i])})),
  ...indexed('pan',4,i=>({'':unit('Pan '+(i+1))})),formant:unit('Formant',0),
  hertz:unit('Tune'),reference:unit('Reference',0),midi:unit('MIDI',0),octaves:unit('Octaves',0),
  harmonize:unit('Harmonize',0),key:choose('Key',pitchNotes),
  scale:choose('Scale',['Chromatic','Major','Minor','Custom']),amount:unit('Amount',0),velocity:unit('Velocity',0),
  minimum:choose('Min Hz',['220','170','110','80','50'],2),...indexed('key',12,i=>({'':flag(pitchNotes[i]!,1)})),
  trailing:unit('Extension',0),
}
// The final four modulation destinations use the original map keys for
// compatibility with already saved patches. They drive Low/Band/High/Mix.
export const philterFields=['Pan','Volume','Cutoff','Res','P4','P5','P6','P7']
const lovephilter:Spec={
  pattern:choose('Pattern',slots.slice(0,10)),localX:dial('X',512,1024),localY:dial('Y',512,1024),
  level:dial('Master',128,160),lfoAmount:fader('LFO'),follower:dial('IEF',128,160),
  followerAttack:dial('Attack',4096,16384),followerRelease:dial('Release',8192,16384),
  sampling:choose('Quality',['Standard','4×','16×']),
  ...indexed('b',8,i=>({
    Enabled:flag('Enable',i?0:1),Mode:choose('Order',['Off','1×','2×','3×','Alt 2×','Alt 3×'],1),
    Type:choose('Type',['SVF','Low pass','High pass','Low 2','Band pass','Notch','High 2','All pass','Low shelf','Peak','High shelf','Low 3']),
    Env:dial('Envelope',128,256),Cutoff:dial('Cutoff',128,256),Res:dial('Resonance',128,256),
    Low:dial('Low',128,128),Band:dial('Band',0,128),High:dial('High',0,128),
    Amp:dial('Drive',128,192,64),Mix:dial('Mix',128,128),Pan:pan('Pan'),Volume:dial('Volume',128,160),
    Input:fader('Input'),Send:fader('Send',0),Alt:flag('Alt'),Shape:flag('Shape'),Bipolar:flag('Bipolar'),
    ...Object.fromEntries(philterFields.flatMap(field=>[
      ...Array.from({length:10},(_,n)=>[field+'Length'+n,dial('Beats',4,64,0,.0625)]),
      [field+'Period',dial('Beats',4,64,0,.0625)],[field+'Speed',dial('Speed',40000,65536)],
      [field+'Tension',pan('Tension')],[field+'Skew',pan('Skew')],[field+'Phase',pan('Pulse width')],
    ])),
  })),
}
const fastlp:Spec={cutoff:dial('Cutoff',1024,1024),reso:dial('Resonance',0,1024)}
const filter:Spec={...fastlp,reso:dial('Resonance',205,1024),low:dial('Low pass',1024,1024),
  band:dial('Band pass',0,1024),high:dial('High pass',512,1024),double:flag('Double'),center:flag('Center',1)}
const transient:Spec={
  attack:dial('Attack',80,160),drive:dial('Drive',0,160),release:dial('Release',80,160),gain:dial('Gain',80,160),
  attackShape:choose('Attack shape',['Sharp','Medium','Soft'],1),
  releaseShape:choose('Tail shape',['Short','Medium','Long'],1),
  split:dial('Split',80,160),balance:dial('Balance',80,160),on:flag('Active',1),
  uiTrace:dial('Trace',5,7),uiPause:flag('Freeze'),uiSpeed:dial('Scroll',50,100),
}
const blood:Spec={
  preBand:time('Pre band',0),color:time('Color',5000),preAmp:time('Pre amp',0),x100:flag('×100'),
  postFilter:time('Post filter',0),postGain:time('Post gain',10000),uiFlags:dial('Flags',0,3),uiExtra:flag('Extra'),
}
const spreader:Spec={
  spread:time('Spread',5000),separation:dial('Separation',0,10000,-10000),
  lowBypass:dial('Low bypass',1,1000000,1),uiTheme:flag('Theme'),uiMode:flag('Mode',1),
  uiExtra:flag('Extra'),uiPre:flag('Pre',1),uiPost:flag('Post',1),
}
const bandMode=choose('Mode',['Active','Mute','Bypass'])
const splitHz=(name:string,initial:number)=>dial(name,initial,20000,20)
const dynamics=(band:string)=>Object.fromEntries(Object.entries({
  Gain:cutoff('Gain',21845),Threshold:cutoff('Threshold',band==='mid'?48875:45875),
  Ratio:cutoff('Ratio',32768),Attack:dial('Attack',100,1000,1),Release:dial('Release',1000,10000,100),
  Knee:cutoff('Knee',52429),
}).map(([k,c])=>[band+k,c]))
const multicomp:Spec={
  output:cutoff('Master',32768),limiter:flag('Limiter'),fir:choose('Crossover',['IIR','FIR']),
  highMode:bandMode,highCut:splitHz('High in',17000),...dynamics('high'),
  midMode:bandMode,midHigh:splitHz('Mid top',17000),midLow:splitHz('Mid base',6500),...dynamics('mid'),
  lowMode:bandMode,lowCut:splitHz('Low out',6500),...dynamics('low'),
  uiMeter:flag('Master meter'),uiHigh:flag('High meter'),uiMid:flag('Mid meter'),uiLow:flag('Low meter'),
  uiSpeed:dial('Scroll',50,100,-1),
}
export const padModes=['Distort','Lo-fi','Flanger','Phaser','Filter','Delay','Reverb','Stereo','Gate','Grain','Vowels','Ring']
const effector:Spec={
  mode:choose('Effect',padModes),bypass:flag('Bypass'),blend:unit('Dry / wet',1),x:unit('X',.28),y:unit('Y',.65),
  sync:unit('Cycle',.625),speed:unit('Speed',0),xDepth:unit('X mod'),yDepth:unit('Y mod'),
  shape:choose('Shape',['Sine','Saw','Square']),input:unit('Input',1),output:unit('Makeup'),
}
const routes:Spec={modBus:dial('Mod input',0,126),carrierBus:dial('Carrier',0,126,-1)}
// Indices 0..3 are kept stable for saved Orion patches.
export const voiceCarriers=['Saw','Pulse','Noise','Metal','PWM','Machine 2','Elderly','Tube','Car horn',
  'Harsh','Bright','Flanged pulse','Phased','Machine','Gargling','Phased 2','Organ','Supersaw',
  'Flanged saw','Weird','Chip','Growling','Power','Scythe','Ensemble','Robot saw','Panner','None']
const carrier:Spec={
  wave:choose('Voice',['Saw','Pulse','Noise','Metal']),voices:dial('Chord',1,8,1),
  ...indexed('note',8,i=>({'':dial('Note '+(i+1),[60,64,67,72,76,79,81,84][i]!,127)})),
}
const vocoder:Spec={
  bands:dial('Bands',16,128,4),analysis:dial('Detect',2,4,1),synthesis:dial('Order',2,4,1),swap:flag('Swap L/R'),
  uiScale:flag('Range'),scale:dial('Scale',0,128),invert:flag('Invert'),active:flag('Active',1),uiMode:flag('Mode'),
  maximum:dial('Max',64,128),minimum:dial('Min',0,127),shift:dial('Shift',0,1200,-1200),
  width:dial('Width',50,200,1),attack:dial('Attack',20,5000),release:dial('Decay',100,5000),
  freeze:flag('Hold'),modDry:dial('Mod pass',0,160),carDry:dial('Car pass',0,160),wet:dial('Wet',128,160),
  ...routes,...carrier,
}
export const voiceMaps=['bandGain','bandPan','bandOffset','threshold','bandPass','bandHold','bandAttack',
  'bandRelease','distribution','bandWidth','pitchMap','saturationMix','saturation']
export const voiceLabels=['Gain','Pan','Offset','Noise floor','Pass','Hold','Attack','Release','Distribution','Width','Pitch','Saturation','Curve']
const vocodex:Spec={
  // Native order confirmed by separate left/right impulses. The third
  // level drives noise into the bank, it has no dry path.
  wet:levels('Wet'),enhance:dial('Boost',150,1000),modDry:dial('Mod pass',0,16000),modCut:cutoff('Mod HP',55000),
  carDry:dial('Car pass',0,16000),carCut:cutoff('Car LP',28000),noise:dial('Noise',0,16000),noiseCut:cutoff('Noise HP',55000),
  holdTime:time('Hold',1666),attack:time('Attack',1115),attackShape:time('Attack curve',0),
  release:time('Release',3500),releaseShape:time('Release curve',0),freeze:flag('Freeze'),
  width:dial('Width',349,1000,1),flat:dial('Flatness',100,100),stretch:dial('Detect ×',2000,4000),
  shift:dial('Shift',0,1200,-1200),detune:dial('Detune',250,1200),spread:dial('Spread',128,128,-128),
  rms:flag('RMS'),order:dial('Order',2,4,1),unison:dial('Unison',0,5),bands:dial('Bands',47,100,5),uiBin:flag('Bands view'),
  ...routes,interlace:flag('L/R split'),minTime:flag('Min time',1),contour:flag('To mod',1),
  ...indexed('uiOption',18,i=>({'':flag(i===2?'To noise':i===3?'From car':i===4?'Consonants':'Option '+i,[0,1,2,4,8,9].includes(i)?1:0)})),
  ...carrier,uiMinimum:time('Legacy hold',0),wave:choose('Voice',voiceCarriers),voices:dial('Chord',1,8),
}
const screen:Spec={
  amp:dial('Amplitude',64,128),scale:dial('Scale',64,128,1),stereo:flag('Stereo',1),
  peaks:flag('Show peaks',1),windowing:flag('Window',1),
}
const lowlifter:Spec={
  active:flag('Shaper',1),blend:time('Dry / wet',10000),pre:time('Pre gain',4999),slope:time('Slope',6993),
  lookahead:flag('Lookahead',1),multiband:flag('Multi band'),low:time('Low gain',4998),
  diffuse:time('Diffusion',0),depth:time('Depth',5000),high:time('High gain',10000),cut:time('Crossover',8920),
  lowcut:time('Low cut',0),invert:flag('Invert'),highOn:flag('High',1),lowOn:flag('Low',1),
  uiGraph:flag('Graph',1),uiMonitor:flag('Monitor'),uiIn:dial('In',3,5),uiOut:dial('Out',3,5),
  uiLow:dial('Low',2,5),uiHigh:dial('High',2,5),
}
const emphasis:Spec={
  uiVersion:dial('Version',10,10,6),bypass:flag('Bypass'),uiDelta:flag('Delta'),envelope:dial('Envelope',1,4),
  ms:flag('Mid / side'),truePeak:flag('Peak guard'),mode:choose('Mode',['Versatile','Loud','Transient','Steady']),
  input:dial('Input',0,10000,-10000),link:time('Stereo link',10000),intensity:time('Emphasis',10000),
  ceiling:time('Ceiling',9912),dc:flag('DC cut'),quality:choose('Quality',['Off','Low','Medium','High','Ultra'],2),
  character:dial('Hardness',7,9),uiManual:flag('Manual'),uiScope:flag('Scope',1),uiHold:flag('Hold'),
  uiShow:flag('Show',1),uiLabels:flag('Labels',1),
}
const squeeze:Spec={
  gain:dial('Gain',93,127),blend:dial('Dry / wet',108,128),bits:dial('Squarize',28417,65536,1),
  filterOn:flag('Filter',1),filter:choose('Type',['Low pass','High pass','Band pass','Notch','Phase'],4),
  cut:cutoff('Cutoff',46592),res:cutoff('Resonance',23552),pre:flag('Pre filter',1),
  link:choose('Relation',['Free','1 ×','2 ×','½ ×']),
  impact:dial('Impact',2892,44100),preserve:dial('Preserve',4684,44100),punch:dial('Amount',0,65536),
}
const pitchshift:Spec={
  pitch:dial('Pitch',0,1200,-1200),formant:dial('Formant',0,1200,-1200),
  analysis:choose('Analyze',['Sum','Left','Right']),blend:dial('Dry / wet',2400,2400),
  duration:dial('Duration',8500,15000,2000),density:dial('Density',200,500,100),
  jitter:dial('Jitter',0,100),random:dial('Random',0,100),delay:dial('Delay',768,1536,1),
  feedback:dial('Feedback',0,100),delayMode:choose('Echo',['Off','Pre','Post','No shift']),
  correction:dial('Correction',65536,65536),absolute:choose('Pitch mode',['Relative','C4','C5','C6']),
  uiCorrection:dial('Stored correction',65536,65536),sync:flag('Sync'),
  algorithm:choose('Mode',['Voice','Music'],1),accurate:flag('Accurate',1),
  uiSpeed:dial('Speed',1000,2000,0),uiScope:flag('Scope',1),uiFlag:flag('Display',1),
}
const wavecandy:Spec={view:choose('Display',['Scope','Spectrum','Meter','Vector']),...screen}
const spectroman:Spec={uiSpeed:dial('Speed',100,200,1),view:choose('Display',['Sonogram','Spectrum'],1),...screen}
const delay1:Spec={
  input:dial('Input',338,1024),feedback:dial('Feedback',512,1024),cutoff:dial('Cutoff',1024,1024),
  speed:dial('Tempo',0,1024),steps:dial('Steps',3,16,1),mode:dial('Stereo',0,1024),
}
const flphaser:Spec={
  rate:dial('Sweep',1500,5000),low:dial('Min depth',0,1000),high:dial('Max depth',900,1000),
  range:dial('Range',0,1024),stereo:dial('Stereo',512,1024),stages:dial('Stages',11,22),
  feedback:dial('Feedback',693,1000),blend:dial('Dry',0,1024),gain:dial('Gain',2500,5000),
}
const frequencys:Spec={
  blend:time('Dry / wet',10000),mode:choose('Mode',['Shift','HQ','Ring mod'],1),
  frequency:dial('Frequency',70000,70000,-70000),feedback:time('Feedback',0),
  left:time('Left band',10000),right:time('Right band',10000),phase:time('L/R phase',5000),
  stereo:time('Stereo',10000),range:choose('Range',['20 kHz','200 Hz','Tempo']),
  offset:time('Phase',5000),sidechain:dial('Sidechain',0,125),link:flag('Link'),uiLegacy:flag('Legacy'),
}
const flsend:Spec={
  pan:dial('Pan',0,256,-256),volume:dial('Send',256,320),dry:dial('Dry',256,320),sendBus:dial('Send to',-1,124,-1),
}
const bassboost:Spec={frequency:dial('Frequency',512,1024),amount:dial('Amount',768,1024)}
const mute2:Spec={mute:dial('Mute',1024,1024),channel:dial('Channel',512,1024)}
const flanger:Spec={
  delay:dial('Delay',0,1024),depth:dial('Depth',2000,5000),rate:dial('Rate',2000,5000),
  phase:dial('Phase',119,360),damp:dial('Damp',0,5000),shape:dial('Shape',0,1024),feed:dial('Feedback',24,100),
  invertFeed:dial('Invert FB',1024,1024),invertWet:dial('Invert wet',1024,1024),
  dry:dial('Dry',3500,5000),wet:dial('Wet',3000,5000),cross:dial('Cross',2500,5000),
}
const hyperchorus:Spec={
  delay:dial('Delay',500,1000),feedback:dial('Feedback',500,1000),mod:dial('Depth',500,1000),
  rate:dial('Rate',500,1000),pan:dial('Motion',500,1000),panRate:dial('Pan rate',500,1000),
  lines:choose('Voices',['4','8']),high:dial('Low pass',22000,22000,20),low:dial('High pass',120,22000,20),
  blend:dial('Dry / wet',500,1000),phase:dial('LFO phase',500,1000),uiScope:dial('Scope',0,1000),
}
const vintagechorus:Spec={
  mode:choose('Mode',['I','II','Edit']),sync:flag('Sync'),speed:dial('Rate',80,245760,1),
  wave:choose('LFO',['Triangle','Sine']),phase:dial('Phase',3000),time1:dial('Time 1',60),time2:dial('Time 2',3000),
  blend:dial('Dry / wet',3000),mono:flag('Mono'),invert:flag('Invert'),feedback:dial('Feedback',0),
  highpass:dial('High pass',3000),gain:dial('Gain',0,6000,-6000),noise:dial('Noise',0),
  gate:flag('Gate'),uiOption:flag('Option'),start:dial('Start',0),
}
const slopeNames=['6 dB','12 dB','18 dB','24 dB','36 dB','48 dB','72 dB','96 dB']
const splitLevel=(name:string)=>dial(name,0,1800,-1800)
const splitter:Spec={
  lowSplit:cutoff('Low cut',19800),highSplit:cutoff('High cut',48065),
  lowSlope:choose('Slope 1',slopeNames,3),highSlope:choose('Slope 2',slopeNames,3),
  linear:choose('Phase',['Natural','Linear']),three:choose('Bands',['2','3'],1),
  precision:choose('Precision',['Low','Normal','High'],2),speed:cutoff('Smoothing',45820),
  lowSend:splitLevel('Low send'),midSend:splitLevel('Mid send'),highSend:splitLevel('High send'),
  lowGain:splitLevel('Low'),midGain:splitLevel('Mid'),highGain:splitLevel('High'),
  lowOut:dial('Low out',0,125),midOut:dial('Mid out',0,125),highOut:dial('High out',0,125),
  uiMode:dial('Mode',2,8),uiType:dial('Display',2,8),uiRange:dial('Range',12,128),
  flags:dial('Mute',0,63),uiMask:dial('View',18,255),uiA:dial('A',1,16),uiB:dial('B',3,16),
  uiC:dial('C',1,16),uiD:dial('D',2,16),uiE:dial('E',2,16),uiF:dial('F',2,16),
}
const equo:Spec={
  shift:dial('Shift',0,12000,-12000),blend:dial('Shape',128,128,-128),morph:dial('Morph',0,7000),
  smooth:dial('Smooth',170,256),volume:dial('Volume',128,200),oversample:flag('2×'),
  width:dial('Width',150,300,25),sendBus:dial('Send',-1,125,-1),uiMode:dial('Edit',0,2),uiBank:dial('Bank',0,8),
  sendOnly:flag('Send only'),add:flag('Add'),uiTool:flag('Tool'),uiVersion:dial('Version',4,4,3),uiFlag:flag('View',1),
}
const luxeGain=(name:string,initial=746)=>dial(name,initial,1400,-600)
const hz=(name:string,initial:number,max=20000)=>dial(name,initial,max,20)
const beats=(name:string,initial=192)=>dial(name,initial,1536,1)
const luxeverb:Spec={
  input:luxeGain('Wet in'),high:hz('High cut',13000),low:hz('Low cut',90),uiFilter:flag('Input',1),
  decay:dial('Decay',7800,20000,1),pre:dial('Pre delay',330,5000),preTime:beats('Pre time'),
  brightness:dial('Bright',544,1000),diffusion:dial('Diffusion',56,100),size:dial('Size',40,100,1),
  character:dial('Character',340,1000),modDepth:dial('Mod amp',20,100),rate:dial('Mod Hz',210,1000),
  freeze:choose('Freeze',['Normal','Freeze','Sustain']),hq:flag('HQ',1),uiPitch:flag('Pitch'),
  shift:dial('Pitch',120,120,-120),delay:dial('Delay',600,5000),feedbackTime:beats('Time'),
  feedback:dial('Feedback',0,1000),feedbackHigh:hz('High cut',3400,5000),feedbackLow:hz('Low cut',210,5000),
  feedbackMix:dial('Verb mix',940,1000),scale:signed('Scale'),threshold:dial('Threshold',-4000,0,-6000),
  attack:dial('Attack',50,1000,1),release:dial('Release',405,1000,1),offset:dial('Offset',50,100),
  detector:choose('Target',['Off','Wet','Decay']),useKey:flag('Key'),detectorLow:hz('Low cut',220),
  smooth:dial('Smooth',55,1000),dry:luxeGain('Dry'),wet:luxeGain('Wet',570),peakFreq:hz('Peak Hz',3500),
  peakGain:dial('Peak dB',0,2400,-2400),peakQ:dial('Q',900,10000,10),width:dial('Width',125,200),
  uiExtended:flag('Advanced'),pitchMode:choose('Pitch mode',['Feedback','Forward']),
  direct:dial('Direct',1000,1000),pitch1:dial('Pitch 1',7,24,-24),pitch2:dial('Pitch 2',12,24,-24),
  amp1:dial('Level 1',320,2000),amp2:dial('Level 2',240,2000),delay1:dial('Delay 1',900,5000),
  time1:beats('Time 1'),delay2:dial('Delay 2',1200,5000),time2:beats('Time 2'),
  uiOptionA:dial('A',0,255),uiOptionB:dial('B',0,255),
  sidechain:dial('Sidechain',0,125),preSync:flag('Sync'),feedbackSync:flag('Sync'),limiter:flag('Limit',1),
  uiView:flag('View'),uiSolo:flag('Solo'),uiVersion:dial('Version',9,9,7),sync1:flag('Sync 1'),sync2:flag('Sync 2'),
}
export const studioSpecs:Record<StudioType,Spec>={delay3,stereoshaper,flangus,delaybank,maximus,grossbeat,pitcher,
  center:{remove:flag('Remove DC',1)},
  distructor:chainSpecs,lowlifter,emphasis,squeeze,
  hardcore:pedalSpecs,vintagephaser:phaserSpecs,
  transporter:loopControls,emphasizer:shortLimiter,scratcher:scratchControls,
  lovephilter,filter,fastlp,transient,blood,spreader,multicomp,vocoder,vocodex,effector,equo,luxeverb,
  flanger,vintagechorus,hyperchorus,splitter,delay1,flphaser,frequencys,flsend,bassboost,mute2,wavecandy,spectroman,dbmeter:{},pitchshift}
export const studioKeys={
  center:['remove'],
  hardcore:[],vintagephaser:[],
  transporter:[],emphasizer:['input','intensity'],scratcher:scratchWords.slice(0,13),
  distructor:chainKeys,lowlifter:Object.keys(lowlifter).slice(0,15),emphasis:[],squeeze:Object.keys(squeeze).slice(0,11),
  delay3:Object.keys(delay3),stereoshaper:Object.keys(stereoshaper),flangus:Object.keys(flangus),
  delaybank:Object.keys(delaybank),maximus:Object.keys(maximus).slice(0,59),
  filter:Object.keys(filter),fastlp:Object.keys(fastlp),
  transient:Object.keys(transient).slice(0,9),blood:Object.keys(blood).slice(0,6),
  spreader:Object.keys(spreader).slice(0,3),multicomp:Object.keys(multicomp).slice(0,28),
  // IDs 22 and 23 do not change unison or band count on either native
  // automation path. Keep the controls available in Orion projects.
  vocoder:Object.keys(vocoder).slice(9,19),vocodex:Object.keys(vocodex).slice(0,20),effector:Object.keys(effector),
  equo:Object.keys(equo).slice(0,7),luxeverb:Object.keys(luxeverb).slice(0,49),
  flanger:Object.keys(flanger),vintagechorus:Object.keys(vintagechorus),hyperchorus:Object.keys(hyperchorus),
  splitter:Object.keys(splitter).slice(0,17),
  delay1:Object.keys(delay1),flphaser:Object.keys(flphaser),frequencys:Object.keys(frequencys).slice(0,12),
  flsend:Object.keys(flsend),bassboost:Object.keys(bassboost),mute2:Object.keys(mute2),
  wavecandy:[],spectroman:[],dbmeter:[],
  pitchshift:Object.keys(pitchshift).slice(0,13),
}

export function studioValue(type:StudioType,params:Effect['params'],key:string){
  return params?.[key]??studioSpecs[type][key]!.initial
}
export function studioAutomatable(type:StudioType,key:string) {
  if(type==='center'&&key==='remove'||type==='delay3'&&(key==='model'||key==='filter')||
    type==='flangus'&&key==='order')return true
  if(type==='blood'&&key==='x100')return true
  if(type==='transient'&&['attackShape','releaseShape','on'].includes(key))return true
  if(type==='lovephilter'&&key.endsWith('Period'))return false
  if(type==='frequencys'&&key==='mode'||type==='splitter'&&(key==='lowSlope'||key==='highSlope'))return true
  if(type==='hardcore'&&/^p[0-4]On$/.test(key))return true
  if(type==='scratcher'&&key==='irPeak')return false
  if(type==='transporter'&&['clickA','clickB','sendOut'].includes(key))return false
  if(type==='transporter'&&['flush','skip','bypass'].includes(key))return true
  if(type==='scratcher'&&['active','hold','mute'].includes(key))return true
  if(type==='distructor')return chainControl(key)
  if(type==='spectroman'||type==='wavecandy'||type==='dbmeter')return false
  if(type==='pitchshift'&&key==='absolute')return true
  if(key.startsWith('ui'))return false
  if(type==='splitter'&&(key==='flags'||key.endsWith('Out')))return false
  if(key==='sendBus'||key==='sidechain'||key==='midiPort')return false
  if(type==='luxeverb'&&key==='freeze')return true
  if(type==='maximus')return studioKeys.maximus.includes(key)
  if(key==='modBus'||key==='carrierBus'||key==='voices'||key.startsWith('note'))return false
  if(type==='effector'&&(key==='mode'||key==='bypass'||key==='shape'))return true
  if((type==='vocoder'||type==='vocodex')&&key==='freeze')return true
  const c=studioSpecs[type][key]
  if(c&&['timeSlot','volumeSlot','pattern'].includes(key))return true
  return !!c&&!c.choices&&!key.includes('Length')&&!['diff','order','trailing','reference','midi','octaves','velocity','harmonize'].includes(key)
}
export type StudioPreset={name:string;mix:number;params:Record<string,number>;maps?:Effect['maps']}
export function tuneScale(key:number,scale:number){
  const intervals=scale===1?[0,2,4,5,7,9,11]:scale===2?[0,2,3,5,7,8,10]:undefined
  const mask=pitchNotes.map((_,i)=>['key'+i,!intervals||intervals.includes((i+12-key)%12)?1:0])
  return {key,scale,...Object.fromEntries(mask)}
}
export function studioPresets(type:StudioType):StudioPreset[]{
  const preset=(name:string,params:Record<string,number>,maps?:Effect['maps'])=>({name,mix:1,params,maps})
  const points=(...data:number[][])=>data.map(([x=0,y=0,shape=0,tension=0])=>({x,y,shape,tension}))
  const pulses=(n:number)=>Array.from({length:n},(_,i)=>points([i/n,1,2],[(i+.62)/n,0,2])).flat().concat(points([1,1,2]))
  const stutter=(n:number)=>points(...Array.from({length:n},(_,i)=>[i/n,1-(i/n)*.5,2]),[1,1,2])
  const initial=preset('Default',{})
  switch(type){
    case 'center':return [initial,preset('Bypass',{remove:0})]
    case 'emphasizer':return [initial,preset('Safety',{intensity:0}),preset('Push',{input:2080,intensity:2830,soft:1}),
      preset('Peak shape',{input:2400,intensity:7825}),preset('Round and match',{input:3600,intensity:9340,soft:1,match:1})]
    case 'transporter':return [initial,preset('Backward cuts',{mode:3,trigger:4,minimum:4,reverse:10000,spread:820}),
      preset('Mirror octaves',{mode:3,trigger:6,shift:10000,up:5000,ratio:1000,deterministic:1}),
      preset('Dropping beads',{mode:1,trigger:8,minimum:6,bounce:720,spread:744,ratio:1000}),
      preset('Drifting halves',{mode:2,reverse:2480,shift:8100,minimum:7,spread:375})]
    case 'scratcher':return [initial,preset('Forward',{speed:.75,hold:0}),preset('Reverse',{speed:.25,hold:0}),
      preset('Slow platter',{speed:.625,hold:0,accel:.21}),preset('Fast scratch',{sensitivity:.8,smooth1:.1})]
    case 'hardcore':return [
      initial,preset('Cabinet lead',{p0A:.32,p0B:.23,p0C:.73,p0D:.69,p1Kind:8,p1B:.68,cabinet:4,output:.62}),
      preset('Wide clean',{p0Kind:9,p1Kind:2,p1A:.42,p1B:.19,p1C:.42,p2Kind:5,p2C:.22,output:.47}),
      preset('Deep tremolo',{p0Kind:11,p0C:.28,p1Kind:10,p1A:0,p1B:.8,p1C:.59,p1D:.48,output:.4}),
      preset('Brittle echo',{p0Kind:7,p0C:.18,p1Kind:1,p1A:.16,p2Kind:6,p2A:.31,p2B:.53,p2C:.67,cabinet:2}),
      preset('Moving stacks',{p0Kind:3,p1Kind:4,p2Kind:11,p2C:.31,p3Kind:6,p4Kind:5,p4C:.29,output:.42}),
    ]
    case 'vintagephaser':return [
      initial,preset('Slow stereo',{speed:49152,stereo:3000,shape:1,feedback:1940}),
      preset('Reverse resonance',{speed:93522,stereo:1260,invert:1,feedback:4270,engine:1}),
      preset('Bright doubler',{manual:1,frequency:1315000,feedback:1300,echo:1,pan:4810,echoMix:1750,time:22}),
      preset('Quarter echo',{sync:1,speed:112000,stereo:1500,echo:1,echoSync:1,time:192,decay:3025,echoMix:2060}),
      preset('Hot circuit',{drive:312000,speed:89500,feedback:4960,stereo:2690,color:1120,shelf:19600,tension:1880}),
    ]
    case 'distructor':return [
      initial,preset('Glass tube',{d0Drive:12,d0Amount:758,d0Tone:836,d3On:1,d3Cabinet:11}),
      preset('Folded bass',{d0Drive:14,d0Fold:1962,d0Blend:7260,d1On:1,d1Cut:6682,d1Res:2890}),
      preset('Cabinet stack',{d0Drive:0,d0PreAmp:3811,d1On:1,d1Filter:3,d1Cut:2622,d3On:1,d3Cabinet:35}),
      preset('Wide tape',{d0Drive:5,d0Amount:373,d2On:1,d2Blend:3310,d2Spread:2,d2Depth:2954}),
      preset('Broken radio',{d0Drive:17,d0CrushBits:7271,d0CrushRate:8463,d1On:1,d1Filter:4,d1Cut:5943}),
      preset('Comb and color',{order0:1,order1:0,d1On:1,d1Filter:14,d1Res:6510,d1Cut:3722,d0Drive:9}),
    ]
    case 'lowlifter':return [initial,preset('Small speaker',{pre:6031,slope:4514,cut:7211,lowcut:4804,multiband:1}),
      preset('Airy bass',{pre:5300,slope:5890,low:6000,diffuse:3277,depth:4300,blend:7412}),
      preset('Bass solo',{highOn:0,low:6240,cut:8750,slope:5360})]
    case 'emphasis':return [initial,preset('Level lift',{mode:1,input:1810,character:8}),
      preset('Attack focus',{mode:2,intensity:6230,character:6}),preset('Warm clipping',{mode:3,input:1440,character:4}),
      preset('Transparent',{mode:0,character:0,quality:0})]
    case 'squeeze':return [initial,preset('Low resolution',{bits:7400,impact:8801,preserve:8550,filterOn:0}),
      preset('Fine grit',{bits:4804,filter:1,pre:0,cut:59770,impact:1210,preserve:4100,gain:118})]
    case 'pitchshift':return [
      initial,preset('Fifth up',{pitch:700,duration:15000,density:300}),
      preset('Low harmony',{pitch:-1200,blend:1470,duration:13000,density:230}),
      preset('Octave echo',{pitch:1200,blend:1220,delayMode:2,delay:192,sync:1,feedback:53}),
      preset('Grain cloud',{pitch:-24,duration:8720,density:350,jitter:31,random:54,delayMode:3,delay:217,feedback:29}),
      preset('Small voice',{algorithm:0,formant:442,pitch:301}),
      preset('Deep voice',{algorithm:0,formant:-323,pitch:-264,analysis:1}),
      preset('Fixed melody',{algorithm:0,absolute:2,formant:40,blend:1780}),
    ]
    case 'dbmeter':return [initial]
    case 'wavecandy':return [initial,preset('Frequency',{view:1}),preset('Peak and RMS',{view:2}),preset('Stereo field',{view:3})]
    case 'spectroman':return [initial,preset('Sonogram',{view:0}),preset('Bass spectrum',{scale:12,amp:80})]
    case 'bassboost':return [initial,preset('Subtle',{frequency:240,amount:480}),
      preset('Warm thump',{frequency:875,amount:605}),preset('Deep shelf',{frequency:80,amount:862})]
    case 'mute2':return [initial,preset('Mute left',{channel:0,mute:0}),
      preset('Mute right',{channel:1024,mute:0}),preset('Silence',{mute:0})]
    case 'flsend':return [initial,preset('Parallel',{sendBus:0,volume:184}),
      preset('First send only',{sendBus:0,dry:0}),preset('Right echo',{sendBus:0,volume:159,pan:192})]
    case 'delay1':return [
      initial,preset('Short slap',{steps:1,input:520,feedback:0,cutoff:800}),
      preset('Dub bounce',{steps:3,input:617,feedback:791,mode:1024,cutoff:728}),
      preset('Quarter note',{steps:4,input:419,feedback:461,mode:512}),
      preset('Fading repeats',{steps:2,input:550,feedback:903,cutoff:510}),
    ]
    case 'flphaser':return [
      initial,preset('Four stage',{rate:2200,low:114,high:739,feedback:380,stages:3,stereo:0}),
      preset('Slow dissolve',{stages:18,low:128,high:752,feedback:663,rate:429,stereo:312}),
      preset('Stereo vibrato',{stages:8,rate:2086,range:1024,blend:750,feedback:125,high:620,stereo:786}),
      preset('Fixed comb',{low:410,high:410,stages:15,feedback:680}),
    ]
    case 'frequencys':return [
      initial,preset('Lift',{frequency:51542}),preset('Fall',{frequency:-51542}),
      preset('Slow shimmer',{frequency:3552,range:1,phase:7230,blend:5400}),
      preset('Opposite motion',{frequency:8904,range:1,blend:4820,feedback:2350,right:0}),
      preset('Metal ring',{mode:2,frequency:41639,blend:8500}),preset('Sidechain ring',{mode:2,sidechain:1}),
    ]
    case 'flanger':return [
      initial,preset('Glass sweep',{delay:130,depth:3370,rate:1350,phase:180,feed:62,damp:2300}),
      preset('Doubler',{delay:860,depth:2450,rate:920,phase:180,feed:8,invertFeed:0,invertWet:0,cross:0,wet:2400}),
      preset('Slow jet',{delay:40,depth:4300,rate:730,feed:68,damp:1000,phase:55,cross:300}),
      preset('Bell tube',{delay:334,depth:0,rate:0,feed:81,damp:1000,wet:3200,cross:0,invertFeed:0,invertWet:0}),
    ]
    case 'hyperchorus':return [
      initial,preset('Eight voices',{lines:1,delay:290,mod:710,rate:310,phase:862,pan:657,blend:676}),
      preset('Halo',{feedback:86,phase:900,delay:550,pan:880,mod:781,rate:630,low:780,blend:450}),
      preset('Slow parade',{lines:1,delay:830,feedback:272,rate:111,pan:900,panRate:232,blend:785}),
      preset('Bass safe',{low:435,high:7100,phase:1000,delay:280,feedback:130,blend:335}),
    ]
    case 'vintagechorus':return [
      initial,preset('Fast',{mode:1}),preset('Twin peaks',{mode:2,speed:40310,time1:1030,time2:3900,phase:2800,feedback:1740}),
      preset('Sea glass',{mode:2,speed:64312,time1:120,time2:810,phase:1540,wave:1,feedback:2930,highpass:4100}),
      preset('Aging tape',{mode:2,speed:89680,time1:1380,time2:1870,wave:1,mono:1,noise:1530,gate:1,phase:0,blend:5170}),
    ]
    case 'splitter':return [
      initial,preset('Two bands',{three:0,lowSplit:29365,lowSlope:5}),
      preset('Bright edge',{linear:1,highGain:80,midGain:-128}),
      preset('Monitor bass',{flags:48,lowSplit:18332}),preset('Monitor air',{flags:24,highSplit:54062}),
      preset('Three returns',{lowOut:1,midOut:2,highOut:3}),
    ]
    case 'equo':return [
      initial,
      preset('Clear speech',{add:1},{gain1:graphicMap(i=>i<7?.22:i<15?.89:i<23?1.2:1)}),
      preset('Warm shelf',{add:1},{gain1:graphicMap(i=>1.11-.16*Math.tanh((i-10)*.6))}),
      preset('Stereo comb',{blend:98},{pan1:graphicMap(i=>i<10?1:i%2?.1:1.9)}),
      preset('Traveling peak',{morph:2500,width:125},Object.fromEntries(Array.from({length:8},(_,i)=>
        ['gain'+(i+1),graphicMap(j=>.12+1.42*Math.exp(-(((j-5-3*i)/2)**2)))]))),
      preset('Treble return',{sendOnly:1,sendBus:0},{send1:graphicMap(i=>i<19?0:1)}),
    ]
    case 'luxeverb':return [
      initial,
      preset('Small studio',{size:22,decay:3550,diffusion:85,high:8900,wet:525}),
      preset('Vocal chamber',{size:64,decay:11200,pre:1270,brightness:650,low:210,width:149,wet:537}),
      preset('Cathedral',{size:95,decay:17030,diffusion:92,character:740,pre:1330,wet:510}),
      preset('Octave cloud',{size:72,decay:13400,feedback:670,shift:120,delay:1150,feedbackHigh:4800,wet:530}),
      preset('Ducked tail',{size:73,decay:12900,detector:1,threshold:-2970,scale:-800,offset:0,wet:585}),
      preset('Fifth and octave',{pitchMode:1,direct:380,amp1:780,amp2:710,pre:230,wet:565,sync1:1,time1:48}),
    ]
    case 'effector':return [
      preset('Small amp',{x:.08,y:.7,input:.46,output:.46}),
      preset('Arcade',{mode:1,x:.33,y:.72}),
      preset('Twin jets',{mode:2,x:.42,y:.66,xDepth:.64,sync:.875}),
      preset('Rotary',{mode:3,x:.72,y:.44,sync:.75}),
      preset('Notch sweep',{mode:4,x:.3,y:.35,xDepth:.585,sync:.75}),
      preset('Dotted echo',{mode:5,x:.67,y:.62,sync:.5}),
      preset('Cavern',{mode:6,x:.94,y:.56,blend:.6}),
      preset('Orbit',{mode:7,x:.5,y:.65,xDepth:.96,sync:.75}),
      preset('Pump',{mode:8,x:.4,y:.09}),
      preset('Turnaround',{mode:9,sync:.25,blend:.72}),
      preset('Speak',{mode:10,x:.5,y:.5,xDepth:.72,sync:.75,output:.39}),
      preset('Bells',{mode:11,x:.38,y:.4,blend:.81}),
    ]
    case 'vocoder':return [initial,preset('Broadcast',{bands:32,width:87}),
      preset('L / R whisper',{bands:64,shift:330,modDry:44,width:65}),
      preset('Carrier on send 1',{carrierBus:1,bands:32,width:58})]
    case 'vocodex':return [
      preset('Synth chord',{carrierBus:-1,voices:3,note0:48,note1:55,note2:63}),
      preset('Robot',{carrierBus:-1,wave:1,note0:46,bands:17,width:457,shift:-330}),
      preset('Sibilance',{carrierBus:-1,wave:2,noise:2300,bands:73,order:3,modDry:7500,modCut:52100}),
      preset('Metallic',{carrierBus:-1,wave:3,note0:47,unison:2,detune:240,width:492,enhance:260}),
      preset('Dark octave',{shift:-1200,width:390,stretch:1430,carDry:3800},{bandGain:points([0,.25],[.23,.65],[1,.26])}),
      preset('L / R encoded',{interlace:1}),
      preset('Carrier on send 1',{carrierBus:1}),preset('Voice on send 1',{modBus:1}),
    ]
    case 'transient':return [initial,preset('Kick edge',{attack:125,attackShape:0,release:62,split:30,gain:60}),
      preset('Damp the room',{attack:95,release:16,releaseShape:2,gain:84}),
      preset('Brushes',{attack:48,release:102,attackShape:2,drive:14,gain:72}),
      preset('Bright sustain',{release:128,split:103,gain:62,drive:24})]
    case 'blood':return [initial,preset('Copper',{preBand:1860,color:4160,preAmp:1530,postFilter:1720,postGain:7970}),
      preset('Bass fuzz',{preBand:3200,color:4730,preAmp:5850,postFilter:8220,postGain:6120}),
      preset('Pocket radio',{preBand:9760,color:5810,preAmp:3240,postFilter:5200,postGain:7660}),
      preset('Scorched',{preAmp:2450,preBand:5270,postFilter:7070,x100:1,postGain:4800})]
    case 'spreader':return [initial,preset('Air',{spread:4340,lowBypass:613000}),
      preset('Wide keys',{spread:7300,lowBypass:395000,separation:1000}),
      preset('Front and center',{spread:0,separation:-10000}),preset('Tighten',{spread:1250,separation:-3100})]
    case 'multicomp':return [initial,preset('Bus glue',{limiter:1,lowThreshold:52000,lowRatio:17700,
      midThreshold:55300,midRatio:13400,highThreshold:51100,highRatio:14800,lowAttack:359,output:35400}),
      preset('Tame cymbals',{lowMode:2,midMode:2,midHigh:15400,highCut:15400,highThreshold:33600,
        highRatio:44444,highAttack:7,highRelease:560,fir:1}),
      preset('Tight lows',{lowCut:5260,midLow:5260,lowAttack:61,lowRelease:1730,lowRatio:41000,
        lowThreshold:40600,lowGain:27400,midMode:2,highMode:2,limiter:1}),
      preset('Narrow phone',{lowMode:1,highMode:1,midLow:6610,midHigh:12970,midGain:27700})]
    case 'fastlp':return [initial,preset('Distant',{cutoff:470,reso:135}),preset('Glass',{cutoff:743,reso:680})]
    case 'filter':return [initial,preset('Narrow',{cutoff:557,reso:721,low:0,band:890,high:0}),
      preset('Thin',{cutoff:407,low:0,high:1024}),preset('Sub',{cutoff:321,high:0,double:1})]
    case 'maximus':return [initial,preset('Satin master',{lowPre:1130,midPre:1050,highPre:1110,masterSaturation:142,
      lowWidth:785,masterRelease:4572,blend:740},{master:points([0,0],[.39,.4],[.55,.49,0,.35],[1,.5])}),
      preset('Drum parallel',{lowPre:1408,midPre:1381,highPre:1322,lowAttack:2300,midAttack:2646,lowRelease:3347,
        midRelease:3710,highRelease:3440,blend:492},{mid:points([0,0],[.23,.23],[.5,.35],[1,.39])}),
      preset('Tame sibilance',{highSplit:53930,highAttack:176,highRelease:3810,lowMode:1,midMode:1},
        {high:points([0,0],[.07,.07],[.22,.117],[1,.19])}),
      preset('Mono bass',{lowWidth:1000,lowSplit:14340,lowMode:1,midMode:1,highMode:1,masterMode:1}),
      preset('Clean ceiling',{lowMode:1,midMode:1,highMode:1,masterAttack:1300,masterRelease:5100})]
    case 'pitcher':return [initial,preset('Gentle',{speed:.2,minimum:3}),preset('Bass',{minimum:4,speed:.72}),
      preset('C major',{...tuneScale(0,1),speed:.82}),preset('A minor',{...tuneScale(9,2),speed:1}),
      preset('C minor',{...tuneScale(0,2),speed:.95}),preset('Double up',{fine:.55,speed:.58})]
    case 'grossbeat':return [initial,preset('Half speed',{}, {time0:points([0,1],[1,.75])}),
      preset('Reverse beats',{}, {time0:points([0,1],[.25,.75],[.25,1],[.5,.75],[.5,1],[.75,.75],[.75,1],[1,.75])}),
      preset('Quarter stutter',{}, {time0:stutter(4)}),
      preset('Tape stop',{}, {time0:points([0,1],[.5,1],[1,.81,0,-.2]),volume0:points([0,1],[.7,1],[1,0])}),
      preset('Gated eighths',{}, {volume0:pulses(8)}),
      preset('Break sequence',{release:2358}, {time0:stutter(8),volume0:pulses(16),time1:stutter(16),volume1:pulses(4)})]
    case 'lovephilter':return [initial,
      preset('Sweep',{b0Res:135,b0Cutoff:152},{b0Cutoff0:points([0,.2],[.5,.79,10],[1,.2,10])}),
      preset('Envelope wah',{b0Type:4,b0Cutoff:90,b0Res:149,follower:157,followerAttack:2440,followerRelease:12400},
        {b0CutoffInput:points([0,.4],[.6,.85,0,-.22],[1,.97])}),
      preset('Pulse tremolo',{b0Mode:0,b0VolumeSpeed:55674,b0VolumeTension:42,b0Volume:112},
        {b0VolumeLFO:points([0,.82],[.5,.65],[1,.82])}),
      preset('Valve drive',{b0Mode:0,b0Shape:1,b0Amp:171,b0Volume:99,sampling:1},
        {b0Shape:points([0,0],[.27,.64],[.58,.86],[1,.95])}),
      preset('Four to the floor',{b0Mode:0,b0VolumeLength0:1},{b0Volume0:points([0,.05],[.4,1,0,.37],[1,.05,2])}),
      preset('Rotary',{b0Mode:0,b0PanLength0:2},{b0Pan0:points([0,0],[.5,1,10],[1,0,10])}),
      preset('Cross pulse',{b0Pan:-86,b0Cutoff:118,b0Res:121,b1Enabled:1,b1Type:6,b1Cutoff:124,b1Pan:86},
        {b0Cutoff0:points([0,.35],[.5,.73,10],[1,.35,10]),b1Cutoff0:points([0,.65],[.5,.28,10],[1,.65,10])}),
      preset('XY resonator',{b0Type:4,b0Res:200},{b0CutoffX:points([0,0],[1,1]),b0VolumeY:points([0,.1],[1,1])})]
    case 'stereoshaper':return [initial,preset('Swap',{ll:0,rr:0,rl:12800,lr:12800}),
      preset('Mid',{ll:8076,rr:8076,rl:8076,lr:8076}),preset('Sides',{ll:8076,rr:8076,rl:-8076,lr:-8076}),
      preset('Encode M/S',{ll:8076,rr:-8076,rl:8076,lr:8076}),preset('Decode M/S',{rr:-12800,rl:12800,lr:12800}),
      preset('Widen',{lr:-4350,rl:-4350,ll:11800,rr:11800}),preset('Phase spread',{delay:1650,phase:-1220})]
    case 'flangus':return [initial,preset('Slow chorus',{order:5,depth:624,speed:470,delay:48,cross:28,wet:85}),
      preset('Silver jets',{order:2,depth:175,speed:831,delay:0,cross:11,wet:-103,dry:120}),
      preset('Swarm',{order:8,depth:814,speed:641,delay:31,spread:87,cross:53,wet:74})]
    case 'delay3':return [initial,preset('Dotted ping pong',{model:2,time:144,offset:440,feedback:2550,cutoff:4930,wet:4280}),
      preset('Dub tape',{time:144,rate:2150,wow:1400,level:1280,knee:3230,feedback:3780,cutoff:3990,wet:3090}),
      preset('Lo-fi echoes',{time:96,bits:3475,sampleRate:38250,feedback:2920,cutoff:4210,wet:3830,offset:3990}),
      preset('Slapback',{sync:0,time:317,feedback:920,tone:-1480,wet:2730}),
      preset('Smear',{time:192,feedback:2990,diffusion:4990,spread:4100,wet:3860})]
    case 'delaybank':return [initial,preset('Stereo taps',{bank0time:960,bank0outPan:-100,bank1on:1,bank1time:1440,bank1outPan:100}),
      preset('Cascade',{bank0time:720,bank0send:114,bank0fbLevel:30,bank1on:1,bank1time:960,bank1level:0,
        bank1send:116,bank1fbLevel:30,bank2on:1,bank2time:1440,bank2level:0,bank2fbLevel:68,wet:101})]
    default:return [initial]
  }
}
