// The main thread measures wall time, including the isolated process and IPC.
// Deadlines are counted independently at the audio sink. No audio, filenames or
// plugin parameters enter this meter, and closed sessions leave no history.
type Deadline={missed:number; recovering:boolean; limit:number}

// Runs in the audio worklet. Require one complete block of headroom before
// bringing the wet signal back. A worker returning alternating late/on-time
// blocks must not leave the track permanently dry with no warning.
export function nativeDeadline(state:Deadline,available:boolean,next:boolean){
  if(available&&(!state.recovering||next)){
    const resumed=state.recovering
    state.missed=0
    state.recovering=false
    return resumed?'resumed':undefined
  }
  state.missed++
  if(state.missed===state.limit)return 'overloaded'
  if(state.missed===7){
    state.recovering=true
    return 'recovering'
  }
}

const active=new Set<UnitPerformance>()
export class UnitPerformance {
  blocks=0
  late=0
  mean=0
  load=0
  peak=0
  bypassed=false
  constructor(readonly key:string,readonly latency:number){
    active.add(this)
  }
  record(elapsedMs:number,frames:number,rate:number){
    if(!(elapsedMs>=0&&frames>0&&rate>0))return
    const alpha=1/Math.min(20,++this.blocks)
    this.mean+=alpha*(elapsedMs-this.mean)
    this.load+=alpha*(elapsedMs*rate/(1000*frames)-this.load)
    this.peak=Math.max(this.peak,elapsedMs)
  }
  close(){active.delete(this)}
}

export function nativePerformance(key?:string) {
  let streams=0,blocks=0,late=0,load=0,mean=0,peak=0,bypassed=0,latency=0
  for(const stats of active)if(!key||stats.key===key){
    ++streams
    blocks+=stats.blocks
    late+=stats.late
    if(stats.bypassed)bypassed++
    load=Math.max(load,stats.load)
    mean=Math.max(mean,stats.mean)
    peak=Math.max(peak,stats.peak)
    latency=Math.max(latency,stats.latency)
  }
  return {streams,blocks,late,load,mean,peak,bypassed,latency}
}

export function nativeSummary(){
  const {streams,late,load,bypassed}=nativePerformance()
  if(!streams)return ''
  return streams+' native stream'+(streams>1?'s':'')+' · busiest round trip '+Math.round(load*100)+'% of block time · '+
    late+' late block'+(late===1?'':'s')+(bypassed?' · '+bypassed+' bypassed':'')
}
