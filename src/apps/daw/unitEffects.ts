import type { Effect, Project } from './model'
import type { Processor } from './fxAudio'
import { routingPlan } from './audioRouting'
import { processorFrames } from './fxLatency'
import { nativeFxEnabled, nativeReturns, sameNativeSession, type NativeFxPatch } from './unitNative'
import { UnitAutomation } from './unitAutomation'
import { clockCue, insertClock, type UnitClock } from './unitClock'
import { unitCommand } from './unitTransport'
import { attachNativeProcessor, liveSlotFrames, readyNativeEffects } from './unitWorklet'
import type { TempoMap } from './tempo'

export { readyNativeEffects }
type Progress=(fraction:number)=>void
type Pass={capture?:string;channels?:number;wet:Map<string,AudioBuffer>;transport?:NativeFxTime}
const passes=new WeakMap<BaseAudioContext,Pass>()
const maxFrames=32768
const slotPlanes=(patch:NativeFxPatch)=>2*Math.max(patch.sidechain?2:1,1+(patch.outputs?.length??0))

// AudioWorklet frames are in AudioContext time. A new anchor starts on
// transport changes and each loop iteration. Keep prior anchors long enough
// for pending worker blocks. Offline passes can run through the same clock.
type Anchor={at:number;step:number;clock?:TempoMap;run?:UnitClock}
export class NativeFxTime {
  readonly controls=new UnitAutomation()
  private anchors:Anchor[]=[]
  constructor(public bpm:number,private ctx?:BaseAudioContext){}
  schedule(step:number,at:number,clock?:TempoMap){
    const rows=this.anchors
    while(rows.length&&rows.at(-1)!.at>=at)rows.pop()
    const last=rows.at(-1)
    const run=insertClock(this.ctx,clock)
    if(last&&last.clock===clock&&last.run===run&&Math.abs(this.stepAt(last,at)-step)<1e-7)return
    rows.push({at,step,clock,run})
    if(rows.length>256)rows.shift()
  }
  private stepAt({clock,at,step}:Anchor,time:number){
    const elapsed=time-at
    if(!elapsed)return step
    return clock?clock.step(clock.time(step)+elapsed):step+elapsed*this.bpm/15
  }
  changes(time:number,frames:number,rate:number) {
    const rows=this.anchors
    return this.controls.changes(frames,rows.length?i=>{
      const at=time+i/rate
      let index=rows.length-1
      while(index&&rows[index]!.at>at)index--
      return Math.max(0,this.stepAt(rows[index]!,at))
    }:undefined)
  }
  transport(time:number,frames:number,rate:number) {
    const rows=this.anchors
    if(!rows.length)return
    let i=rows.length-1
    while(i>0&&rows[i]!.at>time)i--
    const values:number[][]=[]
    for(let offset=0;offset<frames;offset+=512){
      const at=time+offset/rate
      while(rows[i+1]&&rows[i+1]!.at<=at)i++
      const row=rows[i]!
      const step=Math.max(0,this.stepAt(row,at))
      const bpm=row.clock?.bpm(step)??this.bpm
      values.push(row.run?clockCue(row.run,step):[Math.max(10,Math.min(522,bpm)),step/4])
    }
    return values
  }
}

type DelayInfo={frames:number;lead:number}
type Delays={effects:Map<string,DelayInfo>;listeners:Set<()=>void>}
const offsets=new WeakMap<BaseAudioContext,Delays>()
function delayMap(ctx:BaseAudioContext){
  const entry=offsets.get(ctx)??{effects:new Map<string,DelayInfo>(),listeners:new Set<()=>void>()}
  offsets.set(ctx,entry)
  return entry
}
export function observeNativeDelays(ctx:BaseAudioContext,fn:()=>void){
  const entry=delayMap(ctx)
  entry.listeners.add(fn)
  return ()=>{
    entry.listeners.delete(fn)
    if(!entry.listeners.size)offsets.delete(ctx)
  }
}

export function activeNativeEffect(fx:Effect|null):fx is Effect & {native:NativeFxPatch} {
  return !!fx?.enabled&&fx.type==='native'&&!!fx.native&&nativeFxEnabled(fx.native)
}

// A stream is never constructed by a project parser or catalog scan.
export class EffectClient {
  private readonly job:number
  latency=0
  closed=false
  get inputBus(){return this.patch.sidechain?.bus}
  get instance(){return this.patch.instance}
  get pairs(){return 1+(this.patch.outputs?.length??0)}
  constructor(private patch:NativeFxPatch,private rate:number,private transport?:NativeFxTime){
    const [a,b]=crypto.getRandomValues(new Uint32Array(2))
    this.job=(a!+4294967296*(b!&0x1fffff))||1
  }
  async open(bpm:number,realtime=false){
    if(!nativeFxEnabled(this.patch))throw new Error('Enable the selected native mixer effect first.')
    const {id,preset,classIndex,params,state,fixedBlock}=this.patch
    const data=await unitCommand({op:'stream',effect:true,id,preset,classIndex,params,state,fixedBlock,bpm,realtime,job:this.job,rate:this.rate,
      inputBus:this.inputBus,outputBuses:[this.patch.output??0,...(this.patch.outputs??[]).map(d=>d.bus)]})
    if(this.closed){this.end();throw new Error('Effect closed.')}
    const {latency,pairs}=JSON.parse(new TextDecoder().decode(data))
    if((pairs??1)!==this.pairs)throw new Error('Reopen '+this.patch.name+' to check its output buses.')
    if(!Number.isInteger(latency)||latency<0||latency>10*this.rate)throw new Error('Unsupported native effect latency.')
    this.latency=latency
  }
  async process(samples:Float32Array<ArrayBuffer>,time=0){
    if(this.closed)throw new Error('Native effect is closed.')
    const frames=samples.length/(this.inputBus?4:2)
    if(!Number.isInteger(frames)||frames<1||frames>maxFrames)throw new Error('Invalid native effect input.')
    const transport=this.transport?.transport(time,frames,this.rate)
    const changes=this.transport?.changes(time,frames,this.rate)
    const bytes=await unitCommand({op:'block',job:this.job,frames,effect:true,inputBus:this.inputBus,events:[],transport,changes},
      new Uint8Array(samples.buffer,samples.byteOffset,samples.byteLength))
    if(bytes.byteLength!==frames*8*this.pairs)throw new Error('Incomplete signal from '+this.patch.name+'.')
    const data=new Float32Array(bytes)
    for(let i=0;i<data.length;i++)if(!(Math.abs(data[i]!)<=64))
      throw new Error('Invalid audio from '+this.patch.name+'.')
    return data
  }
  private end(){void unitCommand({op:'end',job:this.job}).catch(()=>{})}
  close(){if(!this.closed){this.closed=true;this.end()}}
}

type Routes=ReturnType<typeof routingPlan>
export function orderedInserts({used,edges}:Routes) {
  const incoming=new Uint32Array(edges.length)
  for(const i of used)for(const {insert} of edges[i]!)incoming[insert]=incoming[insert]!+1
  const order=[...used].filter(i=>!incoming[i])
  for(const i of order)for(const {insert} of edges[i]!) {
    incoming[insert]=incoming[insert]!-1
    if(!incoming[insert])order.push(insert)
  }
  return order
}

// A positive track offset reports external latency, so peers wait. A
// negative offset holds the input of this track itself. Align the mixer
// with the longest signal path through each insert and its return buses.
export function mixerDelays(project:Project,routes:Routes,rate:number,live:boolean,ctx?:BaseAudioContext){
  const inputs=new Float64Array(project.inserts.length)
  const outputs=new Float64Array(inputs.length)
  const slot=live?liveSlotFrames(rate):0
  const effects=ctx?delayMap(ctx).effects:undefined
  const duration=(fx:Effect|null)=>activeNativeEffect(fx)?effects?.get(fx.native.instance)?.frames??slot:
    processorFrames(fx,rate,ctx)
  let count=0
  for(const i of orderedInserts(routes)){
    const bus=project.inserts[i]!
    const manual=Math.round((bus.latency??0)*rate/1000)
    inputs[i]=inputs[i]!+Math.max(0,-manual)
    let latency=0
    if(!bus.bypass)for(const fx of bus.effects)if(fx?.enabled){
      const frames=duration(fx)
      if(activeNativeEffect(fx)){
        effects?.set(fx.native.instance,{frames,lead:inputs[i]!+latency})
        count++
      }
      latency+=frames
    }
    outputs[i]=inputs[i]!+manual+latency
    for(const {insert} of routes.edges[i]!)inputs[insert]=Math.max(inputs[insert]!,outputs[i]!)
  }
  if(count>8)throw new Error('Use up to eight active native effects. Bypass unused mixer slots.')
  const route=(from:number,to:number)=>Math.max(0,inputs[to]!-outputs[from]!)
  return {inputs,outputs,route,slot,duration}
}

// Offline rendering cannot rely on asynchronous Worklet IPC. Capture the
// exact stereo input of each active native slot in signal-flow order. Replace
// its buffer in place with the latency-corrected wet output, then feed that
// output to the next pass through the same graph and automation curves.
async function processCapture(audio:AudioBuffer,patch:NativeFxPatch,bpm:number,signal?:AbortSignal,transport?:NativeFxTime){
  const client=new EffectClient(patch,audio.sampleRate,transport)
  const stop=()=>client.close()
  signal?.throwIfAborted()
  signal?.addEventListener('abort',stop,{once:true})
  try{
    await client.open(bpm)
    const latency=client.latency
    const channels=Array.from({length:slotPlanes(patch)},(_,i)=>audio.getChannelData(i))
    const inputs=channels.slice(0,patch.sidechain?4:2)
    for(let start=0;start<audio.length+latency;start+=maxFrames){
      signal?.throwIfAborted()
      const size=Math.min(maxFrames,audio.length+latency-start)
      const input=new Float32Array(size*inputs.length)
      inputs.forEach((data,i)=>input.set(data.subarray(start,start+size),i*size))
      const wet=await client.process(input,start/audio.sampleRate)
      const first=Math.max(0,latency-start)
      if(first>=size)continue
      for(let i=0;i<2*client.pairs;i++)channels[i]!.set(wet.subarray(i*size+first,(i+1)*size),start+first-latency)
    }
  }catch(error){
    signal?.throwIfAborted()
    throw new Error('Could not process '+patch.name+'. '+(error instanceof Error?error.message:String(error)))
  }finally{
    signal?.removeEventListener('abort',stop)
    stop()
  }
}

export function nativeDestination(ctx:OfflineAudioContext,pass:Pass){
  passes.set(ctx,pass)
  return pass.capture?ctx.createGain():ctx.destination
}

export async function renderNativeEffects(project:Project,frames:number,_rate:number,signal:AbortSignal|undefined,
  progress:Progress|undefined,render:(pass:Pass,progress?:Progress)=>Promise<AudioBuffer>){
  const inputs=project.channels.flatMap(c=>[project.inserts[c.insert]?c.insert:0,...nativeReturns(c).map(d=>d.insert)])
  if(inputs.some(id=>!project.inserts[id]))throw new Error('Choose an available native instrument output track.')
  const routes=routingPlan(project.inserts,inputs)
  const slots=orderedInserts(routes).flatMap(i=>{
    const bus=project.inserts[i]!
    return bus.bypass?[]:bus.effects.filter(activeNativeEffect).map(fx=>fx.native)
  })
  const wet=new Map<string,AudioBuffer>()
  if(!slots.length)return render({wet},progress)
  const pairs=slots.reduce((n,p)=>n+slotPlanes(p)/2,0)
  if(slots.length>8||frames*8*pairs>256*1024*1024)
    throw new Error('Use fewer native effects, a lower sample rate or a shorter time range for this export.')
  if(new Set(slots.map(p=>p.instance)).size!==slots.length)
    throw new Error('Reopen the duplicate native mixer slot to give it an independent instance.')
  const stage=(n:number)=>(value:number)=>progress?.((n+value)/(slots.length+1))
  try{
    for(const patch of slots){
      signal?.throwIfAborted()
      const pass:Pass={capture:patch.instance,wet,channels:slotPlanes(patch)}
      const data=await render(pass,stage(wet.size))
      await processCapture(data,patch,project.bpm,signal,pass.transport)
      wet.set(patch.instance,data)
    }
    signal?.throwIfAborted()
    return await render({wet},stage(slots.length))
  }finally{
    wet.clear()
  }
}

// Split explicitly, so a mono return or unused detector cannot downmix
// into a neighbouring channel via the default speaker layout.
function capturePlanes(ctx:BaseAudioContext,sources:AudioNode[],planes:number) {
  const merge=ctx.createChannelMerger(planes)
  sources.forEach((source,i)=>{
    const split=ctx.createChannelSplitter(2)
    source.connect(split)
    split.connect(merge,0,i*2)
    split.connect(merge,1,i*2+1)
  })
  merge.connect(ctx.destination)
}
function routePlanes(ctx:BaseAudioContext,source:AudioNode,targets:AudioNode[],planes:number) {
  const split=ctx.createChannelSplitter(planes)
  source.connect(split)
  targets.forEach((target,i)=>{
    const merge=ctx.createChannelMerger(2)
    split.connect(merge,2*i,0)
    split.connect(merge,2*i+1,1)
    merge.connect(target)
  })
}

export function nativeProcessor(ctx:BaseAudioContext,input:AudioNode,wet:AudioNode,dry:AudioNode):Processor {
  const sidechain=ctx.createGain()
  sidechain.channelCountMode='explicit'
  const returns=new Map<number,{mix:GainNode;trim:GainNode}>()
  let previous:NativeFxPatch|undefined
  const time=new NativeFxTime(120,ctx)
  const timing=delayMap(ctx)
  let close:(()=>void)|undefined
  return {
    sidechain,
    nativeControls:time.controls,
    returns,
    timeline(step,at,clock) {
      const lead=previous?timing.effects.get(previous.instance)?.lead??0:0
      time.schedule(step,at+lead/ctx.sampleRate,clock)
    },
    update(fx,_p,_set,bpm){
      const patch=fx.native
      time.bpm=bpm
      const same=previous&&patch?.instance===previous.instance&&sameNativeSession(patch,previous)
      if(patch)time.controls.update(patch,!same)
      if(same)return
      previous=patch
      close?.()
      returns.clear()
      input.disconnect()
      sidechain.disconnect()
      if(!patch||!nativeFxEnabled(patch)){
        input.connect(wet)
        input.connect(dry)
        return
      }
      const taps=patch.outputs?.map(({bus})=>{
        const mix=ctx.createGain(),trim=ctx.createGain()
        mix.connect(trim)
        returns.set(bus,{mix,trim})
        return mix
      })??[]
      const pass=passes.get(ctx)
      if(pass){
        input.connect(dry)
        if(pass.capture===patch.instance){
          if(pass.channels&&pass.channels>2)capturePlanes(ctx,patch.sidechain?[input,sidechain]:[input],pass.channels)
          else input.connect(ctx.destination)
          pass.transport=time
        }
        const buffer=pass.wet.get(patch.instance)
        if(!buffer){input.connect(wet);return}
        const source=ctx.createBufferSource()
        source.buffer=buffer
        if(slotPlanes(patch)>2)routePlanes(ctx,source,[wet,...taps],slotPlanes(patch))
        else source.connect(wet)
        source.start(0)
        close=()=>source.disconnect()
      }else{
        const effect=new EffectClient(patch,ctx.sampleRate,time)
        const anticipated=timing.effects.get(patch.instance)?.frames??liveSlotFrames(ctx.sampleRate)
        close=attachNativeProcessor(ctx,input,wet,dry,effect,patch.name,bpm,anticipated,frames=>{
          const info=timing.effects.get(patch.instance)
          if(!info||info.frames===frames)return
          info.frames=frames
          try{for(const fn of timing.listeners)fn()}
          catch(error){info.frames=anticipated;throw error}
        },sidechain,taps)
      }
    },
    dispose(){close?.();sidechain.disconnect()},
  }
}
