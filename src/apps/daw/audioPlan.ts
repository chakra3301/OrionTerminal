import { clamp, songEnd, songLength, stepsPerBar, stepsPerBeat, type Channel, type Clip, type Mode, type Note, type Pattern, type Project } from './model'
import { channelSequence } from './channelSequence'
import { expandedRack } from './rackLoops'
import { expressions, type Expression } from './expression'
import { layerRouter } from './routingLayers'
import { shapeCurve, valueAt } from './curve'
import { meterMap, type MeterMap } from './editorsMeter'
import { audioSources, sourceLength } from './editorsSources'
import { loopClock, swingPoints, tempoMap } from './tempo'

export type TimeRange={start:number;end:number}

export function validRange(range:TimeRange|undefined,length:number):TimeRange|undefined {
  if(!range||!Number.isFinite(range.start)||!Number.isFinite(range.end))return
  const start=clamp(range.start,0,length)
  const end=clamp(range.end,0,length)
  return end-start>=Math.min(length,1/24)-1e-8?{start,end}:undefined
}

export function sameRange(a?:TimeRange,b?:TimeRange) {
  return a?.start===b?.start&&a?.end===b?.end
}

export type PlaybackSpan=TimeRange&{repeat?:number}
export function loopStep(step:number,span:PlaybackSpan,loop:boolean) {
  if(step<span.start)return span.start
  const repeat=span.repeat??span.start
  return step<span.end?step:loop?repeat+(step-span.end)%(span.end-repeat):span.end
}

// A song can have an intro that plays just once. Until the first wrap,
// the playhead and all lookahead windows remain in song coordinates.
export function cycleOffset(step:number,span:PlaybackSpan) {
  if(step<span.end-1e-9)return 0
  const length=span.end-(span.repeat??span.start)
  return (1+Math.floor((step-span.end+1e-9)/length))*length
}

export function visitBeats(meter:MeterMap,start:number,end:number,play:(step:number,accent:boolean)=>void) {
  for(const section of meter.sections(start,end)){
    const from=Math.max(0,Math.ceil((start-section.start)/section.beat-1e-9))
    for(let i=from;section.start+i*section.beat<section.end-1e-9;i++)
      play(section.start+i*section.beat,i%section.signature.numerator===0)
  }
}

export function fadeGain(fraction:number,curve=0) {
  if(fraction<=0||fraction>=1)return clamp(fraction,0,1)
  const cosine=.5-.5*Math.cos(Math.PI*fraction)
  return curve?shapeCurve(cosine,curve):cosine
}

export function clipGainAt(clip:Clip,step:number) {
  const elapsed=step-clip.start
  const rise=clip.fadeIn?elapsed/clip.fadeIn:1
  const fall=clip.fadeOut?(clip.length-elapsed)/clip.fadeOut:1
  return (clip.gain??1)*Math.min(fadeGain(rise,clip.fadeInCurve),fadeGain(fall,clip.fadeOutCurve))
}

export function clipRamps(clip:Clip) {
  const a=clip.fadeIn??0,b=clip.fadeOut??0
  if(!a&&!b)return []
  const span=a+b>clip.length?clip.length/(a+b):1
  const start=clip.start,end=start+clip.length
  // High tension concentrates the transition near an edge. Include both
  // envelopes when imported clips contain overlapping, asymmetric fades.
  const tension=Math.max(Math.abs(clip.fadeInCurve??0),Math.abs(clip.fadeOutCurve??0))
  const resolution=Math.ceil(64*Math.sqrt(1+6*tension))
  if(tension&&a+b>clip.length)
    return Array.from({length:resolution-1},(_,i)=>start+clip.length*(i+1)/resolution)
  const divisions=Math.ceil(resolution*span)
  const times:number[]=[]
  if(a)for(let i=1;i<=divisions;i++)times.push(start+a*span*i/divisions)
  if(b)for(let i=divisions-(a&&a+b>=clip.length?1:0);i>=1;i--)times.push(end-b*span*i/divisions)
  return times
}

type Entry = {
  note: Note
  at: number
  through: number
}

export function compileScore(p: Project, mode: Mode, patternId: string,selection?:TimeRange) {
  const channels = new Map(p.channels.map(c => [c.id, c]))
  const clock=tempoMap(p,mode,patternId)
  const swing=swingPoints(p,mode,patternId)
  const beat=stepsPerBeat(p),bar=stepsPerBar(p)
  const playback=expandedRack(p,mode==='pattern'?patternId:undefined)
  const route=p.layers?.length?layerRouter(playback,true):undefined
  const meter=meterMap(p,mode==='pattern'?patternId:undefined)
  const audio=mode==='song'?audioSources(p):undefined
  const selected = playback.patterns.find(a => a.id === patternId) ?? playback.patterns[0]
  const length = mode === 'pattern' ? selected?.length ?? bar : songLength(p)
  const patterns = new Map<string, {pattern: Pattern; entries: Entry[]; once:boolean; audio:boolean; period:number}>()
  const motion=new Map<Note,Expression>()
  const budget={remaining:1_000_000}
  for (const pattern of mode === 'song' ? playback.patterns : selected ? [selected] : []) {
    if (!(pattern.length > 0)) continue
    const entries: Entry[] = []
    const rows=new Map<Channel,Note[]>()
    function enqueue(note:Note,ch:Channel) {
      const mix=(ch.misc?.swing??128)/128
      const offset=swing?0:swingOffset(note.start,p.swing*mix,beat,p.ppq)
      const at=note.start+offset
      if(offset&&ch.misc?.truncate)note={...note,length:Math.max(beat/(p.ppq??960),note.length-offset)}
      if(at>=0&&at<pattern.length)entries.push({note,at,through:at+note.length+(swing?beat/8:0)})
    }
    function add(note:Note) {
      const ch=channels.get(note.channel)
      if(!ch||note.muted||(!note.slide&&note.velocity<=0))return
      if(!ch.misc){enqueue(note,ch);return}
      let group=rows.get(ch)
      if(!group)rows.set(ch,group=[])
      group.push(note)
    }
    for (const note of pattern.notes) {
      if(route)for(const hit of route(note))add(hit)
      else add(note)
    }
    for(const [ch,input] of rows){
      for(const n of channelSequence(ch,input,beat,p.ppq??960,pattern.length,budget))enqueue(n,ch)
    }
    entries.sort((a,b) => a.at-b.at||Number(!!a.note.slide)-Number(!!b.note.slide))
    expressions(entries,15/p.bpm,motion)
    let write=0
    for(const item of entries)if(!item.note.slide)entries[write++]=item
    entries.length=write
    for (let i = 1; i < entries.length; ++i) {
      const next = entries[i]!
      next.through = Math.max(next.through, entries[i - 1]!.through)
    }
    const sample=!!audio?.has(pattern.id)
    const once=mode==='song'&&!!p.triggerPatterns&&!sample
    patterns.set(pattern.id, {pattern,entries,once,audio:sample,period:sourceLength(pattern,sample)})
  }
  const muted = new Set(p.mutedTracks)
  const clips:Clip[] = mode === 'song'
    ? p.clips.filter(c => !c.muted && !muted.has(c.track)).sort((a,b) => a.start - b.start)
    : [{id: '', start: 0, offset: 0, track:0, pattern: selected?.id ?? '', length}]
  const through = new Float64Array(clips.length)
  for (let i = 0; i < clips.length; ++i) {
    const clip = clips[i]!
    through[i] = Math.max(through[i - 1] ?? 0, clip.start + clip.length)
  }
  const range=validRange(selection,length)
  const span:PlaybackSpan=range??{start:0,end:mode==='song'?songEnd(p):length}
  if(!range&&mode==='song')for(const marker of p.markers??[]) {
    if(!marker.pattern&&marker.songLoop&&marker.step>0&&marker.step<=span.end-1/24)
      span.repeat=Math.max(span.repeat??0,marker.step)
  }
  return {channels,meter,patterns,motion,clips,clock,swing,beat,bar,ppq:p.ppq,playTruncated:p.playTruncated??p.chaseNotes!==false,chaseNotes:p.chaseNotes!==false,cycles:loopClock(clock,span),byId:new Map(clips.map(c=>[c.id,c])),length,seconds:15/p.bpm,through,range,span}
}

export type Score = ReturnType<typeof compileScore>

// A fader, wheel or plugin tweak cannot move notes. Keep the time indices
// and slide groups, and resolve generator settings at dispatch. Project
// history shares untouched pattern and arrangement arrays across edits.
export function retargetScore(score:Score,previous:Project,p:Project,selection?:TimeRange) {
  if(previous.patterns!==p.patterns||previous.clips!==p.clips||previous.layers!==p.layers||
    previous.ppq!==p.ppq||previous.markers!==p.markers||previous.triggerPatterns!==p.triggerPatterns||previous.chaseNotes!==p.chaseNotes||previous.playTruncated!==p.playTruncated||previous.signature!==p.signature||previous.mutedTracks!==p.mutedTracks||previous.swing!==p.swing||previous.bpm!==p.bpm||
    previous.channels.length!==p.channels.length||!sameRange(selection,score.range))return
  if(p.automation!==previous.automation) {
    if(songEnd(p)!==songEnd(previous))return
    for(const key of ['swing','tempo'])if(p.automation.find(a=>a.target===key)!==previous.automation.find(a=>a.target===key))return
  }
  if(p.channels===previous.channels)return score
  for(let i=0;i<p.channels.length;i++) {
    const a=previous.channels[i]!,b=p.channels[i]!
    if(a.id!==b.id||a.misc!==b.misc&&JSON.stringify(a.misc)!==JSON.stringify(b.misc)||p.layers?.length&&(a.muted!==b.muted||a.solo!==b.solo))return
    if(a!==b&&p.layers?.some(r=>r.native&&r.source===b.id)&&(
      a.volume!==b.volume||a.pan!==b.pan||a.tune!==b.tune||a.bend!==b.bend||
      a.multiplier!==b.multiplier||a.sampler?.root!==b.sampler?.root||a.sampler?.fine!==b.sampler?.fine))return
  }
  return {...score,channels:new Map(p.channels.map(c=>[c.id,c]))}
}

// Only the middle half of a pair moves. A 100% swing can line up
// adjacent hits, but never moves a hit through its neighbour. Round the
// delay down to whole project ticks, including for off-grid drum rolls.
export function swingOffset(step:number,amount:number,beat=4,ppq=960) {
  if(!amount)return 0
  const unit=beat/4
  const width=Math.max(0,.5-Math.abs((step/unit)%2-1))
  return Math.floor(width*amount*ppq/4+1e-9)*beat/ppq
}

// Expressions are shared by repetitions of a pattern. Convert their
// relative grid times at the actual onset of this instance.
export function timedExpression(score:Score,note:Note,step:number,elapsed:number) {
  const expr=score.motion.get(note)
  const {clock,seconds}=score
  if(!expr||expr.points.length<2)return expr
  if(!clock.dynamic&&clock.bpm(step)===15/seconds)return expr
  const start=clock.time(step)-elapsed
  const anchor=clock.step(start)
  return {...expr,points:expr.points.map(p=>({...p,time:p.time===0?0:clock.time(anchor+p.time/seconds)-start}))}
}

// All windows are half-open. The clip's source offset is applied before
// repeating the pattern, so sliced clips keep the same phase as the original.
export function visitWindow(
  score: Score, start: number, end: number, chase: boolean,
  visit: (channel: Channel, note: Note, step: number, elapsed: number, duration: number, clipId: string) => void,
) {
  // Search the running maximum of clip ends, preserving long clips which
  // began before the current window but overlap newer, shorter clips.
  let budget=2_000_000
  let lo = 0, hi = score.clips.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (score.through[mid]! <= start) lo = mid + 1
    else hi = mid
  }
  for (let c = lo; c < score.clips.length; ++c) {
    const clip = score.clips[c]!
    if (clip.start >= end) break
    const first = Math.max(start, clip.start)
    const last = Math.min(end, clip.start + clip.length)
    const source = score.patterns.get(clip.pattern)
    if (first >= last || !source || !source.entries.length) continue
    const {pattern,entries,once,period}=source
    const offset = clip.offset ?? 0
    const origin = clip.start - offset
    const firstCycle=once?0:Math.floor((first-origin)/period)
    const stopCycle=once?1:Math.ceil((last-origin)/period)
    const seek = chase || first === clip.start
    // A note at the end of a pattern can sustain into the next repetition.
    const earliest = seek&&!once
      ? Math.max(0, Math.floor((first - origin - entries[entries.length-1]!.through) / period) + 1)
      : firstCycle
    budget-=stopCycle-earliest
    if(budget<0)throw new Error('Too many pattern repetitions in this section. Lengthen the source patterns.')
    for (let cycle = earliest; cycle < stopCycle; cycle++) {
      const base=origin+period*cycle
      const resume = seek && cycle <= firstCycle
      let low = 0
      let high = entries.length
      while (low < high) {
        const mid = (low + high) >>> 1
        const item = entries[mid]!
        if (resume ? base + item.through <= first : base + item.at + (score.swing?score.beat/8:0) < first) low = mid + 1
        else high = mid
      }
      for (let i = low; i < entries.length; ++i) {
        if(--budget<0)throw new Error('Too many overlapping notes in this section. Thin the arrangement.')
        const {note, at} = entries[i]!
        if (base+at >= last) break
        const channel=score.channels.get(note.channel)
        const offset=score.swing?swingOffset(at,valueAt(score.swing,base+at)*(channel?.misc?.swing??128)/128,score.beat,score.ppq):0
        const onset = base + at + offset
        if(onset>=last||at+offset>=pattern.length)continue
        // Pattern blocks in FL schedule note-ons in the visible part. A
        // right trim does not send note-offs for already triggered voices.
        const length=channel?.misc?.truncate?Math.max(score.beat/(score.ppq??960),note.length-offset):note.length
        const off=Math.min(onset+length,once?Infinity:clip.start+clip.length,score.range?.end??Infinity)
        if (off <= first || (onset < first && !resume)) continue
        const time = Math.max(onset, first)
        if(channel){
          if(onset<first-1e-9&&!source.audio&&!channel.audioClip) {
            if(onset<clip.start-1e-9&&!score.playTruncated)continue
            if(first>clip.start+1e-9&&!score.chaseNotes)continue
          }
          const t=score.clock.time(time)
          visit(channel,note,time,t-score.clock.time(onset),score.clock.time(off)-t,clip.id)
        }
      }
    }
  }
}

export { afterStep, segment, valueAt, type Curve } from './curve'

// Unit-gain stereo matrix adapted from the earlier Fruity Balance study
// (balance_model.py). Apply faderGain to this matrix separately. Order:
// L→L, R→R, R→L, L→R. Centre is an exact identity to avoid leakage.
export function balance(pan: number) {
  pan = clamp(pan, -1, 1)
  if (pan === 0) return [1, 1, 0, 0]
  const theta = (1 + pan) * Math.PI / 4
  const gain = Math.SQRT2 * (1 - .5 * Math.sin(Math.abs(pan) * Math.PI / 2))
  const l = gain * Math.cos(theta)
  const r = gain * Math.sin(theta)
  return [l, r, Math.max(l-r, 0), Math.max(r-l, 0)]
}

export function pcm16(left: Float32Array, right: Float32Array, rate: number): Blob {
  const bytes = new ArrayBuffer(44 + left.length * 4)
  const view = new DataView(bytes)
  const ascii = (offset: number, s: string) => {
    for (let i = 0; i < s.length; ++i) view.setUint8(offset + i, s.charCodeAt(i))
  }
  ascii(0,'RIFF')
  view.setUint32(4,bytes.byteLength - 8,true)
  ascii(8,'WAVEfmt ')
  view.setUint32(16,16,true)
  view.setUint16(20,1,true)
  view.setUint16(22,2,true)
  view.setUint32(24,rate,true)
  view.setUint32(28,rate * 4,true)
  view.setUint16(32,4,true)
  view.setUint16(34,16,true)
  ascii(36,'data')
  view.setUint32(40,bytes.byteLength - 44,true)
  const sample = (v: number) => Math.round(clamp(v, -1, 1) * (v < 0 ? 32768 : 32767))
  for (let i = 0; i < left.length; i++) {
    view.setInt16(44 + i * 4, sample(left[i]!), true)
    view.setInt16(46 + i * 4, sample(right[i]!), true)
  }
  return new Blob([bytes], {type: 'audio/wav'})
}
