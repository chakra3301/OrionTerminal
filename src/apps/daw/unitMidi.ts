import { inputWave, unitNotes, unitRate, type UnitDetails, type UnitSettings, type UnitTarget } from './unit'
import { unitCommand } from './unitTransport'
import { makePattern, type Note, type Project } from './model'
import { stepNote } from './project'

type Event=[frame:number,channel:number,pitch:number,velocity:number,id:number]
type Gate={note:Note;start:number}
const validEvent=(value:unknown,frames:number):value is Event=>{
  if(!Array.isArray(value)||value.length!==5||!value.every(Number.isInteger))return false
  const [frame,channel,pitch,velocity,id]=value
  return frame>=0&&frame<frames&&channel>=0&&channel<=15&&pitch>=0&&pitch<=127&&
    velocity>=0&&velocity<=127&&id>=-1&&id<=2147483647
}

// Plugin note IDs disambiguate overlapping unisons. Raw MIDI has no
// identity, so pair repeated keys in arrival order, separately per channel.
export function outputPattern(project:Project,target:string,title:string,events:unknown,frames:number,minimum:number) {
  if(!Array.isArray(events)||events.length>16384||!events.every(v=>validEvent(v,frames)))
    throw new Error('Invalid MIDI output from this plugin.')
  if(project.patterns.length>=1024||!project.channels.some(c=>c.id===target))
    throw new Error('Choose an available channel in a project with room for another pattern.')
  const steps=project.bpm/(15*unitRate)
  const pattern=makePattern(project.patterns.length+1,minimum)
  pattern.name=title.slice(0,150)
  const active=new Map<string,{queue:Gate[];index:number}>()
  for(const [frame,color,pitch,velocity,id] of [...events].sort((a,b)=>a[0]-b[0])){
    const key=color+':'+pitch+':'+id
    if(velocity){
      const note={...stepNote(target,frame*steps,pitch,(frames-frame)*steps,velocity/127),color}
      const held=active.get(key)??{queue:[],index:0}
      held.queue.push({note,start:frame})
      active.set(key,held)
      pattern.notes.push(note)
    }else{
      const held=active.get(key)
      if(!held)continue
      const first=held.queue[held.index++]!
      first.note.length=Math.max(1,frame-first.start)*steps
      if(held.index>=held.queue.length)active.delete(key)
    }
  }
  if(!pattern.notes.length)throw new Error('The plugin returned no notes. Check its MIDI output and source.')
  if(project.patterns.reduce((n,p)=>n+p.notes.length,pattern.notes.length)>250000)
    throw new Error('This take exceeds the project note limit.')
  const end=pattern.notes.reduce((n,v)=>Math.max(n,v.start+v.length),minimum)
  pattern.length=Math.max(minimum,Math.ceil(end-steps*.501))
  return pattern
}

export async function burnUnitMidi(target:UnitTarget,config:UnitSettings,details:UnitDetails,
  destination:string,signal:AbortSignal) {
  const {unit,preset,program,params,state,tail,source,pitch}=config
  if(!details.midiOutput)throw new Error('Choose a plugin with a MIDI output.')
  const bpm=target.project.bpm
  let frames=source==='test'?unitRate*2:Math.max(1,Math.round(target.pattern.length*15/bpm*unitRate))
  const padding=Math.round(tail*unitRate)
  let audio:Uint8Array|undefined
  signal.throwIfAborted()
  if(!details.midiOnly&&unit.kind!=='instrument'){
    if(source!=='sample'&&frames+padding>unitRate*180)throw new Error('Choose up to three minutes of input.')
    const blob=await inputWave(target,config)
    audio=new Uint8Array(await blob.arrayBuffer())
    frames=(audio.length-44)/4
  }
  signal.throwIfAborted()
  if(frames<1||frames+padding>unitRate*180)throw new Error('Choose up to three minutes of input including the tail.')
  const notes=details.midiInput?unitNotes(target,source,frames,pitch,config.midi):[]
  const [a,b]=crypto.getRandomValues(new Uint32Array(2))
  const job=(a!+4294967296*(b!&0x1fffff))||1
  const cancel=()=>{void unitCommand({op:'cancel',job}).catch(()=>{})}
  signal.addEventListener('abort',cancel,{once:true})
  try{
    const data=await unitCommand({op:'midi',job,id:unit.id,classIndex:unit.classIndex,preset,program,params,
      state,bpm,programChannel:config.midi?.channel,frames:frames+padding,notes},audio)
    signal.throwIfAborted()
    const {events}=JSON.parse(new TextDecoder().decode(data))
    return outputPattern(target.project,destination,'MIDI · '+unit.name,events,frames+padding,
      source==='test'||source==='sample'?1:target.pattern.length)
  }finally{
    signal.removeEventListener('abort',cancel)
  }
}
