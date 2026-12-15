import { clamp } from './model'
import { curve,shapeProgress } from './formatsCurve'
import { mapping,type HarmorCurve,type HarmorPartLayout } from './formatsHarmor'
import { fmLfoRate } from './fmMotion'

type Point={time:number;level:number;tension:number;mode:number}
export type HarmonicLane={points:Point[];attack:number;hold:number;loop:number;tempo:boolean;controls:number[]}
export type HarmonicArt={id:number;scale:boolean;env?:HarmonicLane;lfo?:HarmonicLane;maps:{source:number;table:Float32Array}[]}
const safe=(n:number,a:number,b:number)=>Number.isFinite(n)?clamp(n,a,b):0

function points(view:DataView,c:HarmorCurve) {
  let time=0
  return Array.from({length:Math.min(c.count,512)},(_,i)=>{
    const at=c.start+i*24
    time+=safe(view.getFloat64(at,true),0,240)
    return {time,level:safe(view.getFloat64(at+8,true),0,1),tension:safe(view.getFloat32(at+16,true),-1,1),mode:view.getUint8(at+20)}
  })
}
function env(v:DataView,c:HarmorCurve,lfo=false):HarmonicLane|undefined{
  const word=(at:number)=>v.getInt32(c.end+4*at,true)
  if(!c.count||word(1)!==-1)return
  const controls=Array.from({length:4},(_,i)=>word(5+i))
  if(lfo)controls[0]=fmLfoRate(clamp(controls[0]!/65536,0,1))
  return {points:points(v,c),tempo:!!(word(0)&1),attack:word(2),hold:word(4),loop:word(3),controls}
}
function mapped(v:DataView,c:HarmorCurve,scale:boolean){
  if(!c.count||v.getInt32(c.end+4,true)!==-1)return
  const p=points(v,c)
  if(p.every(t=>Math.abs(t.level-(scale?1:.5))<1e-6))return
  let j=0
  return Float32Array.from({length:129},(_,i)=>{
    const time=i/128
    while(p[j+1]&&p[j+1]!.time<=time)j++
    const a=p[j]!,b=p[j+1]
    if(!b||b.time<=a.time)return a.level
    return a.level+(b.level-a.level)*shapeProgress(b.mode,b.tension,clamp((time-a.time)/(b.time-a.time),0,1),curve)
  })
}

export function harmonicArticulators(part:HarmorPartLayout){
  const list:HarmonicArt[]=[]
  for(const [i,a] of part.articulators.entries()){
    const scale=part.part.getFloat32(a.at+4,true)>.5
    const id=i<33||part.articulators.length===43?i:i+1
    const art:HarmonicArt={id,scale,env:env(part.part,a.env),lfo:env(part.part,a.lfo,true),maps:[]}
    for(const [source,src] of a.maps.entries()){
      const table=mapped(part.part,src,scale)
      if(table)art.maps.push({source,table})
    }
    if(art.maps.length||art.env||art.lfo)list.push(art)
  }
  return list
}

export function partSpectra(part:HarmorPartLayout,count:number) {
  // The first two timbres are combined in the synthesis thread. Keep their
  // individual curves intact so a live mix change can expose silent partials.
  const table=(index:number,frequency=false)=>{
    const get=mapping(part.part,part.maps[index]!,frequency)
    return Float32Array.from({length:count},(_,j)=>get(j+1))
  }
  const a=table(2),b=table(3),eq=table(0),phase=table(1),global=table(17,true)
  for(let i=0;i<count;i++){
    eq[i]=Math.min(16,64*eq[i]!*global[i]!)/(i+1)
    phase[i]=(phase[i]!+.5)%1
  }
  return {a,b,eq,phase,prism:table(7),pluck:table(14),random:table(4),mask:table(5)}
}

// This evaluator is used unchanged in the AudioWorklet and in numeric tests.
// Continuous controllers remain live after note-on, including during loops.
export function harmonicMotion(art:HarmonicArt[],key:number,velocity:number,bpm:number,random:number,
  interpolate:typeof shapeProgress,spline:typeof curve){
  const sources=new Float64Array([key/120,velocity,.5,.5,.5,random,.5,0,0])
  const neutral=new Float64Array([0,1,1,1,0,0,1,1,1,1,1,1,0,0,1,0,1,0,0,1,1,1,1,1,0,1,1,0,1,0,1,1,1,0,1,1,0,1,1,1,0,1,1])
  const result=new Float64Array(neutral)
  const clip=(x:number)=>Math.max(0,Math.min(1,x))
  const lookup=(table:Float32Array,x:number)=>{
    const t=clip(x)*128,i=Math.floor(t)
    return table[i]!+((table[i+1]??table[i]!)-table[i]!)*(t-i)
  }
  const sample=(lane:HarmonicLane,time:number,gate:number,values?:Float64Array,volume=false)=>{
    const {attack,loop,hold,points,controls}=lane
    const att=points[attack]?.time??0,rel=points[hold]?.time??points.at(-1)!.time
    const offset=(i:number)=>volume?values?.[103+i]??controls[i]!:controls[i]!
    const scale=lane.tempo?bpm/60:2
    const a=values?Math.max(1/128,offset(0)/128):1,d=values?Math.max(1/128,offset(1)/128):1
    const r=values?Math.max(1/128,offset(3)/128):1
    let t=Math.min(time,gate)*scale
    t=t<a*att?t/a:att+(t-a*att)/d
    if(hold>=0&&t>rel){
      const from=points[loop]?.time
      t=from!==undefined&&from<rel?from+(t-from)%(rel-from):rel
    }
    if(time>gate&&hold>=0)t=rel+(time-gate)*scale/r
    let lo=0,hi=points.length
    while(lo<hi){
      const mid=(lo+hi)>>>1
      if(points[mid]!.time<=t)lo=mid+1
      else hi=mid
    }
    const left=points[Math.max(lo-1,0)]!,right=points[lo]
    const y=right&&right.time>left.time?left.level+(right.level-left.level)*
      interpolate(right.mode,right.tension,clip((t-left.time)/(right.time-left.time)),spline):left.level
    return values&&hold>=0&&time<=gate&&t>=att?clip(y+offset(2)/128):y
  }
  return (v:Float64Array,time:number,gate:number,side:number)=>{
    sources[2]=v[772]!/512;sources[3]=v[773]!/512;sources[4]=v[774]!/512;sources[6]=(side+1)*.5
    for(const item of art){
      const {id,scale,maps,env,lfo}=item
      let value=scale?1:0
      if(env){
        const depth=sample(env,time,gate,v,id===1)
        value=scale?depth:depth*2-1
      }
      if(lfo){
        const rate=lfo.controls[0]!*(lfo.tempo?bpm/120:1)
        const wave=Math.sin(time*rate*2*Math.PI)
        value+=wave*(sample(lfo,time,gate)*2-1)*v[787]!/1000
      }
      for(const m of maps){
        const n=lookup(m.table,sources[m.source]!)
        value=scale?value*n:value+2*n-1
      }
      result[id]=Math.max(-4,Math.min(4,value))
    }
    return result
  }
}
