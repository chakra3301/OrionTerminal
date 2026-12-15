import type { Channel } from './model'
import { midiTuning } from './midiOutPitch'

// Internal note links follow the Web Audio sample clock. There is no device
// enumeration, system MIDI binding, or wall-clock timer on this path.
export const keyLanes={pitcher:['held','chord1','chord2','chord3','chord4'],grossbeat:['timeKey','volumeKey']}
export type EffectKeyTarget={port:number;keys:AudioParam[];lag:number}
type Note={
  serial:number;port:number;pitch:number;velocity:number;from:number;to:number
  owner:string;clip?:string;detach?:()=>void
}

function packet(active:Set<Note>){
  let last=0,time=0,level=0
  const voices=new Map<number,number>()
  for(const n of active){
    last=n.pitch*128+n.velocity
    voices.set(n.pitch,last)
    // C1..B3 select volume slots. C4..B6 select time slots.
    // Include an attack counter so a repeated key can restart a one-shot.
    if(n.pitch>=12&&n.pitch<84){
      const key=(n.serial%512)*64+(n.pitch-12)%36+1
      if(n.pitch<48)level=key
      else time=key
    }
  }
  const chord=[...voices.keys()].sort((a,b)=>b-a).slice(0,4)
  return {solo:[last,...chord.map(n=>voices.get(n)!)],tape:[time,level]}
}

export class EffectKeys {
  private links:EffectKeyTarget[]=[]
  private notes:Note[]=[]
  private serial=0
  private dirty=false
  private wait=0
  private muted=new Set<string>()
  private live=true
  constructor(private ctx:BaseAudioContext){}

  update(links:EffectKeyTarget[],channels:Channel[],solo:Set<string>){
    if(!this.links.length&&!links.length)return
    const sources=new Map(channels.filter(c=>c.voice==='midiout').map(c=>[c.id,c]))
    this.muted=new Set(channels.filter(c=>c.muted||solo.size&&!solo.has(c.id)).map(c=>c.id))
    const time=this.ctx.currentTime
    const changed=this.links.length!==links.length||links.some(({keys,port,lag},i)=>{
      const other=this.links[i]
      return !other||other.keys[0]!==keys[0]||other.port!==port||other.lag!==lag
    })
    if(changed){
      for(const link of this.links)for(const param of link.keys){
        param.cancelScheduledValues(time)
        param.setValueAtTime(0,time)
      }
      this.dirty=true
    }
    this.links=links
    this.wait=links.reduce((v,s)=>Math.max(v,s.lag),0)
    this.notes=this.notes.filter(note=>{
      const source=sources.get(note.owner)
      if(source&&!this.muted.has(note.owner)&&(source.midiOut?.port??0)===note.port&&this.has(note.port))return true
      note.detach?.()
      this.dirty=true
      return false
    })
    this.flush()
  }

  has(port:number){return this.links.some(link=>link.port===port)}

  note(source:Channel,pitch:number,velocity:number,from:number,duration:number,clip?:string,signal?:AbortSignal){
    const port=source.midiOut?.port??0
    if(!this.live||source.muted||this.muted.has(source.id)||signal?.aborted||!this.has(port)||!(velocity>0&&duration>0))return
    if(this.notes.length>=8192)throw new Error('Too many MIDI notes queued for the mixer.')
    const note:Note={port,owner:source.id,clip,from,serial:++this.serial,to:from+Math.min(1200,duration),
      pitch:Math.max(0,Math.min(127,Math.round(pitch)+Math.round(midiTuning(source)))),
      velocity:Math.max(1,Math.min(127,Math.round(velocity*127)))}
    if(signal){
      const release=()=>{
        if(!this.live)return
        note.to=Math.min(this.ctx.currentTime,note.to)
        this.dirty=true
        this.flush()
      }
      signal.addEventListener('abort',release,{once:true})
      note.detach=()=>signal.removeEventListener('abort',release)
    }
    this.notes.push(note)
    this.dirty=true
  }

  cut(clips:Map<string,number>){
    for(const note of this.notes){
      const t=note.clip!==undefined?clips.get(note.clip):undefined
      if(t!==undefined&&t<note.to){note.to=t;this.dirty=true}
    }
    this.flush()
  }

  revise(anchor:number,restart:boolean,clips:ReadonlyMap<string,unknown>,changed:Set<string>){
    const now=this.ctx.currentTime
    for(const note of this.notes)if(note.clip!==undefined&&
      (restart||note.from>=anchor||!clips.has(note.clip)||changed.has(note.clip))){
      note.to=Math.min(note.to,now)
      this.dirty=true
    }
    this.flush()
  }

  flush(){
    if(!this.live||!this.links.length&&!this.notes.length)return
    const now=this.ctx.currentTime
    this.notes=this.notes.filter(n=>{
      if(n.to>n.from&&n.to+this.wait>now)return true
      n.detach?.()
      return false
    })
    if(!this.dirty)return
    this.dirty=false
    let writes=0
    for(const link of this.links){
      const {port,keys,lag}=link
      const events=this.notes.filter(n=>n.port===port&&n.to+lag>now)
        .flatMap(n=>[{at:n.from+lag,on:true,n},{at:n.to+lag,on:false,n}])
        .sort((a,b)=>a.at-b.at||Number(a.on)-Number(b.on)||a.n.serial-b.n.serial)
      const active=new Set<Note>()
      const previous=keys.map(()=>-1)
      for(const key of keys)key.cancelScheduledValues(now)
      let i=0,t=now
      do {
        while(i<events.length&&events[i]!.at<=t){
          const event=events[i++]!
          if(event.on)active.add(event.n)
          else active.delete(event.n)
        }
        if(active.size>128)throw new Error('Use up to 128 held keys per internal MIDI port.')
        const state=packet(active)
        const codes=keys.length===2?state.tape:state.solo
        for(let j=0;j<keys.length;j++){
          const code=codes[j]??0
          if(previous[j]===code)continue
          if(++writes>131072)throw new Error('Reduce the MIDI note density or number of linked mixer effects.')
          keys[j]!.setValueAtTime(code,t)
          previous[j]=code
        }
        if(i===events.length)break
        t=events[i]!.at
      }while(true)
    }
  }

  dispose(){
    this.live=false
    for(const note of this.notes)note.detach?.()
    this.notes=[]
    this.links=[]
  }
}
