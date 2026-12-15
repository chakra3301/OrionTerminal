import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import { packClock, type Timing } from './midiClock'
import type { Device } from './midiOutDevices'

type Source={endpoint:number;unique:number;name:string}
const clockPorts=new WeakSet<MIDIInput>()
export function receivesClock(port:MIDIInput){return clockPorts.has(port)}
let access:MIDIAccess|undefined
let choices:Device[]=[]
let endpoints=new Map<string,Source>()
const native=()=>isTauri()&&/Mac/i.test(navigator.platform)

export async function listClockSources(){
  if(native()){
    const found=await invoke<Source[]>('daw_midi_clock_list')
    endpoints=new Map(found.map(d=>[d.endpoint+'/'+d.unique,d]))
    choices=[...endpoints].map(([id,s])=>({id,name:s.name}))
  }else{
    if(!navigator.requestMIDIAccess)throw new Error('MIDI clock requires Web MIDI or the macOS app.')
    const midi=access??=await navigator.requestMIDIAccess({sysex:false})
    choices=[]
    midi.inputs.forEach(p=>{
      if(p.state==='connected')choices.push({id:p.id,name:p.name||p.manufacturer||'MIDI input'})
    })
  }
  return choices
}
export async function clockIn(id:string,timing:Timing,lost:(e:unknown)=>void) {
  if(!id||!choices.some(d=>d.id===id))throw new Error('Scan for and select a clock source.')
  const source=endpoints.get(id)
  let listening=true
  if(native()&&source){
    const session=crypto.getRandomValues(new Uint32Array(1))[0]||1
    let offset=Infinity
    const receiver=new Channel<[number,number,number]>(([word,stamp,now])=>{
      if(!listening)return
      offset=Math.min(offset,performance.now()-now)
      timing(word,stamp+offset)
    })
    await invoke('daw_midi_clock_watch',{session,endpoint:source.endpoint,unique:source.unique,receiver})
    return ()=>{
      listening=false
      receiver.onmessage=()=>{}
      void invoke('daw_midi_clock_watch',{session,endpoint:0,unique:0,receiver:null}).catch(()=>{})
    }
  }
  const port=access?.inputs.get(id)
  if(!port||port.state!=='connected')throw new Error('Clock source unavailable. Refresh the input list.')
  if(clockPorts.has(port))throw new Error('Another clock listener is using this input.')
  clockPorts.add(port)
  const opening=port.connection!=='open'||!!port.onmidimessage
  try{await port.open()}catch(error){clockPorts.delete(port);throw error}
  function state(){if(port?.state==='disconnected')lost(new Error('MIDI clock source disconnected.'))}
  function message(e:MIDIMessageEvent) {
    if(!listening||!e.data||e.data[0]!<0xf2||e.data.length>3)return
    let word:number
    try{word=packClock(Array.from(e.data))&0xffffff}catch{return}
    timing(word,e.timeStamp||performance.now())
  }
  port.addEventListener('statechange',state)
  port.addEventListener('midimessage',message)
  return ()=>{
    listening=false
    port.removeEventListener('midimessage',message)
    port.removeEventListener('statechange',state)
    clockPorts.delete(port)
    if(opening&&!port.onmidimessage)void port.close().catch(()=>{})
  }
}
