export type TransistorParameter=`acid${number}`
export type AcidStep={pitch:number;gate:boolean;accent:boolean;slide:boolean}
export type BassPhrase={name:string;length:number;steps:AcidStep[];gate:number;swing:number}
export type BassTone={name:string;values:number[];saved?:number[]}
export type TransistorPatch={
  selected:number;sequencer:boolean;follow:boolean;engine:number
  programs:{tone:number;phrase:number;transpose:number}[]
  tones:Record<number,BassTone>
  phrases:Record<number,BassPhrase>
}

export const transistorNames=[
  'Tune','Wave','Cutoff','Filter tracking','Resonance','Envelope','Decay','Accent','Volume',
  'High pass','Min decay','Pulse width','LFO rate','Pulse LFO',
  'Reverb','Low cut','High cut','Predelay','Predelay feedback','Size','Diffusion','Decay time',
  'Damping','Stereo width','Dry','Early reflections','Wet','Distortion','Drive high pass',
  'Drive','Tone','Drive output','Delay','Sync','Echo level','Time','Right tap','Feedback',
  'Delay tone','Stereo','Smoothing',
]
export function isTransistorParameter(key:string):key is TransistorParameter {
  return /^acid(?:0|[1-9]\d?)$/.test(key)&&Number(key.slice(4))<transistorNames.length
}
export const transistorIndex=(key:TransistorParameter)=>Number(key.slice(4))

export function defaultBassTone():BassTone {
  return {name:'Resonant',values:[.5,1,.51,.5,.55,.62,.45,.68,.85,.39,.1,.17,.5,.1,0,
    .32,.73,.66,0,.46,.8,.25,.06,.48,.75,.35,.6,0,.15,.34,.82,.67,0,1,.43,.58,.08,.28,.58,.5,.11]}
}
export function defaultPhrase():BassPhrase {
  return {name:'',length:16,gate:.66,swing:0,steps:Array.from({length:16},()=>({pitch:60,gate:true,accent:false,slide:false}))}
}
export function defaultTransistor():TransistorPatch {
  const phrase=defaultPhrase()
  phrase.name='Underpass'
  for(const [i,n] of [48,48,60,55,-1,48,51,60,48,48,55,72,63,-1,60,55].entries())
    phrase.steps[i]={pitch:n<0?60:n,gate:n>=0,accent:i%3===0,slide:[2,7,10].includes(i)}
  return {selected:60,sequencer:false,follow:true,engine:1,
    programs:Array.from({length:128},(_,i)=>({tone:i,phrase:i,transpose:0})),
    tones:{60:defaultBassTone()},phrases:{60:phrase}}
}

export function transistorTone(p:TransistorPatch,key=p.selected) {
  return p.tones[p.programs[key]!.tone]??defaultBassTone()
}
export function transistorValues(p:TransistorPatch) {
  const tone=p.tones[p.programs[p.selected]!.tone]??=defaultBassTone()
  tone.saved??=tone.values.slice()
  return tone.values
}
export function cloneTransistor(p:TransistorPatch):TransistorPatch {
  return {...p,programs:p.programs.map(row=>({...row})),
    tones:Object.fromEntries(Object.entries(p.tones).map(([i,t])=>[i,{...t,values:t.values.slice(),saved:t.saved?.slice()}])),
    phrases:Object.fromEntries(Object.entries(p.phrases).map(([i,s])=>[i,{...s,steps:s.steps.map(k=>({...k}))}]))}
}

const unit=(x:number)=>Number.isFinite(x)&&x>=0&&x<=1
const slot=(x:number)=>Number.isInteger(x)&&x>=0&&x<128
const name=(s:string)=>typeof s==='string'&&s.length<=96&&!/[\x00-\x1f]/.test(s)
const values=(v:number[])=>Array.isArray(v)&&v.length===transistorNames.length&&v.every(unit)
function bank<T>(rows:Record<number,T>,valid:(row:T)=>boolean){
  return !!rows&&typeof rows==='object'&&!Array.isArray(rows)&&Object.entries(rows).every(([id,row])=>
    String(Number(id))===id&&slot(Number(id))&&!!row&&valid(row))
}
export function isTransistorPatch(value:unknown):value is TransistorPatch {
  const p=value as TransistorPatch
  return !!p&&slot(p.selected)&&typeof p.sequencer==='boolean'&&typeof p.follow==='boolean'&&
    Number.isInteger(p.engine)&&p.engine>=0&&p.engine<=2&&Array.isArray(p.programs)&&p.programs.length===128&&
    p.programs.every(k=>!!k&&slot(k.tone)&&slot(k.phrase)&&Number.isInteger(k.transpose)&&Math.abs(k.transpose)<=127)&&
    bank(p.tones,t=>name(t.name)&&values(t.values)&&(t.saved===undefined||values(t.saved)))&&
    bank(p.phrases,s=>name(s.name)&&Number.isInteger(s.length)&&s.length>0&&s.length<=16&&unit(s.gate)&&unit(s.swing)&&
      Array.isArray(s.steps)&&s.steps.length===16&&s.steps.every(x=>!!x&&slot(x.pitch)&&typeof x.gate==='boolean'&&
      typeof x.slide==='boolean'&&typeof x.accent==='boolean'))
}

export const bassPresets=['Resonant','Flicker','Dry square','Low current','Envelope snap','Metal pipe','Acid rain','Shadow steps']
export function bassPreset(index:number):BassTone {
  const tone=defaultBassTone()
  tone.name=bassPresets[index]??bassPresets[0]!
  const variations:Record<number,number>[]=[
    {},
    {1:.68,2:.68,4:.72,5:.7,6:.18,7:.93,32:1,33:1,34:.29,35:.44,37:.33},
    {1:0,2:.79,4:.31,5:.08,8:.62,9:.22,11:.14},
    {0:0,1:.36,2:.52,4:.28,5:.35,6:.74,8:.81,9:.05,11:.5},
    {1:.91,2:.34,4:.66,5:.97,6:.14,7:.96,8:.78},
    {1:.85,2:.56,4:.81,5:.68,27:1,28:.25,29:.51,30:.64,31:.78},
    {1:1,2:.6,4:.7,5:.64,6:.21,14:1,15:.36,21:.57,24:.99,26:.52,32:1,34:.42,35:.45,37:.32},
    {1:.09,2:.45,4:.55,5:.66,6:.73,11:.5,12:.27,13:.42,32:1,34:.75,35:.33,36:.31,37:.4},
  ]
  Object.assign(tone.values,variations[index]??{})
  return tone
}
