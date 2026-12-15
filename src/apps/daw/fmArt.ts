import { curve } from './formatsCurve'

// Time is relative to note-on, in seconds at the source tempo. Tension and
// shape belong to the segment arriving at each point, as in the file.
export type FmPoint={time:number;level:number;tension:number;shape:number}
export type FmEnvelope={points:FmPoint[];hold:number;loop:number;bpm?:number;attack?:number;knobs?:number[]}
export const cloneEnvelope=(e?:FmEnvelope)=>e&&({...e,knobs:e.knobs?.slice(),points:e.points.map(p=>({...p}))})
export function validKnobs(knobs:number[]|undefined,n:number) {
  return knobs===undefined||Array.isArray(knobs)&&knobs.length===n&&
    Array.from(knobs).every(v=>Number.isFinite(v)&&v>=0&&v<=1)
}

export function validEnvelope(e?:FmEnvelope){
  if(e===undefined)return true
  if(!e||!validKnobs(e.knobs,4)||!Array.isArray(e.points)||
    e.attack!==undefined&&(!Number.isInteger(e.attack)||e.attack< -1||e.attack>=e.points.length)||e.points.length<1||e.points.length>128||
    !Number.isInteger(e.hold)||e.hold<-1||e.hold>=e.points.length||
    !Number.isInteger(e.loop)||e.loop<-1||e.loop>=0&&e.loop>=e.hold||
    e.bpm!==undefined&&!(Number.isFinite(e.bpm)&&e.bpm>=10&&e.bpm<=522))return false
  let previous=0
  for(const p of e.points){
    if(!p||!Number.isFinite(p.time)||p.time<previous||p.time>240||
      !Number.isFinite(p.level)||p.level<0||p.level>1||
      !Number.isFinite(p.tension)||Math.abs(p.tension)>1||
      !Number.isInteger(p.shape)||p.shape<0||p.shape>12)return false
    previous=p.time
  }
  return true
}
function blend(a:number,b:FmPoint,t:number){
  if(t>=1)return b.level
  if(t<=0||b.shape===2)return a
  return a+(b.level-a)*curve(b.shape,b.tension,t)
}
function position(e:FmEnvelope,t:number){
  const hold=e.points[e.hold],loop=e.points[e.loop]
  if(!hold||t<hold.time)return t
  if(!loop||hold.time-loop.time<.001)return hold.time
  return loop.time+(t-loop.time)%(hold.time-loop.time)
}
export function fmArtLevel(e:FmEnvelope,t:number){
  const x=position(e,t),p=e.points
  let i=0
  while(i<p.length&&p[i]!.time<=x)i++
  const a=p[i-1],b=p[i]
  return !a?p[0]!.level:!b?a.level:blend(a.level,b,(x-a.time)/(b.time-a.time))
}
export function fmArtRelease(e:FmEnvelope) {
  const hold=e.points[e.hold]
  return hold?e.points.at(-1)!.time-hold.time:0
}

// Split each bent segment into short linear ramps. The event bound also
// caps pathological looped envelopes on very long offline notes.
export function scheduleFm(param:AudioParam,e:FmEnvelope,start:number,elapsed:number,gate:number,
  stop:number,convert:(v:number)=>number=v=>v){
  const p=e.points,last=e.hold<0?p.length-1:e.hold
  const end=Math.max(start,Math.min(stop,start+gate))
  let budget=768
  const segment=(a:number,b:FmPoint,at:number,duration:number,until:number)=>{
    const t=at+duration
    if(t<=start||at>=until||budget<=0)return
    if(b.shape===2){
      param.linearRampToValueAtTime(convert(a),Math.min(t,until))
      if(t<=until)param.setValueAtTime(convert(b.level),t)
      budget-=2
      return
    }
    const count=b.shape||b.tension?Math.min(16,Math.max(1,Math.ceil(duration*500))):1
    for(let k=1;k<=count&&budget>0;k++){
      const time=Math.min(until,at+duration*k/count)
      if(time<=start)continue
      param.linearRampToValueAtTime(convert(blend(a,b,duration?(time-at)/duration:1)),time)
      budget--
      if(time>=until)break
    }
  }
  param.setValueAtTime(convert(fmArtLevel(e,elapsed)),start)
  const begin=position(e,elapsed)
  let origin=start-begin
  let index=1
  const loop=e.loop>=0&&p[last]!.time-p[e.loop]!.time>=.001
  for(;;){
    for(let i=index;i<=last&&budget>0;i++){
      const a=p[i-1]!,b=p[i]!
      if(origin+a.time>=end)break
      segment(a.level,b,origin+a.time,b.time-a.time,end)
    }
    if(!loop||origin+p[last]!.time>=end||budget<=0)break
    origin+=p[last]!.time-p[e.loop]!.time
    index=e.loop+1
    param.setValueAtTime(convert(p[e.loop]!.level),origin+p[e.loop]!.time)
    budget--
  }
  if(end>=stop||last===p.length-1)return
  const releaseAt=end-p[last]!.time
  let a=fmArtLevel(e,end-start+elapsed)
  param.setValueAtTime(convert(a),end)
  for(let i=last+1;i<p.length;i++){
    const prev=p[i-1]!,b=p[i]!
    segment(a,b,releaseAt+prev.time,b.time-prev.time,stop)
    a=b.level
  }
}
