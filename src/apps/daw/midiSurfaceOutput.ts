import { padIndex, type PerformanceControl, type GridMap } from './midiSurfaceGrid'
import { normalized, targetValue } from './automation'
import { addressId, byAction, feedbackAllowed, surfaceTarget, type SurfaceBinding, type SurfaceFocus, type SurfaceMessage } from './midiSurface'
import type { MidiSink, TimedMidi } from './midiOutDevices'

export type Indicators=SurfaceFocus&{live?:PerformanceControl;playing:boolean;armed:boolean;loop:boolean;metronome:boolean;song:boolean;front:string|undefined}
const switches=new Set(['toggle','play','stop','arm','loop','click','mode','playlist','piano','rack','mixer','mute','solo','select','live','liveToggle','liveStop','liveClick','liveCancel'])
export function canLight(b:SurfaceBinding) {
  const a=byAction.get(b.action)
  return !!a&&feedbackAllowed(b)&&(a.analog||switches.has(a.column??a.id))
}
export function indicator(b:SurfaceBinding,state:Indicators) {
  const action=byAction.get(b.action)
  if(!action)return
  const index=action.row===undefined?state.index:state.bank+action.row
  const bus=state.project.inserts[index]
  switch(action.column??action.id){
    case 'live':return state.front==='live'
    case 'liveToggle':return !!state.live?.playing
    case 'liveStop':return !state.live?.playing
    case 'liveCancel':return !!state.live?.queued
    case 'liveClick':return !!state.live?.click
    case 'toggle':case 'play':return state.playing
    case 'stop':return !state.playing
    case 'arm':return state.armed
    case 'loop':return state.loop
    case 'click':return state.metronome
    case 'mode':return state.song
    case 'select':return index===state.index
    case 'mute':return !!bus?.muted
    case 'solo':return !!bus?.solo
    case 'playlist':case 'piano':case 'rack':case 'mixer':return state.front===action.id
    default:{
      const t=surfaceTarget(action,state)
      if(t)return normalized(t.target,targetValue(state.project,t))
    }
  }
}

// Fixed control feedback only. Never send system or clock messages. Echoed
// output is consumed before MIDI learn, even when a project link overrides it.
export function surfaceLights(sink:MidiSink) {
  const sent=new Map<string,{value:number;time:number}>()
  let closed=false
  function update(links:SurfaceBinding[],state:Indicators,now=performance.now(),pads?:GridMap) {
    if(closed)return
    const messages:TimedMidi[]=[]
    const seen=new Set<string>()
    for(const b of links) {
      const id=addressId(b)
      if(!b.feedback||!canLight(b)||seen.has(id))continue
      // A project link suspends this control until it is unlinked. Keep the
      // previous message briefly so an in-flight echo cannot move that link.
      if(b.kind==='cc'&&state.project.links?.some(link=>link.channel===b.channel&&link.cc===b.number)){
        if(now-(sent.get(id)?.time??0)>=140)sent.delete(id)
        continue
      }
      const pos=indicator(b,state)
      if(pos===undefined)continue
      seen.add(id)
      const value=Math.round(Number(pos)*127)
      if(value===sent.get(id)?.value)continue
      sent.set(id,{value,time:now})
      messages.push({at:now,bytes:[(b.kind==='cc'?0xb0:0x90)|b.channel,b.number,value]})
    }
    if(pads?.feedback){
      const levels=state.front==='live'?state.live?.levels:undefined
      const reserved=new Set(links.filter(b=>b.kind==='note'&&b.channel===pads.channel).map(b=>b.number))
      for(let n=pads.first;n<pads.first+72;n++){
        // A dedicated transport button wins if its address is inside the grid.
        if(reserved.has(n))continue
        const id='note/'+pads.channel+'/'+n
        const value=levels?.[padIndex(pads,pads.channel,n)]??0
        if(value===(sent.get(id)?.value??0))continue
        sent.set(id,{value,time:now})
        messages.push({at:now,bytes:[0x90|pads.channel,n,value]})
      }
    }
    if(messages.length)sink.send(messages)
  }
  function echo(msg:SurfaceMessage,now=performance.now()){
    const prev=sent.get(addressId(msg))
    return prev?.value===msg.value&&now-prev.time<140
  }
  function close(){
    if(closed)return
    closed=true
    sent.clear()
    sink.close()
  }
  return {update,close,echo}
}
