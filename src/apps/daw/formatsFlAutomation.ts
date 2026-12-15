import { expandedMixer } from './formatsFlSlots'
import { isWaveParameter, waveIndex } from './directWaveControls'
import { isEffectSlot } from './slotCount'
import { fmIndex, isFmParameter } from './fmControl'
import { effectScale, fromWire, toWire, type Conversion } from './flControlScale'
import type { FlLayout } from './formatsFlLayout'
import { limiterKeys,limiterRanges } from './fxDynamics'
import { compileFormula } from './formula'
import { spaceKeys, spaceSpecs } from './fxSpace'
import { peakKeys, formulaKeys } from './formatsController'
import { curveKind, curveAmount } from './formatsCurve'
import { decodeClipLfo, decodeEnvelope, lfoWords } from './formatsEnvelope'
import { copyClipLfo, lfoPoints } from './automationLfo'
export { decodeEnvelope } from './formatsEnvelope'
import { grainIndex, isGranularParameter } from './granular'
import { isTransistorParameter, transistorIndex } from './transistor'
import { poiMapped } from './classicDelay'
import { classicIndex, isClassicParameter } from './classicSynth'
import { liveKey, liveSlot } from './formatsPercussion'
import { isPercussionParameter, percussionIndex } from './percussion'
import { isNativeParameter } from './unitNative'
import { hasModPanel, isOscTarget, oscIndex, oscKey } from './oscControls'
import { exportNativeHarmonic, harmonicField } from './formatsHarmonicEdit'
import { harmonicCaption, harmonicKey, isHarmonicKey } from './harmonicParams'
import { isImageTarget } from './spectralControls'
import { miniIndex, isMiniParameter } from './mini'
import { ogunIndex, isOgunParameter } from './ogun'
import { visualKeys, visualAddressLimit } from './visualizer'
import { surfaceKeys } from './surface'
import { mixerOutputs } from './controllerPorts'
import { xyKeys, xyzKeys } from './controllerPad'
import { noteOutputs } from './noteController'
import { gmsIndex, isGmsParameter } from './gms'
import { keysIndex, isKeysParameter } from './keysSettings'
import { flexIndex, isFlexParameter } from './flex'
import { philterFields,studioKeys,studioSpecs } from './fxStudio'
import { freeFilterBand, legacyRoom } from './formatsLegacyEffects'
import { legacyWrapped } from './formatsFlLegacyWrapper'
import { grossKeys } from './formatsFlModifiers'
import { PatternAutomation, appendEvents, eventData, eventWriter, type PatternRow, type PatternDestination } from './formatsPatternAutomation'
import { isSend, sendTarget } from './audioRouting'
import { activeTarget, canGate, setController, chTarget, decodeTarget, fxTarget, type Target } from './automation'
import { clamp, makeInsert, stepsPerBeat, uid, type Automation, type AutomationPlacement, type Channel, type ChannelParameter, type EffectType, type InternalLink, type Pattern, type Project } from './model'

type Point = Automation['points'][number]
type Effect=import('./model').Effect
export type PatcherHosts=Map<number,Map<number,{owner:Channel|Effect;parameter:number}>>
type Envelope = {wire: DataView; min: number; max: number; points?: Point[]; lfo?: Automation['lfo']}
type Placement = {source:number; track:number; muted:boolean; start: number; length: number; offset: number; at?:number}
type Rack=ReadonlyMap<number,{channel:Channel}>
type ParameterAddress=Conversion&{parameter:number;address:number}

// The traditional mixer reserves 126 for the current track. Projects
// with more inserts use the growable mixer and its larger address space.
export const mixerBase=(project:Project)=>expandedMixer(project)?0x7000:0x2000
export function mixerAddress(address: number) {
  const i = (address - (address >= 0x7000 ? 0x7000 : 0x2000)) / 64
  return Number.isInteger(i) && i >= 0 && i <= (address >= 0x7000 ? 500 : 125) ? i : -1
}

// The growable mixer's send block overlaps pre-FL-12 plug-in IDs.
// The track address, not the project version, selects the namespace.
export const sendId=(address:number,to:number)=>(address>=0x7000?0x2000:0x1f40)+to
function sendIndex(address:number,parameter:number) {
  if(address<0x2000||address===0x4000||!isEffectSlot(address%64))return
  const index=parameter-sendId(address,0)
  if(index>=0&&index<=(address>=0x7000?500:125))return index
}

// Isolated controller sweeps confirmed that a channel's volume tops out
// at 100%, while mixer faders and Fruity Balance reach 125%.
const parameterId:Record<ChannelParameter|'enabled',number>={enabled:7,volume:0,pan:1,cutoff:2,bend:4,multiplier:17,modX:0x8012,modY:0x8013}
const channelParameters=new Map(Object.entries(parameterId).map(([key,id])=>[id,key as ChannelParameter|'enabled']))
// GMS host knobs begin at 20. The host switches EG and LFO banks, while
// the preset stores both banks in alternating positions. Skip the banked
// controls until a particular bank can be identified unambiguously.
const gmsParams=new Map<number,number>()
for(let i=0;i<=14;i++)gmsParams.set(20+i,i)
gmsParams.set(36,15)
for(let i=40;i<=60;i++)gmsParams.set(15+i,i)
const globalId={tempo:5,masterPitch:2,swing:1} as const
const globals=new Map<number,keyof typeof globalId>([[5,'tempo'],[2,'masterPitch'],[1,'swing']])
const eqKeys=['gain','frequency','width','filter','order'].flatMap(name=>Array.from({length:7},(_,i)=>name+i))
const fxKeys:Partial<Record<EffectType,(string|undefined)[]>>={
  ...studioKeys,
  reverb:spaceKeys.reverb,
  delay:spaceKeys.delay,
  chorus:spaceKeys.chorus,
  compressor:spaceKeys.compressor,
  clipper:['threshold','trim'],
  stereo:['pan','trim','width','delay'],
  limiter:limiterKeys,
  visualizer:visualKeys,notebook:['page'],notebook2:['page'],
  surface:surfaceKeys,peak:peakKeys,formula:formulaKeys,xyctrl:xyKeys,xyzctrl:xyzKeys,
  convolver:['irDry','irWet','irIn','irOut'],
  grossbeat:grossKeys,
  pitcher:['speed','stereo','gender','fine'],
  // Each bank reserves 32 additional modulation controls after its send.
  // Packing the dials next to each other misroutes every bank after the first.
  lovephilter:['level','lfoAmount','follower','followerAttack','followerRelease','pattern','localX','localY',
    ...Array.from({length:8},(_,i)=>[
      ...['Env','Cutoff','Res','Low','Band','High','Amp','Mix','Pan','Volume','Input','Send'].map(k=>'b'+i+k),
      ...philterFields.flatMap(field=>
        ['Speed','Tension','Skew','Phase'].map(suffix=>'b'+i+field+suffix)),
    ]).flat()],
  waveshaper:['pre','blend','post'],fastdist:['pre','threshold','mode','blend','post'],
  // Soundgoodizer's state includes Amount, but controller 1 had no effect
  // in either pattern or playlist renders. Only the host controls map.
}
const mixerParameters=new Map<number,Automation['target']>([
  [0x1fc0,'volume'],[0x1fc1,'pan'],[0x1fc2,'separation'],
])
for(const i of [0,1,2] as const) {
  mixerParameters.set(0x1fd0+i,`eq:${i}:gain`)
  mixerParameters.set(0x1fd8+i,`eq:${i}:frequency`)
  mixerParameters.set(0x1fe0+i,`eq:${i}:width`)
}
const mixerParameterId=new Map(Array.from(mixerParameters,([id,key])=>[key,id]))
// The Drumpad and BassDrum wrappers expose their controls from zero.
// DrumSynth Live packs 38 controls per key. Orion keeps 64 possible
// addresses per key. Drumaxx puts five pad controls before the membrane.
function percussionAddress(voice:string,n:number,decode=false):number|undefined {
  if(voice==='drumsynth'){
    const stride=decode?38:64
    if(n>=0&&n<120*stride&&n%stride<38){
      // The legacy two-octave bank (keys 48–71) comes first in both
      // the state and the automation table. Keys 0–47 follow it.
      const bank=Math.floor(n/stride)
      return (decode?liveKey(bank)*64:liveSlot(bank)*38)+n%stride
    }
    return
  }
  if(voice==='drumaxx'){
    const pad=decode?n-5:n
    return pad>=0&&pad<38?decode?pad:n+5:undefined
  }
  const count=voice==='fruitkick'?6:voice==='drumpad'?38:voice==='bassdrum'?23:0
  if(n>=0&&n<count)return n
}
function destination(project:Project,rack:Rack,dest:number): (Target&Conversion)|undefined {
  const address=dest>>>16
  let parameter=dest&65535
  if(address===0x4000) {
    const target=globals.get(parameter)
    if(target)return {insert:0,target,scale:1}
    return
  }
  if(address<0x2000) {
    const channel=rack.get(address)?.channel
    const fm='sy'+(parameter-0x8000)
    if(channel?.fm?.native&&isFmParameter(fm)&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,fm),scale:1}
    const grain='grain'+(parameter-0x8000)
    // Detection and key assignment are patch settings. Host automation stops at Start.
    if(channel?.granular&&parameter<=0x800a&&isGranularParameter(grain)&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,grain),scale:1}
    if(channel?.additive?.origin&&parameter>=0x8000&&project.channels.includes(channel)){
      const field=harmonicField(channel,harmonicKey(parameter-0x8000))
      if(field){
        const {key,min,max}=field.spec
        return {insert:channel.insert,target:chTarget(channel.id,key),scale:1,harmonicRange:[min,max]}
      }
    }
    // Older converted patches expose only the first filter on the channel.
    if(channel?.additive&&((/^Harmor$/i.test(channel.source??'')&&parameter===0x8034)||
        (/^Harmless$/i.test(channel.source??'')&&parameter===0x8036))&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,'cutoff'),scale:Math.log(1500)/Math.log(1000)}
    if(channel&&channel.voice!=='osc3'&&hasModPanel(channel)&&project.channels.includes(channel)){
      const n=parameter===2?110:parameter===3?111:parameter===5?113:0
      if(n)return {insert:channel.insert,target:chTarget(channel.id,oscKey(n)),scale:1}
    }
    const osc=oscKey(parameter-0x8000)
    if(channel?.voice==='osc3'&&!/^Wasp(?: XT)?$/i.test(channel.source??'')&&isOscTarget(osc)&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,osc),scale:1}
    const acid='acid'+(parameter-0x8000)
    if(channel?.voice==='transistor'&&isTransistorParameter(acid)&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,acid),scale:1}
    const zone='dw'+(parameter-0x8000)
    if(channel?.directWave&&isWaveParameter(zone)&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,zone),scale:1}
    if(channel?.voice==='poizone'&&poiMapped(parameter-0x8000)&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,`classic${parameter-0x8000}`),scale:1}
    if(channel?.voice==='boobass'&&parameter>=0x8000&&parameter<=0x8002&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,`classic${parameter-0x8000}`),scale:1}
    const percussion=channel&&percussionAddress(channel.voice,parameter-0x8000,true)
    if(percussion!==undefined&&channel&&project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,`perc${percussion}`),scale:1}
    const gmsKey='gms'+gmsParams.get(parameter-0x8000)
    const key=channel?.voice==='gms'&&isGmsParameter(gmsKey)?gmsKey:
      channel?.voice==='ogun'&&parameter>=0x8000&&parameter<0x8000+20
      ? `ogun${parameter-0x8000}` as const : channel?.voice==='flkeys'&&parameter>=0x8000&&parameter<0x8000+15
      ? `piano${parameter-0x8000}` as const : channel?.voice==='flex'&&parameter>=0x8000&&parameter<0x8000+45
      ? `flex${parameter-0x8000}` as const : channel?.voice==='mini'&&parameter>=0x8000&&parameter<0x8000+43
      ? `mini${parameter-0x8000}` as const : channelParameters.get(parameter)
    if(!key)return
    if(key==='enabled'&&(!channel||!canGate(channel)))return
    if((key==='modX'||key==='modY')&&!channel?.fm)return
    if(channel && project.channels.includes(channel))
      return {insert:channel.insert,target:chTarget(channel.id,key),scale:key==='volume'?.8:1}
    return
  }
  const insert=mixerAddress(address&0xffc0)
  const slot=address&63
  if(insert<0)return
  const to=sendIndex(address,parameter)
  if(to!==undefined){
    const target=sendTarget(to)
    if(activeTarget(project,{insert,target}))return {insert,target,scale:1}
    return
  }
  const mixer=mixerParameters.get(parameter)
  // E227 can retain the selected slot on an insert-level destination.
  // FL renders with address bits 0 and 9 null against each other.
  if(isEffectSlot(slot)&&mixer)return {insert,target:mixer,scale:1}
  const fx=project.inserts[insert]?.effects[slot]
  if(!fx)return
  if(parameter===0x1f00)return {insert,target:fxTarget(slot,fx.type,'enabled'),scale:1}
  if(parameter===0x1f01)return {insert,target:fxTarget(slot,fx.type,'mix'),scale:1}
  const old=legacyWrapped.get(fx)
  if(old==='phase')return
  if(old&&parameter<12)parameter+=0x8000
  if(fx.type==='lowpass'||fx.type==='highpass'||freeFilterBand.has(fx)) {
    if(parameter===0x8001)return {insert,target:fxTarget(slot,fx.type,fx.type==='eq'?'frequency3':'cutoff'),scale:1,filter:'cutoff'}
    if(parameter===0x8002&&fx.type!=='eq')return {insert,target:fxTarget(slot,fx.type,'q'),scale:1,filter:'q'}
    if(parameter===0x8003&&fx.type==='eq')return {insert,target:fxTarget(slot,'eq','gain3'),scale:1}
    return
  }
  const roomDry=legacyRoom.get(fx)
  if(roomDry!==undefined)return parameter===0x8009?{insert,target:fxTarget(slot,'reverb','mix'),scale:1,roomDry}:undefined
  if((fx.type==='balance'||fx.type==='panomatic')&&(parameter===0x8000||parameter===0x8001))
    return {insert,target:fxTarget(slot,fx.type,parameter===0x8000?'pan':'volume'),scale:1}
  if(fx.type==='panomatic'&&(parameter===0x8004||parameter===0x8005))
    return {insert,target:fxTarget(slot,fx.type,parameter===0x8004?'depth':'rate'),scale:1,rate:parameter===0x8005}
  if(fx.type==='eq'){
    const legacy=fx.params?.legacyVolume!==undefined
    if(legacy&&parameter>0x801c)return
    const name=legacy&&parameter===0x801c?'legacyVolume':!legacy&&parameter===0x8023?'trim':eqKeys[parameter-0x8000]
    if(!name)return
    const target=fxTarget(slot,fx.type,name)
    if(decodeTarget(target))return {insert,target,scale:1,bias:name==='trim'?1/6:0}
  }
  const name=fxKeys[fx.type]?.[parameter-0x8000]
  if(name) {
    const target=fxTarget(slot,fx.type,name)
    if(decodeTarget(target)&&!(['limiter','compressor','chorus','clipper'].includes(fx.type)&&!fx.params?.native))return {insert,target,...effectScale(fx.type,name)}
  }
}

// Patcher uses the same zero-based plugin parameter identifiers as
// event 223, with no mixer address. Use the final Orion slot after the
// serial/parallel graph has been packed into mixer strips.
export function patchParameter(project:Project,owner:Channel|{insert:number;slot:number},id:number) {
  if(!Number.isInteger(id)||id<0||id>=0x8000)return
  if('slot' in owner){
    const address=0x7000+64*owner.insert+owner.slot
    return destination(project,new Map(),address*65536+0x8000+id)
  }
  return destination(project,new Map([[0,{channel:owner}]]),0x8000+id)
}

export function addressFor(project:Project,t:Target,supported:(type:EffectType)=>boolean) {
  const d=decodeTarget(t.target)
  if(!d)return
  const address=mixerBase(project)+64*t.insert
  const label=project.inserts[t.insert]?.name??'Mixer'
  const info=(address:number,parameter:number,source:string,scale=1)=>({
    parameter,address,scale,name:source+' - '+d.key[0]!.toUpperCase()+d.key.slice(1),
  })
  if(d.kind==='slot')return activeTarget(project,t)?info(address+d.slot,d.key==='enabled'?0x1f00:0x1f01,label+' / '+(d.slot+1)):undefined
  if(d.kind==='global')return t.insert===0?info(0x4000,globalId[d.key],project.name):undefined
  if(d.kind==='mixer') {
    if(isSend(d.key)){
      if(!activeTarget(project,t))return
      const to=Number(d.key.slice(5))
      return {parameter:sendId(address,to),address,scale:1,name:label+' - To '+project.inserts[to]!.name}
    }
    const parameter=mixerParameterId.get(t.target)
    return parameter===undefined?undefined:info(address,parameter,label)
  }
  if(d.kind==='channel') {
    if(isNativeParameter(d.key))return
    const id=project.channels.findIndex(c=>c.id===d.id)
    if(isGranularParameter(d.key)){
      const channel=project.channels[id]
      if(channel?.granular&&grainIndex(d.key)<=10)return info(id,0x8000+grainIndex(d.key),channel.name)
      return
    }
    if(isTransistorParameter(d.key)){
      const channel=project.channels[id]
      if(channel?.voice==='transistor')return info(id,0x8000+transistorIndex(d.key),channel.name)
      return
    }
    if(isWaveParameter(d.key)){
      const channel=project.channels[id]
      return channel?.directWave?info(id,0x8020+waveIndex(d.key),channel.name):undefined
    }
    if(isClassicParameter(d.key)){
      const channel=project.channels[id],i=classicIndex(d.key)
      if(channel?.voice==='boobass'&&i<3)return info(id,0x8000+i,channel.name)
      if(channel?.voice==='poizone'&&poiMapped(i))return info(id,0x8000+i,channel.name)
      return
    }
    if(isPercussionParameter(d.key)){
      const channel=project.channels[id]
      const n=channel&&percussionAddress(channel.voice,percussionIndex(d.key))
      if(n!==undefined&&channel)return info(id,0x8000+n,channel.name)
      return
    }
    if(isFmParameter(d.key)){
      const channel=project.channels[id]
      if(channel?.voice==='fm')return info(id,0x8000+fmIndex(d.key),channel.name)
      return
    }
    if(isGmsParameter(d.key)){
      const channel=project.channels[id]
      if(channel?.voice==='gms')for(const [param,index] of gmsParams){
        if(index===gmsIndex(d.key))return info(id,0x8000+param,channel.name)
      }
      return
    }
    if(isOgunParameter(d.key)){
      const channel=project.channels[id]
      if(channel?.voice==='ogun')return info(id,0x8000+ogunIndex(d.key),channel.name)
      return
    }
    if(isKeysParameter(d.key)){
      const channel=project.channels[id]
      if(channel?.voice==='flkeys')return info(id,0x8000+keysIndex(d.key),channel.name)
      return
    }
    if(isFlexParameter(d.key)){
      const channel=project.channels[id]
      if(channel?.voice==='flex')return info(id,0x8000+flexIndex(d.key),channel.name)
      return
    }
    if(isOscTarget(d.key)){
      const channel=project.channels[id]
      if(channel?.voice==='osc3')return info(id,0x8000+oscIndex(d.key),channel.name)
      if(channel&&hasModPanel(channel)){
        const n=oscIndex(d.key)
        if(n===110||n===111||n===113)return info(id,n===110?2:n===111?3:5,channel.name)
      }
      return
    }
    if(isHarmonicKey(d.key)){
      const channel=project.channels[id],field=harmonicField(channel,d.key)
      if(!channel||!field||!channel.additive?.origin||!exportNativeHarmonic(channel.additive))return
      const {spec}=field
      return {...info(id,0x8000+spec.tag,channel.name),harmonicRange:[spec.min,spec.max] as [number,number],
        name:channel.name+' - '+harmonicCaption(channel.additive.origin.kind,spec)}
    }
    if(isImageTarget(d.key))return
    if(isMiniParameter(d.key)){
      const channel=project.channels[id]
      if(channel?.voice==='mini'&&d.key!=='wheel')return info(id,0x8000+miniIndex(d.key),channel.name)
      return
    }
    if((d.key==='modX'||d.key==='modY')&&project.channels[id]?.voice!=='fm')return
    if(id>=0&&Object.hasOwn(parameterId,d.key))return info(id,parameterId[d.key],project.channels[id]!.name,d.key==='volume'?.8:1)
    return
  }
  const fx=project.inserts[t.insert]?.effects[d.slot]
  if(!fx||fx.type!==d.effect||!supported(fx.type))return
  const name=label+' / '+(d.slot+1)
  if(d.key==='enabled')return info(address+d.slot,0x1f00,name)
  if(d.key==='mix')return info(address+d.slot,0x1f01,name)
  if((fx.type==='lowpass'||fx.type==='highpass')&&(d.key==='cutoff'||d.key==='q'))
    return {...info(address+d.slot,d.key==='cutoff'?0x8001:0x8002,name),filter:d.key} as const
  if((fx.type==='balance'||fx.type==='panomatic')&&(d.key==='pan'||d.key==='volume'))
    return info(address+d.slot,d.key==='pan'?0x8000:0x8001,name)
  if(fx.type==='panomatic'&&(d.key==='depth'||d.key==='rate'))return {
    ...info(address+d.slot,d.key==='depth'?0x8004:0x8005,name),rate:d.key==='rate',
  }
  if(fx.type==='eq') {
    if(fx.params?.legacyVolume!==undefined){
      if(d.key==='legacyVolume')return info(address+d.slot,0x801c,name)
      if(d.key.startsWith('order')||d.key==='trim')return
    }
    if(d.key==='trim')return {...info(address+d.slot,0x8023,name),bias:1/6}
    const index=eqKeys.indexOf(d.key)
    if(index>=0)return info(address+d.slot,0x8000+index,name)
  }
  const index=fxKeys[fx.type]?.indexOf(d.key)??-1
  if(index>=0)return {...info(address+d.slot,0x8000+index,name),...effectScale(fx.type,d.key)}
}



export class FlAutomation {
  readonly patterns:PatternAutomation
  constructor(private audit?:import('./formatsFlLayout').FlAudit){
    this.patterns=new PatternAutomation(audit?.link)
  }
  private links = new Map<number, Set<number>>()
  private nested = new Map<number,{speedLink?:number;amountLink?:number}>()
  private modulators = new Set<number>()
  private controllers:{source:number;slot:number;rackId?:number;port:number;target:number;mapping?:string;origin:number}[]=[]
  private pending=false
  private sources = new Map<number, Envelope>()
  private clips = new Map<number,Placement[]>()
  private placed = new Set<number>()
  private expanded = 0
  private copied = 0
  private deferred?:Set<number>
  vacant?:ReadonlySet<number>
  patchMix?:ReadonlySet<number>
  disconnected?:(from:number,to:number)=>boolean
  private bound?:Map<number,Target&Conversion>

  // The destination of an exposed parameter is only known after building
  // the graph. Keep ordinary automation in its original import pass so
  // upstream buses still carry pre-slot effects and send controls with them.
  deferPatcher(project:Project,hosts:PatcherHosts) {
    if(!hosts.size)return
    const pending=new FlAutomation(this.audit)
    const key=(dest:number)=>{
      const address=dest>>>16
      if(address<0x2000)return address
      const i=mixerAddress(address&0xffc0)
      return i<0?-1:0x7000+(i<<6)+(address&63)
    }
    const exposed=(dest:number)=>(dest&65535)>=0x8000&&hosts.has(key(dest))
    for(const [src,links] of this.links){
      const subset=new Set([...links].filter(exposed))
      if(!subset.size)continue
      pending.links.set(src,subset)
      for(const dest of subset)links.delete(dest)
      if(!links.size)this.links.delete(src)
    }
    const origin=new Map<number,Effect>()
    this.controllers=this.controllers.filter(c=>{
      if(!exposed(c.target))return true
      const fx=c.rackId===undefined?project.inserts[c.source]?.effects[c.slot]:undefined
      if(fx)origin.set(c.origin,fx)
      pending.controllers.push(c)
      return false
    })
    if(!pending.controllers.length&&!pending.links.size)return
    this.deferred=new Set(pending.links.keys())
    pending.sources=this.sources
    pending.nested=this.nested
    pending.modulators=this.modulators
    pending.placed=this.placed
    for(const [id,items] of this.clips)
      pending.clips.set(id,items.filter(c=>pending.links.has(c.source)||this.modulators.has(c.source)))
    return (warnings:Set<string>)=>{
      const positions=new Map<Effect,{insert:number;slot:number}>()
      project.inserts.forEach((s,insert)=>s.effects.forEach((f,slot)=>{if(f)positions.set(f,{insert,slot})}))
      const targets=pending.bound=new Map<number,Target&Conversion>()
      const addresses=new Set(pending.controllers.map(c=>c.target))
      for(const links of pending.links.values())for(const dest of links)addresses.add(dest)
      for(const dest of addresses){
        const ref=hosts.get(key(dest))?.get((dest&65535)-0x8000)
        const owner=ref&&('voice' in ref.owner?ref.owner:positions.get(ref.owner))
        const t=ref&&owner&&patchParameter(project,owner,ref.parameter)
        if(t&&activeTarget(project,t))targets.set(dest,t)
      }
      if(targets.size!==addresses.size)warnings.add('Some exposed Patcher controls could not be assigned to an active module.')
      pending.controllers=pending.controllers.filter(c=>{
        const t=targets.get(c.target)
        if(!t||project.controllers?.some(link=>link.target===t.target&&link.insert===t.insert))return false
        if(c.rackId!==undefined)return true
        const pos=positions.get(origin.get(c.origin)!)
        if(!pos)return false
        c.source=pos.insert;c.slot=pos.slot
        return true
      })
      pending.expanded=this.expanded
      pending.copied=this.copied
      return pending
    }
  }

  private lane(project:Project,rack:Rack,dest:number):(Target&Conversion)|undefined{
    if(this.bound)return this.bound.get(dest)
    const current=destination(project,rack,dest)
    if(current)return current
    const address=dest>>>16,insert=mixerAddress(address&0xffc0),slot=address&63,parameter=dest&65535
    if(insert<0)return
    if(parameter===0x1f01&&this.patchMix?.has(insert*64+slot)&&!project.inserts[insert]?.effects[slot])
      return {insert,target:`slot:${slot}:mix`,scale:1}
    if((parameter===0x1f01||parameter===0x1f00)&&this.vacant?.has(insert*64+slot)&&!project.inserts[insert]?.effects[slot])
      return {insert,target:`slot:${slot}:${parameter===0x1f00?'enabled':'mix'}`,scale:1}
    // An explicit disconnected route in E235 is silent even when a
    // linked pattern or Playlist controller drives the send to unity.
    const to=sendIndex(address,parameter)
    if(to!==undefined&&this.disconnected?.(insert,to)){
      while(project.inserts.length<=to)project.inserts.push(makeInsert(project.inserts.length))
      return {insert,target:`unrouted:${to}`,scale:1}
    }
  }

  preparePatterns(project:Project,warnings:Set<string>,rack:Rack,steps:(tick:number)=>number,
    record?:(lane:string,binding:PatternDestination)=>void) {
    this.patterns.prepare<Target&Conversion>(steps,warnings,dest=>{
      const t=this.lane(project,rack,dest)
      if(!t)return
      while(project.inserts.length<=t.insert)project.inserts.push(makeInsert(project.inserts.length))
      return activeTarget(project,t)?t:undefined
    },fromWire,toWire,record)
  }

  // Internal controllers use the mixer instance and output index. Event
  // 230, when present, belongs only to the immediately preceding link.
  mapping(text?:string){
    if(this.pending&&text)this.controllers.at(-1)!.mapping=text
    this.pending=false
  }
  connect(project:Project,warnings:Set<string>,rack:Rack){
    const wheels=new Set(this.patterns.wheels)
    for(const targets of this.links.values())for(const raw of targets)
      if((raw&65535)===4)wheels.add(raw>>>16)
    for(const c of this.controllers)if((c.target&65535)===4)wheels.add(c.target>>>16)
    for(const c of this.controllers) {
      const fx=project.inserts[c.source]?.effects[c.slot]
      const ports=mixerOutputs(fx)
      const channel=c.rackId===undefined?undefined:rack.get(c.rackId)?.channel
      if(c.rackId===undefined?!ports.length:!channel?.controller)continue
      let t=this.bound?this.bound.get(c.target):destination(project,rack,c.target)
      let mapping=c.mapping
      const address=c.target>>>16
      const deck=(c.target&65535)===0x8005&&address<0x2000?rack.get(address)?.channel:undefined
      if(!this.bound&&!t&&deck?.slices?.plugin==='Slicex'&&!deck.slices.tune&&!wheels.has(address)) {
        // The converted first deck becomes a Fruity Slicer on fresh
        // exchange. Drive its free channel wheel instead of addressing
        // an unrelated plug-in control. Raw source edits retain ID 5.
        t={target:chTarget(deck.id,'bend'),insert:deck.insert,scale:1}
        mapping='0.375 + 0.25 * ('+(mapping||'Input')+')'
        warnings.add('Slicex master pitch links use the channel pitch wheel with an estimated ±12 semitone range.')
      }
      const output=channel?noteOutputs(channel.voice)[c.port]:fx?.type==='surface'?surfaceKeys[c.port]:ports[c.port]
      try {
        if(c.mapping)compileFormula(c.mapping,true)
        if(!t||!output||!setController(project,t,{source:c.source,slot:c.slot,output,channel:channel?.id,mapping}))
          warnings.add('Some internal controller destinations were not available.')
        else this.audit?.link('controller',c.origin,c.target,true)
      } catch{warnings.add('Some controller links used unsupported formulas.')}
    }
  }

  // Event 227 connects a rack controller to a parameter. Match by address,
  // since tracks can have localized labels or be renamed by the user.
  link(data: DataView,version=0) {
    if(data.byteLength<12)return
    const source = data.getUint16(2,true)
    const early=version>=10_000_000&&version<11_005_005
    let kind=data.getUint16(0,true)
    if(early&&source>=0x2000&&kind<=2)kind+=0x8000
    const legacySource=kind>=0x2000&&kind<0x2008
    if(legacySource)kind+=0x6000
    if(kind!==0&&(kind<0x8000||kind>0x80ff)){
      this.audit?.link('remote',kind*65536+source,data.getUint32(8,true),false)
      return
    }
    const origin=kind*65536+source
    let parameter = data.getUint16(8,true)
    let address=data.getUint16(10,true)
    // FL 10–11 store a zero-based plug-in index even for a rack
    // controller. In particular 6/7 address Love Philter X/Y while
    // host mix and enabled already use 0x1f01 and 0x1f00.
    if(early&&address>=0x2000&&address<0x4000&&parameter<0x1f00)
      parameter+=0x8000
    // Older projects use 0x2000 as the plugin parameter base.
    if(address<0x7000&&parameter>=0x2000&&parameter<=0x20ff)parameter+=0x6000
    if(address>=0x2000&&address!==0x4000&&isEffectSlot(address%64)&&
       (mixerParameters.has(parameter)||sendIndex(address,parameter)!==undefined))address&=0xffc0
    this.audit?.link(kind===0?'clip':'controller',origin,address*65536+parameter,false)
    if(!kind&&address<0x2000&&(parameter===0x600||parameter===0x604)){
      const controls=this.nested.get(address)??{}
      const field=parameter===0x600?'speedLink':'amountLink'
      controls[field]=controls[field]===undefined||controls[field]===source?source:-1
      this.nested.set(address,controls)
      this.modulators.add(source)
      return
    }
    // DrumSynth Live addresses 120 banks of 38 controls. Love Philter has
    // eight banks of 44 dials. Only their known decoders accept high IDs.
    const plugin=parameter>=0x8000&&parameter<0x8000+(address<0x2000?120*38:visualAddressLimit)
    if(address===0x4000?!globals.has(parameter):address<0x2000?!channelParameters.has(parameter)&&parameter!==3&&parameter!==5&&!plugin:
      !mixerParameters.has(parameter)&&sendIndex(address,parameter)===undefined&&parameter!==0x1f00&&parameter!==0x1f01&&!plugin&&parameter>=12)return
    if(kind!==0) {
      if(source<0x2000&&this.controllers.length<4096){
        this.controllers.push({source:0,slot:0,rackId:source,port:kind-0x8000,target:address*65536+parameter,origin})
        this.pending=true
        return
      }
      const index=mixerAddress(source&0xffc0)
      if(index>=0&&isEffectSlot(source&63)&&this.controllers.length<4096) {
        this.controllers.push({source:index,slot:source&63,port:kind-0x8000,target:address*65536+parameter,origin})
        this.pending=true
      }
      return
    }
    const dests = this.links.get(source) ?? new Set<number>()
    dests.add(address*65536+parameter)
    this.links.set(source,dests)
  }

  register(source:number, wire: DataView, levels?:DataView, levelScale=1) {
    const gains = levels && levels.byteLength>=8
    this.sources.set(source, {
      wire, min:gains ? levels.getInt32(0,true)*levelScale/12800 : 0,
      max:gains ? levels.getInt32(4,true)*levelScale/12800 : 1,
    })
  }

  place(clip: Placement,arrangement=0) {
    const items=this.clips.get(arrangement)??[]
    items.push(clip)
    this.clips.set(arrangement,items)
    this.placed.add(clip.source)
  }

  apply(project: Project, warnings: Set<string>,rack:Rack,arrangement=0,active=true,layout?:FlLayout) {
    const lanes=new Map<number,Map<number,Placement[]>>()
    const rows=new Map<number,Placement[]>()
    const linked=new Map<number,Automation['lfo']>()
    const mutedRows=new Set(project.mutedTracks)
    const resolve=(dest:number)=>this.lane(project,rack,dest)
    const prior=this.bound?project.clips.length+project.automation.reduce((sum,l)=>sum+(l.clips?.length??0),0):0
    let budget=500_000, placed=prior||project.clips.length
    const skipped=()=>warnings.add('Unsupported or oversized automation clips were omitted.')
    for(const clip of (this.clips.get(arrangement)??[]).sort((a,b)=>a.start-b.start)) {
      if(this.deferred?.has(clip.source)&&!this.modulators.has(clip.source)&&!this.links.has(clip.source))continue
      if(!this.sources.has(clip.source)||(!this.links.has(clip.source)&&!this.modulators.has(clip.source))||clip.start+clip.length>1_000_000||
        !Number.isFinite(clip.offset)||clip.offset>1_000_000){skipped();continue}
      const items=rows.get(clip.source)??[]
      items.push(clip)
      rows.set(clip.source,items)
    }
    // Keep linked but unplaced generators in the rack. A source can drive
    // multiple targets and several sources may drive a single destination.
    for(const [number,envelope] of this.sources) {
      const links=this.links.get(number)
      if(!links?.size)continue
      const clips=rows.get(number)??[]
      // Truly unused automation sources belong to the active timeline only.
      if(!clips.length&&(!active||this.placed.has(number)))continue
      const points=envelope.points??decodeEnvelope(envelope,Math.min(50_000,budget),stepsPerBeat(project))
      if(!points.length||points.length>budget){skipped();continue}
      if(!envelope.points){
        envelope.lfo=decodeClipLfo(envelope,Math.min(50000,budget-points.length),stepsPerBeat(project),s=>warnings.add(s),this.nested.has(number))
        envelope.points=points
      }
      budget-=points.length+lfoPoints(envelope.lfo)
      // E227 can control a second automation channel's LFO. Only collapse
      // parallel, aligned clips to local time. Keep the cached E234 data
      // independent of the active arrangement and its mute state.
      const controls=this.nested.get(number)
      if(controls)for(const key of ['speedLink','amountLink'] as const){
        const id=controls[key]
        if(id===undefined)continue
        const from=this.sources.get(id),seq=rows.get(id)??[]
        const unsupported=()=>warnings.add('An LFO controller was omitted. Use a single unmuted speed or amount curve aligned to the automation clips.')
        if(!from||!envelope.lfo||this.nested.has(id)||rack.get(id)?.channel.muted||
          (!seq.length&&this.placed.has(id))||seq.length!==clips.length||seq.some((clip,i)=>{
            const dest=clips[i]!
            return clip.muted||mutedRows.has(clip.track)||clip.start!==dest.start||clip.length!==dest.length||clip.offset!==dest.offset
          })){unsupported();continue}
        const limit=Math.min(50000,budget)
        const values=decodeEnvelope(from,limit,stepsPerBeat(project))
        if(!values.length||decodeClipLfo(from,limit,stepsPerBeat(project),unsupported)?.enabled){unsupported();continue}
        budget-=values.length
        linked.set(number,{...(linked.get(number)??envelope.lfo),[key]:values})
        layout?.lfoCurve(number,key,id,from,seq.length)
      }
      for(const dest of links) {
        if(!resolve(dest)){skipped();continue}
        if(placed+clips.length>100_000){skipped();break}
        const lane=lanes.get(dest)??new Map<number,Placement[]>()
        lane.set(number,clips)
        placed+=clips.length
        lanes.set(dest,lane)
      }
    }
    this.expanded+=placed-prior
    if(this.expanded>500_000)throw new Error('Too many linked Playlist clips.')
    let copies=this.bound?project.automation.reduce((n,l)=>n+l.points.length+lfoPoints(l.lfo)+
      (l.clips??[]).reduce((m,c)=>m+(c.points?.length??0)+lfoPoints(c.lfo),0),0):0
    for(const [dest,sources] of lanes) {
      const output=resolve(dest)
      if(!output||project.automation.length>=1024){skipped();continue}
      const {insert,target}=output
      if(this.bound&&project.automation.some(a=>a.target===target&&a.insert===insert)){skipped();continue}
      while(project.inserts.length<=insert)project.inserts.push(makeInsert(project.inserts.length))
      const lane:Automation={id:uid(),insert,target,points:[],clips:[]}
      const control=decodeTarget(target)
      if(control?.kind==='effect'){
        if(control.effect==='limiter'){
          const bounds=limiterRanges[limiterKeys.indexOf(control.key)]
          if(bounds)lane.dialSteps=bounds[1]-bounds[0]
        }else if(control.effect==='stereo'&&control.key==='delay'){
          lane.dialSteps=1024
        }else if(control.effect==='clipper'){
          if(control.key==='threshold')lane.dialSteps=126
          if(control.key==='trim')lane.dialSteps=160
        }else if(control.effect==='eq'&&control.key==='legacyVolume'){
          lane.dialSteps=256
        }else if(control.effect==='eq'&&/^(order|filter)/.test(control.key)){
          lane.dialSteps=control.key.startsWith('order')?6:7
        }else if(control.effect==='fastdist'&&(control.key==='threshold'||control.key==='mode')){
          lane.dialSteps=control.key==='mode'?1:9
        }else if(control.effect==='compressor'||control.effect==='chorus'){
          const spec=spaceSpecs[control.effect][control.key]
          if(spec)lane.dialSteps=spec.max-spec.min
        }else if(control.effect==='maximus'){
          const spec=studioSpecs.maximus[control.key]
          if(spec)lane.dialSteps=spec.max-spec.min
        }
      }
      // Prefer the most frequently placed source as the lane's shared
      // curve. Different generators become editable per-clip overrides.
      for(const [number,clips] of [...sources].sort((a,b)=>b[1].length-a[1].length)) {
        const curve=this.sources.get(number)!.points!
        const dial=output.level??output.dynamics
        const copy=()=>curve.map(p=>{
          const point:Point={...p,value:fromWire(p.value,output)}
          if(dial)point.dial=dial
          return point
        })
        const shared=!lane.points.length
        const lfo=linked.get(number)??this.sources.get(number)!.lfo
        const count=(curve.length+lfoPoints(lfo))*(shared?1:clips.length)
        if(copies+count>1_000_000){skipped();continue}
        this.copied+=count
        if(this.copied>2_000_000)throw new Error('Too many linked automation points.')
        copies+=count
        const envelope=this.sources.get(number)!,disabled=!!rack.get(number)?.channel.muted
        if(this.audit&&(shared||clips.length)){
          this.audit.link('clip',number,dest,true)
          const controls=this.nested.get(number)
          if(lfo?.speedLink&&controls?.speedLink!==undefined)this.audit.link('clip',controls.speedLink,number*65536+0x600,true)
          if(lfo?.amountLink&&controls?.amountLink!==undefined)this.audit.link('clip',controls.amountLink,number*65536+0x604,true)
        }
        if(shared){
          lane.points=copy()
          if(lfo)lane.lfo=copyClipLfo(lfo)
          layout?.curve(lane.id,number,disabled,envelope,output)
        }
        for(const {track,start,length,offset,muted,at} of clips) {
          const id=uid()
          lane.clips!.push({id,track,start,length,offset,muted,points:shared?undefined:copy(),lfo:shared?undefined:copyClipLfo(lfo)})
          if(layout&&at!==undefined){
            const row=layout.arrangements.get(arrangement)!
            layout.clip(id,arrangement,at,row.width,row.top,false)
            if(!shared)layout.curve(id,number,disabled,envelope,output)
          }
        }
      }
      if(!lane.points.length)continue
      lane.clips!.sort((a,b)=>a.start-b.start)
      project.automation.push(lane)
    }
    if(project.automation.length)warnings.add('Automation imported as editable clips. Filter cutoff, overlapping clips and some curve shapes are approximate.')
  }
}

export function patternEvents(project:Project,pattern:Pattern,ticks:(step:number)=>number,
    supported:(type:EffectType)=>boolean,samples:ReadonlyMap<string,string>) {
  const rows:PatternRow[]=[]
  for(const lane of pattern.events??[]){
    if(lane.insert>=project.inserts.length)continue
    const addr=addressFor(project,lane,supported)
    if(!addr)continue
    const ch=addr.address<0x2000&&addr.parameter===4?project.channels[addr.address]:undefined
    const shift=ch&&(!samples.has(ch.id)||ch.sampler?.mode!=='stretch')?(ch.tune+(ch.sampler?.fine??0)/100)/96:0
    const binding=eventWriter(lane,addr,toWire,shift)
    if(binding)appendEvents(rows,lane,binding,ticks)
  }
  return eventData(rows)
}

export type AutomationClip = ParameterAddress&{
  source:number
  beat:number
  track:number
  length:number
  target:Automation['target']
  insert:number
  name:string
  points:Point[]
  lfo?:Automation['lfo']
  clips:AutomationPlacement[]
}

// Every controller uses one rack channel. Repeated placements use the
// same source. Explicit overrides with distinct curves get a separate one.
export function automationClips(project:Project,supported:(type:EffectType)=>boolean=()=>false) {
  const out:AutomationClip[]=[]
  const used=new Set(project.clips.map(c=>c.track))
  for(const lane of project.automation)for(const clip of lane.clips??[])used.add(clip.track)
  const muted=new Set(project.mutedTracks)
  const first=Math.max(-1,...used)+1
  const rows=Array.from({length:500},(_,i)=>(i+first)%500).filter(i=>!muted.has(i))
  const free=rows.filter(i=>!used.has(i))
  let total=0,placements=project.clips.length
  for(const lane of project.automation) {
    if(lane.insert>=project.inserts.length||(!rows.length&&!lane.clips))continue
    const address=addressFor(project,lane,supported)
    if(!address)continue
    const sources=new Map<string,{points:Point[];lfo?:Automation['lfo'];clips:AutomationPlacement[]}>()
    const shared={points:lane.points,lfo:lane.lfo,clips:[] as AutomationPlacement[]}
    if(lane.points.length)sources.set('',shared)
    for(const clip of lane.clips??[]) {
      if(!clip.points)shared.clips.push(clip)
      else if(clip.points.length) {
        const key=JSON.stringify([clip.points,clip.lfo])
        const source=sources.get(key)??{points:clip.points,lfo:clip.lfo,clips:[]}
        source.clips.push(clip)
        sources.set(key,source)
      }
    }
    for(const source of sources.values()) {
      const points=source.points.slice()
      if(points[0]!.step>0)points.unshift({step:0,value:points[0]!.value})
      const last=points.at(-1)!
      const length=Math.max(1/240,last.step)
      if(length>last.step)points.push({step:length,value:last.value})
      const fallback=free[out.length]??rows[out.length%rows.length]??0
      const clips=lane.clips?source.clips:[{id:lane.id,track:fallback,start:0,length}]
      placements+=clips.length*(1+Number(!!source.lfo?.speedLink)+Number(!!source.lfo?.amountLink))
      total+=points.length+lfoPoints(source.lfo)
      if(points.length>50_000||total>500_000)throw new Error('Too many automation points for FL project exchange.')
      if(project.channels.length+out.length>=512||placements>100_000)
        throw new Error('Not enough FL channel or Playlist slots to export automation.')
      out.push({
        source:project.channels.length+out.length,track:clips[0]?.track??fallback,
        length,...address,lfo:source.lfo,beat:stepsPerBeat(project),insert:lane.insert,target:lane.target,points,clips,
      })
    }
  }
  return out
}
export function controllerLink(project:Project,link:InternalLink,supported:(type:EffectType)=>boolean) {
  const target=addressFor(project,link,supported)
  if(!target||link.source>=project.inserts.length||link.insert>=project.inserts.length)
    throw new Error('An internal controller target cannot be written to this FL version. Save an Orion project to keep all links.')
  if(link.channel){
    const source=project.channels.findIndex(c=>c.id===link.channel)
    const port=noteOutputs(project.channels[source]?.voice??'').findIndex(v=>v===link.output)
    if(port<0)throw new Error('The linked controller is missing from the Channel rack.')
    const data=automationLink({...target,source})
    new DataView(data.buffer).setUint16(0,0x8000+port,true)
    return data
  }
  const data=automationLink({...target,source:mixerBase(project)+64*link.source+link.slot})
  const fx=project.inserts[link.source]?.effects[link.slot]
  const port=fx?.type==='surface'&&mixerOutputs(fx).includes(link.output)
    ?surfaceKeys.findIndex(v=>v===link.output):mixerOutputs(fx).indexOf(link.output)
  if(port<0)throw new Error('The linked controller is missing from the mixer.')
  new DataView(data.buffer).setUint16(0,0x8000+port,true)
  return data
}

export function automationLink(clip:Pick<AutomationClip,'address'|'source'|'parameter'>) {
  const bytes=new Uint8Array(20)
  const view=new DataView(bytes.buffer)
  view.setUint16(2,clip.source,true)
  view.setUint16(8,clip.parameter,true)
  view.setUint16(10,clip.address,true)
  view.setUint32(12,8,true)
  view.setUint32(16,469,true)
  return bytes
}

// The nine-byte wrapper contains a v3 point envelope, followed by an
// independent LFO depth envelope. Times are deltas in signature beats.
export function automationEnvelope(clip:AutomationClip) {
  const lfo=clip.lfo
  const depth=lfo?.points??[{step:0,value:1}]
  if(!depth.length||depth.length>50000)throw new Error('Automation LFO needs 1 to 50,000 points.')
  const bytes=new Uint8Array(9+2*(12+20+16)+24*(clip.points.length+depth.length)+4)
  const view=new DataView(bytes.buffer)
  let at=0
  const write=(v:number)=>{view.setInt32(at,v,true);at+=4}
  const decimal=(v:number)=>{view.setFloat64(at,v,true);at+=8}
  const envelope=(kind:number,points:Point[])=>{
    write(kind)
    write(3)
    write(points.length)
    let step=0
    let prev:Point|undefined
    for(const p of points) {
      decimal((p.step-step)/clip.beat)
      let value=kind===4?toWire(p.value,clip):p.value
      if(kind===4&&lfo&&lfo.max!==lfo.min){
        // The controller stores its range at a lower precision than E234.
        const tolerance=.5/12800/Math.abs(lfo.max-lfo.min)
        value=(value-lfo.min)/(lfo.max-lfo.min)
        if(value< -tolerance||value>1+tolerance)throw new Error('A point is outside the automation LFO range. Reset the range before exporting.')
      }
      decimal(clamp(value,0,1))
      const shape=curveKind(prev)
      const tension=curveAmount(prev)
      view.setFloat32(at,clamp(tension,-1,1),true)
      at+=4
      write(shape)
      prev=p
      step=p.step
    }
    write(1)
    write(kind===4||lfo?.enabled?-1:0)
    for(let i=0;i<3;i++)write(-1) // loop, sustain, release
    for(const control of kind===4?[128,128,0,128]:lfoWords(lfo))write(control)
  }
  write(1)
  write(lfo?.amount??64)
  view.setUint8(at++,lfo?.additive?1:0)
  envelope(4,clip.points)
  envelope(5,depth)
  write(0)
  return bytes
}
