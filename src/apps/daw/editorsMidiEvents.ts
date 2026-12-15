import { Reader, safeName } from './formatsBinary'
import type { TimeRange } from './audioPlan'
import { afterStep, valueAt, type Curve } from './curve'
import { clamp } from './model'

export type MidiControl={name:string;points:Curve;length:number}
const names:Record<number,string>={1:'Modulation',2:'Breath',4:'Foot pedal',5:'Portamento time',7:'Volume',8:'Balance',10:'Pan',
  11:'Expression',64:'Sustain',65:'Portamento',66:'Sostenuto',67:'Soft pedal',71:'Resonance',72:'Release',73:'Attack',74:'Cutoff',
  75:'Decay',91:'Reverb',93:'Chorus'}
const controlName=(n:number)=>'CC '+n+(names[n]?' · '+names[n]:'')
const bipolar=(n:number,center:number)=>n<=center?n/(2*center):.5+(n-center)/(2*center-2)

// Controller-only files need no notes, bank or instrument. Retain independent
// tracks and channels and avoid converting 14-bit pitch bend to 7-bit CC data.
export function midiControls(bytes:Uint8Array):MidiControl[] {
  const data=new Reader(bytes)
  if(data.tag()!=='MThd')throw Error('Choose a standard MIDI file.')
  const head=new Reader(data.take(data.dword()))
  const format=head.word(),tracks=head.word(),ticks=head.word()
  if(format>2||!tracks||tracks>1024||!format&&tracks!==1)throw Error('Unsupported MIDI track layout.')
  if(!ticks||ticks&0x8000)throw Error('Choose MIDI with ticks per quarter note timing.')
  const unit=4/ticks
  let events=0,total=0
  const out:MidiControl[]=[]
  const text=new TextDecoder()
  for(let i=0;i<tracks;i++) {
    if(data.tag()!=='MTrk')throw Error('Expected MIDI track data.')
    const r=new Reader(data.take(data.dword()))
    const parts=new Map<string,Curve>()
    let tick=0,running=0,title=''
    function event(key:string,value:number) {
      let points=parts.get(key)
      if(!points) {
        if(out.length+parts.size>=4096)throw Error('Too many controllers. Import fewer MIDI tracks.')
        parts.set(key,points=[])
      }
      const step=tick*unit
      const prev=points.at(-1)
      if(prev?.step===step)prev.value=value
      else {
        if(++total>500000)throw Error('Import fewer than 500,000 control changes.')
        points.push({step,value,shape:'hold'})
      }
    }
    while(r.remaining) {
      if(++events>1e6)throw Error('Too many MIDI messages.')
      tick+=r.variable()
      if(tick*unit>1e6)throw Error('The MIDI file exceeds one million steps.')
      const b=r.byte()
      if(b===255) {
        running=0
        const kind=r.byte(),meta=r.take(r.variable())
        if(kind===0x2f)break
        if(kind===3)title=safeName(text.decode(meta.subarray(0,128)),48)
        if(kind===81&&meta.length===3){
          const micros=meta[0]!*65536+meta[1]!*256+meta[2]!
          if(micros)event('Tempo',clamp((60000000/micros-10)/512,0,1))
        }
        continue
      }
      if(b===240||b===247) {
        running=0
        r.take(r.variable())
        continue
      }
      if(b>=128)running=b
      if(!running||running>=240)throw Error('Invalid channel message in MIDI file.')
      const op=running>>4
      const a=b>=128?r.byte():b
      const value=op===12||op===13?0:r.byte()
      if(a>=128||value>=128)throw Error('Invalid MIDI data byte.')
      const prefix='Ch '+((running&15)+1)+' · '
      if(op===11)event(prefix+controlName(a),a===10||a===8?bipolar(value,64):value/127)
      if(op===14)event(prefix+'Pitch bend',bipolar(value*128+a,8192))
      if(op===13)event(prefix+'Channel pressure',a/127)
      if(op===10)event(prefix+'Key pressure · '+a,value/127)
    }
    for(const [name,points] of parts)out.push({
      name:(i+1)+(title?' · '+title:'')+' · '+name,
      points,length:Math.max(unit,tick*unit,points.at(-1)!.step),
    })
  }
  if(!out.length)throw Error('No controller, pitch bend, pressure or tempo events found in this file.')
  return out
}

export function mapControl(source:MidiControl,area:TimeRange,fit:boolean,linear:boolean) {
  const length=fit?area.end-area.start:source.length
  const ratio=length/source.length
  const end=area.start+length
  const points:Curve=source.points.map(n=>({step:Math.min(end,area.start+n.step*ratio),value:n.value,shape:linear?'linear':'hold'}))
  const last=points.at(-1)
  if(last)last.shape='hold'
  return {points,end}
}

export type MidiDestination='cc'|'bend'|'pressure'|'key'|'tempo'
export type MidiSettings={
  kind:MidiDestination;channel:number;controller:number;pitch:number;resolution:number
}
export const controllerNames=Array.from({length:120},(_,i)=>controlName(i))
export function midiSettings(target:string):MidiSettings {
  const property=target.split(':').at(-1)
  const bend=target==='masterPitch'||property==='bend'
  const controller=property==='volume'?7:property==='pan'?10:property==='cutoff'?74:property==='resonance'?71:1
  return {kind:target==='tempo'?'tempo':bend?'bend':'cc',controller,channel:1,pitch:60,resolution:96}
}

const midiWord=(n:number)=>[n>>>8&255,n&255]
const midiLength=(n:number)=>[...midiWord(n>>>16),...midiWord(n)]
function variable(out:number[],value:number) {
  if(value>=0x200000)out.push(128|(value>>>21&127))
  if(value>=0x4000)out.push(128|(value>>>14&127))
  if(value>=128)out.push(128|(value>>>7&127))
  out.push(value&127)
}
const toBipolar=(v:number,center:number)=>Math.round(v<=.5?v*center*2:center+(v-.5)*(center-1)*2)

// Standard MIDI file type 0. Stream in tick order, always visiting source
// vertices even between sampling ticks. A discrete jump keeps its exact
// tick, and constant sections consume a single MIDI message.
export function midiFromEvents(name:string,points:Curve,area:TimeRange,initial:number,settings:MidiSettings) {
  const {kind,channel,controller,pitch,resolution}=settings
  const valid=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
  if(!valid(channel,1,16)||!valid(controller,0,119)||!valid(pitch,0,127)||!valid(resolution,0,960))
    throw Error('Choose a valid output channel and controller.')
  if(!points.length||!(area.start>=0&&area.end>area.start&&area.end<=1e6))
    throw Error('Select a time range containing event data.')
  const ppq=960
  const ticks=ppq/4
  const duration=Math.max(1,Math.round((area.end-area.start)*ticks))
  const stride=resolution?Math.max(1,Math.round(ppq/resolution)):Infinity
  const title=new TextEncoder().encode(name.slice(0,120))
  const data=[0,255,3]
  variable(data,title.length)
  for(const byte of title)data.push(byte)
  const ch=channel-1
  let last=-1,when=0,count=0,samples=0
  function push(tick:number,value:number) {
    const v=clamp(value,0,1)
    const n=kind==='tempo'?Math.round(60000000/(10+512*v)):kind==='bend'?toBipolar(v,8192):
      kind==='cc'&&(controller===10||controller===8)?toBipolar(v,64):Math.round(v*127)
    if(n===last)return
    if(++count>50000)throw Error('Choose a lower resolution or a shorter selection to stay under 50,000 changes.')
    variable(data,tick-when)
    if(kind==='cc')data.push(0xb0|ch,controller,n)
    else if(kind==='bend')data.push(0xe0|ch,n&127,n>>>7)
    else if(kind==='pressure')data.push(0xd0|ch,n)
    else if(kind==='key')data.push(0xa0|ch,pitch,n)
    else data.push(255,81,3,n>>>16,n>>>8&255,n&255)
    last=n
    when=tick
  }
  let index=afterStep(points,area.start)-1
  let tick=0
  for(;;) {
    if(++samples>2e6)throw Error('Reduce the resolution or choose a shorter selection.')
    const step=tick===duration?area.end:area.start+tick/ticks
    let vertex=false
    while(points[index+1]&&Math.round((points[index+1]!.step-area.start)*ticks)<=tick&&points[index+1]!.step<=area.end) {
      index++
      vertex=true
    }
    const source=points[index],next=points[index+1]
    const held=!source||!next||source.shape==='hold'||source.value===next.value
    const level=!source?initial:held||vertex?source.value:valueAt(points,step)
    push(tick,level)
    if(tick===duration)break
    const boundary=next?Math.round((next.step-area.start)*ticks):Infinity
    tick=Math.min(duration,boundary,held?Infinity:tick+stride)
  }
  variable(data,duration-when)
  data.push(255,47,0)
  const bytes=new Uint8Array(data.length+22)
  bytes.set([77,84,104,100,0,0,0,6,0,0,0,1,...midiWord(ppq),77,84,114,107,...midiLength(data.length)])
  bytes.set(data,22)
  return {bytes,count,ppq}
}
