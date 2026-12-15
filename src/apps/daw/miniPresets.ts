import { defaultMini } from './mini'

export type MiniPreset={name:string;values:number[]}
export const miniPresetKey='orion.daw.mini.presets.v1'

export function miniPresets(raw:string|null):MiniPreset[] {
  if(!raw||raw.length>1024*1024)return []
  try{
    const a=JSON.parse(raw)
    if(!Array.isArray(a))return []
    return a.filter((r:MiniPreset)=>r&&typeof r.name==='string'&&r.name.length<=120&&
      Array.isArray(r.values)&&r.values.length===43&&r.values.every(v=>v>=0&&v<=1&&Number.isFinite(v))).slice(0,96)
  }catch{return []}
}

function patch(name:string,wave:number,modifier:number,cutoff:number,q:number,volume:number[],
  amount=.5,filter=[0,.4,.35,.28],other:Record<number,number>={}):MiniPreset {
  const values=defaultMini.slice()
  values[5]=wave/9
  values[6]=modifier
  values[8]=cutoff
  values[9]=q
  values.splice(12,5,...filter,amount)
  values.splice(21,4,...volume)
  Object.assign(values,other)
  return {name,values}
}

export const miniFactory:MiniPreset[]=[
  {name:'Init · Saw',values:defaultMini.slice()},
  patch('Bass · Low orbit',8,.08,.33,.22,[.04,.43,.74,.18],.652,[0,.26,.09,.2],{0:.5,1:0,2:.55,10:.37,25:1,26:.19}),
  patch('Bass · Amber line',0,.36,.31,.69,[.03,.37,.41,.25],.752,[0,.31,.04,.13],{0:1,2:.6,10:.55,25:1,26:.28}),
  patch('Bass · Analog pulse',2,.48,.46,.4,[.02,.33,.68,.22],.69,[0,.33,.03,.18],{1:0,10:.65,18:1,19:.48,20:.6,25:1,26:.18}),
  patch('Bass · Rubber band',4,.5,.41,.51,[.015,.32,.15,.25],.795,[.16,.24,.04,.15],{1:0,4:.4,10:.65,33:1,36:.15}),
  patch('Keys · Cobalt tines',6,.335,.79,.15,[.024,.49,.05,.52],.62,[0,.33,.05,.2],{10:.32,11:.15,33:1,34:.18,35:.25,36:.38}),
  patch('Keys · City lights',3,.75,.5,.24,[.14,.46,.19,.45],.65,[.07,.41,.19,.3],{10:.57,28:1,29:.675,30:.47,31:.58,32:.44}),
  patch('Keys · Early radio',1,.5,.455,.09,[.13,.6,.32,.41],.6,[0,.37,.3,.3],{7:.1,10:.65,25:1,26:.13,27:.32,37:1,38:.21,39:.56,40:.32,41:.42,42:.35}),
  patch('Lead · Fluorescent',5,.287,.74,.31,[.06,.5,.77,.28],.61,[.04,.5,.14,.35],{0:1,2:.64,4:.32,10:.34,28:1,29:.79,30:.5,32:.32}),
  patch('Lead · Whistle',2,.29,.37,.2,[.145,.51,.77,.4],.55,[.26,.33,.25,.26],{0:1,2:.49,7:.08,10:.96,18:.5,19:.19,20:.552}),
  patch('Lead · Circuit',7,.365,.69,.32,[.03,.27,.5,.32],.59,[0,.37,.08,.28],{0:.5,2:.61,18:1,19:.47,20:.69,28:1,29:.34,30:.58,31:.83,32:.45}),
  patch('Pluck · Glass steps',6,.675,.73,.08,[.06,.395,0,.47],.61,[.04,.26,.1,.38],{28:1,29:.715,30:.66,31:.64,32:.45}),
  patch('Pluck · Octaves',1,1,.285,.27,[.02,.43,.03,.41],.797,[.1,.31,.02,.34],{10:.54,11:.16,28:1,29:.49,30:.51,32:.47}),
  patch('Pad · Outer ring',5,.14,.429,.26,[.389,.61,.73,.86],.684,[.46,.66,.67,.72],{7:.09,10:.26,19:.76,20:.565,33:1,34:.22,35:.38,36:.43}),
  patch('Pad · Violet dusk',9,.32,.54,.24,[.31,.66,.62,.81],.62,[.34,.64,.35,.77],{10:.4,37:1,38:.16,39:.61,40:.32,41:.45,42:.49}),
  patch('Pad · Dark mirror',8,.44,.571,.39,[.252,.65,.67,.66],.358,[.32,.69,.13,.69],{18:.5,19:.72,20:.555,28:1,29:1,30:.4,31:.57,32:.41}),
  patch('Seq · Underpass',1,.51,.41,.55,[.058,.53,.65,.32],.73,[.05,.37,.14,.36],{17:.5,18:0,19:.24,20:.35,28:1,29:.72,30:.64,32:.43}),
  patch('Seq · Clockwork',3,.792,.6,.48,[.018,.31,.24,.41],.65,[0,.33,.1,.22],{17:1,18:1,19:.04,20:.66,25:1,26:.19,27:.29}),
  patch('FX · Horizon',2,0,.59,.59,[.43,.6,.66,.72],.72,[.61,.41,.17,.53],{7:.8,37:1,38:.2,39:.6,40:.18,41:.5,42:.63}),
  patch('FX · Farthest moon',6,.867,.66,.3,[.07,.69,.14,.79],.39,[.28,.35,.24,.58],{18:1,19:.62,20:.8,28:1,29:.7,30:.71,32:.51}),
]
