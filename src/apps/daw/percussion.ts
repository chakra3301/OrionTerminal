// Drum synth states contain numeric controls, key assignments and short
// labels only. Samples and native plugin code are never loaded from them.
export const percussionNames={
  drumpad:'Drumpad',bassdrum:'BassDrum',drumsynth:'Fruity DrumSynth Live',
  fruitkick:'Fruit Kick',drumaxx:'Drumaxx',
} as const
export type PercussionVoice=keyof typeof percussionNames
export type PercussionParameter=`perc${number}`
export type PercussionPad={
  name:string;key:number;values:number[]
  level?:number;pan?:number;mute?:boolean;solo?:boolean;group?:number;out?:number
}
export type PercussionPatch={
  kind:PercussionVoice;name:string;values:number[]
  pads?:PercussionPad[];selected?:number;auto?:boolean
  noise?:string
  // A kit can retain up to sixteen 16-row patterns with 64 steps per row.
  patterns?:{key:number;steps:number;data:string}[]
}
export function isPercussion(voice:string):voice is PercussionVoice{return Object.hasOwn(percussionNames,voice)}
export function percussionKind(name:string):PercussionVoice|undefined {
  return (Object.keys(percussionNames) as PercussionVoice[]).find(k=>percussionNames[k].toLowerCase()===name.toLowerCase())
}

const padNames=[
  'Noise reset','Filter reset','Mallet level','Mallet decay','Noise','Noise phase',
  'Skin decay','Cutoff','Tension','Phase','Material','Size','Shape','Low freq','Low Q',
  'Sine freq','Sine decay','Sine level','Mid freq','Mid level','Mid Q','Freq mod','Level mod',
  'Sweep time','High freq','High level','High Q','Lo-fi','Hold','Pitch',
  'Target 1','Target 2','Target 3','Target 4','Depth 1','Depth 2','Depth 3','Depth 4',
]
const liveNames=[
  'Level','Pan','Tone','Harmonics','Osc 1 freq','Bandwidth','Sweep','Decay','Osc 1 level',
  'Shape','Osc 2 freq','Bandwidth','Attack','Decay','Osc 2 level','Wave','Wave pitch','Wave mix',
  'Repeats','Rate','Repeat fade','Release','Invert','Click','Voice','Vel → F1','Vel → L1','Vel → F2',
  'Vel → L2','Vel → pitch','Vel → tone','Vel → harm','Noise band','Ring','Morph key','Send level','Send track','Morph',
]
export const percussionControls:Record<PercussionVoice,string[]>={
  drumpad:padNames,drumaxx:padNames,drumsynth:liveNames,
  bassdrum:['Level','Ratio','Duration','Body','Drive','Attack','Base','Peak','Slide','Sub base','Sub peak','Sub slide',
    'Sub phase','Click cut','Click freq','Click level','Noise attack','Noise decay','Sustain','Start','Noise pitch','Mix','Filter'],
  fruitkick:['Start','End','Pitch drop','Decay','Click','Drive'],
}

// Parameter identifiers include the physical pad, independent of the
// editor's selected sound and the pad's remappable MIDI note.
const count=(kind:PercussionVoice)=>kind==='drumsynth'?120:kind==='drumaxx'?16:1
export const percussionIndex=(s:PercussionParameter)=>Number(s.slice(4))
export function isPercussionParameter(s:string):s is PercussionParameter {
  if(!/^perc(0|[1-9]\d{0,3})$/.test(s))return false
  const n=Number(s.slice(4))
  return n<64*120&&n%64<38
}
export function supportsPercussion(kind:PercussionVoice,index:number){
  return index>=0&&index<64*count(kind)&&index%64<percussionControls[kind].length
}
export function percussionValues(p:PercussionPatch,index:number){
  return p.pads?.[Math.floor(index/64)]?.values??p.values
}

export const fruitLimits=[[ -2400,3600],[-1200,1200],[0,256],[0,256],[0,64],[0,128]] as const
export const liveLimits=[
  [0,128],[-64,64],[-50,50],[-50,50],[0,1000],[0,127],[0,127],[0,127],[0,127],
  [0,127],[0,1000],[0,127],[0,127],[0,127],[0,127],[-1,17],[-50,50],[0,127],
  [0,100],[0,127],[0,127],[0,127],[0,1],[0,100],[0,5],[-50,50],[-50,50],[-50,50],
  [-50,50],[-50,50],[-50,50],[-50,50],[0,1],[0,127],[0,119],[0,128],[-1,125],[0,128],
] as const
export function controlScale(kind:PercussionVoice,i:number):readonly [number,number]|undefined {
  if(kind==='drumsynth')return liveLimits[i]
  if(kind==='fruitkick')return fruitLimits[i]
  if((kind==='drumpad'||kind==='drumaxx')&&i>=30&&i<=33)return [0,28]
}
export function normalizePercussion(kind:PercussionVoice,i:number,v:number){
  const range=controlScale(kind,i)
  if(range)v=(v-range[0])/(range[1]-range[0])
  return Math.min(1,Math.max(0,v))
}
export function rawPercussion(kind:PercussionVoice,i:number,v:number){
  const range=controlScale(kind,i)
  return range?Math.round(range[0]+v*(range[1]-range[0])):v
}
const native=(kind:PercussionVoice,v:number[])=>v.map((x,i)=>normalizePercussion(kind,i,x))

export function padPreset(which=0) {
  const values=[1,0,.68,.28,0,.4,.68,.42,.41,.56,.52,.66,1,0,0,.5,.5,0,.45,.52,.34,.5,.5,.53,.88,.51,.12,0,1,.5,
    0,0,0,0,0,0,0,0]
  if(which===1)Object.assign(values,{2:.68,3:.63,4:.84,6:.75,7:.72,8:.54,10:.33,11:.3,13:.27,19:.71,29:.57})
  if(which===2||which===3)Object.assign(values,{2:which===2?.66:.54,3:which===2?.22:.66,4:1,6:which===2?.6:.81,7:1,8:.96,11:.13,13:.66,24:.88,29:.5})
  if(which===4)Object.assign(values,{2:.58,3:.38,4:.12,6:.78,7:.76,8:.65,9:.29,10:.44,11:.4,18:.37,19:.72,29:.56})
  if(which===5)Object.assign(values,{2:.48,3:.78,4:.93,6:.9,7:1,8:.94,9:.96,10:.86,11:.16,13:.58,29:.46})
  return values
}
const keys=[36,38,42,46,49,37,50,47,43,57,39,51,54,56,60,62]
export const padLabels=['Core kick','Tight snare','Closed hat','Open hat','Floor tom','Ride']
export function padForKey(key:number) {
  if(key===42||key===44)return 2
  if(key===46)return 3
  if(key>=49&&[49,51,52,53,55,57,59].includes(key))return 5
  if(key>=37&&key<=40)return 1
  if(key===36||key===35)return 0
  return 4
}
export function livePreset(key:number,which=padForKey(key)) {
  const v=[87,0,0,0,315,60,28,74,101,0,500,0,0,42,0,-1,0,0,1,28,22,100,0,0,1,0,0,0,0,0,0,0,0,0,key,0,-1,0]
  if(which===1)Object.assign(v,{4:445,5:32,6:20,7:49,8:72,10:725,11:106,13:54,14:93})
  if(which===2||which===3||which===5)Object.assign(v,{4:855,5:94,7:which===2?23:58,8:37,10:916,11:112,13:which===2?30:which===3?69:96,14:79,32:1})
  if(which===4)Object.assign(v,{4:Math.max(60,Math.min(880,370+(key-43)*8)),5:32,6:18,7:63,8:77})
  return native('drumsynth',v)
}
export function defaultPercussion(kind:PercussionVoice):PercussionPatch {
  if(kind==='drumpad')return {kind,name:padLabels[0]!,values:padPreset()}
  if(kind==='bassdrum')return {kind,name:'Sub pulse',values:[.50,.5,.58,.6,.18,0,.33,.37,.28,.5,.5,.5,.5,1,.22,.12,.35,.4,.6,.5,.5,.12,.95]}
  if(kind==='fruitkick')return {kind,name:'Deep fall',values:native(kind,[0,-600,47,115,16,0])}
  const pads=Array.from({length:count(kind)},(_,i)=>{
    const key=kind==='drumaxx'?keys[i]!:i
    const which=key===60?0:padForKey(key)
    return {name:padLabels[which]!,key,level:kind==='drumaxx'?.92:undefined,values:kind==='drumaxx'?padPreset(which):livePreset(key,which)}
  })
  return {kind,name:kind==='drumaxx'?'Wire kit':'Chromatic drums',
    values:kind==='drumaxx'?[0,.86,0,0,.5,.5,.5,.5,.5,.5,.5,.5,0,0,.5,0]:[],pads,selected:kind==='drumaxx'?0:36}
}
export function clonePercussion(p:PercussionPatch):PercussionPatch {
  return {...p,values:p.values.slice(),pads:p.pads?.map(a=>({...a,values:a.values.slice()})),patterns:p.patterns?.map(x=>({...x}))}
}
const unit=(n:unknown)=>typeof n==='number'&&n>=0&&n<=1
const integer=(n:unknown,end:number)=>Number.isInteger(n)&&(n as number)>=0&&(n as number)<end
const label=(s:unknown)=>typeof s==='string'&&s.length<=255
const controls=(v:unknown,n:number)=>Array.isArray(v)&&v.length===n&&v.every(unit)
export function isPercussionPatch(data:unknown,voice?:string):data is PercussionPatch {
  const p=data as PercussionPatch
  if(!p||typeof p.kind!=='string'||!isPercussion(p.kind)||voice!==undefined&&voice!==p.kind||!label(p.name))return false
  if((p.auto!==undefined&&typeof p.auto!=='boolean')||
    p.noise!==undefined&&(!label(p.noise)||!/^[- A-Za-z0-9_]{1,120}\.wav$/i.test(p.noise)))return false
  const n=count(p.kind)
  if(p.selected!==undefined&&!integer(p.selected,n))return false
  if(p.patterns!==undefined&&(p.kind!=='drumaxx'||!Array.isArray(p.patterns)||p.patterns.length!==16||
    !p.patterns.every(x=>x&&integer(x.key,128)&&integer(x.steps,65)&&typeof x.data==='string'&&
      x.data.length===1368&&/^[A-Za-z0-9+/]{1366}==$/.test(x.data))))return false
  if(!controls(p.values,n===1?percussionControls[p.kind].length:p.kind==='drumaxx'?16:0))return false
  if(n===1)return p.pads===undefined
  return Array.isArray(p.pads)&&p.pads.length===n&&p.pads.every((a,i)=>a&&label(a.name)&&integer(a.key,128)&&
    (p.kind!=='drumsynth'||a.key===i)&&controls(a.values,38)&&
    (a.level===undefined||unit(a.level))&&(a.pan===undefined||unit(a.pan))&&
    (a.mute===undefined||typeof a.mute==='boolean')&&(a.solo===undefined||typeof a.solo==='boolean')&&
    (a.group===undefined||integer(a.group,16))&&(a.out===undefined||integer(a.out,128)))
}
