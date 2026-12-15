import { clamp, type Channel } from './model'
import { defaultMidiOut, isWide, type MidiControl } from './midiOutSettings'
import type { MidiSink, TimedMidi } from './midiOutDevices'
import { midiFraction, midiTuning } from './midiOutPitch'

const midi7=(x:number)=>clamp(Math.round(x),0,127)
export function mixWords(channel:Channel,ch:number,master=0){
  if(channel.ignoreMasterPitch)master=0
  const fractional=midiFraction(channel)
  const bend=clamp(Math.round(8192+8192*((channel.bend??0)+master+fractional)/Math.max(1,channel.bendRange??2)),0,16383)
  return [[0xb0|ch,7,midi7(127*channel.volume)],[0xb0|ch,10,midi7(64+64*channel.pan)],[0xe0|ch,bend&127,bend>>7]]
}
export function controlWords(c:MidiControl,channel:number){
  const ch=c.channel??channel
  if(c.disabled)return []
  if(c.kind==='pressure')return [[0xd0|ch,midi7(c.value)]]
  const cc=(n:number,v:number)=>[0xb0|ch,n,v]
  if(isWide(c)){
    const select=c.kind==='rpn'?101:99
    return [cc(select,c.cc>>7),cc(select-1,c.cc&127),cc(6,c.value>>7),cc(38,c.value&127),
      cc(select,127),cc(select-1,127)]
  }
  return [cc(c.cc,c.value)]
}
export function patchWords(channel:Channel,ch:number,master=0){
  const patch=channel.midiOut??defaultMidiOut()
  const words:number[][]=[]
  if(patch.bank!==undefined){
    if(patch.bankPart!=='lsb')words.push([0xb0|ch,0,patch.bank>>7])
    if(patch.bankPart!=='msb')words.push([0xb0|ch,32,patch.bank&127])
  }
  if(patch.program!==undefined)words.push([0xc0|ch,patch.program])
  if(patch.sendControls)words.push(...mixWords(channel,ch,master))
  for(const control of patch.cc??[])words.push(...controlWords(control,ch))
  return words
}

type Hit={
  owner:string;ch:number;pitch:number;velocity:number;start:number;end:number;clip?:string
  source:Channel;master:number;cleanup?:()=>void
}
type Action={hit:Hit;at:number;down:boolean}
type Motion={at:number;channel:Channel;master:number}
type Setup={owner:string;words:number[][]}

// Retain note-offs locally until they are in the hardware lookahead.
// Retriggering the same pitch invalidates its previous release, while
// overlapping pitches and channels have fully independent lifetimes.
export class MidiQueue{
  private hits=new Set<Hit>()
  private active=new Map<number,Hit>()
  private patches=new Map<number,Setup>()
  private moves:Motion[]=[]
  private motion=new Map<number,number[][]>()
  constructor(private sink:MidiSink){}
  note(source:Channel,pitch:number,velocity:number,start:number,duration:number,master:number,
    color?:number,clip?:string,signal?:AbortSignal){
    if(signal?.aborted||velocity<=0||duration<=0)return
    if(this.hits.size>=1024)throw new Error('Too many simultaneous external MIDI notes.')
    const patch=source.midiOut??defaultMidiOut()
    const ch=patch.colorChannels&&color!==undefined?color&15:patch.channel
    const hit:Hit={owner:source.id,ch,pitch:midi7(pitch+Math.round(midiTuning(source))),velocity:Math.max(1,midi7(127*velocity)),
      source,master,start,end:start+Math.max(1,duration),clip}
    this.hits.add(hit)
    if(signal){
      const release=()=>{hit.end=Math.min(hit.end,performance.now())}
      signal.addEventListener('abort',release,{once:true})
      hit.cleanup=()=>signal.removeEventListener('abort',release)
    }
  }
  cut(clip:string,time:number){
    for(const hit of this.hits)if(hit.clip===clip)hit.end=Math.min(hit.end,time)
  }
  automate(channel:Channel,master:number,at:number){
    if(this.moves.length>=2048)throw new Error('Too many external MIDI automation events.')
    this.moves.push({channel,master,at})
  }
  private forget(hit:Hit){
    this.hits.delete(hit)
    hit.cleanup?.()
  }
  update(channels:Map<string,Channel>,master:number,muted:ReadonlySet<string>,at:number){
    const batch:TimedMidi[]=[]
    this.moves=this.moves.filter(m=>channels.has(m.channel.id)&&!muted.has(m.channel.id)&&m.at<at)
    for(const hit of this.hits){
      const c=channels.get(hit.owner)
      if(!c||muted.has(hit.owner)||c.midiOut?.channel!==hit.source.midiOut?.channel||
        c.midiOut?.colorChannels!==hit.source.midiOut?.colorChannels){
        hit.end=Math.min(at,hit.end)
      }else{hit.source=c;hit.master=master}
    }
    for(const [ch,old] of this.patches){
      const c=channels.get(old.owner)
      if(!c||muted.has(old.owner)){this.patches.delete(ch);this.motion.delete(ch);continue}
      const words=patchWords(c,ch,master)
      if(JSON.stringify(words)!==JSON.stringify(old.words)){
        this.setup(c,ch,master,at,batch)
      }
    }
    if(batch.length)this.send(batch)
  }
  private setup(c:Channel,ch:number,master:number,at:number,batch:TimedMidi[],force=false){
    const words=patchWords(c,ch,master)
    const prev=this.patches.get(ch)
    const switched=prev?.owner!==c.id
    if(!switched&&!force&&JSON.stringify(prev.words)===JSON.stringify(words))return
    let bankChanged=false
    for(const bytes of words){
      const cc=bytes[0]!>>4===11
      const changed=switched||force||!prev?.words.some(w=>w[0]===bytes[0]&&w[1]===bytes[1]&&w[2]===bytes[2])
      if(changed&&cc&&(bytes[1]===0||bytes[1]===32))bankChanged=true
      if(changed||bankChanged&&bytes[0]!>>4===12||cc&&[99,98,101,100,6,38].includes(bytes[1]!))batch.push({bytes,at})
    }
    this.patches.set(ch,{owner:c.id,words})
    if(c.midiOut?.sendControls)this.motion.set(ch,mixWords(c,ch,master))
    else this.motion.delete(ch)
  }
  sendPatch(c:Channel,master:number,at:number){
    const batch:TimedMidi[]=[]
    this.setup(c,c.midiOut?.channel??0,master,at,batch,true)
    if(batch.length)this.send(batch)
  }
  dial(c:Channel,cc:MidiControl,master:number,at:number){
    const ch=c.midiOut?.channel??0
    const words=controlWords(cc,ch)
    if(!words.length)return
    this.send(words.map(bytes=>({at,bytes})))
    if(this.patches.get(ch)?.owner===c.id)this.patches.set(ch,{owner:c.id,words:patchWords(c,ch,master)})
  }
  private send(batch:TimedMidi[]){
    if(batch.length>1024)throw new Error('Too many external MIDI events in one block.')
    this.sink.send(batch)
  }
  drain(now:number){
    const end=now+35,events:(Action|Motion)[]=[],batch:TimedMidi[]=[]
    if(this.moves.length){
      this.moves=this.moves.filter(m=>{if(m.at>end)return true;events.push(m);return false})
    }
    for(const hit of this.hits){
      if(hit.end<=hit.start){this.forget(hit);continue}
      if(hit.start<=end&&hit.start!==-Infinity){
        if(hit.end<=now){this.forget(hit);continue}
        events.push({hit,at:hit.start,down:true})
      }
      if(hit.end<=end)events.push({hit,at:hit.end,down:false})
    }
    const order=(event:Action|Motion)=>'hit' in event?Number(event.down):2
    events.sort((a,b)=>a.at-b.at||order(a)-order(b))
    for(const event of events){
      if('channel' in event){
        for(const [ch,old] of this.motion){
          if(this.patches.get(ch)?.owner!==event.channel.id)continue
          const next=mixWords(event.channel,ch,event.master)
          for(const [i,bytes] of next.entries()){
            if(old[i]?.[1]!==bytes[1]||old[i]?.[2]!==bytes[2])batch.push({at:event.at,bytes})
          }
          this.motion.set(ch,next)
        }
        continue
      }
      const {hit,at,down}=event
      if(!this.hits.has(hit))continue
      const {ch,pitch}=hit,key=(ch<<7)|pitch
      const prior=this.active.get(key)
      if(prior&&(down||prior===hit)){
        batch.push({bytes:[0x80|ch,pitch,0],at})
        this.forget(prior)
        this.active.delete(key)
      }
      if(down){
        this.setup(hit.source,ch,hit.master,at,batch)
        batch.push({bytes:[0x90|ch,pitch,hit.velocity],at})
        hit.start=-Infinity
        this.active.set(key,hit)
      }
    }
    if(batch.length)this.send(batch)
    return this.hits.size>0||this.moves.length>0
  }
  panic(){
    for(const hit of this.hits)this.forget(hit)
    this.active.clear()
    this.patches.clear()
    this.motion.clear()
    this.moves=[]
    this.sink.panic()
  }
  close(){
    for(const hit of this.hits)this.forget(hit)
    this.moves=[]
    this.sink.close()
  }
}
