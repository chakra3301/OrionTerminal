import { orders } from './editorsCompose'
import { expression, type Parameter } from './editorsParameters'

// Script files describe a bounded sequence of score operations. Every file
// and stored preset is validated against the same controls shown in the UI.
export type Field={label:string;min:number;max:number;initial:number;unit:string;choices?:readonly string[]}
const range=(label:string,min:number,max:number,initial:number,unit=''):Field=>({label,min,max,initial,unit})
const list=(label:string,choices:readonly string[],initial=0):Field=>({...range(label,0,choices.length-1,initial),choices})
const flag=(label:string,on=false)=>list(label,['Off','On'],Number(on))
const fraction=(label:string,initial:number,min=0,max=100)=>range(label,min,max,initial,'%')
export const intervals=[1/8,1/6,1/4,1/3,1/2,2/3,1,2,4]
const interval=list('Interval',['⅛ beat','⅙ beat','¼ beat','⅓ beat','½ beat','⅔ beat','Beat','2 beats','4 beats'],2)
const gate=fraction('Gate',80,1,150)
const swing=fraction('Swing',0,0,67)
const velocity=fraction('Velocity',80,1)
const spread=range('Spread',0,200,28,' ms')
const detune=range('Fine pitch',0,100,4,' ct')
const drift=range('Timing',0,100,12,' ms')
const stereo=fraction('Stereo width',20)
const group=flag('Group notes',true)
const parameters=Object.keys(expression) as Parameter[]
export const condition={
  low:range('Lowest pitch',0,127,0),
  high:range('Highest pitch',0,127,127),
  soft:fraction('Min velocity',0),
  loud:fraction('Max velocity',100),
  shortest:range('Min length',0,128,0,' steps'),
  longest:range('Max · 0 = all',0,128,0,' steps'),
  voice:list('Chord voice',['All notes','Highest','Lowest','Inner notes','Single notes','Chords only']),
  color:range('Color · 0 = all',0,16,0),
  every:range('Every Nth note',1,32,1),
  offset:range('Start at note',1,32,1),
  chance:fraction('Probability',100),
}
export const scriptFields={
  Euclidean:{
    slots:range('Steps',1,64,16),pulses:range('Hits',1,64,5),rotate:range('Rotation',0,63,0),
    period:list('Cycle',['Each bar','Two bars','One beat','Time selection']),
    source:list('Pitch',['Fixed key','Cycle input','Sample melody']),
    pitch:range('Fixed key',0,127,60),velocity,accent:fraction('First hit',15,-100),gate,swing,
  },
  'Fill each':{
    interval,source:list('Pitch',['Fixed key','Cycle input','Repeat chords']),
    pitch:range('Fixed key',0,127,60),gate,velocity,swing,
    accent:range('Accent every',1,32,4),boost:fraction('Accent depth',16,-100),chance:fraction('Probability',100),
  },
  'Extract voice':{
    voice:list('Keep',['Top voice','Bass voice','Inner notes','Outer pair','Single notes']),
    color:flag('Separate colors'),octaves:range('Octaves',-4,4,0),
    tolerance:range('Chord window',0,150,20,' ms'),
  },
  Humanize:{
    time:drift,length:fraction('Length',8),velocity:fraction('Velocity',10),detune,pan:fraction('Pan',8),
    together:flag('Keep chords aligned',true),trim:flag('Preserve note ends'),
  },
  'Note repeater':{
    repeats:range('Repeats',1,24,3),interval,rate:fraction('Time multiplier',100,25,200),decay:fraction('Feedback',72,5,125),
    pitch:range('Pitch step',-24,24,0,' st'),pan:stereo,gate,scatter:fraction('Sprinkle',0),group,
  },
  Stack:{
    type:list('Harmony',['Diatonic thirds','Perfect fifths','Octaves','Fixed interval']),
    voices:range('Voices',2,8,3),interval:range('Interval',-24,24,7,' st'),
    inversion:range('Inversion',-3,3,0),decay:fraction('Voice level',90,10,125),pan:stereo,group,
  },
  Arpeggiator:{
    order:list('Order',orders),interval,octaves:range('Octaves',1,4,1),repeats:range('Repeat each',1,8,1),
    rotate:range('Rotation',0,24,0),gate,swing,accent:fraction('Accent',20),group,
  },
  Flam:{
    delay:range('Separation',1,150,24,' ms'),velocity:fraction('Grace hit',52,1,150),
    ahead:flag('Play ahead',true),group,
  },
  Strum:{
    order:list('Order',orders),spread,velocity:fraction('Velocity ramp',-20,-100),curve:range('Time curve',-100,100,0),
    release:range('Release stagger',-150,150,0,' ms'),time:range('Timing jitter',0,50,3,' ms'),
    trim:flag('Preserve ends',true),ahead:flag('Play ahead'),
  },
  'Play to end':{
    to:list('Extend to',['Selection end','Next note','Next same key','Next bar']),
    gate:fraction('Gate',100,1,150),tail:range('Tail',-250,250,0,' ms'),
  },
  Randomize:{
    pitch:range('Pitch span',0,36,7,' st'),scale:flag('Use scale',true),velocity:fraction('Velocity',25),
    time:drift,length:fraction('Length',20),pan:stereo,detune,colors:range('Color groups',0,16,0),
  },
  'Map levels':{
    control:list('Level',parameters.map(key=>expression[key].label)),
    mode:list('Operation',['Set','Add','Multiply']),start:fraction('Start',60,-100,200),
    end:fraction('End',95,-100,200),curve:range('Tension',-100,100,0),
  },
  Quantize:{
    interval,strength:fraction('Start strength',100),duration:fraction('Length strength',0),
    swing,scale:flag('Snap to scale'),transpose:range('Transpose',-36,36,0,' st'),
  },
  'Rotate notes':{
    target:list('Rotate',['Pitch','Velocity','Length','Pitch and levels']),
    amount:range('Positions',-64,64,1),reverse:flag('Reverse'),
  },
} satisfies Record<string,Record<string,Field>>
export type ScriptTool=keyof typeof scriptFields
export const scriptTools=Object.keys(scriptFields) as ScriptTool[]
export type Values=Record<string,number>
export type ScriptStep={tool:ScriptTool;values:Values;bypass:boolean}
export type Script={version:1;name:string;seed:number;filter:Values;steps:ScriptStep[]}
export const maxSteps=12
export const maxBytes=64*1024
export const maxSeed=2147483647
export const levelParameter=(index:number)=>parameters[index]!
const defaults=(fields:Record<string,Field>)=>Object.fromEntries(Object.entries(fields).map(([key,f])=>[key,f.initial]))
export const scriptStep=(tool:ScriptTool,patch:Values={}):ScriptStep=>({tool,bypass:false,values:{...defaults(scriptFields[tool]),...patch}})
export function program(name:string,...steps:ScriptStep[]):Script {
  return {version:1,name,seed:157,filter:defaults(condition),steps}
}

export const factoryPrograms=[
  program('Five over sixteen',scriptStep('Euclidean'),scriptStep('Humanize',{time:6,length:0,detune:0})),
  program('Sprinkler',scriptStep('Note repeater',{repeats:6,rate:83,scatter:18,pitch:0,pan:68})),
  program('Old school',scriptStep('Quantize',{strength:86,swing:16}),scriptStep('Humanize',{time:9,detune:6})),
  program('Alternating flams',scriptStep('Flam',{delay:27}),scriptStep('Humanize',{time:5,pan:15})),
  program('Guitar voicing',scriptStep('Stack',{voices:4,pan:12}),scriptStep('Strum',{order:2,spread:36})),
  program('Rising sequence',scriptStep('Stack',{voices:4}),scriptStep('Arpeggiator',{order:2,octaves:2,gate:68})),
  program('Floating chords',scriptStep('Play to end',{to:1}),scriptStep('Stack',{voices:3,decay:80}),scriptStep('Humanize',{time:20,together:0})),
  program('Polymeter',scriptStep('Euclidean',{slots:13,pulses:8,rotate:2,source:1}),scriptStep('Map levels',{start:48,end:95})),
  program('Glass echoes',scriptStep('Note repeater',{interval:3,pitch:7,repeats:4,decay:65,pan:76}),scriptStep('Quantize',{strength:0,scale:1})),
  program('Walking bass',scriptStep('Extract voice',{voice:1,octaves:-1}),scriptStep('Play to end',{to:1,gate:92})),
  program('Rolling hats',scriptStep('Fill each',{source:1,interval:2,swing:12,accent:2,chance:91}),scriptStep('Humanize',{time:4,detune:0,velocity:12})),
  program('Retrograde',scriptStep('Rotate notes',{target:3,amount:0,reverse:1})),
]
factoryPrograms[3]!.filter.every=2
factoryPrograms[3]!.filter.offset=2

function record(raw:unknown):raw is Record<string,unknown> {
  return !!raw&&typeof raw==='object'&&!Array.isArray(raw)
}
function readValues(data:unknown,fields:Record<string,Field>):Values {
  if(!record(data))throw Error('Expected a list of script controls.')
  const result=defaults(fields)
  for(const [key,number] of Object.entries(data)) {
    if(!Object.hasOwn(fields,key))throw Error('Unknown script control “'+key.slice(0,40)+'”.')
    const spec=fields[key]!
    if(typeof number!=='number'||!Number.isInteger(number)||number<spec.min||number>spec.max)
      throw Error(spec.label+' must be an integer between '+spec.min+' and '+spec.max+'.')
    result[key]=number
  }
  return result
}
export function readScript(raw:unknown):Script {
  if(!record(raw)||raw.version!==1||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>80||!Array.isArray(raw.steps))
    throw Error('Choose an Orion Piano roll script (version 1).')
  if(!raw.steps.length||raw.steps.length>maxSteps)throw Error('A script needs 1–12 operations.')
  if(typeof raw.seed!=='number'||!Number.isInteger(raw.seed)||raw.seed<0||raw.seed>maxSeed)throw Error('Invalid variation seed.')
  const steps=raw.steps.map(row=>{
    if(!record(row)||typeof row.tool!=='string'||!Object.hasOwn(scriptFields,row.tool))throw Error('Unknown script operation.')
    if(row.bypass!==undefined&&typeof row.bypass!=='boolean')throw Error('Invalid bypass setting.')
    const tool=row.tool as ScriptTool
    return {tool,bypass:!!row.bypass,values:readValues(row.values??{},scriptFields[tool])}
  })
  return {version:1,name:raw.name.trim(),seed:raw.seed,filter:readValues(raw.filter??{},condition),steps}
}
