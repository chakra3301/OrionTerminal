import { channelPins, pinLabel } from './captureRoutes'
import { captureWorklet } from './captureWorklet'
import { checkMonitor, monitorRecorder, monitorWorklet, type MonitorSettings } from './pitchMonitor'
import { workletUrl } from './workletUrl'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { clamp } from './model'
import { encodePcm, renderDefaults } from './bounce'
import type { CapturePlan } from './takePlan'

export const nativeCapture=typeof navigator!=='undefined'&&isTauri()&&/Mac/i.test(navigator.platform)
export type AudioInput={id:string|number;name:string;channels:number;rate:number;active:boolean}
export type CaptureSettings={waitForInput?:boolean;device:string|number;first:number;channels:1|2;bits:16|24;offset:number;beats:number;plan:CapturePlan;monitor?:MonitorSettings}
type Meter={frames:number;capacity:number;rate:number;peak:number;error:number;trim:number;hz?:number;aim?:number;monitoring?:number;levels?:number[]}
export type Take={mark:(ms:number)=>Promise<void>;finish:(discard?:boolean)=>Promise<File|undefined>}
export type Readout=ReturnType<typeof readout>
export function readout() {
  const listeners=new Set<()=>void>()
  let frame={routes:[] as {input:string;bus:number;peak:number;channels:number}[],seconds:0,peak:0,remaining:0,lead:0,hz:0,aim:0,monitoring:false,tuning:false,reference:440}
  let mute:(()=>void)|undefined
  let start=0
  return {
    get:()=>frame,
    mute(){mute?.()},
    attach(settings?:MonitorSettings,silence?:()=>void,routes?:CapturePlan['routes']){
      const map=routes?.map(r=>({input:pinLabel(r),bus:r.bus,channels:r.channels,peak:0}))??[]
      start=0
      mute=silence
      frame={...frame,routes:map,seconds:0,remaining:0,peak:0,lead:0,hz:0,aim:0,
        monitoring:!!settings?.level,tuning:!!settings?.mask,reference:settings?.reference??440}
    },
    subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener)}},
    mark(ms:number){start=performance.now()+ms},
    update(m:Meter){
      let pin=0
      const routes=frame.routes.map(r=>{
        const left=m.levels?.[pin++]??0
        const right=r.channels===2?m.levels?.[pin++]??0:0
        return {...r,peak:Math.max(r.peak*.72,left/65535,right/65535)}
      })
      frame={...frame,routes,hz:(m.hz??0)/100,aim:(m.aim??0)/100,monitoring:!!m.monitoring,
        seconds:Math.max(0,(m.frames-m.trim)/m.rate),remaining:(m.capacity-m.frames)/m.rate,
        lead:Math.max(0,(start-performance.now())/1000),peak:Math.max(frame.peak*.72,m.peak/65535)}
      listeners.forEach(f=>f())
    },
  }
}

export async function audioInputs():Promise<AudioInput[]> {
  if(nativeCapture)return invoke<AudioInput[]>('daw_input_devices')
  if(!navigator.mediaDevices?.getUserMedia)return []
  const devices=await navigator.mediaDevices.enumerateDevices?.().catch(()=>[])??[]
  const inputs=devices.filter(x=>x.kind==='audioinput'&&x.deviceId&&x.deviceId!=='default')
  return [{id:'default',name:'Default input',channels:2,rate:0,active:true},...inputs.map((x,i)=>({
    id:x.deviceId,name:x.label||'Input '+(i+1),channels:2,rate:0,active:false,
  }))]
}

const makeFile=(wav:BlobPart)=>new File([wav],'Recording '+new Date().toISOString().slice(11,19).replaceAll(':','-')+'.wav',{type:'audio/wav'})
type Halt=(reason:string)=>void

async function openNative(s:CaptureSettings,display:Readout,halt:Halt):Promise<Take> {
  const session=crypto.getRandomValues(new Uint32Array(1))[0]||1
  const {device,first,channels,bits,monitor}=s
  const inputs=s.plan.routes?channelPins(s.plan.routes):null
  const info=await invoke<Meter>('daw_capture_start',{session,device,first,channels,bits,monitor:monitor??null,inputs})
  display.attach(monitor,()=>{if(open)void poll(null,true).catch(e=>{if(open)halt(String(e))})},s.plan.routes)
  display.update(info)
  let open=true,polling=false
  const poll=async (mark:number|null,mute=false)=>{
    const m=await invoke<Meter>('daw_capture_poll',{session,mark,mute})
    if(!open)return
    display.update(m)
    if(m.error)halt('The input stopped responding.')
    else if(m.frames>=m.capacity)halt('Reached the take length limit.')
  }
  const timer=window.setInterval(()=>{
    if(polling||!open)return
    polling=true
    void poll(null).catch(e=>{if(open)halt(String(e))}).finally(()=>{polling=false})
  },80)
  return {
    async mark(ms){display.mark(ms);await poll(ms+s.offset)},
    async finish(discard=false) {
      if(!open)return
      open=false
      clearInterval(timer)
      display.attach()
      const bytes=await invoke<ArrayBuffer>('daw_capture_finish',{session,discard})
      if(!discard&&bytes.byteLength>44)return makeFile(bytes)
    },
  }
}

// Keep PCM in bounded chunks. No media codec or intermediate microphone
// file is needed. Only the meters go through React during a take.
export class CaptureBuffer {
  readonly capacity:number
  private parts:BlobPart[]=[]
  private frames=0
  private trim=0
  private readonly stride:number
  private readonly levels:number[]
  constructor(private rate:number,private channels:number,private bits:16|24) {
    if(!Number.isInteger(channels)||channels<1||channels>16)throw new Error('Invalid capture channel count.')
    this.levels=Array(channels).fill(0)
    this.stride=channels*bits/8
    this.capacity=Math.floor((96*1024*1024-64)/this.stride)
  }
  append(left:Float32Array,right?:Float32Array) {
    return this.appendPlanes(this.channels===1?[left]:[left,right??left])
  }
  appendPlanes(planes:Float32Array[]) {
    const frames=planes[0]?.length??0
    if(planes.length!==this.channels||planes.some(row=>row.length!==frames))throw new Error('Audio input channels lost synchronization.')
    const take=Math.min(this.capacity-this.frames,frames)
    if(take<=0)return false
    const data=new Uint8Array(take*this.stride)
    const width=this.bits/8,scale=2**(this.bits-1)
    let cursor=0
    for(let i=0;i<take;i++)for(let ch=0;ch<this.channels;ch++) {
      const x=planes[ch]![i]!
      const v=Number.isFinite(x)?clamp(x,-1,1):0
      this.levels[ch]=Math.max(this.levels[ch]!,Math.abs(v))
      const q=Math.min(Math.round(v*scale),scale-1)
      data[cursor++]=q
      data[cursor++]=q>>8
      if(width===3)data[cursor++]=q>>16
    }
    this.frames+=take
    this.parts.push(data)
    return this.frames<this.capacity
  }
  mark(frame:number){this.trim=Math.round(frame)}
  poll():Meter {
    const m={rate:this.rate,capacity:this.capacity,frames:this.frames,peak:Math.round(Math.max(...this.levels)*65535),levels:this.levels.map(v=>Math.round(v*65535)),error:0,trim:this.trim}
    this.levels.fill(0)
    return m
  }
  wave(){
    if(this.frames<=Math.max(0,this.trim))throw new Error('No audio was captured. Start a new take and check your input.')
    const lead=Math.min(Math.max(0,-this.trim),this.rate*2)
    const frames=Math.min(this.capacity,this.frames-Math.max(0,this.trim)+lead)
    const n=frames*this.stride
    const pcm=new Blob(this.parts).slice(Math.max(0,this.trim)*this.stride)
    const mono=new Float32Array(1)
    const head=encodePcm(mono,mono,{...renderDefaults,rate:this.rate,channels:1,bits:this.bits}).slice(0,44)
    const view=new DataView(head)
    view.setUint32(4,n+36+(n%2),true)
    view.setUint16(22,this.channels,true)
    view.setUint32(28,this.stride*this.rate,true)
    view.setUint16(32,this.stride,true)
    view.setUint32(40,n,true)
    return new Blob([head,new Uint8Array(lead*this.stride),pcm.slice(0,n-lead*this.stride),new Uint8Array(n%2)],{type:'audio/wav'})
  }
}

async function openBrowser(s:CaptureSettings,display:Readout,halt:Halt):Promise<Take> {
  const ctx=new AudioContext({latencyHint:'interactive'})
  const buffer=new CaptureBuffer(ctx.sampleRate,s.channels,s.bits)
  let stream:MediaStream|undefined, node:AudioWorkletNode|ScriptProcessorNode|undefined
  let first:number|undefined,anchor:number|undefined
  let legacyRecorder:ReturnType<typeof monitorRecorder>|undefined
  let hz=0,aim=0
  const gain=ctx.createGain()
  let muted=false
  gain.gain.value=0
  const mute=()=>{muted=true;gain.gain.value=0}
  const update=()=>display.update({...buffer.poll(),hz:hz*100,aim:aim*100,monitoring:gain.gain.value?1:0})
  let done:(()=>void)|undefined
  let open=true
  const cleanup=()=>{
    mute()
    display.attach()
    navigator.mediaDevices?.removeEventListener?.('devicechange',mute)
    stream?.getTracks().forEach(t=>t.stop())
    node?.disconnect()
    void ctx.close().catch(()=>{})
  }
  function append(start:number,left:Float32Array,right:Float32Array,frequency:number,target:number) {
    hz=frequency
    aim=target
    if(first===undefined)first=start
    if(anchor!==undefined)buffer.mark(anchor-first)
    if(!buffer.append(left,right)&&open)halt('Reached the take length limit.')
  }
  try {
    await ctx.resume()
    stream=await navigator.mediaDevices.getUserMedia({audio:{
      deviceId:s.device==='default'?undefined:{exact:String(s.device)},channelCount:{ideal:s.channels},
      autoGainControl:false,echoCancellation:false,noiseSuppression:false,
    }})
    for(const track of stream.getAudioTracks())track.onended=()=>{if(open)halt('Audio input disconnected.')}
    display.attach(s.monitor,mute)
    navigator.mediaDevices.addEventListener?.('devicechange',mute)
    const input=ctx.createMediaStreamSource(stream)
    if(ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined') {
      const url=workletUrl(monitorWorklet())
      try {
        await ctx.audioWorklet.addModule(url)
        const worklet=new AudioWorkletNode(ctx,'orion-pcm-recorder',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[s.channels],
          channelCount:s.channels,channelCountMode:'explicit',processorOptions:s.monitor})
        worklet.port.onmessage=e=>{if(e.data)append(e.data[0],e.data[1],e.data[2],e.data[3],e.data[4]);else done?.()}
        worklet.onprocessorerror=()=>{if(open)halt('Recording interrupted.')}
        node=worklet
      } catch { /* older WebViews may reject worklet module URLs */ }
      finally {URL.revokeObjectURL(url)}
    }
    if(!node) {
      const legacy=ctx.createScriptProcessor(s.monitor?.level?512:2048,s.channels,s.channels)
      const rec=legacyRecorder=monitorRecorder(ctx.sampleRate,s.monitor,append)
      legacy.onaudioprocess=e=>rec.block(Math.round(ctx.currentTime*ctx.sampleRate)-e.inputBuffer.length,
        e.inputBuffer.getChannelData(0),s.channels===2?e.inputBuffer.getChannelData(1):undefined,
        e.outputBuffer.getChannelData(0),s.channels===2?e.outputBuffer.getChannelData(1):undefined)
      node=legacy
    }
    // Zero gain and a silent processor output unless explicitly enabled.
    input.connect(node).connect(gain).connect(ctx.destination)
    update()
  } catch(e){cleanup();throw e}
  const timer=window.setInterval(update,90)
  return {
    async mark(ms){
      display.mark(ms)
      if(!muted)gain.gain.value=(s.monitor?.level??0)/100
      update()
      anchor=(ctx.currentTime+(ms+s.offset)/1000)*ctx.sampleRate
      if(first!==undefined)buffer.mark(anchor-first)
    },
    async finish(discard=false) {
      if(!open)return
      open=false
      clearInterval(timer)
      mute()
      try {
        if(!discard)legacyRecorder?.finish()
        if(!discard&&node&&'port' in node) {
          const worklet=node
          await new Promise<void>(resolve=>{
            const timeout=window.setTimeout(resolve,350)
            done=()=>{clearTimeout(timeout);resolve()}
            worklet.port.postMessage('flush')
          })
        }
      } finally {cleanup()}
      if(!discard)return makeFile(buffer.wave())
    },
  }
}
export async function startCapture(s:CaptureSettings,display:Readout,halt:Halt){
  checkMonitor(s.monitor)
  if(s.plan.routes){
    const pins=channelPins(s.plan.routes,nativeCapture?512:16)
    if(s.monitor||s.plan.print!==undefined||s.first!==pins[0]||s.channels!==s.plan.routes[0]?.channels)
      throw new Error('Multitrack capture requires dry input routes.')
    if(!nativeCapture)return openDiscrete(s,pins,display,halt)
  }
  return nativeCapture?openNative(s,display,halt):openBrowser(s,display,halt)
}

// The input device and the render clock are shared by the entire take.
// Never request separate streams or accept a browser's implicit upmix.
async function openDiscrete(s:CaptureSettings,pins:number[],display:Readout,halt:Halt):Promise<Take>{
  const required=Math.max(...pins)+1
  const ctx=new AudioContext({latencyHint:'interactive'})
  const buffer=new CaptureBuffer(ctx.sampleRate,pins.length,s.bits)
  const zero=ctx.createGain()
  zero.gain.value=0
  let stream:MediaStream|undefined,node:AudioWorkletNode|ScriptProcessorNode|undefined
  let open=true,ready=false
  let first:number|undefined,anchor:number|undefined,done:(()=>void)|undefined
  let timeout=0
  const cleanup=()=>{
    open=false
    clearTimeout(timeout)
    display.attach()
    stream?.getTracks().forEach(t=>t.stop())
    node?.disconnect()
    zero.disconnect()
    void ctx.close().catch(()=>{})
  }
  function append(start:number,planes:Float32Array[]){
    if(first===undefined)first=start
    if(anchor!==undefined)buffer.mark(anchor-first)
    if(!buffer.appendPlanes(planes)&&open)halt('Reached the take length limit.')
  }
  try {
    await ctx.resume()
    try{
      stream=await navigator.mediaDevices.getUserMedia({audio:{
        deviceId:s.device==='default'?undefined:{exact:String(s.device)},
        channelCount:{min:required,ideal:required},autoGainControl:false,noiseSuppression:false,echoCancellation:false,
      }})
    }catch(e){
      if(e instanceof DOMException&&e.name==='OverconstrainedError')throw new Error('This device and browser cannot provide '+required+' discrete channels.')
      throw e
    }
    const track=stream.getAudioTracks()[0]
    const available=track?.getSettings?.().channelCount
    if(!track||available!==undefined&&available<required)throw new Error('This input reports '+(available??0)+(available===1?' channel.':' channels.')+' Choose a device with at least '+required+'.')
    const input=ctx.createMediaStreamSource(stream)
    if(ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined') {
      const url=workletUrl(captureWorklet())
      try {
        await ctx.audioWorklet.addModule(url)
        node=new AudioWorkletNode(ctx,'orion-discrete-recorder',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],
          channelCountMode:'max',channelInterpretation:'discrete',processorOptions:{pins}})
      }catch { /* A legacy recorder below requires a verified channel count. */ }
      finally {URL.revokeObjectURL(url)}
    }
    if(!node){
      if(!available)throw new Error('This browser cannot verify discrete audio inputs.')
      node=ctx.createScriptProcessor(2048,required,1)
      node.channelInterpretation='discrete'
    }
    display.attach(undefined,undefined,s.plan.routes)
    await new Promise<void>((resolve,reject)=>{
      const connected=()=>{if(!ready){ready=true;clearTimeout(timeout);resolve()}}
      const error=(reason:string)=>{if(!ready)reject(new Error(reason));else if(open)halt(reason)}
      timeout=window.setTimeout(()=>error('Audio input did not provide any frames.'),3500)
      track.onended=()=>error('Audio input disconnected.')
      if(node&&'port' in node) {
        node.onprocessorerror=()=>error('Recording interrupted.')
        node.port.onmessage=e=>{
          if(!e.data){done?.();return}
          if(e.data.error)error(e.data.error)
          else if(e.data.ready)connected()
          else append(e.data.start,e.data.planes)
        }
      } else if(node){
        node.onaudioprocess=e=>{
          if(!open)return
          if(e.inputBuffer.numberOfChannels<required){error('The browser lost a requested audio channel.');return}
          connected()
          append(Math.round(ctx.currentTime*ctx.sampleRate)-e.inputBuffer.length,pins.map(i=>e.inputBuffer.getChannelData(i)))
        }
      }
      input.connect(node!).connect(zero).connect(ctx.destination)
    })
  }catch(e){cleanup();throw e}
  const update=()=>display.update(buffer.poll())
  update()
  const timer=window.setInterval(update,90)
  return {
    async mark(ms) {
      display.mark(ms)
      anchor=(ctx.currentTime+(ms+s.offset)/1000)*ctx.sampleRate
      if(first!==undefined)buffer.mark(anchor-first)
    },
    async finish(discard=false){
      if(!open)return
      open=false
      clearInterval(timer)
      try {
        if(!discard&&node&&'port' in node) {
          const worklet=node
          await new Promise<void>(resolve=>{
            const t=window.setTimeout(resolve,350)
            done=()=>{clearTimeout(t);resolve()}
            worklet.port.postMessage('flush')
          })
        }
      }finally{cleanup()}
      if(!discard)return makeFile(buffer.wave())
    },
  }
}
