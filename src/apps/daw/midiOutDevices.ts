import { packClock } from './midiClock'
import { invoke, isTauri } from '@tauri-apps/api/core'

type Destination={endpoint:number;unique:number;name:string}
export type Device={id:string;name:string}
export type TimedMidi={at:number;bytes:number[]}
export type MidiSink={
  send:(events:TimedMidi[])=>void
  panic:()=>void
  close:()=>void
}

let access:MIDIAccess|undefined
let choices:Device[]=[]
let endpoints=new Map<string,Destination>()

function native(){
  return isTauri()&&/Mac/i.test(navigator.platform)
}

export const midiDevices=()=>choices

// Called only by the device picker's Scan button. Never request access
// on project load, note preview, transport start, or browser refresh.
export async function listMidiDevices():Promise<Device[]>{
  if(native()){
    const devices=await invoke<Destination[]>('daw_midi_out_list')
    endpoints=new Map(devices.map(d=>[d.endpoint+'/'+d.unique,d]))
    choices=[...endpoints].map(([id,{name}])=>({id,name}))
  }else{
    if(!navigator.requestMIDIAccess)throw new Error('MIDI output requires Web MIDI or the macOS app.')
    const midi=access??=await navigator.requestMIDIAccess({sysex:false})
    choices=[]
    midi.outputs.forEach(d=>{
      if(d.state==='connected')choices.push({id:d.id,name:d.name||d.manufacturer||'MIDI output'})
    })
  }
  return choices
}

export function packVoice(bytes:number[]){
  const [status=0,a=-1,b=0]=bytes
  const kind=status>>4
  if(kind<8||kind>14||bytes.length!==(kind===12||kind===13?2:3)||
    !bytes.every(Number.isInteger)||a<0||a>=128||b<0||b>=128||kind===11&&a>=120)
    throw new Error('Unsupported MIDI message.')
  return 0x20000000|(status<<16)|(a<<8)|b
}

async function coreMidi(d:Destination,disconnected:(e:unknown)=>void,clock:boolean):Promise<MidiSink>{
  const session=crypto.getRandomValues(new Uint32Array(1))[0]||1
  let closed=false,generation=0,depth=0
  let offset=0,best=Infinity
  function align(time:number,sent:number){
    const now=performance.now(),span=now-sent
    if(span<=best){
      offset=time-(now+sent)/2
      best=span
    }
  }
  const sent=performance.now()
  align(await invoke<number>(clock?'daw_midi_clock_open':'daw_midi_out_open',{session,endpoint:d.endpoint,unique:d.unique}),sent)
  // The first round trip may include client and port setup. Estimate the
  // offset to mach_absolute_time with a second, empty dispatch.
  try{
    const at=performance.now()
    align(await invoke<number>('daw_midi_out_send',{session,generation,events:[]}),at)
  }catch(error){
    void invoke('daw_midi_out_close',{session}).catch(()=>{})
    throw error
  }
  let serial=Promise.resolve()
  function enqueue(work:()=>Promise<void>){
    depth++
    serial=serial.then(work).catch(error=>{if(!closed)disconnected(error)}).finally(()=>{depth--})
  }
  return {
    send(batch){
      if(closed)return
      if(depth>32)throw new Error('External MIDI device is not responding.')
      const epoch=generation
      const events=batch.map(({at,bytes})=>[Math.max(0,at+offset),clock?packClock(bytes):packVoice(bytes)])
      enqueue(async()=>{
        if(closed||epoch!==generation)return
        const sent=performance.now()
        align(await invoke<number>('daw_midi_out_send',{session,generation:epoch,events}),sent)
      })
    },
    panic(){
      if(closed)return
      const n=++generation
      enqueue(async()=>{if(!closed)await invoke('daw_midi_out_panic',{session,generation:n})})
    },
    close(){
      if(closed)return
      closed=true
      void invoke('daw_midi_out_close',{session}).catch(()=>{})
    },
  }
}

async function webMidi(port:MIDIOutput,disconnected:(e:unknown)=>void,clock:boolean):Promise<MidiSink>{
  await port.open()
  const used=new Set<number>(),bent=new Set<number>(),keys=new Set<number>()
  let last=0,started=false
  const clear=(port as MIDIOutput&{clear?:()=>void}).clear?.bind(port)
  function fail(){
    if(port.state==='disconnected'||port.connection==='closed')disconnected(new Error('MIDI device disconnected.'))
  }
  port.addEventListener('statechange',fail)
  function panic(){
    try{
      clear?.()
      if(port.state==='connected'){
        const at=clear?performance.now():Math.max(last+.25,performance.now())
        if(clock&&started)port.send([0xfc],at)
        started=false
        for(const ch of used){
          port.send([0xb0|ch,64,0],at)
          for(const key of keys)if((key>>7)===ch)port.send([0x80|ch,key&127,0],at)
          port.send([0xb0|ch,123,0],at)
          port.send([0xb0|ch,120,0],at)
          if(bent.has(ch))port.send([0xe0|ch,0,64],at)
        }
      }
    }finally{
      used.clear()
      keys.clear()
      bent.clear()
    }
  }
  return {
    send(batch){
      for(const {at,bytes} of batch){
        if(clock) {
          packClock(bytes)
          if(bytes[0]===0xfa||bytes[0]===0xfb)started=true
          if(bytes[0]===0xfc)started=false
          last=Math.max(last,at)
          port.send(bytes,at)
          continue
        }
        packVoice(bytes)
        const status=bytes[0]!,kind=status>>4,ch=status&15
        used.add(ch)
        if(kind===14)bent.add(ch)
        if(kind===9)keys.add(ch<<7|bytes[1]!)
        last=Math.max(last,at)
        port.send(bytes,at)
      }
    },
    panic,
    close(){
      port.removeEventListener('statechange',fail)
      try{panic()}finally{void port.close().catch(()=>{})}
    },
  }
}

// Web MIDI returns the same port object for both consumers. Reserve it before
// awaiting open so a feedback connection can never close an instrument port.
const claimed=new Set<string>()
export async function openMidiDevice(id:string,disconnected:(e:unknown)=>void,clock=false):Promise<MidiSink>{
  if(claimed.has(id))throw new Error('This output is already in use. Choose another device or disconnect it first.')
  claimed.add(id)
  try{
    const sink=await openSink(id,disconnected,clock)
    let closed=false
    return {...sink,close(){
      if(closed)return
      closed=true
      claimed.delete(id)
      sink.close()
    }}
  }catch(error){claimed.delete(id);throw error}
}
async function openSink(id:string,disconnected:(e:unknown)=>void,clock:boolean){
  if(!id||!choices.some(d=>d.id===id))throw new Error('Scan and select a MIDI output first.')
  const endpoint=endpoints.get(id)
  if(native()&&endpoint)return coreMidi(endpoint,disconnected,clock)
  const port=access?.outputs.get(id)
  if(!port||port.state!=='connected')throw new Error('This output is unavailable. Refresh the device list.')
  return webMidi(port,disconnected,clock)
}
