import type { Wave } from './waveData'
import { maxSlices } from './waveSlices'

export const maxTapeFrames=12_000_000
type Cycle={first:number;repeat:number}

// The pre-trigger ring lives inside the final output buffer. A transient
// detected halfway through a transfer retains the preceding 25 ms of stereo.
export class MixerTape {
  private left:Float32Array<ArrayBuffer>
  private right:Float32Array<ArrayBuffer>
  private pre:number
  private head=0
  private seen=0
  private offset=0
  private maximum:number
  private edge:number
  private until=0
  private bar=0
  frames=0
  active:boolean
  peak=0
  highest=0
  trail=new Float32Array(400)
  next=0

  constructor(readonly rate:number,seconds:number,db?:number,readonly rolling=false){
    this.maximum=Math.min(Math.round(seconds*rate),maxTapeFrames)
    if(!Number.isInteger(rate)||rate<8000||rate>384000||!Number.isInteger(this.maximum)||this.maximum<1)
      throw new Error('Select a valid recording length and sample rate.')
    this.left=new Float32Array(this.maximum)
    this.right=new Float32Array(this.maximum)
    this.pre=Math.min(Math.round(rate*.025),this.maximum-1)
    this.edge=db===undefined?0:10**(db/20)
    this.active=db===undefined
  }

  get remaining(){return this.rolling?Infinity:this.maximum-this.frames}

  write(left:Float32Array,right:Float32Array,from=0,end=left.length){
    let peak=0
    for(let n=from;n<end&&(this.rolling||this.frames<this.maximum);n++){
      const a=Number.isFinite(left[n])?left[n]!:0
      const b=Number.isFinite(right[n])?right[n]!:0
      const magnitude=Math.max(Math.abs(a),Math.abs(b))
      peak=Math.max(peak,magnitude)
      this.bar=Math.max(this.bar,magnitude)
      if(++this.until>=this.rate/40){
        this.trail[this.next]=this.bar
        this.next=(this.next+1)%this.trail.length
        this.until=this.bar=0
      }
      if(!this.active){
        if(magnitude<this.edge) {
          if(this.pre){
            const i=this.seen%this.pre
            this.left[i]=a
            this.right[i]=b
          }
          this.seen++
          continue
        }
        this.active=true
        this.frames=Math.min(this.pre,this.seen)
        this.offset=this.seen-this.frames
        const start=this.pre?this.seen%this.pre:0
        if(this.seen>this.pre&&start)for(const channel of [this.left,this.right]){
          const first=channel.slice(0,start)
          channel.copyWithin(0,start,this.pre)
          channel.set(first,this.pre-start)
        }
      }
      if(this.frames===this.maximum){
        this.left[this.head]=a
        this.right[this.head]=b
        this.head=(this.head+1)%this.maximum
        this.offset++
      }else{
        this.left[this.frames]=a
        this.right[this.frames]=b
        this.frames++
      }
    }
    this.peak=Math.max(peak,this.peak*.82)
    this.highest=Math.max(this.highest,peak)
  }

  read(cycle?:Cycle) {
    if(!this.frames)throw new Error(this.active?'No audio frames received.':'No signal above threshold. Lower the trigger or choose a different source.')
    const ordered=(data:Float32Array<ArrayBuffer>)=>{
      if(!this.head)return data.slice(0,this.frames)
      const out=new Float32Array(this.frames)
      out.set(data.subarray(this.head))
      out.set(data.subarray(0,this.head),this.frames-this.head)
      return out
    }
    const wave:Wave={left:ordered(this.left),right:ordered(this.right),rate:this.rate}
    const markers:number[]=[]
    if(cycle&&cycle.repeat>0&&Number.isFinite(cycle.repeat)){
      const origin=cycle.first*this.rate-this.offset
      const period=cycle.repeat*this.rate
      const first=Math.max(0,Math.ceil((1-origin)/period))
      for(let i=0;i<maxSlices-1;i++){
        const frame=Math.round(origin+(first+i)*period)
        if(frame>=this.frames)break
        if(frame>0&&frame!==markers.at(-1))markers.push(frame)
      }
    }
    return {wave,markers,delay:this.offset/this.rate}
  }
}

// A silent parallel branch. The writer never feeds a signal to the audio
// destination. Transfer stereo in blocks instead of waking React per quantum.
const processor=`
class OrionTake extends AudioWorkletProcessor {
 constructor(options) {
  super()
  this.start=options.processorOptions.start
  this.end=options.processorOptions.rolling?Infinity:this.start+options.processorOptions.maximum+sampleRate*60
  this.i=0;this.done=false;this.allocate()
  this.port.onmessage=()=>{this.done=true;this.flush();this.port.postMessage(null)}
 }
 allocate(){this.a=new Float32Array(1024);this.b=new Float32Array(1024)}
 flush(){
  if(!this.i)return
  this.port.postMessage([this.a,this.b,this.i],[this.a.buffer,this.b.buffer])
  this.i=0;this.allocate()
 }
 process(inputs,outputs) {
  if(this.done)return false
  const left=inputs[0][0],right=inputs[0][1]||left
  const size=outputs[0][0].length
  for(let i=Math.max(0,this.start-currentFrame);i<size;i++){
   this.a[this.i]=left?left[i]:0
   this.b[this.i]=right?right[i]:0
   if(++this.i===1024)this.flush()
  }
  if(currentFrame+size>=this.end){
   this.flush();this.port.postMessage(null);return false
  }
  return true
 }
}
registerProcessor('orion-take',OrionTake)
`
const prepared=new WeakMap<AudioContext,Promise<boolean>>()
export function prepareTape(ctx:AudioContext){
  const before=prepared.get(ctx)
  if(before)return before
  const ready=(async()=>{
    if(!ctx.audioWorklet||!globalThis.AudioWorkletNode)return false
    const url=URL.createObjectURL(new Blob([processor],{type:'application/javascript'}))
    try{await ctx.audioWorklet.addModule(url);return true}
    catch{return false}
    finally{URL.revokeObjectURL(url)}
  })()
  prepared.set(ctx,ready)
  return ready
}

export function tapTape(source:GainNode,start:number,seconds:number,worklet:boolean,
    db:number|undefined,cycle:Cycle|undefined,done:(result:ReturnType<MixerTape['read']>|Error)=>void,rolling=false) {
  const ctx=source.context
  const tape=new MixerTape(ctx.sampleRate,seconds,db,rolling)
  let complete=false,stopping=false,timeout:number|undefined
  const node=worklet?new AudioWorkletNode(ctx,'orion-take',{
    numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],channelCountMode:'explicit',channelCount:2,
    processorOptions:{start:Math.round(start*ctx.sampleRate),maximum:tape.remaining,rolling},
  }):ctx.createScriptProcessor(1024,2,1)
  function finish(skip=false,failed?:Error){
    if(complete)return
    complete=true
    clearTimeout(timeout)
    try{source.disconnect(node)}catch{/* The playback graph may already be closed. */}
    node.disconnect()
    if('port' in node){node.port.onmessage=null;node.port.postMessage('stop');node.port.close()}
    else node.onaudioprocess=null
    if(skip)return
    if(failed){done(failed);return}
    let data
    try{data=tape.read(cycle)}
    catch(e){done(e instanceof Error?e:new Error(String(e)));return}
    done(data)
  }
  if('port' in node){
    node.onprocessorerror=()=>finish(false,new Error('Mixer capture stopped unexpectedly. Try a shorter take.'))
    node.port.onmessage=e=>{
      if(!e.data){finish();return}
      tape.write(e.data[0],e.data[1],0,e.data[2])
      if(!tape.remaining)finish()
    }
  }else {
    // Legacy WebKit fallback. The callback's time points at its output
    // buffer. The stereo input is the preceding block.
    node.onaudioprocess=e=>{
      const input=e.inputBuffer
      const at=e.playbackTime-input.duration
      const first=Math.max(0,Math.round((start-at)*ctx.sampleRate))
      tape.write(input.getChannelData(0),input.getChannelData(1),first)
      if(!tape.remaining)finish()
    }
  }
  try{source.connect(node).connect(ctx.destination)}
  catch(e){finish(true);throw e}
  return {tape,source,stop(){
    if(stopping||complete)return
    stopping=true
    if('port' in node){
      node.port.postMessage('stop')
      timeout=window.setTimeout(()=>finish(),130)
    } else finish()
  },cancel(){finish(true)}}
}

// Keep insert recordings in float. A pre-fader signal can legitimately go
// above full scale before the mixer attenuates it at the output.
export function editorWave(wave:Wave){
  const n=wave.left.length
  if(!n||n!==wave.right.length||56+n*8>96*1024*1024)
    throw new Error('Crop this recording to fit a 96 MiB stereo float WAV.')
  const bytes=new ArrayBuffer(56+n*8)
  const v=new DataView(bytes)
  v.setUint32(0,0x52494646)
  v.setUint32(4,bytes.byteLength-8,true)
  v.setUint32(8,0x57415645)
  v.setUint32(12,0x666d7420)
  v.setUint32(16,16,true)
  v.setUint16(20,3,true)
  v.setUint16(22,2,true)
  v.setUint32(24,wave.rate,true)
  v.setUint32(28,wave.rate*8,true)
  v.setUint16(32,8,true)
  v.setUint16(34,32,true)
  v.setUint32(36,0x66616374)
  v.setUint32(40,4,true)
  v.setUint32(44,n,true)
  v.setUint32(48,0x64617461)
  v.setUint32(52,n*8,true)
  for(let i=0;i<n;i++){
    v.setFloat32(56+i*8,wave.left[i]!,true)
    v.setFloat32(60+i*8,wave.right[i]!,true)
  }
  return new Blob([bytes],{type:'audio/wav'})
}
