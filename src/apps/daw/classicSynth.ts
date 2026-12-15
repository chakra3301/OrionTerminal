import { isLegacy, legacyControls, legacyCounts, legacyNames, legacyPatch, legacyScale } from './classicLegacy'
import { isBeepImage, type BeepImage } from './classicImage'
import { analogControls, analogCount, analogNames, analogPatch, analogScale, isAnalog } from './classicAnalog'
export const classicNames={boobass:'BooBass',sakura:'Sakura',toxic:'Toxic Biohazard',...analogNames,...legacyNames} as const
export type ClassicVoice=keyof typeof classicNames
export type ClassicParameter=`classic${number}`
export type ClassicPatch={
  kind:ClassicVoice; name:string; values:number[]
  spectra?:number[][] // 8 sets of 256 nonnegative harmonic amplitudes
  unassigned?:boolean // PoiZone destination selector -1, unused in old patches
  matrix?:number[][] // 8 source, target, amount triples
  image?:BeepImage
}
export function isClassic(s:string):s is ClassicVoice{return Object.hasOwn(classicNames,s)}
export function classicKind(name:string){
  return (Object.keys(classicNames) as ClassicVoice[]).find(k=>classicNames[k].toLowerCase()===name.toLowerCase())
}
export function isClassicParameter(s:string):s is ClassicParameter {
  return /^classic(0|[1-9]\d{0,2})$/.test(s)&&classicIndex(s as ClassicParameter)<340
}
export const classicIndex=(s:ClassicParameter)=>Number(s.slice(7))
export const classicCount=(voice:ClassicVoice)=>isLegacy(voice)?legacyCounts[voice]:isAnalog(voice)?analogCount[voice]:voice==='boobass'?3:voice==='sakura'?114:340
export const classicScale=(voice:ClassicVoice,i:number)=>{
  if(isLegacy(voice))return legacyScale(voice,i)
  if(isAnalog(voice))return analogScale(voice,i)
  if(voice==='sakura'){
    if(i===111)return 6
    if(i===112||i>=79&&i<111&&(i-79)%4===0)return 8
    if(i>=82&&i<=110&&(i-82)%4===0)return 14
  }
  if(voice==='toxic'){
    if(i>=296&&i<306)return [9,1,9,1,3,32,7,3,5,7][i-296]!
    if(i>=306&&i<314)return 32
    if(i===314||i===315)return 5
    if(i>=316&&i<324)return 14
    if(i>=324&&i<332)return 294
  }
  return 1
}
export function cloneClassic(p:ClassicPatch):ClassicPatch {
  return {...p,values:p.values.slice(),spectra:p.spectra?.map(a=>a.slice()),matrix:p.matrix?.map(a=>a.slice()),
    image:p.image&&{...p.image}}
}
const bounded=(n:unknown,min:number,max:number)=>typeof n==='number'&&n>=min&&n<=max
export function isClassicPatch(data:unknown,voice?:string):data is ClassicPatch {
  const p=data as ClassicPatch
  if(!p||typeof p.kind!=='string'||!isClassic(p.kind)||voice!==undefined&&voice!==p.kind||
    typeof p.name!=='string'||p.name.length>127||!Array.isArray(p.values)||p.values.length!==classicCount(p.kind)||
    !p.values.every(n=>bounded(n,0,1)))return false
  if(p.unassigned!==undefined&&(p.kind!=='poizone'||typeof p.unassigned!=='boolean'))return false
  if(p.kind==='beepmap'?!isBeepImage(p.image):p.image!==undefined)return false
  if(p.spectra!==undefined&&(p.kind!=='toxic'||!Array.isArray(p.spectra)||p.spectra.length!==8||
    !p.spectra.every(a=>Array.isArray(a)&&a.length===256&&a.every(v=>bounded(v,0,2)))))return false
  if(p.matrix!==undefined&&(p.kind!=='toxic'||!Array.isArray(p.matrix)||p.matrix.length!==8||
    !p.matrix.every(a=>Array.isArray(a)&&a.length===3&&Number.isInteger(a[0])&&bounded(a[0],0,14)&&
      Number.isInteger(a[1])&&bounded(a[1],-1,293)&&bounded(a[2],-100,100))))return false
  return true
}
export function defaultClassic(kind:ClassicVoice):ClassicPatch {
  if(isLegacy(kind))return legacyPatch(kind)
  if(isAnalog(kind))return analogPatch(kind)
  if(kind==='boobass')return {kind,name:'Studio bass',values:[.5,.5,.5]}
  const v=new Array<number>(classicCount(kind)).fill(0)
  if(kind==='sakura'){
    Object.assign(v,{0:.42,1:.5,2:0,3:1,4:1,5:.25,6:.955,8:.32,9:.43,11:.92,13:.42,14:.58,
      16:.16,17:.44,18:.5,19:.36,20:.18,22:1,24:.42,26:.16,27:.32,28:.12,29:.66,31:.2,
      32:.66,33:.2,34:.12,35:.72,37:1,38:.72,39:.75,40:.57,41:.68,42:.57,43:.38,
      55:1,56:1,57:1,58:1,63:1,64:.55,65:.62,66:.26,67:.23,68:.5,69:.41,70:1,
      71:.5,72:.35,73:.48,74:1,75:.36,76:.52,77:.47,111:3,113:.5})
    return {kind,name:'Cedar wire',values:v.map((x,i)=>x/classicScale(kind,i))}
  }
  Object.assign(v,{0:.45,2:.5,4:.75,5:1,8:.25,11:.5,13:.2,14:.2,15:.5,20:1,21:1,22:1,23:.5,
    25:1,97:.5,103:.68,295:.166667,297:1,299:1,301:8,314:1})
  v.fill(.5,31,49);v.fill(1,49,55);v.fill(1,61,67);v.fill(1,79,97)
  v.fill(.5,97,103);v.fill(.5,145,157);v.fill(.5,228,236)
  v.fill(1,306,314);v.fill(.5,332,340)
  return {kind,name:'Clear FM',values:v.map((x,i)=>x/classicScale(kind,i))}
}
export const classicControls:Record<ClassicVoice,Record<number,string>>={
  ...analogControls,...legacyControls,
  boobass:{0:'Bass',1:'Mid',2:'Treble'},
  sakura:{0:'Level',1:'Tune',4:'Brightness',5:'Color',6:'String 1 decay',7:'Phase 1',8:'Damp 1',9:'Sharp 1',29:'Cutoff',
    11:'String 2 decay',12:'Phase 2',13:'Damp 2',14:'Sharp 2',16:'Pluck',17:'Mix',18:'Spread',19:'Feedback',
    20:'Pickup',36:'Attack',37:'Decay',38:'Sustain',43:'Release',111:'Ratio',113:'Transpose'},
  toxic:{0:'Level',2:'Transpose',3:'Attack',4:'Decay',5:'Sustain',6:'Release',11:'Pitch',
    21:'Resonance',22:'Cutoff',300:'Filter',
    ...Object.fromEntries([
      [25,'Enable'],[31,'Coarse'],[37,'Fine'],[43,'Offset'],[61,'Strength'],[73,'Attack'],[79,'Decay'],[85,'Sustain'],
      [91,'Release'],[97,'Pan'],[103,'Level'],[306,'Wave'],
    ].flatMap(([offset,name])=>Array.from({length:6},(_,i)=>[Number(offset)+i,'Op '+(i+1)+' '+name]))),
    ...Object.fromEntries(Array.from({length:36},(_,i)=>[109+i,'FM '+(i%6+1)+' → '+(Math.floor(i/6)+1)])),
  },
}
export const supportsClassic=(voice:ClassicVoice,index:number)=>Object.hasOwn(classicControls[voice],index)
