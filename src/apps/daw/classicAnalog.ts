import type { ClassicPatch } from './classicSynth'

export const analogNames={kepler:'Kepler',poizone:'PoiZone',sawer:'Sawer'} as const
export type AnalogVoice=keyof typeof analogNames
export const isAnalog=(s:string):s is AnalogVoice=>Object.hasOwn(analogNames,s)
export const analogCount={kepler:39,poizone:81,sawer:96}
export function analogScale(voice:AnalogVoice,i:number){
  if(voice==='poizone'&&i>=75)return [3,23,4,11,4,9][i-75]!
  if(voice==='sawer'){
    if(i>=74&&i<77)return [6,5,12][i-74]!
    if(i>=84&&i<90)return 53
    if(i>=90&&i<96)return 18
  }
  return 1
}
export const analogControls:Record<AnalogVoice,Record<number,string>>={
  kepler:{
    11:'Width',13:'Pulse',14:'Saw',15:'Sub',16:'Sub level',17:'Noise',18:'High pass',19:'Cutoff',
    20:'Res',21:'Invert',22:'Envelope',23:'LFO depth',24:'Key track',25:'Gate',26:'Attack',
    27:'Decay',28:'Sustain',29:'Release',30:'Chorus',32:'Tune',33:'Level',
  },
  poizone:{
    0:'Pulse A',1:'Width A',4:'Pulse B',5:'Width B',6:'Pitch B',7:'Fine B',8:'Balance',9:'Noise',
    10:'Color',15:'Level',16:'Fine',17:'Tune',18:'Cutoff',19:'Res',22:'Attack',23:'Decay',24:'Sustain',25:'Release',
    31:'Delay',32:'Left',33:'Right',34:'Feedback',35:'Mod',36:'High pass',37:'Low pass',38:'Wet',
  },
  sawer:{
    0:'Level',2:'Attack',3:'Decay',4:'Sustain',5:'Release',6:'Tune',7:'Fine',14:'Saw level',
    15:'Spread',17:'Balance',18:'Sub tune',31:'High pass',32:'Attack',33:'Decay',34:'Sustain',
    36:'Cutoff',37:'Res',39:'Envelope',
  },
}
export const analogPages={
  kepler:{
    Oscillator:[[13,14,15,16,17],[11,32,30,33]],
    Filter:[[18,19,20,21],[22,23,24,33]],
    Envelope:[[26,27,28,29],[25,21,22,33]],
  },
  poizone:{
    Oscillators:[[0,1,4,5],[6,7,8,9]],
    Filter:[[10,18,19,16,17],[15,6,8,9]],
    Envelope:[[22,23,24,25],[17,16,18,15]],
    Delay:[[31,32,33,34],[35,36,37,38]],
  },
  sawer:{
    Oscillator:[[6,7,17,18],[14,15,36,0]],
    Filter:[[31,36,37,39],[32,33,34,0]],
    Envelope:[[2,3,4,5],[6,36,37,0]],
  },
}
export const analogSwitches={kepler:[13,14,15,21,25],poizone:[0,4,31],sawer:[]}
export const analogPresets={
  kepler:['Silver pulse','Sub desk','Glassy keys','Neon strings','Saw chorus','Slow brass'],
  poizone:['Two steps','Rooftop','Twin peaks','Stutters','Tilted saw','Glass edge'],
  sawer:['Voltage','Sync drift','Sub spring','Plucked saw','Hot wire','Long cloud'],
}
export function setAnalogPreset(p:ClassicPatch,kind:AnalogVoice,i:number){
  const data=kind==='kepler'?[
    {13:0,15:1,16:1,17:.04,19:.33,20:.3,22:.58,24:.37,25:0,26:0,27:.32,28:.47,29:.2,30:0,32:0},
    {11:.54,14:0,19:.65,20:.16,22:.38,25:0,26:.03,27:.37,28:.16,29:.29,30:.66},
    {11:.27,16:.29,17:.09,19:.59,20:.22,25:0,26:.27,27:.47,28:.63,29:.4,30:1},
    {13:0,15:0,19:.59,20:.48,21:0,22:.32,23:.2,30:.66},
    {11:.3,17:.19,19:.29,20:.37,22:.6,25:0,26:.32,27:.36,28:.73,29:.34,30:.33},
  ]:kind==='poizone'?[
    {0:0,5:.5,6:.75,8:.5,18:.65,19:.55,25:.25},
    {5:.3,6:.646,7:.21,9:.08,16:.46,18:.57,19:.31,22:.18,25:.24},
    {6:.375,8:.84,18:.61,23:.29,24:.07,25:.15},
    {0:0,4:0,6:.5,7:.22,8:.45,18:.54,19:.57,25:.31},
    {1:.21,4:0,6:.75,8:.72,9:.04,18:.91,22:.08,25:.32},
  ]:[
    {15:.36,17:.68,18:.52,36:.7,5:.33},
    {6:.25,36:.52,37:.54,17:.79,18:.24,5:.23},
    {36:.84,37:.42,3:.27,4:.05,5:.15},
    {36:.66,37:.74,17:.19,31:.23,2:.12,5:.34},
    {2:.24,3:.45,4:.62,5:.48,36:.59,17:.5,18:.518},
  ]
  Object.assign(p.values,data[i-1])
}
export function analogPatch(kind:AnalogVoice):ClassicPatch {
  const values=new Array<number>(analogCount[kind]).fill(0)
  if(kind==='kepler'){
    Object.assign(values,{1:.5,2:.5,6:1,7:.45,8:1,10:.28,12:.5,13:1,14:1,15:1,
      16:.8,17:.15,18:.15,19:.48,20:.31,22:.4,23:.1,24:.8,25:1,26:.18,27:.48,28:.125,
      30:.33,32:.5,33:.5,37:1,38:.5})
    return {kind,name:'Silver pulse',values}
  }
  if(kind==='poizone'){
    Object.assign(values,{0:1,1:1,2:1,4:1,5:.9,6:.5,8:.5,10:.75,12:.94,13:.3,14:1,15:.55,
      16:.5,17:.51,18:.8,20:.65,23:.75,24:1,26:.5,28:.2,31:1,32:.42,33:.39,
      34:.5,35:.3,37:1,38:.5,40:.5,41:.5,42:.4,68:.5,72:1,76:11,77:1})
  }else{
    Object.assign(values,{0:.45,1:.5,3:1,4:1,6:.5,7:.5,14:.85,15:.25,17:1,18:.5,19:1,
      21:1,25:1,27:.27,28:.44,29:1,33:.5,35:1,36:.65,39:.75,42:.95,47:1,
      48:.5,49:.25,50:.3,52:.32,56:.48,57:1,58:.4,59:.23,60:.27,61:.37,63:.65,64:.5,
      66:.5,67:.5,68:.5,69:.5,72:.5,74:1,75:1,76:2,78:.5,79:.5,80:.5,81:.5,82:.5,83:.5})
  }
  return {kind,name:kind==='poizone'?'Two steps':'Voltage',values:values.map((x,i)=>x/analogScale(kind,i))}
}
