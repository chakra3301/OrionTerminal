import { isWaveParameter, setWaveControl, waveControls, waveValue } from './directWaveControls'
import { isSend, isUnrouted, sendTarget, sendValue, setSend } from './audioRouting'
import { compileFormula } from './formula'
import { isNativeParameter, nativeParam, nativeValue, setNativeValue } from './unitNative'
import { defaultGranular, grainControl, grainIndex, grainNames, grainValue, isGranularParameter } from './granular'
import { defaultTransistor, isTransistorParameter, transistorIndex, transistorNames, transistorTone, transistorValues } from './transistor'
import { defaultClassic, isClassic, isClassicParameter, classicControls, classicIndex, supportsClassic } from './classicSynth'
import { defaultPercussion, isPercussion, isPercussionParameter, percussionControls, percussionIndex, percussionValues, supportsPercussion } from './percussion'
import { fmPosition, fmKnobs, fmKey, fmAvailable, fmIndex, isFmParameter, setFmPosition } from './fmControl'
import { cloneFm, defaultFm } from './fm'
import { defaultGms, isGmsParameter, gmsIndex, gmsNames } from './gms'
import { defaultOgun, isOgunParameter, ogunIndex, ogunNames } from './ogun'
import { defaultKeys, isKeysParameter, keysIndex, keyNames } from './keysSettings'
import { defaultFlex, isFlexParameter, flexIndex, flexNames } from './flex'
import { hasModPanel, isOscTarget, oscAvailable, oscDials, oscKey, oscPosition, setOscDial } from './oscControls'
import { harmonicCaption, isHarmonicKey } from './harmonicParams'
import { harmonicControl, harmonicField, harmonicLayout, setHarmonicControl } from './formatsHarmonicEdit'
import { imageKey, imageModule, imageParams, imageRanges, imageValue, isImageTarget, setImageControl } from './spectralControls'
import { defaultMini, miniNames, miniIndex, isMiniParameter } from './mini'
import { continuousSource, eventTime, punchPoint, type Punch } from './recordControls'
import { afterStep,insertDialPoint } from './curve'
import { automatable, controls, denormalize, normalize, setEq, settings } from './fx'
import { visualAvailable, visualValue, visualControls } from './visualizer'
import { isSurfaceKey, surfaceLabel, surfaceWidget, surfaceWaiting, surfacePorts, touchSurface } from './surface'
import { mixerOutputs } from './controllerPorts'
import { noteOutputs } from './noteController'
import { MAX_EFFECT_SLOTS } from './slotCount'
import { clamp, uid, type Automation, type Channel, type ChannelTarget, type EffectType, type InternalLink, type Parameter, type Pattern, type Project } from './model'
import { effects } from './effectNames'
import { bandKeys, bandNames, bandPosition, bandTarget, bandValue, defaultBands, unpackBand } from './insertEq'
import { projectAutomation, recordingSource } from './automationClips'
export { activePlacement } from './automationClips'

export function projectedPoints(p:Project,lane:Automation) {
  if(!lane.clips)return lane.lfo?.enabled?projectAutomation(p,lane,0):lane.points
  const d=decodeTarget(lane.target)
  const waiting=d?.kind==='effect'&&d.effect==='surface'&&surfaceWaiting(p.inserts[lane.insert]?.effects[d.slot]??undefined,d.key)
  return projectAutomation(p,lane,waiting?-1:normalized(lane.target,targetValue(p,lane)))
}

export type Target=Pick<Automation,'insert'|'target'>
export type Binding=Target&{channel:number;cc:number}

export function matches(a:Target,b:Target){return a.insert===b.insert&&a.target===b.target}
export function fxTarget(slot:number,type:EffectType,name:string):Parameter{return 'fx:'+slot+':'+type+':'+name as Parameter}
export function chTarget(id:string,key:ChannelTarget):Parameter{return 'ch:'+id+':'+key as Parameter}

export function decodeTarget(target:Parameter) {
  if(target==='tempo'||target==='masterPitch'||target==='swing')return {kind:'global' as const,key:target}
  if(target==='volume'||target==='pan'||target==='separation')return {kind:'mixer' as const,key:target}
  if(typeof target!=='string'||target.length>4224)return
  if(isSend(target))return {kind:'mixer' as const,key:target}
  if(isUnrouted(target))return {kind:'mixer' as const,key:sendTarget(Number(target.slice(9)))}
  if(/^eq:[012]:(gain|frequency|width)$/.test(target))return {kind:'mixer' as const,key:target as ReturnType<typeof bandTarget>}
  if(target.startsWith('ch:')) {
    const last=target.lastIndexOf(':')
    const key=target.slice(last+1)
    if(last>3&&(instrumentParameter(key)||['volume','pan','cutoff','multiplier','bend','modX','modY','enabled'].includes(key)))return {kind:'channel' as const,id:target.slice(3,last),key:key as ChannelTarget}
    return
  }
  const [source,index,type,name,...rest]=target.split(':')
  if(!index||!/^(?:0|[1-9]\d?)$/.test(index)||Number(index)>=MAX_EFFECT_SLOTS)return
  if(source==='slot'&&(type==='mix'||type==='enabled')&&name===undefined)
    return {kind:'slot' as const,key:type,slot:Number(index)} as const
  if(source!=='fx'||!type||!Object.hasOwn(effects,type)||!name||rest.length)return
  const effect=type as EffectType
  if((effect==='native'&&isNativeParameter(name))||automatable(effect,name))return {kind:'effect' as const,key:name,slot:Number(index),effect}
}

function instrumentParameter(key:string){
  return isWaveParameter(key)||isFmParameter(key)||isOscTarget(key)||isImageTarget(key)||isHarmonicKey(key)||isGranularParameter(key)||isTransistorParameter(key)||isClassicParameter(key)||isPercussionParameter(key)||isNativeParameter(key)||isMiniParameter(key)||isOgunParameter(key)||isGmsParameter(key)||isKeysParameter(key)||isFlexParameter(key)
}
export const canGate=(c:Channel)=>c.voice!=='midiout'&&!c.controller
function channelSupports(c:Channel,key:ChannelTarget) {
  if(key==='enabled')return canGate(c)
  if(isWaveParameter(key))return !!c.directWave
  if(isNativeParameter(key))return c.voice==='native'&&!!nativeParam(c.native,key)
  if(isOscTarget(key))return oscAvailable(c,key)
  if(isHarmonicKey(key))return !!harmonicField(c,key)
  if(isImageTarget(key))return !!imageModule(c,key)
  if(isMiniParameter(key))return c.voice==='mini'
  if(isGranularParameter(key))return !!c.granular
  if(isTransistorParameter(key))return c.voice==='transistor'
  if(isClassicParameter(key))return isClassic(c.voice)&&supportsClassic(c.voice,classicIndex(key))
  if(isPercussionParameter(key))return isPercussion(c.voice)&&supportsPercussion(c.voice,percussionIndex(key))
  if(isFmParameter(key))return c.voice==='fm'
  if(isGmsParameter(key))return c.voice==='gms'
  if(isOgunParameter(key))return c.voice==='ogun'
  if(isKeysParameter(key))return c.voice==='flkeys'
  if(isFlexParameter(key))return c.voice==='flex'
  return true
}

export function activeTarget(p:Project,t:Target) {
  const d=decodeTarget(t.target)
  const insert=p.inserts[t.insert]
  if(!insert||!d)return false
  if(d.kind==='global')return t.insert===0
  if(d.kind==='mixer'){
    if(!isSend(d.key))return true
    const to=Number(d.key.slice(5))
    return t.insert>0&&t.insert!==to&&!!p.inserts[to]&&(sendValue(insert,to)===undefined)===isUnrouted(t.target)
  }
  if(d.kind==='channel')return p.channels.some(c=>c.id===d.id&&c.insert===t.insert&&channelSupports(c,d.key))
  const fx=insert.effects[d.slot]
  if(d.kind==='slot')return !fx
  if(fx?.type==='visualizer'&&d.effect==='visualizer'&&d.key!=='mix'&&d.key!=='enabled')return visualAvailable(fx,d.key)
  if(fx?.type==='surface'&&d.effect==='surface'&&isSurfaceKey(d.key))return !!surfaceWidget(fx,d.key)
  return fx?.type===d.effect&&(!isNativeParameter(d.key)||!!nativeParam(fx.native,d.key))
}

export function controllerSource(p:Project,t:InternalLink) {
  if(t.channel!==undefined){
    const c=p.channels.find(c=>c.id===t.channel)
    return t.source===0&&t.slot===0&&!!c?.controller&&noteOutputs(c.voice).some(v=>v===t.output)
  }
  return mixerOutputs(p.inserts[t.source]?.effects[t.slot]).includes(t.output)
}

export const controllerLimit=1024
export function controllable(t:Target) {
  const d=decodeTarget(t.target)
  if(!d||d.kind==='slot'||d.kind==='global'||isUnrouted(t.target))return false
  if(d.kind==='channel')return !isNativeParameter(d.key)
  if(d.kind==='effect')return !isNativeParameter(d.key)&&automatable(d.effect,d.key)
  return true
}

export function setController(p:Project,t:Target,source?:Pick<InternalLink,'source'|'slot'|'output'|'mapping'|'channel'>) {
  const keep=(p.controllers??[]).filter(v=>!matches(v,t))
  if(source) {
    const next:InternalLink={insert:t.insert,target:t.target,...source}
    if(!controllable(t)||!activeTarget(p,t)||!controllerSource(p,next)||keep.length>=controllerLimit)return false
    if(next.mapping!==undefined)try{compileFormula(next.mapping,true)}catch{return false}
    keep.push(next)
    if(p.links)p.links=p.links.filter(v=>!matches(v,t))
  }
  p.controllers=keep.length?keep:undefined
  return true
}

export function updateTargets(p:Project) {
  if(!p.automation.length&&!p.links?.length&&!p.controllers?.length&&!p.patterns.some(a=>a.events?.length)&&!p.alternates?.some(a=>a.automation.length))return
  const positions=new Map(p.channels.map(c=>[c.id,c]))
  const lookup=(id:string,key:ChannelTarget)=>{
    const ch=positions.get(id)
    if(ch&&channelSupports(ch,key))return ch.insert
  }
  // Called on a finalized draft. Keep untouched arrays shared with history,
  // including automation on Playlists that are not open.
  function sync<T extends Target>(rows:T[]) {
    let result:T[]|undefined
    for(let i=0;i<rows.length;i++) {
      const t=rows[i]!,param=decodeTarget(t.target)
      // E223 and E227 address wet or enable even on empty slots. Bind
      // that lane only when its actual slot acquires an effect.
      const fx=param?.kind==='slot'?p.inserts[t.insert]?.effects[param.slot]:null
      const route=param?.kind==='mixer'&&isUnrouted(t.target)&&isSend(param.key)&&
        activeTarget(p,{target:param.key,insert:t.insert})?param.key:undefined
      const target=param?.kind==='slot'&&fx?fxTarget(param.slot,fx.type,param.key):route??t.target
      const insert=fx||route?t.insert:param?.kind==='channel'?lookup(param.id,param.key):activeTarget(p,t)?t.insert:undefined
      if((insert!==t.insert||target!==t.target)&&!result)result=rows.slice(0,i)
      if(result&&insert!==undefined) {
        // A moved effect keeps its own existing mix lane in preference
        // to a second destination at the same address.
        if(target!==t.target&&rows.some(row=>row.insert===insert&&row.target===target))continue
        result.push(insert===t.insert&&target===t.target?t:{...t,insert,target})
      }
    }
    return result??rows
  }
  let patterns:Project['patterns']|undefined
  p.patterns.forEach((pattern,index)=>{
    if(!pattern.events?.length)return
    const events=sync(pattern.events)
    if(events!==pattern.events){
      patterns??=p.patterns.slice()
      patterns[index]={...pattern,events:events.length?events:undefined}
    }
  })
  if(patterns)p.patterns=patterns
  p.automation=sync(p.automation)
  if(p.links)p.links=sync(p.links)
  if(p.controllers){
    const synced=sync(p.controllers)
    p.controllers=synced.every(t=>controllerSource(p,t))?synced:synced.filter(t=>controllerSource(p,t))
  }
  if(p.alternates) {
    const next=p.alternates.map(row=>{
      const automation=sync(row.automation)
      return row.automation===automation?row:{...row,automation}
    })
    if(next.some((row,i)=>row!==p.alternates![i]))p.alternates=next
  }
}

export function swapTargets(p:Project,index:number,a:number,b:number) {
  for(const c of p.controllers??[])if(!c.channel&&c.source===index&&(c.slot===a||c.slot===b))c.slot=c.slot===a?b:a
  for(const t of [...p.controllers??[],...p.automation,...p.patterns.flatMap(a=>a.events??[]),...p.alternates?.flatMap(a=>a.automation)??[],...p.links??[]]) {
    if(t.insert!==index)continue
    const d=decodeTarget(t.target)
    if(d?.kind==='effect'&&(d.slot===a||d.slot===b))t.target=fxTarget(d.slot===a?b:a,d.effect,d.key)
  }
}

export function normalized(target:Parameter,value:number) {
  const d=decodeTarget(target)
  if(!d)return 0
  if(d.kind==='slot')return clamp(value,0,1)
  if(d.kind==='effect')return d.key==='enabled'||d.key==='mix'||isNativeParameter(d.key)?clamp(value,0,1):clamp(normalize(controls(d.effect,.5)[d.key]!,value),0,1)
  if(d.kind==='global')return clamp(d.key==='tempo'?(value-10)/512:d.key==='masterPitch'?.5+value/24:value,0,1)
  if(d.key==='enabled'||d.key==='modX'||d.key==='modY'||instrumentParameter(d.key))return clamp(value,0,1)
  if(d.key==='bend')return clamp(value/96+.5,0,1)
  if(d.key==='multiplier')return clamp(value/2,0,1)
  if(isSend(d.key))return clamp(value/1.25,0,1)
  if(d.kind==='mixer'&&d.key.startsWith('eq:'))return bandPosition(unpackBand(d.key).field,value)
  return clamp(d.key==='cutoff'?Math.log(Math.max(20,value)/20)/Math.log(1000):d.key==='volume'?value/1.25:(value+1)/2,0,1)
}
export function level(target:Parameter,position:number) {
  const d=decodeTarget(target)
  if(!d)return 0
  if(d.kind==='slot')return clamp(position,0,1)
  if(d.kind==='effect')return d.key==='enabled'||d.key==='mix'||isNativeParameter(d.key)?position:denormalize(controls(d.effect,.5)[d.key]!,position)
  if(d.kind==='global')return d.key==='tempo'?10+position*512:d.key==='masterPitch'?(position-.5)*24:position
  if(d.key==='enabled'||d.key==='modX'||d.key==='modY'||instrumentParameter(d.key))return position
  if(d.key==='bend')return (position-.5)*96
  if(d.key==='multiplier')return position*2
  if(isSend(d.key))return position*1.25
  if(d.kind==='mixer'&&d.key.startsWith('eq:'))return bandValue(unpackBand(d.key).field,position)
  return d.key==='cutoff'?20*1000**position:d.key==='volume'?position*1.25:position*2-1
}

export function targetValue(p:Project,t:Target,reset=false) {
  const d=decodeTarget(t.target)
  if(!d)return 0
  if(d.kind==='slot')return 1
  if(d.kind==='global')return d.key==='tempo'?(reset?130:p.bpm):reset?0:p[d.key]??0
  if(d.kind==='channel') {
    const channel=p.channels.find(c=>c.id===d.id)
    if(d.key==='enabled')return Number(reset||!channel?.muted)
    if(isWaveParameter(d.key))return waveValue(reset?undefined:channel?.directWave,d.key)
    if(isNativeParameter(d.key))return nativeValue(channel?.native,d.key,reset)
    if(isGranularParameter(d.key))return grainValue(reset||!channel?.granular?defaultGranular():channel.granular,grainIndex(d.key))
    if(isTransistorParameter(d.key))return transistorTone(reset||!channel?.transistor?defaultTransistor():channel.transistor).values[transistorIndex(d.key)]!
    if(isClassicParameter(d.key)){
      if(!channel||!isClassic(channel.voice))return 0
      return (reset||!channel.classic?defaultClassic(channel.voice):channel.classic).values[classicIndex(d.key)]??0
    }
    if(isPercussionParameter(d.key)){
      if(!channel||!isPercussion(channel.voice))return 0
      const patch=reset||!channel.percussion?defaultPercussion(channel.voice):channel.percussion
      const i=percussionIndex(d.key)
      return percussionValues(patch,i)[i%64]??0
    }
    if(isFmParameter(d.key))return fmPosition(reset?undefined:channel?.fm??defaultFm,fmIndex(d.key))
    if(isGmsParameter(d.key))return (reset?defaultGms():channel?.gms??defaultGms()).values[gmsIndex(d.key)]!
    if(isOgunParameter(d.key))return (reset?defaultOgun():channel?.ogun??defaultOgun()).values[ogunIndex(d.key)]!
    if(isKeysParameter(d.key)){
      const patch=channel?.piano
      return (reset||!patch?defaultKeys(patch?.name):patch).values[keysIndex(d.key)]!
    }
    if(isFlexParameter(d.key)){
      const flex=channel?.flex
      return (reset||!flex?defaultFlex(flex?.pack,flex?.preset):flex).values[flexIndex(d.key)]!
    }
    if(isOscTarget(d.key))return channel?oscPosition(channel,d.key,reset):0
    if(isHarmonicKey(d.key))return harmonicControl(channel,d.key,reset)
    if(isImageTarget(d.key))return imageValue(imageModule(channel,d.key),d.key,reset)
    if(isMiniParameter(d.key)){
      if(d.key==='wheel')return reset?0:channel?.wheel??0
      return (reset?defaultMini:channel?.mini??defaultMini)[miniIndex(d.key)]!
    }
    const base=d.key==='cutoff'?20000:d.key==='volume'?.78:d.key==='multiplier'?1:d.key==='modX'||d.key==='modY'?.5:0
    return channel&&!reset?channel[d.key]??base:base
  }
  const row=p.inserts[t.insert]
  if(!row)return 0
  if(d.kind==='mixer') {
    if(isSend(d.key))return reset?1:sendValue(row,Number(d.key.slice(5)))??0
    if(d.key==='volume')return reset?(t.insert?1:.8):row.volume
    if(d.key==='pan'||d.key==='separation')return reset?0:row[d.key]??0
    const {index,field}=unpackBand(d.key)
    return ((!reset&&row.eq)||defaultBands())[index]![field]
  }
  const fx=row.effects[d.slot]
  if(!fx||fx.type!==d.effect)return 0
  if(isNativeParameter(d.key))return nativeValue(fx.native,d.key,reset)
  if(d.key==='enabled')return Number(reset||fx.enabled)
  if(d.key==='mix')return reset?(['delay','reverb','chorus','convolver'].includes(d.effect)?.32:1):fx.mix
  if(reset&&fx.type==='visualizer')return visualValue(fx,d.key)
  if(reset&&fx.type==='surface')return surfaceWidget(fx,d.key)?.initial??0
  return reset?controls(d.effect,fx.amount)[d.key]!.initial:settings(fx)(d.key)
}

export function targets(p:Project,insert:number,pattern?:Pattern) {
  const rows:{target:Parameter;name:string;initial:number;center:boolean}[]=[]
  const record=(target:Parameter,name:string,center=false)=>{
    const initial=normalized(target,targetValue(p,{insert,target}))
    rows.push({target,name,initial,center})
  }
  record('volume','Volume')
  record('pan','Pan',true)
  if(insert===0) {
    record('tempo','Tempo')
    record('masterPitch','Master pitch',true)
    record('swing','Main swing')
  }
  record('separation','Stereo separation',true)
  const source=p.inserts[insert]
  const linked=new Set<Parameter>()
  for(const lane of pattern?pattern.events??[]:p.automation)if(lane.insert===insert)linked.add(lane.target)
  if(insert>0&&source){
    const output=(to:number)=>record(sendTarget(to),'Send to '+(p.inserts[to]?.name??to))
    if(!source.noOutput)output(source.route??0)
    for(const send of source.sends??[])output(send.insert)
    for(const target of linked)if(isUnrouted(target)){
      const to=Number(target.slice(9))
      record(target,'Disconnected · Send to '+(p.inserts[to]?.name??to))
    }
  }
  bandNames.forEach((name,i)=>{
    for(const field of bandKeys)record(bandTarget(i,field),name+' · '+field,field==='gain')
  })
  // Imported empty-slot controls can be beyond the last occupied slot,
  // or in a gap that Array.forEach skips on sparse effect arrays.
  for(let slot=0;source&&slot<MAX_EFFECT_SLOTS;slot++){
    const fx=source.effects[slot]
    if(!fx){
      for(const key of ['mix','enabled'] as const){
        const target=`slot:${slot}:${key}` as const
        if(linked.has(target))
          record(target,(slot+1)+' · Empty slot · '+(key==='mix'?'Mix':'Enabled'))
      }
      continue
    }
    const label=(slot+1)+' · '+(fx.name??fx.native?.name??effects[fx.type])+' · '
    if(fx.type==='native')for(const param of fx.native?.controls??[])
      record(fxTarget(slot,fx.type,'native'+param.id),label+param.name,param.min===-param.max&&!param.log)
    record(fxTarget(slot,fx.type,'mix'),label+'Mix')
    record(fxTarget(slot,fx.type,'enabled'),label+'Enabled')
    if(fx.type==='visualizer'){
      for(const [key,name] of visualControls(fx))record(fxTarget(slot,fx.type,key),label+name,false)
      continue
    }
    if(fx.type==='surface'){
      for(const key of surfacePorts(fx))record(fxTarget(slot,fx.type,key),label+surfaceLabel(fx,key),false)
      continue
    }
    for(const [key,spec] of Object.entries(controls(fx.type,fx.amount))) {
      if(automatable(fx.type,key,fx))record(fxTarget(slot,fx.type,key),label+spec.name,spec.min===-spec.max)
    }
  }
  for(const c of p.channels)if(c.insert===insert) {
    if(canGate(c))record(chTarget(c.id,'enabled'),c.name+' · Enabled')
    record(chTarget(c.id,'volume'),c.name+' · Volume')
    record(chTarget(c.id,'pan'),c.name+' · Pan',true)
    record(chTarget(c.id,'cutoff'),c.name+' · Cutoff')
    record(chTarget(c.id,'bend'),c.name+' · Pitch',true)
    if(c.voice==='native')for(const param of c.native?.controls??[])
      record(chTarget(c.id,`native${param.id}`),c.name+' · '+param.name,param.min===-param.max&&!param.log)
    if(c.directWave)for(const {key,name} of waveControls)record(chTarget(c.id,key),c.name+' · DirectWave '+name)
    if(c.granular)grainNames.forEach((name,i)=>record(chTarget(c.id,`grain${i}`),c.name+' · '+name,i===3))
    if(c.voice==='transistor')transistorNames.forEach((name,i)=>record(chTarget(c.id,`acid${i}`),c.name+' · '+name,i===0))
    if(isClassic(c.voice))for(const [i,name] of Object.entries(classicControls[c.voice]))
      record(chTarget(c.id,`classic${Number(i)}`),c.name+' · '+name,c.voice==='boobass')
    if(isPercussion(c.voice)){
      const selected=c.percussion?.selected??0
      const pad=c.percussion?.pads?.[selected]
      percussionControls[c.voice].forEach((name,i)=>record(chTarget(c.id,`perc${selected*64+i}`),
        c.name+(pad?' · '+pad.key+' '+pad.name:'')+' · '+name,false))
    }
    if(c.voice==='gms')gmsNames.forEach((name,i)=>record(chTarget(c.id,`gms${i}`),c.name+' · '+name,[1,2,55,56,57,58,59,60].includes(i)))
    if(c.voice==='ogun')ogunNames.forEach((name,i)=>record(chTarget(c.id,`ogun${i}`),c.name+' · '+name,[1,2,8].includes(i)))
    if(c.voice==='flkeys')keyNames.forEach((name,i)=>record(chTarget(c.id,`piano${i}`),c.name+' · '+name,[2,8,10,11,12].includes(i)))
    if(c.voice==='flex')flexNames.forEach((name,i)=>{
      if(name)record(chTarget(c.id,`flex${i}`),c.name+' · '+name,i===39)
    })
    if(hasModPanel(c))for(const [n,d] of oscDials)if(n>20||c.voice==='osc3')
      record(chTarget(c.id,oscKey(n)),c.name+' · '+d.name,d.min<0)
    if(c.voice==='additive'&&c.additive?.origin){
      const source=harmonicLayout(c.additive)
      if(source)for(const {spec} of source.fields.values())record(chTarget(c.id,spec.key),
        c.name+' · '+harmonicCaption(source.kind,spec),spec.min<0)
    }
    if(c.voice==='additive')c.additive?.parts.forEach((part,i)=>{
      if(part.image)for(const k of imageParams)record(chTarget(c.id,imageKey(i,k)),
        c.name+' · Image '+(i?'B':'A')+' '+imageRanges[k][0],imageRanges[k][1]<0)
    })
    if(c.voice==='mini'){
      miniNames.forEach((name,i)=>record(chTarget(c.id,`mini${i}`),c.name+' · '+name,[1,16,20].includes(i)))
      record(chTarget(c.id,'wheel'),c.name+' · Modulation wheel')
    }
    if(c.voice==='fm'){
      record(chTarget(c.id,'modX'),c.name+' · Mod X',true)
      record(chTarget(c.id,'modY'),c.name+' · Mod Y',true)
      for(const [id,d] of fmKnobs)if(fmAvailable(c.fm??defaultFm,d))
        record(chTarget(c.id,fmKey(id)),c.name+' · '+d.name,d.min<0)
    }
    record(chTarget(c.id,'multiplier'),c.name+' · Volume multiplier',true)
  }
  return rows
}

export function link(p:Project,b:Binding) {
  if(p.controllers)setController(p,b)
  p.links=(p.links??[]).filter(x=>!matches(x,b)&&(x.channel!==b.channel||x.cc!==b.cc))
  if(p.links.length<1002)p.links.push(b)
}
export function addLane(p:Project,t:Target,lanes=p.automation) {
  let row=lanes.find(r=>matches(r,t))
  if(row)return row
  if(lanes.length>=1024||!activeTarget(p,t))return
  const initial=normalized(t.target,targetValue(p,t))
  row={id:uid(),insert:t.insert,target:t.target,points:[{step:0,value:initial}]}
  lanes.push(row)
  return row
}
export function changeMixer(p:Project,t:Target,value:number,recordAt?:number,patternId?:string,punch?:Punch) {
  const dest=decodeTarget(t.target)
  if(!dest||!Number.isFinite(value)||t.insert<0||t.insert>=p.inserts.length)return
  if(dest.kind==='effect'&&dest.key!=='mix'&&dest.key!=='enabled'&&!isNativeParameter(dest.key)){
    const dial=controls(dest.effect,.5)[dest.key]
    if(dial?.choices)value=clamp(Math.round(value),dial.min,dial.max)
  }
  if(recordAt!==undefined) {
    const pattern=patternId?p.patterns.find(a=>a.id===patternId):undefined
    const lane=patternId?(pattern&&addLane(p,t,pattern.events??=[])):addLane(p,t)
    if(lane) {
      // Coalesce high-rate MIDI or pointer gestures on one PPQ tick.
      const time=clamp(punch?recordAt:eventTime(p,recordAt,false,0),0,pattern?.length??1_000_000)
      const previous=punch?continuousSource(p,lane,time,punch):undefined
      const incoming=recordingSource(p,lane,time)
      if(incoming) {
        const {points,step}=incoming
        const point={step,value:normalized(t.target,value)}
        if(punch)punchPoint(points,step,point.value,punch.options,previous)
        else{
          const position=afterStep(points,step)
          if(points[position-1]?.step===step)points[position-1]={...points[position-1],...point}
          else if(points.length<50000)points.splice(position,0,insertDialPoint(points,position,point))
        }
      }
    }
  }
  if(dest.kind==='global') {
    if(t.insert===0)p[dest.key==='tempo'?'bpm':dest.key]=value
    return
  }
  if(dest.kind==='slot'||isUnrouted(t.target))return
  if(dest.kind==='channel') {
    const c=p.channels.find(c=>c.id===dest.id)
    if(!c)return
    if(dest.key==='enabled'){
      if(canGate(c))c.muted=value<.5
    }else if(isNativeParameter(dest.key)){
      if(c.voice==='native')setNativeValue(c.native,dest.key,value)
    }else if(isWaveParameter(dest.key)){
      if(c.directWave)setWaveControl(c.directWave,dest.key,value)
    }else if(isGranularParameter(dest.key)){
      if(c.granular)grainControl(c.granular,grainIndex(dest.key),value)
    }else if(isTransistorParameter(dest.key)){
      if(c.voice==='transistor')transistorValues(c.transistor??=defaultTransistor())[transistorIndex(dest.key)]=clamp(value,0,1)
    }else if(isClassicParameter(dest.key)){
      const i=classicIndex(dest.key)
      if(isClassic(c.voice)&&supportsClassic(c.voice,i))(c.classic??=defaultClassic(c.voice)).values[i]=clamp(value,0,1)
    }else if(isPercussionParameter(dest.key)){
      const i=percussionIndex(dest.key)
      if(isPercussion(c.voice)&&supportsPercussion(c.voice,i))
        percussionValues(c.percussion??=defaultPercussion(c.voice),i)[i%64]=clamp(value,0,1)
    }else if(isFmParameter(dest.key)){
      if(c.voice==='fm')setFmPosition(c.fm??=cloneFm(defaultFm),fmIndex(dest.key),value)
    }else if(isGmsParameter(dest.key)){
      if(c.voice==='gms')(c.gms??=defaultGms()).values[gmsIndex(dest.key)]=clamp(value,0,1)
    }else if(isOgunParameter(dest.key)){
      if(c.voice==='ogun')(c.ogun??=defaultOgun()).values[ogunIndex(dest.key)]=clamp(value,0,1)
    }else if(isKeysParameter(dest.key)){
      if(c.voice==='flkeys')(c.piano??=defaultKeys()).values[keysIndex(dest.key)]=clamp(value,0,1)
    }else if(isFlexParameter(dest.key)){
      if(c.voice==='flex')(c.flex??=defaultFlex()).values[flexIndex(dest.key)]=clamp(value,0,1)
    } else if(isOscTarget(dest.key))setOscDial(c,dest.key,value,p.bpm)
    else if(isHarmonicKey(dest.key))setHarmonicControl(c,dest.key,value)
    else if(isImageTarget(dest.key))setImageControl(c,dest.key,value)
    else if(isMiniParameter(dest.key)){
      if(c.voice!=='mini')return
      if(dest.key==='wheel')c.wheel=clamp(value,0,1)
      else (c.mini??=defaultMini.slice())[miniIndex(dest.key)]=clamp(value,0,1)
    } else c[dest.key]=value
    return
  }
  const insert=p.inserts[t.insert]!
  if(dest.kind==='mixer') {
    const key=dest.key
    if(key==='volume'||key==='pan'||key==='separation')insert[key]=value
    else if(isSend(key)){
      if(activeTarget(p,t))setSend(insert,Number(key.slice(5)),value)
    }else {
      const {index,field}=unpackBand(key)
      const bands=insert.eq??=defaultBands()
      bands[index]![field]=value
    }
  } else {
    const fx=insert.effects[dest.slot]
    if(fx?.type!==dest.effect)return
    if(fx.type==='surface')touchSurface(fx,dest.key)
    if(isNativeParameter(dest.key))setNativeValue(fx.native,dest.key,value)
    else if(dest.key==='enabled')fx.enabled=value>=.5
    else if(dest.key==='mix')fx.mix=value
    else if(fx.type!=='eq'||!setEq(fx,dest.key,value))fx.params={...fx.params,[dest.key]:value}
  }
}
