import { ArpCursor, arpKey, arpRate } from './channelArp'
import { channelTime, fnFlag, fnValue, keyAllowed, type ChannelFunctions } from './channelFunctions'
import { velocityGain } from './levels'
import { clamp, type Channel, type Note } from './model'

type Hit=Note&{[runtime]?:{glide?:number;gain?:number;gated?:boolean;echo?:boolean}}
const runtime=Symbol('Orion channel note playback')
export const hitInfo=(n:Note)=>(n as Hit)[runtime]
function mark(n:Hit,props:Hit[typeof runtime]) {
  n[runtime]={...n[runtime],...props}
  return n
}

type Budget={remaining:number}
function spend(b:Budget,n=1){
  b.remaining-=n
  if(b.remaining<0)throw new Error('Too many channel echoes or arpeggiator events. Shorten the notes or increase the interval.')
}

function arp(notes:Hit[],f:ChannelFunctions,beat:number,ppq:number,limit:number,budget:Budget):Hit[]{
  if(!f.direction||f.time===1447)return notes
  const {gate,interval}=arpRate(f,beat,ppq)
  const out:Hit[]=[]
  function add(held:Note[],at:number,i:number,end:number,key=arpKey(f,held,i)) {
    spend(budget)
    const {note,pitch}=key
    const duration=Math.min(end-at,f.arpSlide?interval:gate)
    if(duration<=1e-8)return
    const n={...note,start:at,pitch,length:duration,id:note.id+'/arp'+i}
    if(f.arpSlide&&i>0)n.portamento=true
    out.push(mark(n,{gated:true,glide:f.arpSlide?interval:undefined}))
  }
  if(fnValue(f,'chord')>=0){
    // Chord templates are generated independently for each pressed key.
    for(const n of notes) {
      if(n.slide){out.push(n);continue}
      const end=Math.min(limit,n.start+n.length)
      for(let i=0;n.start+i*interval<end-1e-8;i++)add([n],n.start+i*interval,i,end)
    }
    return out.sort((a,b)=>a.start-b.start)
  }
  // Keyboard mode shares one clock across changing held notes. A rest
  // starts the next phrase at index zero. Auto (sustain) retriggers even
  // with only one key down, plain Auto holds that key until the next one.
  const singles=fnValue(f,'chord')===-1&&fnValue(f,'range')===1
  const keys=notes.filter(n=>!n.slide)
  for(const n of notes)if(n.slide)out.push(n)
  let cursor=new ArpCursor()
  let held:Note[]=[],index=0,step=0,origin=0,end=0
  while(index<keys.length||held.length) {
    if(!held.length) {
      if(index>=keys.length)break
      cursor=new ArpCursor()
      step=0
      end=origin=keys[index]!.start
    }
    const at=origin+step*interval
    if(at>=limit-1e-9)break
    spend(budget,held.length)
    const size=held.length
    const between=held.some(n=>n.start+n.length<at-1e-8)
    held=held.filter(n=>n.start+n.length>at+1e-8)
    if(index<keys.length&&keys[index]!.start<=at+1e-8&&keys[index]!.start>=end-1e-8&&step>0) {
      held=[]
      continue
    }
    let changed=size!==held.length
    while(index<keys.length&&keys[index]!.start<=at+1e-8) {
      const n=keys[index++]!
      end=Math.max(end,n.start+n.length)
      if(n.start+n.length<=at+1e-8)continue
      changed=true
      held.push(n)
    }
    if(!held.length)continue
    if(changed)held.sort((a,b)=>a.pitch-b.pitch)
    const key=cursor.next(f,held,changed)
    if(singles&&held.length===1){
      const stop=Math.min(end,keys[index]?.start??Infinity)
      const previous=out.at(-1)
      if(between&&previous&&previous.pitch===key.pitch&&previous.start<at&&previous.start+interval>=at-1e-8)
        previous.length=stop-previous.start
      else if(stop>at+1e-8)out.push({...held[0]!,start:at,length:stop-at})
      step=Math.max(step+1,Math.ceil((stop-origin)/interval-1e-8))
    }else{
      add(held,at,step,end,key)
      step++
    }
  }
  return out.sort((a,b)=>a.start-b.start)
}

// In mono mode a held key becomes audible again when the newer key
// is released. Touching (nonoverlapping) notes only glide with Porta.
function mono(notes:Hit[],slide:number,all:boolean,budget:Budget) {
  const out:Hit[]=[]
  const held:Hit[]=[]
  let top:Hit|undefined,last:Hit|undefined,begin=0
  function transition(time:number,next?:Hit){
    if(next===top)return
    const previous=top
    if(previous&&time>begin+1e-9){
      const n={...previous,start:begin,length:time-begin}
      out.push(n)
      last=n
    }
    if(next){
      const overlap=previous&&time>begin+1e-9&&
        (previous.start+previous.length>time+1e-8||next.start<time-1e-8)
      const glide=!!last&&(!!overlap||!!next.portamento!==all)
      top=mark({...next,portamento:glide},{gated:true,glide:next[runtime]?.glide??slide})
    }else top=undefined
    begin=time
  }
  function expire(until:number){
    while(top&&top.start+top.length<=until+1e-8){
      const t=top.start+top.length
      while(held.length&&held.at(-1)!.start+held.at(-1)!.length<=t+1e-8)held.pop()
      transition(t,held.at(-1))
    }
  }
  for(const n of notes){
    spend(budget)
    if(n.slide){out.push(n);continue}
    expire(n.start)
    held.push(n)
    transition(n.start,n)
  }
  expire(Infinity)
  return out
}

export function trackNote(note:Note,f:ChannelFunctions) {
  const k=(note.pitch-fnValue(f,'keyMid'))/24
  const v=velocityGain(note.velocity)*.3018-fnValue(f,'velocityMid')*.00551
  const pan=fnValue(f,'levelPan')/6400+(k*fnValue(f,'keyPan')+v*fnValue(f,'velocityPan'))/128
  const x=(fnValue(f,'levelX')+k*fnValue(f,'keyX')+v*fnValue(f,'velocityX'))/256
  const y=(fnValue(f,'levelY')+k*fnValue(f,'keyY')+v*fnValue(f,'velocityY'))/256
  if(pan)note.pan=clamp((note.pan??0)+pan,-1,1)
  if(x)note.modX=clamp((note.modX??.5)+x,0,1)
  if(y)note.modY=clamp((note.modY??.5)+y,0,1)
}

const fold=(n:number)=>1-Math.abs(((n+1)%4+4)%4-2)
function echoes(out:Hit[],hit:Hit,c:Channel,f:ChannelFunctions,beat:number,ppq:number,limit:number,budget:Budget) {
  const delay=Math.round(fnValue(f,'delay')*ppq/192)*beat/ppq
  const feedback=fnValue(f,'feedback')/12800
  const panStep=fnValue(f,'pan')/6400
  const count=fnValue(f,'echoes')
  // Fat mode adds symmetric voices instead of cascading feedback.
  // Measured at zero pan and pitch, the total amplitude is constant
  // across echo counts and control sweeps on a native oscillator.
  const fatGain=feedback/(3*count+2)
  if(f.fat&&!c.fm?.native){
    const dry=1.5-2*count*fatGain
    if(c.native||c.voice==='midiout')hit.velocity=clamp(hit.velocity*dry,0,1)
    mark(hit,{gain:dry})
  }
  for(let i=1;i<=count;i++){
    const start=hit.start+delay*i
    if(start>=limit-1e-8)break
    const pan=(hit.pan??0)+i*panStep
    const side=f.pingPong?fold(pan):clamp(pan,-1,1)
    const detune=i*fnValue(f,'pitch')
    const gain=c.fm?.native?1:f.fat?fatGain:feedback**i
    if(gain<1e-8)break
    for(const sign of f.fat?[1,-1]:[1]){
      spend(budget)
      const semitones=Math.round(detune*sign/100)
      const n={...hit,id:hit.id+'/echo'+i+'/'+sign,start,
        pitch:clamp(hit.pitch+semitones,0,127),pan:sign*side}
      const cents=(hit.fine??0)+detune*sign-semitones*100
      if(cents)n.fine=cents
      if(f.modX&&!c.fm?.native)n.modX=clamp((hit.modX??.5)+i*f.modX/256,0,1)
      if(f.modY&&!c.fm?.native)n.modY=clamp((hit.modY??.5)+i*f.modY/256,0,1)
      if(c.native||c.voice==='midiout')n.velocity=clamp(hit.velocity*gain,0,1)
      out.push(mark(n,{gain,echo:true}))
    }
  }
}

// Never mutate the source notes. Edits and FLP files retain the original
// chord, not an expanded copy of it.
export function channelSequence(c:Channel,input:Note[],beat:number,ppq:number,limit:number,budget:Budget={remaining:1_000_000}) {
  const f=c.misc
  if(!f||c.audioClip)return input
  const shift=channelTime(f.shift??0,beat,ppq)
  const gate=fnValue(f,'gate')===1447?Infinity:Math.max(beat/ppq,channelTime(fnValue(f,'gate'),beat,ppq))
  const slide=channelTime(fnValue(f,'slide'),beat,ppq)
  const prepared:Hit[]=[]
  for(const n of input){
    if(n.muted||!keyAllowed(c,n.pitch)||n.start+shift>=limit)continue
    const copy:Hit={...n,start:n.start+shift}
    if(!n.slide&&(!n.portamento||!fnFlag(f,'fullPorta'))&&copy.length>gate){
      copy.length=gate
      mark(copy,{gated:true})
    }
    prepared.push(copy)
  }
  prepared.sort((a,b)=>a.start-b.start)
  const sequence=arp(prepared,f,beat,ppq,limit,budget)
  const rows=f.mono?mono(sequence,slide,!!f.porta,budget):sequence
  const out:Hit[]=[]
  for(const n of rows){
    if(!n.slide&&!f.mono&&(f.porta||n.portamento)){
      n.portamento=!!n.portamento!==!!f.porta
      if(n.portamento)mark(n,{glide:n[runtime]?.glide??slide})
    }
    trackNote(n,f)
    out.push(n)
    if(f.feedback&&!n.slide)echoes(out,n,c,f,beat,ppq,limit,budget)
  }
  return out
}
