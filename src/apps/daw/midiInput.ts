import { receivesClock } from './midiClockInput'
import { Channel as NativeChannel, invoke, isTauri } from '@tauri-apps/api/core'
import type { SurfaceMessage } from './midiSurface'
import type { Transport } from './session'

export type WheelInput=(source:string,amount:number)=>void
export type RemoteInput={echo?:(msg:SurfaceMessage)=>boolean;pad?:(channel:number,key:number)=>number;accept:(m:SurfaceMessage)=>boolean;reset:()=>void}
type Input={remote?:{current:RemoteInput|undefined};focused:boolean;live?:boolean;t:Pick<Transport,'keyDown'|'keyUp'>&Partial<Pick<Transport,'stepAdvance'>>;control?:(channel:number,controller:number,value:number)=>void;wheel?:WheelInput;unit?:()=>boolean}

// Sustain is local to its source and MIDI channel. A piano and a pad controller
// can both hold C5 without one device's note-off silencing the other.
export function midiReceiver(active:()=>Input) {
  const pedal=new Set<string>(),advancing=new Set<string>()
  const down=new Map<string,{held:boolean;live:boolean}>()
  const monitored=new Map<string,number>()
  const bent=new Set<string>()
  const sendUnit=(status:number,key:number,value:number)=>
    window.dispatchEvent(new CustomEvent('orion-daw-unit-midi',{detail:[status,key,value]}))
  function end(id:string) {
    if(down.get(id)?.live)window.dispatchEvent(new CustomEvent('orion:live-pad',{detail:{id,down:false}}))
    else active().t.keyUp(id)
    down.delete(id)
  }
  function release(prefix='') {
    active().remote?.current?.reset()
    for(const id of down.keys())if(id.startsWith(prefix))end(id)
    for(const key of pedal)if(key.startsWith(prefix))pedal.delete(key)
    for(const key of advancing)if(key.startsWith(prefix))advancing.delete(key)
    for(const key of bent)if(key.startsWith(prefix)) {
      active().wheel?.(key,0)
      bent.delete(key)
    }
    for(const [key,channel] of monitored)if(key.startsWith(prefix)) {
      sendUnit(0xb0+channel,64,0)
      sendUnit(0xb0+channel,123,0)
      sendUnit(0xe0+channel,0,64)
      monitored.delete(key)
    }
  }
  function receive(source:string, status:number, key:number, value:number) {
    if(![key,value].every(v=>Number.isInteger(v)&&v>=0&&v<=127))return
    const kind=status>>4
    const channel=status&15
    const prefix='midi:'+source+':'+channel+':'
    const id=prefix+key
    const {t,focused,control,wheel,live=false,unit,remote}=active()
    if(focused&&unit?.()) {
      if(!monitored.has(prefix)){release(prefix);monitored.set(prefix,channel)}
      if([8,9,11,14].includes(kind))sendUnit(status,key,value)
      return
    }
    if(monitored.has(prefix))release(prefix)
    // A pad can light before the finger is lifted. A reflected positive
    // lamp event must never retrigger or cancel the pending launch.
    if(kind===9&&value>0&&down.has(id)&&remote?.current?.echo?.({source,kind:'note',channel,number:key,value}))return
    // A released keyboard note must reach its original owner even if the user
    // enabled a surface profile while holding it. Sustain and panic stay global.
    if(focused&&remote?.current&&(kind===11||!down.has(id))&&(kind===8||kind===9||kind===11&&key<120&&key!==64)){
      if(remote.current.accept({source,kind:kind===11?'cc':'note',channel,number:key,value:kind===8?0:value}))return
    }
    if(kind===9&&value>0&&focused) {
      if(down.has(id))end(id)
      const pitch=live?remote?.current?.pad?.(channel,key)??key:key
      if(pitch<0)return
      down.set(id,{held:true,live})
      if(live)window.dispatchEvent(new CustomEvent('orion:live-pad',{detail:{id,pitch,velocity:value/127,down:true}}))
      else t.keyDown(id,key,value/127,channel)
    } else if((kind===8||kind===9)&&down.has(id)) {
      if(focused&&pedal.has(prefix))down.get(id)!.held=false
      else end(id)
    } else if(kind===14&&focused&&wheel&&(!live||bent.has(prefix))) {
      const delta=(value<<7|key)-8192
      if(delta)bent.add(prefix)
      else bent.delete(prefix)
      wheel(prefix,delta/(delta>0?8191:8192))
    } else if(kind===11) {
      if(key===120||key===123)release(prefix)
      else if(key===64||key===121) {
        if(key===121&&bent.delete(prefix))wheel?.(prefix,0)
        if(value>=64&&key===64&&focused) {
          // Continuous pedals can send many high CC values per depression.
          if(advancing.has(prefix))return
          if(!live&&!pedal.has(prefix)&&t.stepAdvance?.(1)){advancing.add(prefix);return}
          pedal.add(prefix)
        }
        else {
          advancing.delete(prefix)
          pedal.delete(prefix)
          for(const [note,{held}] of down)if(!held&&note.startsWith(prefix))end(note)
        }
      } else if(focused&&key<120)control?.(channel,key,value/127)
    }
  }
  return {receive,release}
}

export async function connectMidi(input:ReturnType<typeof midiReceiver>,changed:(ports:number)=>void) {
  const native=isTauri()&&/Mac/i.test(navigator.platform)
  let open=true
  if(native) {
    const session=crypto.getRandomValues(new Uint32Array(1))[0]||1
    const receiver=new NativeChannel<[number,number]>(([source,word])=>{
      if(!open)return
      if(!source){input.release();changed(word);return}
      if((word>>>28)!==2)return
      input.receive(source+'.'+(word>>>24&15),word>>>16&255,word>>>8&127,word&127)
    })
    try {
      const count=await invoke<number>('daw_midi_start',{session,receiver})
      changed(count)
    } catch(e) {
      receiver.onmessage=()=>{}
      throw e
    }
    return ()=>{
      if(!open)return
      open=false
      receiver.onmessage=()=>{}
      input.release()
      void invoke('daw_midi_stop',{session}).catch(()=>{})
    }
  }
  if(!navigator.requestMIDIAccess)throw new Error('MIDI access is unavailable. Use the typing keyboard or open a MIDI file.')
  const a=await navigator.requestMIDIAccess({sysex:false})
  const bind=()=>{
    if(!open)return
    a.inputs.forEach(device=>{
      device.onmidimessage=event=>{
        const d=event.data
        if(open&&d&&d.length>=3)input.receive(device.id,d[0]!,d[1]!,d[2]!)
      }
    })
    changed(a.inputs.size)
  }
  a.onstatechange=e=>{
    if(e.port?.state==='disconnected')input.release('midi:'+e.port.id+':')
    if(e.port?.type==='input')bind()
  }
  bind()
  return ()=>{
    if(!open)return
    open=false
    a.onstatechange=null
    a.inputs.forEach(device=>{device.onmidimessage=null;if(!receivesClock(device))void device.close().catch(()=>{})})
    input.release()
  }
}
