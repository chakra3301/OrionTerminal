import { unitCommand as command } from './unitTransport'
export { unitCommand, unitRequest } from './unitTransport'
import { compileScore, pcm16 } from './audioPlan'
import { renderWav } from './audio'
import { clamp, emptyProject, makeChannel, makePattern, type Project, type Channel, type Pattern } from './model'
import { addChannel, stepNote } from './project'
import { nativeExpression, type NativeMidi } from './unitNative'

export type Unit = {
  id:string; name:string; kind:'instrument'|'musicEffect'|'effect'|'unknown'; version:string; v3:boolean; gm:boolean
  format?:'VST3'|'CLAP'; classIndex?:number
}
export type Parameter = {
  id:number; name:string; unit:string; initial:number; min:number; max:number; value:number
  integer:boolean; log:boolean; choices?:string[]
}
export type UnitDetails = {
  latency?:number
  precision?:32|64
  vstId?:string;classKey?:string
  inputs?:UnitBus[]; outputs?:UnitBus[]
  parameters:Parameter[]; presets:{id:number;name:string}[]
  midiInput?:boolean; midiOutput?:boolean; midiOnly?:boolean
  kind?:'instrument'|'effect'; name?:string; classes?:{id:number;name:string}[]
}
export type UnitBus={name:string;channels:number}
export type UnitInput = 'channel'|'pattern'|'sample'|'test'
export type UnitPatch = {preset?:number; program?:number; params:[number,number][];state?:string;midi?:NativeMidi;fixedBlock?:number}
export type UnitNote = [number,number,number,number]|[number,number,number,number,number,number,number]
export type UnitSettings = UnitPatch & {unit:Unit; source:UnitInput; tail:number; pitch:number}
export type UnitTarget = {project:Project; pattern:Pattern; channel:Channel}
export const unitRate=44100
const maxFrames=unitRate*180

async function metadata<T>(header:unknown):Promise<T> {
  const bytes=await command(header)
  return JSON.parse(new TextDecoder().decode(bytes))
}

export async function scanUnits() {
  const {units}=await metadata<{units:Unit[]}>({op:'list'})
  return units.sort((a,b)=>Number(b.gm)-Number(a.gm)||a.name.localeCompare(b.name))
}

export function inspectUnit(unit:Unit,preset?:number,state?:string,externalPreset?:boolean) {
  return metadata<UnitDetails>({op:'inspect',id:unit.id,classIndex:unit.classIndex,preset,state,externalPreset})
}

export function toSlider(p:Parameter,v:number) {
  return p.log ? Math.log(v/p.min)/Math.log(p.max/p.min) : (v-p.min)/(p.max-p.min)
}

export function fromSlider(p:Parameter,n:number) {
  const value=p.log?p.min*(p.max/p.min)**n:p.min+(p.max-p.min)*n
  return clamp(p.integer?Math.round(value):value,p.min,p.max)
}

export function readValue(p:Parameter,v:number) {
  if(p.choices?.[v-p.min])return p.choices[v-p.min]!
  const value=Number(v.toPrecision(5))
  return value+(p.unit?(p.unit.startsWith(':')?'':' ')+p.unit:'')
}

export function unitNotes({project,pattern,channel}:UnitTarget,source:UnitInput,frames:number,pitch:number,midi?:NativeMidi):UnitNote[] {
  if(source==='test'){
    const end=Math.min(frames,Math.round(unitRate*.85))
    return [midi?[0,end,pitch,107,...nativeExpression(midi)]:[0,end,pitch,107]]
  }
  const score=compileScore(project,'pattern',pattern.id)
  const entries=score.patterns.get(pattern.id)?.entries??[]
  const solo=project.channels.some(c=>c.solo)
  const notes:UnitNote[]=[]
  for(const item of entries) {
    const sourceChannel=score.channels.get(item.note.channel)
    if(!sourceChannel||(source==='pattern' ? sourceChannel.muted || (solo&&!sourceChannel.solo) : sourceChannel.id!==channel.id))continue
    const start=Math.round(item.at*score.seconds*unitRate)
    if(start>=frames)continue
    const end=clamp(Math.round((item.at+item.note.length)*score.seconds*unitRate),start+1,frames)
    const velocity=clamp(Math.round(item.note.velocity*127),1,127)
    notes.push(midi?[start,end,item.note.pitch,velocity,...nativeExpression(midi,item.note)]:[start,end,item.note.pitch,velocity])
    if(notes.length>8192)throw new Error('Use a pattern with up to 8,192 notes.')
  }
  return notes
}

function checkFrames(frames:number) {
  if(frames<1||frames>maxFrames||!Number.isSafeInteger(frames))throw new Error('Choose up to three minutes of audio including the tail.')
}

async function sampleAudio(channel:Channel) {
  const url=channel.sample
  if(!url || !/^data:[^,]*;base64,/i.test(url))throw new Error('Choose a sampler channel with an embedded sample.')
  const binary=atob(url.slice(url.indexOf(',')+1))
  const bytes=Uint8Array.from(binary,x=>x.charCodeAt(0))
  const context=new OfflineAudioContext(2,1,unitRate)
  const decoded=await context.decodeAudioData(bytes.buffer)
  const first=clamp(Math.round((channel.sampleStart??0)*decoded.length),0,decoded.length-1)
  const last=clamp(Math.round((channel.sampleEnd??1)*decoded.length),first+1,decoded.length)
  checkFrames(last-first)
  const left=decoded.getChannelData(0).slice(first,last)
  const right=decoded.numberOfChannels>1?decoded.getChannelData(1).slice(first,last):left
  const sides=left===right?[left]:[left,right]
  if(channel.reverse)for(const side of sides)side.reverse()
  if(channel.normalize) {
    let peak=0
    for(const side of sides)for(const value of side)peak=Math.max(peak,Math.abs(value))
    if(peak>1e-6)for(const side of sides)for(let i=0;i<side.length;i++)side[i]=side[i]!/peak
  }
  return pcm16(left,right,unitRate)
}

export async function inputWave(target:UnitTarget,config:UnitSettings) {
  const {channel,pattern,project}=target
  if(config.source==='sample')return sampleAudio(channel)
  if(config.source==='test') {
    const test=emptyProject()
    test.bpm=120
    const c=makeChannel('keys','Test',1)
    test.channels=[c]
    const a=test.patterns[0]!
    a.notes=[stepNote(c.id,0,config.pitch,6,1)]
    return renderWav(test,'pattern',a.id)
  }
  const p=config.source==='channel'?{...project,channels:[{...channel,solo:false,muted:false}]}:project
  return renderWav(p,'pattern',pattern.id)
}

export function unitStats(wav:ArrayBuffer) {
  const samples=new Int16Array(wav,44)
  const frames=samples.length/2
  const peaks=new Array<number>(512).fill(0)
  let peak=0
  for(let i=0;i<samples.length;i+=2) {
    const v=Math.max(Math.abs(samples[i]!),Math.abs(samples[i+1]!))/32768
    const bin=Math.floor(i*512/samples.length)
    if(v>peaks[bin]!)peaks[bin]=v
    if(v>peak)peak=v
  }
  return {peaks,peak,duration:frames/unitRate}
}

export async function renderUnit(target:UnitTarget,config:UnitSettings) {
  const {source,unit,preset,program,params,pitch,tail}=config
  if(unit.kind==='unknown')throw new Error('Open a plugin before rendering.')
  let frames=source==='test'?unitRate*2:Math.max(1,Math.round(target.pattern.length*15/target.project.bpm*unitRate))
  const padding=Math.round(tail*unitRate)
  if(source!=='sample')checkFrames(frames+padding)
  let audio:Uint8Array|undefined
  if(unit.kind!=='instrument') {
    const blob=await inputWave(target,config)
    audio=new Uint8Array(await blob.arrayBuffer())
    frames=(audio.length-44)/4
    checkFrames(frames+padding)
  }
  const notes=unit.kind==='effect'?undefined:unitNotes(target,source,frames,pitch,config.midi)
  if(unit.kind==='instrument'&&!notes?.length)throw new Error('No notes in this source. Try Test note or choose a different pattern.')
  const header={op:'render',id:unit.id,classIndex:unit.classIndex,bpm:target.project.bpm,preset,program,params,state:config.state,
    fixedBlock:config.fixedBlock,programChannel:config.midi?.channel,frames:frames+padding,notes}
  const wav=await command(header,audio)
  if(wav.byteLength!==44+(frames+padding)*4)throw new Error('Incomplete plugin render.')
  return {wav,dry:audio,...unitStats(wav)}
}

// Use a fresh instance per root and dynamic. No previous note's release,
// sustain state or overlapping delay tail is written into the next sample.
export async function renderUnitKey(patch:UnitPatch,unit:Unit,bpm:number,pitch:number,velocity:number,
  gate:number,frames:number,signal:AbortSignal) {
  checkFrames(frames)
  signal.throwIfAborted()
  if(unit.kind!=='instrument')throw new Error('Select a native instrument to capture a patch.')
  const [low,high]=crypto.getRandomValues(new Uint32Array(2))
  const job=(low!+4294967296*(high!&0x1fffff))||1
  const cancel=()=>{void command({op:'cancel',job}).catch(()=>{})}
  signal.addEventListener('abort',cancel,{once:true})
  try{
    const wav=await command({op:'render',job,id:unit.id,classIndex:unit.classIndex,bpm,preset:patch.preset,program:unit.gm?patch.program:undefined,
      params:patch.params,state:patch.state,fixedBlock:patch.fixedBlock,programChannel:patch.midi?.channel,frames,
      notes:[patch.midi?[0,gate,pitch,velocity,...nativeExpression(patch.midi)]:[0,gate,pitch,velocity]]})
    signal.throwIfAborted()
    if(wav.byteLength!==44+frames*4)throw new Error('Incomplete plugin sample.')
    return new Int16Array(wav,44)
  } finally {
    signal.removeEventListener('abort',cancel)
  }
}

export type UnitResult=Awaited<ReturnType<typeof renderUnit>>

export function addUnitRender(project:Project,sample:{sample:string;duration:number;peaks:number[]},name:string,id:string,patternId?:string) {
  const c=addChannel(project,'sample',name)
  Object.assign(c,sample,{id,source:name+'.wav',volume:1,attack:0,release:.006,cutoff:20000})
  if(!patternId)return
  c.sampler={mode:'stretch',sourceBpm:project.bpm}
  const steps=Math.max(1/24,sample.duration*project.bpm/15)
  const a=makePattern(project.patterns.length+1,Math.ceil(steps-1e-8))
  Object.assign(a,{name,id:patternId,color:c.color})
  a.notes.push(stepNote(id,0,60,steps,1))
  project.patterns.push(a)
}

export const programs=[
  'Grand piano','Bright piano','Electric grand','Honky-tonk','Electric piano 1','Electric piano 2','Harpsichord','Clavinet',
  'Celesta','Glockenspiel','Music box','Vibraphone','Marimba','Xylophone','Tubular bells','Dulcimer',
  'Drawbar organ','Percussive organ','Rock organ','Church organ','Reed organ','Accordion','Harmonica','Tango accordion',
  'Nylon guitar','Steel guitar','Jazz guitar','Clean guitar','Muted guitar','Overdrive guitar','Distortion guitar','Harmonics',
  'Upright bass','Finger bass','Pick bass','Fretless bass','Slap bass 1','Slap bass 2','Synth bass 1','Synth bass 2',
  'Violin','Viola','Cello','Contrabass','Tremolo strings','Pizzicato','Harp','Timpani',
  'Strings 1','Strings 2','Synth strings 1','Synth strings 2','Choir','Voice','Synth voice','Orchestra hit',
  'Trumpet','Trombone','Tuba','Muted trumpet','French horn','Brass','Synth brass 1','Synth brass 2',
  'Soprano sax','Alto sax','Tenor sax','Baritone sax','Oboe','English horn','Bassoon','Clarinet',
  'Piccolo','Flute','Recorder','Pan flute','Blown bottle','Shakuhachi','Whistle','Ocarina',
  'Square','Saw','Calliope','Chiff','Charang','Solo voice','Fifths','Bass and lead',
  'New age','Warm pad','Polysynth','Choir pad','Bowed glass','Metallic pad','Halo','Sweep',
  'Rain','Soundtrack','Crystal','Atmosphere','Brightness','Goblins','Echoes','Sci-fi',
  'Sitar','Banjo','Shamisen','Koto','Kalimba','Bagpipes','Fiddle','Shanai',
  'Tinkle bell','Agogo','Steel drums','Woodblock','Taiko','Melodic tom','Synth drum','Reverse cymbal',
  'Guitar frets','Breath','Seashore','Birds','Telephone','Helicopter','Applause','Gunshot',
]
