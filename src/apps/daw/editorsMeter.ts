import type { Project, TimeMarker } from './model'

export type Signature=NonNullable<Project['signature']>
export type KeySignature=NonNullable<TimeMarker['key']>
export type ScoreMarker=TimeMarker
type Timeline=Pick<Project,'signature'|'markers'>
type Meter={start:number;index:number;bar:number;beat:number;signature:Signature}
type KeyChange={start:number;key:KeySignature}
const defaultMeter:Signature={numerator:4,denominator:4}
const epsilon=1e-8
function last<T extends {start:number}>(list:T[],step:number) {
  let a=0,b=list.length
  while(a<b) {
    const i=(a+b)>>>1
    if(list[i]!.start<=step+epsilon)a=i+1
    else b=i
  }
  return a-1
}
function part(signature:Signature,start=0,index=0):Meter {
  const beat=16/signature.denominator
  return {signature,start,index,beat,bar:signature.numerator*beat}
}

// Sixteenth notes remain the common timebase. Each meter change starts a new
// measure, including changes placed inside the previous, now shortened bar.
export function meterMap(p:Timeline&Pick<Project,'ppq'>,patternId?:string) {
  const ticksPerStep=(p.ppq??960)/4
  const main=part(p.signature??defaultMeter)
  const meters=[main]
  const keys:KeyChange[]=[]
  const all:ScoreMarker[]=p.markers??[]
  const changes=all.filter(m=>m.pattern===patternId&&(m.signature||m.key)).sort((a,b)=>a.step-b.step)
  for(const m of changes) {
    if(m.signature&&Number.isInteger(m.signature.numerator)&&m.signature.numerator>=1&&m.signature.numerator<=32&&
      [1,2,4,8,16,32].includes(m.signature.denominator)) {
      const previous=meters.at(-1)!
      const elapsed=m.step-previous.start
      const index=previous.index+Math.ceil((elapsed-epsilon)/previous.bar)
      if(elapsed===0)meters.pop()
      meters.push(part(m.signature,m.step,index))
    }
    if(m.key&&Number.isInteger(m.key.root)&&m.key.root>=0&&m.key.root<12&&typeof m.key.minor==='boolean') {
      if(keys.at(-1)?.start===m.step)keys.pop()
      keys.push({start:m.step,key:m.key})
    }
  }
  function at(step:number) {
    const t=Math.max(0,step)
    const i=Math.max(0,last(meters,t))
    const section=meters[i]!
    const bars=Math.floor((t-section.start+epsilon)/section.bar)
    const start=section.start+bars*section.bar
    const next=Math.min(start+section.bar,meters[i+1]?.start??Infinity)
    return {...section,index:section.index+bars,start,next}
  }
  function label(step:number) {
    const pos=at(step)
    const offset=Math.max(0,step-pos.start)
    const beat=Math.floor(offset/pos.beat+epsilon)
    const ticks=Math.max(0,Math.floor((offset-beat*pos.beat)*ticksPerStep+epsilon))
    return [1+pos.index,String(1+beat).padStart(2,'0'),String(ticks).padStart(2,'0')].join(':')
  }
  function sections(from:number,to:number) {
    const result:(Meter&{end:number})[]=[]
    for(let i=Math.max(0,last(meters,from));i<meters.length;i++) {
      const current=meters[i]!
      if(current.start>to)break
      result.push({...current,end:Math.min(to,meters[i+1]?.start??Infinity)})
    }
    return result
  }
  function labels(from:number,to:number,px:number) {
    const result:{step:number;index:number}[]=[]
    let previous=-Infinity
    for(const section of sections(from,to)) {
      const {start,end,bar,index}=section
      const stride=2**Math.max(0,Math.ceil(Math.log2(22/(bar*px))))
      const first=Math.max(0,Math.floor((from-start)/(stride*bar)))
      for(let i=first*stride;start+i*bar<end-epsilon;i+=stride) {
        const step=start+i*bar
        if((step-previous)*px<20)continue
        result.push({step,index:index+i})
        previous=step
      }
    }
    return result
  }
  const keyAt=(step:number)=>keys[last(keys,step)]?.key
  const changesMeter=meters.length>1||meters[0]!==main
  function interval(step:number,snap:number) {
    if(!changesMeter||!snap)return snap
    const local=meters[Math.max(0,last(meters,step))]!
    if(snap===main.bar)return local.bar
    if(snap===main.beat)return local.beat
    if(snap===main.bar/2)return local.bar/2
    if(snap===1||snap===.5||snap===.25||snap===1/3||snap===2/3)return snap
    return [1/4,1/3,1/2,2/3].some(n=>Math.abs(n*main.beat-snap)<epsilon)?snap*local.beat/main.beat:snap
  }
  function quantize(step:number,snap:number,floor=false) {
    if(!snap)return Math.round(step*ticksPerStep)/ticksPerStep
    const current=at(step)
    const size=interval(step,snap)
    const anchor=changesMeter?current.start:0
    const units=(step-anchor)/size
    const point=anchor+(floor?Math.floor(units+epsilon):Math.round(units))*size
    return changesMeter?Math.min(current.next,point):point
  }
  return {at,keyAt,label,sections,labels,meters,keys,interval,quantize,changesMeter,ticksPerStep}
}
export type MeterMap=ReturnType<typeof meterMap>

export function barFlags(map:MeterMap,start:number,end:number,stride=1) {
  const steps=[start]
  let bar=1
  for(let step=map.at(start).next;step<end-epsilon&&steps.length<=1024;step=map.at(step).next) {
    if(bar++%stride===0)steps.push(step)
  }
  return steps
}
