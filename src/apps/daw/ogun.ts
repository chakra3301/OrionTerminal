// Editable synthesis parameters are normalized for automation. Maps use compact
// [position, level, tension, shape] tuples, including for dense resyntheses.
export type OgunPatch={
  values:number[]
  richness:number
  log:boolean
  maps:number[][]
  auto?:{seed:number;magic:number;imported?:boolean}
  envelope?:{attack:number;decay:number;sustain:number;release:number;level:number}
}
export type OgunParameter=`ogun${number}`
export const ogunNames=[
  'Level','Coarse','Fine','Damp','Pre-decay','Fullness','Decay time','Release time',
  'Decay balance','Seed blend','Seed 1','Seed 2','Voices','Stereo','Detune','Phase','Variation',
  'Filter frequency','Resonance','Filter type',
]
export const isOgunParameter=(key:string):key is OgunParameter=>/^ogun(?:\d|1\d)$/.test(key)
export const ogunIndex=(key:OgunParameter)=>Number(key.slice(4))
const ranges=[
  [0,256],[-24,24],[-50,50],[0,512],[0,512],[0,1000],[0,10000],[0,10000],[-1000,1000],[0,1000],
  [0,9999],[0,9999],[1,9],[0,128],[0,128],[0,256],[0,128],[0,256],[0,256],[0,9],
] as const
export function ogunUnits(i:number,value:number) {
  const [lo,hi]=ranges[i]!
  return Math.round(lo+value*(hi-lo))
}
export function ogunPosition(i:number,n:number) {
  const [lo,hi]=ranges[i]!
  return (n-lo)/(hi-lo)
}
export function defaultOgun():OgunPatch {
  const values=[128,0,0,176,100,320,7500,4850,-245,280,34,5,1,95,45,128,25,205,64,0]
  return {values:values.map((n,i)=>ogunPosition(i,n)),richness:7,log:true,maps:[
    [0,.72,0,0,.115,0,0,0,1,0,0,0],
    [0,.95,0,0,.08,.52,0,0,.17,.71,0,0,.32,.15,0,0,.52,.01,0,0,1,0,0,0],
    [0,.78,0,0,.22,.2,0,0,.36,.04,0,0,1,0,0,0],
    [0,.56,0,0,.12,.15,0,0,.35,.03,0,0,1,0,0,0],
  ]}
}

export function cloneOgun(p:OgunPatch):OgunPatch {
  return {...p,values:p.values.slice(),maps:p.maps.map(m=>m.slice()),auto:p.auto&&{...p.auto},envelope:p.envelope&&{...p.envelope}}
}
function within(n:unknown,lo=0,hi=1):n is number {
  return typeof n==='number' && n>=lo && n<=hi
}
export function isOgunPatch(v:unknown):v is OgunPatch {
  const p=v as OgunPatch
  if(!p || !Array.isArray(p.values) || p.values.length!==ranges.length || !Number.isInteger(p.richness)
    || !within(p.richness,6,16) || typeof p.log!=='boolean' || !Array.isArray(p.maps) || p.maps.length!==4)return false
  for(const x of p.values)if(!within(x))return false
  if(p.auto!==undefined&&(!p.auto||!within(p.auto.seed,0,0xffffffff)||!Number.isInteger(p.auto.seed)
    ||!within(p.auto.magic)||p.auto.imported!==undefined&&typeof p.auto.imported!=='boolean'))return false
  const e=p.envelope
  if(e!==undefined && (!e || !within(e.attack,0,8) || !within(e.decay,0,12) || !within(e.sustain)
    || !within(e.release,0,8) || !within(e.level)))return false
  let count=0
  for(const m of p.maps) {
    if(!Array.isArray(m)||m.length%4||m.length<8||m.length>32768*4||(count+=m.length/4)>65536)return false
    for(let j=0;j<m.length;j+=4) {
      if(!within(m[j],j?m[j-4]:0)||!within(m[j+1])||!within(m[j+2],-1)
         ||!Number.isInteger(m[j+3])||!within(m[j+3],0,12))return false
    }
  }
  return true
}
