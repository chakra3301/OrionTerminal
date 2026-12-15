import { renderMix } from './audio'
import type { Pick } from './catalog'
import { audioPattern } from './editorsSources'
import { makePattern, type Channel, type Project } from './model'
import { stepNote } from './project'
import { tempoMap } from './tempo'

function hit(p:Project,c:Channel) {
  if(c.audioClip)return audioPattern(p,c)
  const pitch=c.drum?.pads.find(pad=>pad.layers.length)?.pitch??c.slices?.regions[0]?.key??
    (c.percussion?.kind==='drumaxx'?c.percussion.pads?.[0]?.key:undefined)??c.sampler?.root??60
  const pat=makePattern(1,Math.max(4,p.bpm/10))
  pat.notes=[stepNote(c.id,0,pitch,Math.min(3,p.bpm/28),.78)]
  return pat
}

// Isolate a short built-in-only render from the transport. No MIDI traffic,
// native plug-in instantiation or edits to the user's score and solo state.
export function previewPlan(p:Project,item:Pick) {
  if(item.group!=='Patterns'&&item.group!=='Channels')return
  const pattern=item.group==='Patterns'?item.pattern:hit(p,item.channel)
  if(pattern.notes.length>20000)throw new Error('Use the Playlist to preview this large score.')
  const notes=pattern.notes.filter(n=>!n.muted)
  const ids=new Set(notes.map(n=>n.channel))
  const layers=p.layers?.filter(r=>r.enabled&&ids.has(r.source))
  for(const r of layers??[])for(const b of r.branches)if(b.enabled)ids.add(b.target)
  const channels=p.channels.filter(c=>ids.has(c.id)&&c.voice!=='midiout'&&c.voice!=='native').map(c=>({...c,solo:false,muted:false}))
  if(!notes.length)throw new Error('No active notes to preview.')
  if(!channels.length)throw new Error('Preview supports built-in instruments only.')
  const found=new Set(channels.map(c=>c.id))
  const voices=layers?.map(r=>({...r,branches:r.branches.filter(b=>found.has(b.target))})).filter(r=>found.has(r.source))
  const project:Project={...p,clips:[],automation:[],controllers:[],layers:voices,alternates:[],patterns:[pattern],channels,
    inserts:p.inserts.map(bus=>({...bus,effects:bus.effects.map(fx=>fx?.type==='native'?null:fx)}))}
  const first=notes.reduce((start,n)=>Math.min(start,n.start),pattern.length)
  const clock=tempoMap(project,'pattern',pattern.id)
  const start=Math.max(0,first-.2)
  const end=Math.min(pattern.length,clock.step(clock.time(start)+8))
  if(start>=end)throw new Error('No notes in the playback range.')
  return {project,pattern:pattern.id,range:{start,end}}
}

export async function renderPickerPreview(p:Project,item:Pick,signal:AbortSignal) {
  const plan=previewPlan(p,item)
  if(!plan)return
  return await renderMix(plan.project,'pattern',plan.pattern,false,plan.range,44100,signal)
}

export function wheelTab(tab:string,direction:number,categories:string[]) {
  const choices=['All','Patterns','Channels','Automation'].filter(c=>categories.includes(c))
  const i=Math.max(0,choices.indexOf(tab))
  return choices[(i+Math.sign(direction)+choices.length)%choices.length]??'All'
}
