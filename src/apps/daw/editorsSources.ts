import { clamp, makePattern, uid, type Channel, type Pattern, type Project } from './model'
import { stepNote } from './project'
import { sampleRates } from './samplerSettings'

export function representsAudio(pattern:Pattern,channel:Channel) {
  const note=pattern.notes[0]
  if(!note||pattern.notes.length!==1||note.channel!==channel.id||channel.voice!=='sample'||channel.slices)return false
  // A rack sample may already play in other patterns. Changing its audioClip
  // flag would also change their playback gain, so recognize a dedicated
  // one-note source by its full-length trigger instead.
  return !!channel.audioClip||!!channel.sample&&!note.start&&note.velocity===1&&
    (Math.ceil(note.length)===pattern.length||note.length===pattern.length)&&note.pitch===(channel.sampler?.root??60)
}

export function audioSources(p:Project) {
  const channels=new Map(p.channels.filter(c=>c.voice==='sample').map(c=>[c.id,c]))
  const index=new Map<string,Channel>()
  for(const a of p.patterns) {
    if(a.notes.length!==1)continue
    const channel=channels.get(a.notes[0]!.channel)
    if(channel&&representsAudio(a,channel))index.set(a.id,channel)
  }
  return index
}

// Audio uses a fractional-step span, even when the containing pattern is
// rounded up to the next step. A repeated short clip should leave no gap.
export function sourceLength(pattern:Pattern,audio:boolean) {
  const note=pattern.notes[0]
  return audio&&note&&!note.start&&Math.ceil(note.length)===pattern.length ? note.length : pattern.length
}

// Zero marks an absolute source timeline. Cuts beyond the end of a
// single-trigger pattern must stay silent instead of wrapping to step one.
export function clipPeriods(p:Project,audio=audioSources(p)) {
  return new Map(p.patterns.map(pattern=>{
    const sample=audio.has(pattern.id)
    return [pattern.id,p.triggerPatterns&&!sample?0:sourceLength(pattern,sample)]
  }))
}

export function audioPattern(p:Project,c:Channel) {
  const pitch=c.sampler?.root??60
  const {stretch,rate}=sampleRates(c,pitch,p.bpm)
  const trim=(c.sampleEnd??1)-(c.sampleStart??0)
  const length=clamp((c.duration??1)*p.bpm/15*trim*stretch/rate,1/24,1e6)
  const a=makePattern(p.patterns.length+1,Math.ceil(length))
  a.color=c.color
  a.name=c.name
  a.notes.push(stepNote(c.id,0,pitch,length,1))
  return a
}

export function reorderPattern(p:Project,source:string,destination:string) {
  const a=p.patterns.findIndex(i=>i.id===source)
  const b=p.patterns.findIndex(i=>i.id===destination)
  if(a<0||b<0||a===b)return
  const [item]=p.patterns.splice(a,1)
  p.patterns.splice(b,0,item!)
}

// Linked repetitions are actual Playlist placements. This leaves pattern
// edits shared and gives each pass its own trim, mute and movement controls.
export function repeatSource(p:Project,clip:Project['clips'][number],pattern:Pattern) {
  const offset=clip.offset??0
  const first=pattern.length-offset
  if(!p.triggerPatterns||clip.take||!pattern.length||first<=0||clip.length-first<1e-7)
    return 'Extend the right edge of this pattern beyond the end of its notes first.'
  if(clip.fadeIn||clip.fadeOut)return 'Remove the clip fades before splitting into repetitions.'
  const count=Math.floor((clip.length-first-1e-7)/pattern.length)+1
  const room=100000-p.clips.length-p.automation.reduce((n,lane)=>n+(lane.clips?.length??0),0)
  if(count>room||clip.start+first+(count-1)*pattern.length>1e6)
    return 'These repetitions exceed the Playlist limits.'
  const passes=[{...clip,length:first}]
  for(let i=0;i<count;i++) {
    const at=first+i*pattern.length
    passes.push({...clip,id:uid(),start:clip.start+at,length:Math.min(pattern.length,clip.length-at),offset:0})
  }
  return passes
}

// Pattern IDs are shared by all arrangements. An unused filter must also
// account for muted takes and arrangements that are not currently visible.
export function pickerUsage(p:Pick<Project,'clips'|'alternates'>) {
  const current=new Map<string,number>()
  const used=new Set<string>()
  for(const c of p.clips) {
    used.add(c.pattern)
    current.set(c.pattern,(current.get(c.pattern)??0)+1)
  }
  for(const a of p.alternates??[])for(const c of a.clips)used.add(c.pattern)
  return {current,used}
}

export function transposeSources(p:Project,patterns:Set<string>,amount:number) {
  if(!Number.isInteger(amount)||Math.abs(amount)>127)return 'Enter a whole number of semitones from −127 to +127.'
  const audio=audioSources(p)
  const target=p.patterns.filter(a=>patterns.has(a.id)&&!audio.has(a.id))
  if(!target.some(p=>p.notes.length))return 'The selected patterns have no notes.'
  for(const a of target)for(const n of a.notes)if(n.pitch+amount<0||n.pitch+amount>127)
    return 'The new pitch in “'+a.name+'” would fall outside MIDI note range. Try a smaller interval.'
  return (draft:Project)=>{
    const ids=new Set(target.map(a=>a.id))
    for(const a of draft.patterns)if(ids.has(a.id))a.notes=a.notes.map(n=>({...n,pitch:n.pitch+amount}))
  }
}
