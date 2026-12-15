import { unitCommand, type Parameter, type Unit, type UnitPatch } from './unit'
import { validNativeState } from './unitNative'

export type MidiMessage=[number,number,number]
export const monitorSelector='.dw-unit-live[data-midi-active="yes"]'
export const monitorKeys='AWSEDFTGYHUJKOLP'
export function monitorKey(e:KeyboardEvent){
  if(e.metaKey||e.altKey||e.ctrlKey||e.isComposing||!/^Key[A-Z]$/.test(e.code)||
    (e.target as HTMLElement|null)?.closest?.('input,select,textarea,[contenteditable]'))return -1
  return monitorKeys.indexOf(e.code.slice(3))
}
export type MonitorState={
  frames:number;peak:number;editor?:'open'|'closed'|'unsupported';edits?:UnitPatch['params']
  state?:string;stateError?:string
}
type ControlPacket={midi?:MidiMessage[];params?:UnitPatch['params'];program?:number;volume?:number;editor?:boolean;capture?:boolean}
type Command=(header:unknown)=>Promise<ArrayBuffer>

export function midiMessage(raw:unknown):MidiMessage|undefined {
  if(!Array.isArray(raw)&&!(raw instanceof Uint8Array))return
  const [status,key,level=0]=raw
  if(!Number.isInteger(status)||status<128||status>239||!Number.isInteger(key)||key<0||key>127||
    !Number.isInteger(level)||level<0||level>127||(raw.length!==3&&!(raw.length===2&&[12,13].includes(status>>4))))return
  return [status,key,level]
}

export function liveChanges(before:UnitPatch,after:UnitPatch,defaults:Parameter[]):ControlPacket {
  const old=new Map(before.params),next=new Map(after.params)
  const params:UnitPatch['params']=[]
  for(const p of defaults){
    const value=next.get(p.id)??p.value
    if(value!==(old.get(p.id)??p.value))params.push([p.id,value])
  }
  return {...(params.length?{params}:{}),...(before.program===after.program?{}:{program:after.program})}
}

// Accept only known controls, and keep presets sparse when an editor
// restores a value to the same setting as the selected factory preset.
export function mergeLiveEdits(patch:UnitPatch,edits:UnitPatch['params'],parameters:Parameter[]){
  const values=new Map(patch.params)
  const rows=new Map(parameters.map(p=>[p.id,p]))
  let changed=false
  for(const [key,value] of edits){
    const p=rows.get(key)
    if(!p||!Number.isFinite(value)||value<p.min||value>p.max)continue
    const v=p.integer?Math.round(value):value
    if(v===(values.get(key)??p.value))continue
    changed=true
    if(v===p.value&&!patch.state)values.delete(key)
    else values.set(key,v)
  }
  return changed?{...patch,params:[...values]}:patch
}

// Only one IPC round trip can be pending. Keep MIDI in order while collapsing
// high-rate knob drags to the newest value of each control.
export class LiveUnit {
  private readonly job:number
  private readonly queue:MidiMessage[]=[]
  private readonly changes=new Map<number,number>()
  private volume?:number
  private program?:number
  private editor?:boolean
  private capture=false
  private id=''
  private effect=false
  private busy=false
  private closed=false
  private started=false

  constructor(private state:(value:MonitorState)=>void,private error:(reason:unknown)=>void,private command:Command=unitCommand){
    const [lo,hi]=crypto.getRandomValues(new Uint32Array(2))
    this.job=(lo!+4294967296*(hi!&0x1fffff))||1
  }

  start(unit:Unit,bpm:number,patch:UnitPatch,volume:number) {
    if(this.started||this.closed||unit.kind==='unknown')return
    this.started=true
    this.id=unit.id
    this.effect=unit.kind!=='instrument'
    const {preset,params,program,state}=patch
    void this.send({op:'monitor',id:unit.id,classIndex:unit.classIndex,bpm,preset,params,program,state,volume,effect:this.effect,
      fixedBlock:patch.fixedBlock,programChannel:patch.midi?.channel})
  }

  change(packet:ControlPacket={}){
    if(this.closed||!this.started)return
    if(packet.volume!==undefined)this.volume=packet.volume
    if(packet.program!==undefined)this.program=packet.program
    if(packet.editor!==undefined)this.editor=packet.editor
    if(packet.capture)this.capture=true
    for(const [key,value] of packet.params??[])this.changes.set(key,value)
    if(packet.midi&&!this.effect)this.queue.push(...packet.midi)
    if(this.queue.length>1024){
      this.stop()
      this.error(new Error('MIDI monitor overloaded. Restart the monitor.'))
      return
    }
    if(this.busy)return
    const params=[...this.changes]
    // Apply edits in a separate exchange before asking for a snapshot.
    const capture=this.capture&&!params.length&&this.editor===undefined&&this.program===undefined
    if(capture)this.capture=false
    const cmd={op:'live',midi:this.queue.splice(0,256),params:this.changes.size?params:undefined,
      program:this.program,volume:this.volume,editor:this.editor,capture:capture||undefined}
    this.changes.clear()
    this.program=undefined
    this.volume=undefined
    this.editor=undefined
    void this.send(cmd)
  }

  private async send(packet:Record<string,unknown>){
    this.busy=true
    try{
      const data=await this.command({...packet,job:this.job})
      if(this.closed)return
      const state:MonitorState=JSON.parse(new TextDecoder().decode(data))
      if(!Number.isFinite(state.peak)||!Number.isInteger(state.frames))throw new Error('Invalid instrument monitor response.')
      if(!packet.capture){delete state.state;delete state.stateError}
      else if(!validNativeState(this.id,state.state)){
        delete state.state
        state.stateError=typeof state.stateError==='string'?state.stateError.slice(0,256):'The plugin did not return a valid snapshot.'
      }
      // A local edit queued during the round trip is newer than this reply.
      if(Array.isArray(state.edits))state.edits=state.edits.slice(0,1024).filter(pair=>
        Array.isArray(pair)&&pair.length===2&&Number.isInteger(pair[0])&&Number.isFinite(pair[1])&&!this.changes.has(pair[0]))
      else delete state.edits
      this.state(state)
      this.busy=false
      if(this.queue.length||this.changes.size||this.volume!==undefined||this.program!==undefined||this.editor!==undefined||this.capture)this.change()
    }catch(e){
      if(this.closed)return
      this.stop()
      this.error(e)
    }
  }

  stop(){
    if(this.closed)return
    this.closed=true
    if(this.started)void this.command({op:'end',job:this.job}).catch(()=>{})
  }
}
