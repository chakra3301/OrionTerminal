export type ScratchPoint={
  x:number;y:number;shape:number;tension:number
  leftX?:number;leftY?:number;rightX?:number;rightY?:number
}
export type ScratchPhrase={
  name:string;steps:number;speed:number;absolute:boolean;attack:number;release:number
  start:number;end:number;gates:{x:number;on:boolean}[];path:ScratchPoint[];level:ScratchPoint[]
}
export type TravellerPatch={selected:number;keys:Record<number,ScratchPhrase>}
export const scratchShapes=['Line','Cosine','Bézier','Sine','Cosine out','Tension']
export const scratchPoint=(x:number,y:number,shape=1):ScratchPoint=>({x,y,shape,tension:.5})
export function scratchPhrase():ScratchPhrase{
  return {name:'',steps:4,speed:1,absolute:false,attack:1,release:1,start:0,end:1,
    gates:[{x:0,on:true}],path:[scratchPoint(0,0),scratchPoint(1,1)],level:[scratchPoint(0,1),scratchPoint(1,1)]}
}
export function defaultTraveller():TravellerPatch{return {selected:60,keys:{60:scratchPhrase()}}}
export function clonePhrase(s:ScratchPhrase):ScratchPhrase {
  return {...s,gates:s.gates.map(g=>({...g})),path:s.path.map(k=>({...k})),level:s.level.map(k=>({...k}))}
}
export function cloneTraveller(p:TravellerPatch):TravellerPatch {
  return {...p,keys:Object.fromEntries(Object.entries(p.keys).map(([k,s])=>[k,clonePhrase(s)]))}
}
const bounded=(v:number,min=0,max=1)=>Number.isFinite(v)&&v>=min&&v<=max
const key=(n:number)=>Number.isInteger(n)&&n>=0&&n<=119
const points=(v:ScratchPoint[])=>Array.isArray(v)&&v.length>=2&&v.length<=512&&v.every((p,i)=>
  !!p&&bounded(p.x)&&(!i||p.x>=v[i-1]!.x)&&bounded(p.y,-.1,1.1)&&Number.isInteger(p.shape)&&
  bounded(p.shape,1,6)&&bounded(p.tension)&&[p.leftX,p.leftY,p.rightX,p.rightY].every(n=>n===undefined||bounded(n,-2,2)))
export function isTravellerPatch(value:unknown):value is TravellerPatch{
  const p=value as TravellerPatch
  if(!p||!key(p.selected)||!p.keys||typeof p.keys!=='object'||Array.isArray(p.keys))return false
  let count=0
  return Object.entries(p.keys).every(([k,s])=>String(+k)===k&&key(+k)&&!!s&&typeof s.name==='string'&&
    s.name.length<=96&&!/[\x00-\x1f]/.test(s.name)&&bounded(s.steps,.01,256)&&bounded(s.speed,.001,64)&&
    typeof s.absolute==='boolean'&&bounded(s.attack,0,10000)&&bounded(s.release,0,10000)&&
    bounded(s.start)&&bounded(s.end)&&s.end>s.start&&Array.isArray(s.gates)&&s.gates.length>=1&&s.gates.length<=512&&
    s.gates.every((g,i)=>!!g&&bounded(g.x)&&typeof g.on==='boolean'&&(!i||g.x>=s.gates[i-1]!.x))&&
    points(s.path)&&points(s.level)&&(count+=s.path.length+s.level.length+s.gates.length)<=16384)
}

export const scratchPresets=['Forward','Reverse','Push and pull','Crab','Backspin','Wind down','Orbit','Double cut']
export function scratchPreset(index:number){
  const s=scratchPhrase()
  s.name=scratchPresets[index]??''
  const tracks=[[0,1],[1,0],[0,1,0],[0,.18,.04,.23,0,.29,.06,.35,0],[1,.16,.3,0],[0,.76,.95,1],[.28,.62,.22,.85,.28],[0,.5,.1,.78,.2]]
  const y=tracks[index]??tracks[0]!
  s.path=y.map((v,i)=>scratchPoint(i/(y.length-1),v,index>1?2:1))
  if(index===7)s.gates=[0,.19,.24,.37,.47,.69,.77,.86].map((x,i)=>({x,on:i%2===0}))
  if(index===4||index===5)s.level=[scratchPoint(0,1),scratchPoint(.68,1,2),scratchPoint(1,0)]
  if(index>1)s.steps=2
  return s
}

export function setScratchGate(s:ScratchPhrase,start:number,end:number,on:boolean){
  if(!(start>=0&&start<end&&end<=1))return
  const before=s.gates.filter(g=>g.x<start)
  const tail=s.gates.filter(g=>g.x>end)
  if(!before.length||before.at(-1)!.on!==on)before.push({x:start,on})
  if(end<1){
    const restore=s.gates.filter(g=>g.x<=end).at(-1)?.on??true
    if(restore!==on)before.push({x:end,on:restore})
  }
  const gates=[...before,...tail]
  if(gates.length<=512)s.gates=gates
}
