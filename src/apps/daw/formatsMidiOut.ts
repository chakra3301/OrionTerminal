import { isMidiOut, isWide, type MidiControl, type MidiOutPatch } from './midiOutSettings'

// FLP event 213, MIDI Out versions 1 through 7. See the layout at
// fileformats.org/audio/music-project/flp/plugin/midi-out/. Preserve the
// controller pages separately from the session-only physical connection.
const kinds=['cc','rpn','nrpn','pressure'] as const
const decoder=new TextDecoder('windows-1252')
const utf=new TextDecoder('utf-8',{fatal:true})
const encoder=new TextEncoder()
export function readMidiOut(payload:Uint8Array):MidiOutPatch|undefined{
  const n=payload.length
  if(n<325||n>65536)return
  const d=new DataView(payload.buffer,payload.byteOffset,n)
  let at=0
  function read(){
    if(at+4>n)throw new Error('Incomplete MIDI Out data')
    const value=d.getInt32(at,true)
    at+=4
    return value
  }
  function label(){
    const bytes=payload[at++]
    if(bytes===undefined||at+bytes>n)throw new Error('Incomplete MIDI Out label')
    at+=bytes
    const text=payload.subarray(at-bytes,at)
    let name:string
    try{name=utf.decode(text)}catch{name=decoder.decode(text)}
    return name.split('\0')[0]!.replace(/[\x00-\x1f]/g,' ')
  }
  try{
    const version=read()
    if(version<1||version>7)return
    const channel=read(),program=read(),msb=read(),lsb=read(),page=read(),port=version===1?0:read()
    if(program< -1||program>127||msb< -1||msb>127||lsb< -1||lsb>127)return
    const patch:MidiOutPatch={channel,page,port}
    if(program>=0)patch.program=program
    if(msb>=0||lsb>=0){
      patch.bank=Math.max(0,msb)*128+Math.max(0,lsb)
      if(msb<0)patch.bankPart='lsb'
      if(lsb<0)patch.bankPart='msb'
    }
    if(version>=4)at+=2
    read()
    const values=Array.from({length:72},read)
    const cc:MidiControl[]=[]
    for(let i=0;;i++){
      const slot=payload[at++]
      if(slot===255)break
      if(slot===undefined||slot>71||i>=72)return
      const code=read(),type=read(),lo=read(),hi=read(),target=version>=3?read():-1
      if(version>=7)read()
      const name=label(),short=label()
      const kind=kinds[type],control=code&0x7fffffff
      // Mode/reset messages and unrecognized mappings are not controller knobs.
      if(!kind||control>(type===1||type===2?16383:119))continue
      const c:MidiControl={slot,cc:control,kind,value:values[slot]!,lo,hi}
      if(target>=0&&target<=15)c.channel=target
      if(name)c.name=name
      if(short)c.short=short
      if(code<0)c.disabled=true
      cc.push(c)
    }
    patch.cc=cc
    patch.pages=Array.from({length:8},label)
    if(version>=6)read()
    if(at===n&&isMidiOut(patch))return patch
  }catch{return}
}

export function writeMidiOut(patch:MidiOutPatch):Uint8Array{
  if(!isMidiOut(patch))throw new Error('Invalid MIDI Out channel settings.')
  const bytes=new Uint8Array(65536),view=new DataView(bytes.buffer)
  let at=0
  function int(value:number){view.setInt32(at,value,true);at+=4}
  function label(value:string){
    const {written}=encoder.encodeInto(value,bytes.subarray(at+1,at+256))
    bytes[at]=written
    at+=1+written
  }
  int(6)
  int(patch.channel)
  int(patch.program??-1)
  int(patch.bank===undefined||patch.bankPart==='lsb'?-1:patch.bank>>7)
  int(patch.bank===undefined||patch.bankPart==='msb'?-1:patch.bank&127)
  int(patch.page??0)
  int(patch.port)
  at+=2 // reserved settings
  int(0)
  const offset=at
  at+=72*4
  patch.cc?.forEach((control,i)=>{
    const slot=control.slot??i
    view.setInt32(offset+slot*4,control.value,true)
    bytes[at++]=slot
    int(control.cc|(control.disabled?0x80000000:0))
    int(kinds.indexOf(control.kind??'cc'))
    int(control.lo??0)
    int(control.hi??(isWide(control)?16383:127))
    int(control.channel??-1)
    label(control.name??'')
    label(control.short??control.name??'')
  })
  bytes[at++]=255
  for(let i=0;i<8;i++)label(patch.pages?.[i]??'Page '+(i+1))
  int(0)
  return bytes.slice(0,at)
}
