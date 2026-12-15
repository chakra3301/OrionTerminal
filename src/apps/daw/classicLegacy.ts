import type { ClassicPatch } from './classicSynth'
import { beepPreset, beepPrograms } from './classicImage'

export const legacyNames={keplerexo:'Kepler Exo',simsynth:'SimSynth',plucked:'Plucked!',beepmap:'BeepMap'} as const
export type LegacyVoice=keyof typeof legacyNames
export const isLegacy=(name:string):name is LegacyVoice=>Object.hasOwn(legacyNames,name)
export const legacyCounts={keplerexo:167,simsynth:79,plucked:5,beepmap:8}
export function legacyUnits(k:LegacyVoice,i:number){
  if(k==='plucked'&&i<2)return 128
  if(k==='simsynth'){
    if(i===6||i===13||i===20)return i===20?.5:.4
    if(i===17)return 3
  }
  return 1
}
export function legacyScale(k:LegacyVoice,i:number){
  if(k==='beepmap')return i===0?9999:i===1?4095:i===7?255:1
  if(k==='simsynth')return i===6||i===13?4:i===20?5:1
  return legacyUnits(k,i)
}
const simSection=(i:number)=>{
  const n=1+i,a=i*7,b=59+4*i
  return {
    [a]:'Width '+n,[a+1]:'Coarse '+n,[a+2]:'Fine '+n,[a+3]:'Level '+n,[a+5]:'Pitch env '+n,
    [a+6]:'Shape '+n,[b]:'Osc '+n,[b+1]:'Osc '+n+' +12',[b+2]:'Osc '+n+' +24',[b+3]:'Warm '+n,
  }
}
export const legacyControls:Record<LegacyVoice,Record<number,string>>={
  beepmap:{0:'Frequency',1:'Length',2:'Scale',3:'Use blue',4:'Grainy',5:'Loop',6:'Widen',7:'Rows'},
  keplerexo:{
    0:'LFO A',5:'Width A',7:'Pulse A',8:'Saw A',9:'Sub A',10:'Sub level A',
    12:'Oscillator B',13:'Semi B',14:'Fine B',15:'Saw B',16:'Sub B',17:'Sub level B',26:'Pulse B',
    32:'Osc A',33:'Osc B',34:'Noise',37:'Cutoff',38:'Res',41:'Filter env',
    61:'Attack',62:'Decay',63:'Sustain',64:'Release',72:'Volume',74:'Pan',83:'Octave',
  },
  simsynth:{
    ...simSection(0),...simSection(1),...simSection(2),26:'Cutoff',27:'Emphasis',73:'Filter',
    35:'Attack',36:'Decay',37:'Sustain',38:'Release',39:'Volume',77:'Chorus',
  },
  plucked:{0:'Decay',1:'Color',2:'Normalize',3:'Gate',4:'Widen'},
}
const simRows=(i:number)=>[[i*7+6,i*7,i*7+1,i*7+2,i*7+3],[59+4*i,60+4*i,61+4*i,62+4*i,i*7+5]]
export const legacyPages={
  beepmap:{Map:[[],[]],Tone:[[0,1,7],[2,3,4,5,6]]},
  keplerexo:{
    'Osc A':[[7,8,9,5],[10,0,32,83]],
    'Osc B':[[12,26,15,16],[13,14,17,33]],
    Filter:[[37,38,41,34],[32,33,72,74]],
    Envelope:[[61,62,63,64],[37,38,72,74]],
  },
  simsynth:{
    'Osc 1':simRows(0),'Osc 2':simRows(1),'Osc 3':simRows(2),
    Envelope:[[35,36,37,38],[73,26,27,77,39]],
  },
  plucked:{String:[[0,1],[2,3,4]]},
}
export const legacySwitches={keplerexo:[7,8,9,12,15,16,26],simsynth:[59,60,61,62,63,64,65,66,67,68,69,70,73,77],plucked:[2,3,4],beepmap:[2,3,4,5,6]}
export const legacyPrograms={
  beepmap:beepPrograms,
  keplerexo:['Twin engine','Juno stars','Low octave','Brassy stack','Needle','Distant glow'],
  simsynth:['Two ramps','High tide','Hushed keys','Reed tone','Glass square','Blue air'],
  plucked:['Open string','Palm muted','Short harp','Marimba','Sub pluck','Wire pair'],
}
export function legacyPatch(kind:LegacyVoice,i=0):ClassicPatch{
  if(kind==='beepmap')return {kind,name:beepPrograms[i]??legacyNames.beepmap,image:{...beepPreset(i)},
    values:[2399/9999,511/4095,1,0,0,1,0,31/255]}
  const values=new Array<number>(legacyCounts[kind]).fill(0)
  if(kind==='keplerexo'){
    Object.assign(values,{3:1,5:.16,6:.5,7:1,8:1,10:.65,11:.5,12:1,13:.5,14:1/3,15:1,17:1,18:.5,
      26:1,32:.8,33:.26,37:.78,38:.15,40:1,49:1,61:.04,62:.48,63:.74,64:.31,67:1,71:1,
      72:.54,73:.75,74:.5,83:.5,86:.5,87:1,90:1},[
      {},{5:.24,9:1,10:.29,33:.4,61:.22,64:.48},{7:0,8:1,9:1,10:1,37:.44,38:.27,83:0,64:.085},
      {8:0,34:.05,37:.66,61:.19,64:.27},{5:.64,8:0,33:0,61:.005,62:.28,63:.05,64:.29},
      {7:0,34:.16,37:.61,61:.45,63:.72,64:.71},
    ][i])
  }else if(kind==='simsynth'){
    Object.assign(values,{0:.5,1:.5,2:.5,3:.8,4:.5,5:.5,6:.25,7:.5,8:.5,9:.54,10:.69,
      11:.5,12:.5,13:.25,14:.5,15:0,16:.5,17:.2,18:.5,19:.5,20:0,
      26:.8,28:.5,29:.5,36:.4,37:.76,38:.18,39:.72,59:1,63:1,73:1},[
      {},{2:.41,6:0,62:1,77:1,38:.3},{13:.5,7:.24,26:.47,36:.16,37:.17,38:.28},
      {0:.32,6:.5,63:0,35:.12,62:1},{60:1,67:1,13:.5,8:.25,7:.34,77:1},
      {6:.75,67:1,35:.29,38:.42,26:.53,77:1},
    ][i])
  }else {
    Object.assign(values,[[.7,.6,1,0,0],[.25,.28,1,1,0],[.53,.93,1,0,1],
      [.34,.02,1,0,0],[.73,.18,1,1,1],[1,.72,1,0,1]][i])
  }
  return {kind,values,name:legacyPrograms[kind][i]??legacyNames[kind]}
}
