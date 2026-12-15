import { keyAllowed } from './channelFunctions'
import { channelSequence, hitInfo } from './channelSequence'
import { expressions, type Expression } from './expression'
import { clamp, stepsPerBeat, type Channel, type Note, type Project } from './model'

// Musical time is measured from the first key in a phrase. Re-plan at
// key edges so Auto, mono and echo use the exact same interpretation as
// the Playlist. Only hand the audio graph a short lookahead of voices.
export type LiveHit={
  note:Note;delay:number;duration:number;signal:AbortSignal;motion?:Expression;oneShot:boolean
}
type Emit=(hit:LiveHit)=>Promise<void>
type Key={note:Note;signal?:AbortSignal;up:()=>void}
type Hit={id:string;note:Note;motion?:Expression;oneShot:boolean}
type Active={end:number;natural:number;stop:AbortController}
type Timing=Pick<Project,'ppq'|'bpm'|'signature'>
const clock=()=>performance.now()/1000
const source=Symbol('held key')
type Input=Note&{[source]:Key}
const identity=(n:Note)=>n.id+'@'+n.start.toFixed(7)+':'+n.pitch

class Phrase {
  private readonly origin=clock()
  private readonly seconds:number
  private readonly beat:number
  private readonly horizon:number
  private readonly keys:Key[]=[]
  private readonly active=new Map<string,Active>()
  private queue:Hit[]=[]
  private head=0
  private until=0
  private through=0
  private timer?:number
  private dirty=false
  private closed=false
  private sequence=0

  constructor(readonly channel:Channel,readonly timing:Timing,private emit:Emit,
    private finish:(error?:unknown)=>void) {
    this.seconds=15/timing.bpm
    this.beat=stepsPerBeat(timing)
    this.horizon=channel.native||channel.voice==='midiout'?0:.032/this.seconds
  }

  add(note:Note,duration:number,signal?:AbortSignal){
    const now=(clock()-this.origin)/this.seconds
    const prev=this.keys.at(-1)?.note.start
    // Notes of a single typing-key chord arrive in one JS task.
    const start=prev!==undefined&&(now-prev)*this.seconds<.003?prev:now
    const n={...note,id:'live'+(++this.sequence),start,length:clamp(duration,.01,180)/this.seconds} as Input
    const up=()=>{
      if(this.closed)return
      n.length=Math.min(n.length,Math.max(.009/this.seconds,(clock()-this.origin)/this.seconds-start))
      this.request()
    }
    n[source]={note:n,up,signal}
    this.keys.push(n[source])
    signal?.addEventListener('abort',up,{once:true})
    this.request()
  }

  private request(){
    if(this.dirty||this.closed)return
    this.dirty=true
    window.clearTimeout(this.timer)
    queueMicrotask(this.tick)
  }

  private compile(now:number){
    this.dirty=false
    const ppq=this.timing.ppq??960
    // Limit eager expansion for long holds. Beyond this point regenerate
    // the continuation before the next audio scheduling window.
    this.until=now+2/this.seconds
    const notes=this.keys.map(k=>k.note)
    const f=this.channel.misc
    this.through=notes.reduce((n,k)=>Math.max(n,k.start+k.length),0)+
      this.beat+Math.ceil((f?.delay??144)*ppq/192)*(f?.feedback?f.echoes??4:0)*this.beat/ppq
    const items=channelSequence(this.channel,notes,this.beat,ppq,this.until+this.beat,{remaining:160000})
      .sort((a,b)=>a.start-b.start)
    const motion=new Map<Note,Expression>()
    expressions(items.map(note=>({note,at:note.start})),this.seconds,motion)
    const keep=new Set<string>()
    this.queue=[]
    this.head=0
    for(const note of items){
      const id=identity(note)
      const voice=this.active.get(id)
      if(voice){
        keep.add(id)
        voice.end=Math.min(voice.natural,note.start+note.length)
        continue
      }
      if(note.start+note.length<=now||note.start>this.until)continue
      // An already played note can reappear when the release of an
      // overlapping key reveals it in a mono phrase.
      const key=(note as Input)[source]
      const oneShot=!key?.signal&&!hitInfo(note)?.gated
      this.queue.push({id,note,oneShot,motion:motion.get(note)})
    }
    for(const [id,voice] of this.active)if(!keep.has(id)){
      voice.stop.abort()
      this.active.delete(id)
    }
  }

  private tick=()=>{
    if(this.closed)return
    window.clearTimeout(this.timer)
    try{
      const now=(clock()-this.origin)/this.seconds
      if(this.dirty||this.until<=now+this.horizon)this.compile(now)
      let next=this.until-this.horizon
      for(const [id,voice] of this.active){
        if(voice.end<=now+1e-7){
          if(voice.natural>voice.end+1e-7)voice.stop.abort()
          this.active.delete(id)
        }else next=Math.min(next,voice.end)
      }
      while(this.head<this.queue.length){
        const hit=this.queue[this.head]!
        const {id,note}=hit
        const wait=note.start-now
        if(wait>this.horizon){
          next=Math.min(next,note.start-this.horizon)
          break
        }
        this.head++
        const end=note.start+note.length
        if(end<=now)continue
        if(this.active.size>=96)throw new Error('Reduce overlapping live notes or increase the arpeggiator time.')
        const stop=new AbortController()
        this.active.set(id,{end,natural:end,stop})
        next=Math.min(next,end)
        const delay=Math.max(0,wait)*this.seconds
        void this.emit({...hit,signal:stop.signal,delay,duration:(end-now)*this.seconds-delay})
          .catch(e=>{if(!stop.signal.aborted)this.close(e)})
      }
      if(this.active.size===0&&this.head===this.queue.length&&this.through<=this.until){
        this.close()
        return
      }
      this.timer=window.setTimeout(this.tick,Math.max(1,(next-now)*this.seconds*1000))
    }catch(e){this.close(e)}
  }

  close(error?:unknown){
    if(this.closed)return
    this.closed=true
    window.clearTimeout(this.timer)
    for(const k of this.keys)k.signal?.removeEventListener('abort',k.up)
    for(const v of this.active.values())v.stop.abort()
    this.finish(error)
  }
}

export class LiveNotes {
  private readonly phrases=new Map<string,Phrase>()
  start(channel:Channel,note:Note,duration:number,signal:AbortSignal|undefined,timing:Timing,emit:Emit,report:(e:unknown)=>void){
    if(signal?.aborted||!keyAllowed(channel,note.pitch))return
    let phrase=this.phrases.get(channel.id)
    if(phrase&&(phrase.channel.misc!==channel.misc||phrase.timing.bpm!==timing.bpm||phrase.timing.ppq!==timing.ppq)){
      phrase.close()
      phrase=undefined
    }
    if(!phrase){
      if(this.phrases.size>=48)this.phrases.values().next().value?.close()
      phrase=new Phrase(channel,timing,emit,e=>{
        this.phrases.delete(channel.id)
        if(e)report(e)
      })
      this.phrases.set(channel.id,phrase)
    }
    phrase.add(note,duration,signal)
  }
  stop(){
    for(const phrase of this.phrases.values())phrase.close()
  }
  get size(){return this.phrases.size}
}
