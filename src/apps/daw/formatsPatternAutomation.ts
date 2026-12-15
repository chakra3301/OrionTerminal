import { isSend } from './audioRouting'
import { fmKnobs, fmIndex, isFmParameter } from './fmControl'
import { ogunIndex, ogunUnits, isOgunParameter } from './ogun'
import { limiterKeys, limiterRanges } from './fxDynamics'
import { isSurfaceKey } from './surface'
import { isPad, padSpecs, padUnits } from './controllerPad'
import { grainIndex, grainMax, grainMin, isGranularParameter } from './granular'
import { isTransistorParameter } from './transistor'
import { isOscTarget, oscDials, oscIndex } from './oscControls'
import { poiMapped } from './classicDelay'
import { isClassicParameter } from './classicSynth'
import { isWaveParameter } from './directWaveControls'
import { isGmsParameter } from './gms'
import { keysIndex, keysUnits, isKeysParameter } from './keysSettings'
import { decodeTarget, type Target } from './automation'
import { studioSpecs, studioType } from './fxStudio'
import { spaceSpecs } from './fxSpace'
import { interpolatePoint } from './curve'
import { clamp, uid, type Automation, type AutomationPoint, type Pattern } from './model'

// Pattern event 223 stores integer instrument or mixer values, unlike the
// normalized values used by Playlist controller envelopes. Convert first to
// the controller's wire scale so the same target conversion handles both.
function units(target:Target&Scale,param:number) {
  const d=decodeTarget(target.target)
  if(!d)return
  const range=(low:number,high:number)=>({
    read:(n:number)=>clamp((n-low)/(high-low),0,1),
    write:(v:number)=>Math.round(low+(high-low)*clamp(v,0,1)),
  })
  if(d.kind==='global')return d.key==='tempo'?range(10000,522000):d.key==='masterPitch'?range(-1200,1200):range(0,128)
  if(d.kind==='channel'){
    const key=d.key
    if(key==='enabled')return range(0,1)
    if(target.harmonicRange)return range(...target.harmonicRange)
    if(key==='cutoff'&&(param===0x8034||param===0x8036))return range(0,8192)
    if(isOscTarget(key)){
      const spec=oscDials.get(oscIndex(key))!
      return range(spec.min,spec.max)
    }
    if(isClassicParameter(key)&&param>=0x8000&&param<=0x8002)return range(0,65535)
    if(isClassicParameter(key)&&poiMapped(param-0x8000))return range(0,256)
    if(isWaveParameter(key))return range(0,100)
    if(isGranularParameter(key))return range(grainMin[grainIndex(key)]!,grainMax[grainIndex(key)]!)
    if(isTransistorParameter(key))return range(0,key==='acid0'?24576:65536)
    if(isFmParameter(key)){
      const d=fmKnobs.get(fmIndex(key))!
      return range(d.min,d.max)
    }
    if(isGmsParameter(key))return range(0,256)
    if(isOgunParameter(key))return range(ogunUnits(ogunIndex(key),0),ogunUnits(ogunIndex(key),1))
    if(isKeysParameter(key))return range(keysUnits(keysIndex(key),0),keysUnits(keysIndex(key),1))
    // Native event renders: FLEX output spans 0 to 65536, pitch in cents.
    if(d.key==='flex36')return range(0,65536)
    if(d.key==='flex39')return range(-2400,2400)
    switch(d.key) {
      case 'volume':case 'pan':return range(0,12800)
      case 'cutoff':return range(0,256)
      case 'bend':return range(-4800,4800)
      case 'multiplier':return range(0,25600)
      case 'modX':case 'modY':return range(0,512)
      default:return d.key.startsWith('mini')?range(0,256):undefined
    }
  }
  if(d.kind==='mixer'){
    if(d.key==='volume'||isSend(d.key))return range(0,16000)
    if(d.key==='pan')return range(-6400,6400)
    if(d.key==='separation')return range(-64,64)
    return d.key.endsWith(':gain')?range(-1800,1800):range(0,65536)
  }
  if(target.filter)return range(0,1024)
  if(target.roomDry!==undefined)return range(0,65536)
  if(d.key==='enabled')return range(0,1)
  if(d.kind==='slot'||d.key==='mix')return range(0,12800)
  if(d.effect==='visualizer')return range(0,1000)
  if(d.effect==='notebook'||d.effect==='notebook2')return range(1,100)
  if(d.effect==='formula')return range(0,65536)
  if(d.effect==='peak'){
    if(d.key==='peakAmount'||d.key==='lfoAmount')return range(-256,256)
    if(d.key==='peakTension'||d.key==='lfoTension')return range(-128,128)
    if(d.key==='decay')return range(0,128)
    if(d.key==='shape')return range(0,4)
    if(d.key==='mute'||d.key==='ramp')return range(0,1)
    return range(0,65536)
  }
  if(d.effect==='surface'&&isSurfaceKey(d.key)){
    const view=new DataView(new ArrayBuffer(4))
    return {
      read:(n:number)=>{view.setInt32(0,n,true);const x=view.getFloat32(0,true);return Number.isFinite(x)?clamp(x,0,1):0},
      write:(v:number)=>{view.setFloat32(0,clamp(v,0,1),true);return view.getInt32(0,true)},
    }
  }
  if(isPad(d.effect)){
    const spec=padSpecs[d.effect][d.key]
    const factor=padUnits(d.effect,d.key)
    if(spec)return range(spec.min*factor,spec.max*factor)
    return
  }
  if(d.effect==='convolver')return range(d.key==='irIn'||d.key==='irOut'?-1000:0,1000)
  if(studioType(d.effect)){
    const control=studioSpecs[d.effect][d.key]
    if(d.effect==='pitcher')return range(0,256)
    if(control)return range(control.min,control.max)
    return
  }
  if(d.effect==='clipper')return d.key==='threshold'?range(1,127):range(0,160)
  if(d.effect==='reverb'||d.effect==='delay'||d.effect==='chorus'||d.effect==='compressor'){
    const spec=spaceSpecs[d.effect][d.key]
    return spec?range(spec.min,spec.max):range(0,160)
  }
  if(d.effect==='stereo')return d.key==='pan'?range(-128,128):d.key==='width'?range(-96,96):d.key==='delay'?range(-512,512):range(0,320)
  if(d.effect==='limiter'){
    const bounds=limiterRanges[limiterKeys.indexOf(d.key)]
    if(bounds)return range(bounds[0],bounds[1])
    return
  }
  if(d.effect==='eq'){
    if(d.key==='legacyVolume')return range(0,256)
    if(d.key.startsWith('order'))return range(-3,3)
    if(d.key.startsWith('filter'))return range(0,7)
    return param<0x8007||param===0x8023?range(-1800,1800):range(0,65536)
  }
  if(d.effect==='balance')return d.key==='pan'?range(-128,128):range(0,320)
  if(d.effect==='panomatic')return d.key==='pan'?range(0,256):d.key==='volume'?range(0,320):
    d.key==='rate'?range(0,55000):range(0,128)
  if(d.effect==='fastdist'&&d.key==='mode')return range(0,1)
  if(d.effect==='fastdist'&&d.key==='threshold')return range(1,10)
  if(d.effect==='fastdist'||d.effect==='waveshaper')return d.key==='pre'?range(64,192):range(0,128)
}


type Scale={filter?:string;roomDry?:number;harmonicRange?:[number,number]}
type Output={raw:number;write:(value:number)=>number}
type Binding=Output&{lane:Automation;read:(value:number)=>number;partial:boolean}
export type PatternDestination=Output
export type PatternRow={tick:number;raw:number;value:number}

export function eventWriter<T extends Scale&{parameter:number;address:number}>(
  lane:Automation,t:T,convert:(value:number,t:T)=>number,shift=0,
):Output|undefined {
  const scale=units({...lane,...t},t.parameter)
  if(scale)return {raw:t.address*65536+t.parameter,write:v=>scale.write(convert(clamp(v+shift,0,1),t))}
}

// Older plug-ins number their first parameter from 0 or 0x2000.
// Source-copy editing must reserve these aliases even for skipped records.
export function eventTarget(raw:number) {
  const address=raw>>>16,param=raw&65535
  if(address>=0x2000&&address!==0x4000&&param<=35)return raw+0x8000
  if(address<0x7000&&param>=0x2000&&param<=0x2023)return raw+0x6000
  return raw
}

export class PatternAutomation {
  constructor(private audit?:import('./formatsFlLayout').FlAudit['link']){}
  private data=new Map<Pattern,DataView[]>()
  private rawCount=0
  readonly wheels=new Set<number>()

  collect(pattern:Pattern,view:DataView,steps:(tick:number)=>number,bar:number){
    if(view.byteLength%12)throw new Error('Incomplete pattern control record.')
    this.rawCount+=view.byteLength/12
    if(this.rawCount>1_000_000)throw new Error('Too many pattern automation events.')
    if(!view.byteLength)return
    const list=this.data.get(pattern)??[]
    list.push(view)
    this.data.set(pattern,list)
    for(let at=0;at<view.byteLength;at+=12){
      const tick=view.getInt32(at,true)
      if(tick<0)continue
      if(view.getUint16(at+4,true)===4)this.wheels.add(view.getUint16(at+6,true))
      const end=steps(tick+1)
      if(end>1_000_000)throw new Error('FL event timing is out of range.')
      pattern.length=Math.max(pattern.length,Math.ceil(end/bar)*bar)
    }
  }

  // Keep controller records on their source pattern. A trimmed, repeated
  // or muted placement will then follow the same rules as its notes.
  prepare<T extends Target&Scale>(steps:(tick:number)=>number,warnings:Set<string>,resolve:(dest:number)=>T|undefined,
    read:(value:number,t:T)=>number,write:(value:number,t:T)=>number,
    record?:(lane:string,binding:Output)=>void){
    let count=0
    const unsupported=()=>warnings.add('Unsupported or oversized pattern controllers were omitted.')
    for(const [pattern,data] of this.data) {
      const groups=new Map<number,Binding|undefined>()
      const targets=new Map<string,Binding>()
      for(const view of data)for(let at=0;at<view.byteLength;at+=12){
        const raw=view.getUint32(at+4,true)
        if(!groups.has(raw)){
          if(groups.size>=1024||count>=4096){unsupported();continue}
          const dest=eventTarget(raw)
          const t=resolve(dest)
          const scale=t&&units(t,dest&65535)
          if(!scale||!t){unsupported();groups.set(raw,undefined);continue}
          const key=t.insert+'/'+t.target
          let item=targets.get(key)
          if(item)item.partial=true
          else {
            const lane:Automation={id:uid(),insert:t.insert,target:t.target,points:[]}
            item={raw,lane,partial:t.roomDry!==undefined,
              read:v=>read(scale.read(v),t),write:v=>scale.write(write(v,t))}
            targets.set(key,item)
            count++
          }
          groups.set(raw,item)
        }
        const item=groups.get(raw)
        if(!item)continue
        const step=steps(view.getInt32(at,true))
        if(step<0||step>pattern.length+1e-8){item.partial=true;unsupported();continue}
        const value=item.read(view.getInt32(at+8,true))
        item.lane.points.push({step:Math.min(step,pattern.length),value,shape:'hold'})
      }
      for(const item of targets.values()){
        const {lane}=item
        const {points}=lane
        points.sort((a,b)=>a.step-b.step)
        let n=0
        for(const point of points){
          if(n&&points[n-1]!.step===point.step){points[n-1]=point;item.partial=true}
          else points[n++]=point
        }
        points.length=n
        if(!n||n>50_000){unsupported();continue}
        ;(pattern.events??=[]).push(lane)
        if(!item.partial)record?.(lane.id,{raw:item.raw,write:item.write})
      }
      if(this.audit)for(const [raw,item] of groups){
        const length=item?.lane.points.length??0
        this.audit('event',pattern.id,eventTarget(raw),length>0&&length<=50000)
      }
    }
  }
}

// FL event controllers hold their values until the next tick record.
// Sample edited continuous segments at source ticks within each lane's
// bounded point budget, preserving all explicit knots and the endpoint.
export function appendEvents(out:PatternRow[],lane:Automation,binding:Output,ticks:(step:number)=>number) {
  const points=lane.points
  if(!points.length)return
  const times=points.map(p=>ticks(p.step))
  let span=0
  const continuous=(p:AutomationPoint,i:number)=>i+1<points.length&&p.shape!=='hold'&&p.value!==points[i+1]!.value
  for(const [i,p] of points.entries())if(continuous(p,i))span+=times[i+1]!-times[i]!
  const stride=Math.max(1,Math.ceil(span/Math.max(1,50_000-points.length)))
  const emit=(tick:number,value:number)=>{
    if(out.length>=1_000_000)throw new Error('Too many FL pattern events.')
    out.push({tick,raw:binding.raw,value})
  }
  for(const [i,p] of points.entries()){
    const start=times[i]!,end=times[i+1]
    if(start===end)continue
    let value=binding.write(p.value)
    emit(start,value)
    if(end===undefined||!continuous(p,i)||points.length>=50_000)continue
    for(let at=start+stride;at<end;at+=stride){
      const v=binding.write(interpolatePoint(p,points[i+1]!, (at-start)/(end-start)))
      if(v!==value){emit(at,v);value=v}
    }
  }
}
export function eventData(rows:PatternRow[]) {
  const data=new Uint8Array(rows.length*12),view=new DataView(data.buffer)
  rows.sort((a,b)=>a.tick-b.tick)
  rows.forEach(({tick,raw,value},i)=>{
    view.setInt32(i*12,tick,true)
    view.setUint32(i*12+4,raw,true)
    view.setInt32(i*12+8,value,true)
  })
  return data
}
