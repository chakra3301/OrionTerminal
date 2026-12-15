import { workletUrl } from './workletUrl'
import { nativeDeadline, UnitPerformance } from './unitPerformance'
import type { EffectClient } from './unitEffects'

// Keep approximately one tenth of a second available for the worker and
// message bridge. The matching dry path never depends on IPC or plugin code.
const blockFrames=(rate:number)=>rate>96000?4096:rate>48000?2048:1024
// The first block of plugin latency fits within the normal look-ahead.
// Longer look-ahead processors get a larger dry ring and aligned sends.
export const liveSlotFrames=(rate:number,latency=0)=>3*blockFrames(rate)+Math.max(blockFrames(rate),latency)
const processor='orion-native-insert'
const modules=new WeakMap<BaseAudioContext,Promise<void>>()
const pending=new WeakMap<BaseAudioContext,Set<Promise<void>>>()

const code=`
const deadline=${nativeDeadline.toString()}
class NativeInsert extends AudioWorkletProcessor {
  constructor(options) {
    super()
    const {frames,latency,delay}=options.processorOptions
    this.n=frames
    this.offset=latency
    this.at=0
    this.delay=delay
    const capacity=2**Math.ceil(Math.log2(delay+8*frames))
    this.mask=capacity-1
    this.serial=new Int32Array(16).fill(-1)
    this.dry=[new Float32Array(capacity),new Float32Array(capacity)]
    this.aux=options.processorOptions.sidechain
    this.planes=2*options.processorOptions.pairs
    this.wet=new Array(16)
    // Feed full blocks from a small pool. The UI thread transfers each
    // original input buffer back with its wet response for reuse.
    this.pool=Array.from({length:5},()=>new Float32Array((this.aux?4:2)*frames))
    this.input=this.pool.pop()
    this.mix=0
    this.closed=false
    this.missed=0
    this.recovering=false
    this.limit=Math.max(8,1+Math.ceil(1.5*sampleRate/frames))
    this.port.onmessage=({data})=>{
      if(data.stop){this.closed=true;return}
      const {id,samples,input}=data
      if(input)this.pool.push(input)
      if(!samples||(id+1)*this.n<=this.at-this.delay+this.offset)return
      const slot=id&15
      this.serial[slot]=id
      this.wet[slot]=samples
    }
  }
  process([input,side],outputs) {
    if(this.closed||!outputs[0][0])return false
    const n=this.n,mask=this.mask
    for(let i=0;i<outputs[0][0].length;i++){
      const t=this.at++,j=t&mask
      const l=input[0]?input[0][i]:0
      const r=input[1]?input[1][i]:l
      this.dry[0][j]=l
      this.dry[1][j]=r
      if(this.input){
        const k=t&(n-1)
        this.input[k]=l
        this.input[k+n]=r
        if(this.aux){
          this.input[k+2*n]=side[0]?side[0][i]:0
          this.input[k+3*n]=side[1]?side[1][i]:this.input[k+2*n]
        }
      }
      const dry=t-this.delay
      const wet=dry+this.offset
      const id=Math.floor(wet/n)
      const available=dry>=0&&id>=0&&this.serial[id&15]===id
      const next=this.serial[(id+1)&15]===id+1
      if(dry===0||(dry>0&&(wet&(n-1))===0)){
        const status=deadline(this,available,next)
        if(status||(!available&&this.missed<this.limit))this.port.postMessage({
          late:!available,recovering:status==='recovering',overloaded:status==='overloaded',resumed:status==='resumed'
        })
      }
      // Crossfade to the aligned dry signal if a block misses its deadline.
      const ready=available&&!this.recovering
      const late=ready&&n-(wet&(n-1))<96&&!next
      this.mix=Math.max(0,Math.min(1,this.mix+(ready&&!late?1:-1)/96))
      for(let ch=0;ch<this.planes;ch++){
        const a=ch<2?this.dry[ch][dry&mask]:0
        const b=ready?this.wet[id&15][ch*n+(wet&(n-1))]:a
        const out=outputs[ch>>1][ch&1]
        if(out)out[i]=a+(b-a)*this.mix
      }
      if((this.at&(n-1))===0){
        const samples=this.input
        if(samples)this.port.postMessage({id:this.at/n-1,samples,time:(currentFrame+i+1-n)/sampleRate},[samples.buffer])
        this.input=this.pool.pop()
      }
    }
    return true
  }
}
registerProcessor("orion-native-insert",NativeInsert)`

async function setup(ctx:BaseAudioContext) {
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')throw new Error('Live audio worklets are unavailable.')
  let module=modules.get(ctx)
  if(!module){
    const url=workletUrl(code)
    module=ctx.audioWorklet.addModule(url).finally(()=>URL.revokeObjectURL(url))
    modules.set(ctx,module)
  }
  await module
}

export async function readyNativeEffects(ctx:BaseAudioContext){
  const sessions=pending.get(ctx)
  if(sessions?.size)await Promise.all(sessions)
}

type Block={id:number;samples:Float32Array<ArrayBuffer>;time:number;late?:boolean;recovering?:boolean;resumed?:boolean;overloaded?:boolean}
export function attachNativeProcessor(ctx:BaseAudioContext,input:AudioNode,wet:AudioNode,dry:AudioNode,
  client:EffectClient,name:string,bpm:number,anticipated:number,onLatency:(delay:number)=>void,sidechain:AudioNode,
  returns:AudioNode[]){
  const frames=blockFrames(ctx.sampleRate)
  const delay=ctx.createDelay(2.5)
  delay.delayTime.value=anticipated/ctx.sampleRate
  const fallback=ctx.createGain()
  input.connect(delay)
  delay.connect(dry)
  delay.connect(fallback).connect(wet)
  let node:AudioWorkletNode|undefined
  let stats:UnitPerformance|undefined
  let stopped=false
  const queue:Block[]=[]
  let busy=false
  function stop(){
    stopped=true
    client.close()
    queue.length=0
    if(node){
      node.port.postMessage({stop:true})
      node.port.onmessage=null
      node.port.close()
      try{input.disconnect(node)}catch{/* graph may have been rerouted */}
      if(client.inputBus)try{sidechain.disconnect(node)}catch{/* already disconnected */}
      node.disconnect()
      node=undefined
    }
  }
  function bypass(error:unknown){
    if(stopped)return
    if(stats)stats.bypassed=true
    stop()
    fallback.gain.cancelScheduledValues(ctx.currentTime)
    fallback.gain.setValueAtTime(1,ctx.currentTime)
    const detail=name+' bypassed. '+(error instanceof Error?error.message:String(error))
    if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('orion-daw-plugin-warning',{detail}))
  }
  async function send(){
    if(busy||stopped)return
    busy=true
    try{
      while(!stopped&&queue.length){
        const item=queue.shift()!
        const start=performance.now()
        const samples=await client.process(item.samples,item.time)
        stats?.record(performance.now()-start,frames,ctx.sampleRate)
        node?.port.postMessage({id:item.id,samples,input:item.samples},[samples.buffer,item.samples.buffer])
      }
    }catch(e){bypass(e)}
    finally{busy=false}
  }
  const open=(async()=>{
    await setup(ctx)
    if(stopped)return
    await client.open(bpm,true)
    if(stopped)return
    if(client.latency>2*ctx.sampleRate)throw new Error('Use offline export for this high-latency effect.')
    const total=liveSlotFrames(ctx.sampleRate,client.latency)
    if(total!==anticipated){
      onLatency(total)
      delay.delayTime.value=total/ctx.sampleRate
    }
    const pairs=client.pairs
    stats=new UnitPerformance('fx:'+client.instance,client.latency)
    node=new AudioWorkletNode(ctx,processor,{numberOfInputs:client.inputBus?2:1,numberOfOutputs:pairs,outputChannelCount:Array(pairs).fill(2),
      channelCount:2,channelCountMode:'explicit',
      processorOptions:{latency:client.latency,frames,delay:total,sidechain:!!client.inputBus,pairs}})
    node.onprocessorerror=()=>bypass(new Error('Live effect processing stopped.'))
    node.port.onmessage=({data}:MessageEvent<Block>)=>{
      if(stopped)return
      if(data.resumed){
        if(stats)stats.bypassed=false
        return
      }
      if(data.late||data.overloaded){
        if(data.late&&stats)++stats.late
        if(data.recovering&&stats)stats.bypassed=true
        if(data.overloaded)bypass(new Error('The plugin could not keep up with playback for over 1.5 seconds.'))
        return
      }
      queue.push(data)
      void send()
    }
    const fade=ctx.createGain()
    const start=ctx.currentTime+delay.delayTime.value
    fade.gain.setValueAtTime(0,ctx.currentTime)
    fade.gain.setValueAtTime(0,start)
    fade.gain.linearRampToValueAtTime(1,start+.008)
    fallback.gain.setValueAtTime(1,start)
    fallback.gain.linearRampToValueAtTime(0,start+.008)
    input.connect(node).connect(fade).connect(wet)
    for(let i=0;i<returns.length;i++)node.connect(returns[i]!,i+1)
    if(client.inputBus)sidechain.connect(node,0,1)
  })().catch(bypass)
  let set=pending.get(ctx)
  if(!set){set=new Set();pending.set(ctx,set)}
  set.add(open)
  void open.finally(()=>set.delete(open))
  return ()=>{stop();stats?.close();delay.disconnect();fallback.disconnect()}
}
