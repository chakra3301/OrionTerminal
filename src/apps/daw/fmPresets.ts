import { defaultFm, fmOperator, fmPatch, fmWaveform, isFmSettings, type FmOperator, type FmSettings, type FmRoute } from './fm'

const op=fmOperator
const pluck=(ratio:number,output:number,decay:number,extra:Partial<FmOperator>={})=>
  op(ratio,output,{decay,sustain:0,release:.08,...extra})
const pad=(ratio:number,output:number,pan:number,extra:Partial<FmOperator>={})=>
  op(ratio,output,{attack:.31,decay:2.5,sustain:.78,release:1,pan,...extra})
const glass=fmWaveform('Sine').map(v=>.7*v+.3*Math.sin(v*6))
const bass={filter:'lowpass' as const,cutoff:1100,sweep:2.5,fall:.24,drive:.12}
const space={unison:2,detune:5,width:.74,phaseRandom:.09}
export const fmPresets:Record<string,FmSettings>={
  'Porcelain keys':defaultFm,
  'Init · Sine':fmPatch([op(1,1)]),
  'Keys · Velvet':fmPatch([
    op(1,.86,{decay:3,sustain:.24}),op(1,.42,{fine:-5,decay:2,sustain:.45}),
    pluck(2,0,.68),pluck(4,.08,.5),pluck(11,0,.08),
  ],[[3,1,.24],[3,2,.26],[5,3,.15],[5,4,.5]],{filter:'lowpass',cutoff:5500}),
  'Keys · Reed organ':fmPatch([
    op(1,.9),op(2,.45,{fine:1}),op(3,.31,{pan:-.33}),op(4,.21,{pan:.33}),
    op(6,.11,{fine:-2}),op(8,.16,{fine:1}),
  ],[[2,1,.14],[3,2,-.13],[5,5,.08]],{...space,drive:.07}),
  'Keys · Celeste':fmPatch([
    pluck(1,1,1.57),pluck(5.37,0,.32),pluck(2,.24,.85,{fine:-6}),
    pluck(3.11,0,.31),pluck(7,.14,.13),pluck(13,0,.042),
  ],[[2,1,.31],[4,3,.39],[6,5,.2]],{...space,detune:2}),
  'Bass · Rubber':fmPatch([
    op(.5,1,{wave:'Triangle'}),op(.5,.4,{wave:'Square'}),pluck(1,0,.32),
    op(1,0,{decay:.38,sustain:.22}),
  ],[[3,1,.51],[3,2,.33],[4,3,.21],[4,4,.13]],bass),
  'Bass · Coil':fmPatch([
    op(.5,1),op(1,.3,{wave:'Fold'}),op(1,0,{decay:1.1,sustain:.09}),
    op(.5,0,{wave:'Saw'}),pluck(3,.05,.16),pluck(5,0,.09),
  ],[[3,1,.39],[4,3,.23],[3,2,-.33],[6,5,.42]],{...bass,drive:.42,cutoff:650}),
  'Bass · Sub':fmPatch([
    op(.5,.9),op(1,.18),pluck(.5,0,.13),
  ],[[3,1,.35],[3,2,.14]],{...bass,cutoff:430,sweep:1.6}),
  'Lead · Neon':fmPatch([
    op(1,.8,{wave:'Saw'}),op(2,0,{wave:'Triangle'}),op(.5,.65,{wave:'Pulse'}),op(.5,0),
  ],[[2,1,.18],[4,3,.32]],{...space,filter:'lowpass',cutoff:4400,sweep:2.5,fall:.28,resonance:1.4}),
  'Lead · Folded glass':fmPatch([
    op(1,1,{wave:'Draw',points:glass}),op(2,0,{decay:.21,sustain:.38}),op(3,.25,{attack:.013}),op(.5,0),
  ],[[2,1,.34],[4,2,.29],[4,3,-.21]],{...space,detune:7}),
  'Lead · Wire':fmPatch([
    op(1,.86,{wave:'Half'}),op(.5,.62),op(1,0),pluck(4,0,.11),op(1,0,{fixed:true,frequency:5.3}),
  ],[[3,1,.51],[4,3,.75],[1,3,.12],[5,2,.21]],{drive:.1,filter:'lowpass',cutoff:4300}),
  'Pad · Daybreak':fmPatch([
    pad(1,.83,-.4,{wave:'Triangle'}),pad(1,.7,.35,{fine:7}),pad(.5,.45,0),
    pad(2,.17,.21,{attack:.68}),pad(3,0,0,{attack:1.1}),pad(.5,0,0,{fixed:true,frequency:.5}),
  ],[[4,1,.23],[5,2,.28],[6,4,.67]],{...space,unison:3,detune:6,filter:'lowpass',cutoff:6200,sweep:-3,fall:4}),
  'Pad · Haze':fmPatch([
    pad(1,.8,-.25,{wave:'Saw'}),pad(1.5,.57,.12,{wave:'Triangle'}),pad(2,.25,.22,{wave:'Saw'}),
    pad(.5,.66,.15),pad(.5,0,0,{attack:.9}),
  ],[[5,1,.11],[5,2,.25],[5,3,.18]],{...space,filter:'lowpass',cutoff:2900,sweep:-2.8,fall:3.5,resonance:1.66}),
  'Pad · Ice cave':fmPatch([
    pad(1,.92,-.4),pad(1,.7,.42,{fine:-6}),pad(2.01,.14,.28),pad(2.99,0,0),
    pad(7.02,0,0),pad(1,0,0,{fixed:true,frequency:3.6}),
  ],[[4,1,.26],[5,2,.19],[6,4,.49],[6,5,-.52]],{...space,filter:'highpass',cutoff:230,phaseRandom:.33}),
  'Pluck · Rosewood':fmPatch([
    pluck(1,1,1.04),pluck(4,0,.11),pluck(3,.16,.26),pluck(5.98,0,.085),
  ],[[2,1,.27],[4,3,.33]],{filter:'lowpass',cutoff:2900,sweep:2,fall:.23}),
  'Pluck · Harp':fmPatch([
    pluck(1,.9,2.4,{wave:'Triangle'}),pluck(1,.35,1.8,{fine:6}),pluck(2,.22,.85),pluck(4,0,.34),pluck(8,0,.18),
  ],[[4,1,.23],[4,2,.21],[5,3,.24]],{...space,detune:1.7}),
  'Bell · Temple':fmPatch([
    pluck(.5,.61,4.5),pluck(1.414,0,1.8),pluck(1,.43,3.1,{pan:.27}),pluck(2.72,0,2.25),
    pluck(2.13,.26,1.8,{pan:-.35}),pluck(6.14,0,.73),
  ],[[2,1,.37],[4,3,.44],[6,5,.29]],{...space,detune:1.26}),
  'Percussion · Alloy':fmPatch([
    pluck(2.11,.69,.4),pluck(3.68,.41,.53),pluck(5.81,.26,.25),pluck(4.97,0,.35),
    pluck(8.23,0,.27),pluck(1,0,.42,{fixed:true,frequency:1963}),
  ],[[4,1,.71],[5,2,.54],[6,3,.44],[4,4,.34],[5,5,.21]],{filter:'highpass',cutoff:1400}),
  'Percussion · Frame':fmPatch([
    pluck(.34,1,.38,{wave:'Triangle'}),pluck(.5,0,.065),pluck(2.88,.21,.091),pluck(4.5,0,.08),
  ],[[2,1,.48],[4,3,.56],[4,4,.24]],{drive:.09}),
}

// These templates change only routing and carrier levels.
export const algorithms:Record<string,{out:number[];routes:FmRoute[]}>={
  'Pairs':{out:[1,0,.65,0,.4,0],routes:[[2,1,.32],[4,3,.29],[6,5,.28]]},
  'Cascade':{out:[1],routes:[[6,5,.24],[5,4,.28],[4,3,.31],[3,2,.24],[2,1,.41]]},
  'Branches':{out:[1,0,0,.8],routes:[[3,2,.35],[2,1,.38],[6,5,.24],[5,4,.37]]},
  'Shared':{out:[1,.72,.46,.21],routes:[[6,5,.33],[5,1,.29],[5,2,.24],[5,3,.27],[5,4,.26]]},
  'Fan in':{out:[1],routes:[[6,1,.16],[5,1,.15],[4,1,.22],[3,1,.16],[2,1,.21]]},
  'Additive':{out:[1,.68,.5,.33,.22,.13],routes:[]},
}

export type FmUserPreset={name:string; patch:FmSettings}
export const presetKey='orion.daw.fm.presets.v1'
export function userPresets(raw:string|null):FmUserPreset[]{
  if(!raw||raw.length>1_250_000)return []
  try{
    const rows:unknown=JSON.parse(raw)
    return Array.isArray(rows)?rows.slice(0,96).filter(p=>p&&typeof p.name==='string'&&p.name.trim()&&
      p.name.length<=40&&isFmSettings(p.patch)):[]
  } catch { return [] }
}
