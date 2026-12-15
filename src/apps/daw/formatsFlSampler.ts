import { writeFunctions } from './formatsMisc'
import { writePreBlock } from './formatsFlPre'
import { clamp, type Channel, type Project } from './model'
import { sampleRates, lengthFactor } from './samplerSettings'

// A clip imported from FL or dropped in the Playlist has one unmodified
// trigger in a dedicated pattern. If that pattern is edited into a score,
// keep all notes and placements as regular sampler data instead.
export interface AudioPlacement {
  index: number
  msPerStep: number
}
export function audioPlacements(p:Project,samples:ReadonlyMap<string,string>) {
  const byId = new Map(p.channels.map((c,i)=>[c.id,i]))
  const repeated = new Set<string>()
  const used = new Set<string>()
  const candidates = new Map<string, AudioPlacement>()
  const marked = new Set(p.markers?.map(m=>m.pattern))
  for (const pattern of p.patterns) {
    for (const {channel} of pattern.notes) {
      if (used.has(channel)) repeated.add(channel)
      used.add(channel)
    }
    if (pattern.notes.length!==1 || pattern.events?.length || marked.has(pattern.id)) continue
    const n=pattern.notes[0]!
    if (n.start || n.pitch!==60 || n.velocity!==1 || n.pan || n.muted || n.slide || n.fine || n.portamento
      || n.color || n.modX!==undefined || n.modY!==undefined || n.release!==undefined) continue
    const index=byId.get(n.channel)
    if (index===undefined || !samples.has(n.channel)) continue
    const c=p.channels[index]!
    if(c.sampler?.oneShot!==undefined&&!c.audioClip)continue
    if (c.drum || c.font || c.traveller || c.slices || c.voice!=='sample' || !c.sample || c.loopSample || !c.duration || (c.sampler?.root??60)!==60) continue
    const {rate,stretch}=sampleRates(c,60,p.bpm)
    candidates.set(pattern.id,{index,msPerStep:15000/p.bpm*rate/stretch})
  }
  const placed=new Set<string>()
  const lengths=new Map(p.patterns.map(a=>[a.id,Math.min(a.length,a.notes[0]?.length??0)]))
  for (const row of [p,...p.alternates??[]])for (const clip of row.clips) {
    placed.add(clip.pattern)
    if ((clip.offset??0)+clip.length>(lengths.get(clip.pattern)??0)+1/240) candidates.delete(clip.pattern)
  }
  for (const [id,entry] of candidates) {
    if (!placed.has(id) || repeated.has(p.channels[entry.index]!.id)) candidates.delete(id)
  }
  return candidates
}

// FL channel parameters, event 215. Start is a fraction of
// the source, whereas length is a fraction of the remaining audio.
export function sampleControls(c:Channel,bpm:number,audio:boolean,modern=false) {
  const bytes=new Uint8Array(168)
  const d=new DataView(bytes.buffer)
  const int=(offset:number,n:number)=>d.setInt32(offset,n,true)
  const from=clamp(c.sampleStart??0,0,.999999999)
  const to=clamp(c.sampleEnd??1,from,1)
  int(0,audio?140:-1)
  bytes[8]=1
  bytes[11]=c.ignoreMasterPitch?0:1
  int(12,-1)
  int(16,60)
  for(let i=20;i<=36;i+=4)d.setFloat32(i,1,true)
  writeFunctions(d,c)
  bytes[80]=c.normalize?1:0
  const stretched=c.sampler?.mode==='stretch'
  const length=writePreBlock(c,d,audio,modern)?c.sampler?.time??1:lengthFactor(c.sampler,bpm)
  if(stretched)int(100,Math.round(c.tune*100+(c.sampler?.fine??0)))
  int(104,Math.round(10000*Math.log2(length)))
  int(108,stretched?-1:0)
  int(112,c.bendRange??2)
  int(116,-2)
  int(120,-1)
  d.setFloat64(128,from,true)
  d.setFloat64(136,(to-from)/(1-from),true)
  int(152,-1)
  bytes[156]=bytes[157]=1
  d.setFloat64(160,.5,true)
  return bytes
}

// Event 218 uses separate records in pan, volume, filter X/Y, pitch order.
// Stored time knobs are nonlinear. Keep the same estimate in both directions.
export function envelopeData(channel?:Channel) {
  const bytes=new Uint8Array(68)
  const d=new DataView(bytes.buffer)
  const time=(seconds:number)=>clamp(Math.round(65536*Math.log1p(seconds/.064)/Math.log(1001)),100,65536)
  const s=channel?.sampler
  d.setInt32(0,channel?4:0,true)
  d.setInt32(4,channel?-1:0,true)
  d.setInt32(8,100,true)
  d.setInt32(12,time(channel?.attack??0),true)
  d.setInt32(16,time(s?.hold??0),true)
  d.setInt32(20,time(s?.decay??.25),true)
  d.setInt32(24,Math.round(128*(s?.sustain??1)),true)
  d.setInt32(28,time(channel?.release??0),true)
  d.setInt32(36,100,true)
  d.setInt32(40,100,true)
  d.setInt32(48,32950,true)
  return bytes
}
