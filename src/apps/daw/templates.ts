import { audioSources } from './editorsSources'
import { linkAudioTrack, linkInstrumentTrack } from './editorsLinks'
import type { Library } from './library'
import { emptyProject, makePattern, palette, stepsPerBar, uid, type Project, type Voice } from './model'
import { addChannel, newProject, stepNote } from './project'

export const basicTemplate='drums'
export interface TemplateInfo {
  id:string
  name:string
  group:string
  detail:string
  bpm?:number
  channels?:number
  tracks?:number
  strips?:{name:string;color:string}[]
  saved?:number
  libraryIndex?:number
}
const presets=[
  ['drums','Basic drums','Minimal','Kick, clap, closed hat and snare on separate inserts. A blank one-bar pattern.'],
  ['keys','Electric piano','Minimal','One linked instrument with four bars of empty score.'],
  ['sampler','Sampler','Minimal','One empty Sampler ready for a dropped sound.'],
  ['write','Songwriter','Production','Electric piano, sub, pluck and pad. Named sections, linked instruments, shared reverb and two audio tracks.'],
  ['waltz','Three-quarter time','Production','Piano, bass, pad and strings in 3/4. Four-bar patterns with a shared room send.'],
  ['house','House','Rhythm','A four-on-the-floor drum loop, linked bass, keys and pad. Drum bus and shared reverb.'],
  ['break','Breaks','Rhythm','Swung break with ghost hits, linked sub, piano and pluck. Drum bus and shared reverb.'],
  ['tracking','Multitrack recording','Utility','Eight audio tracks linked to named mixer inserts, a guide piano and a shared room send. No inputs armed.'],
] as const

// These are independent projects. Even the pattern and marker IDs are new
// each time. Keep the original Ctrl+N kit for the default template.
export function starter(id:string):Project {
  if(!presets.some(row=>row[0]===id))throw new Error('This template is unavailable.')
  const beat=id==='house'||id==='break'
  const p=id==='drums'||beat?newProject():emptyProject()
  p.triggerPatterns=true
  p.chaseNotes=false
  if(id==='drums')return p
  let row=0
  function instrument(voice:Voice,name:string) {
    const c=addChannel(p,voice,name)
    if(row)p.patterns.push(makePattern(row+1))
    const pat=p.patterns[row]!
    Object.assign(pat,{name,color:c.color,length:4*stepsPerBar(p)})
    linkInstrumentTrack(p,row++,c.insert,c.id,pat.id)
    return c
  }
  if(id==='keys'||id==='sampler') {
    instrument(id==='keys'?'keys':'sample',id==='keys'?'Electric piano':'Sampler')
    return p
  }
  p.bpm=id==='tracking'?120:id==='house'?124:id==='break'?92:id==='waltz'?96:110
  if(id==='waltz')p.signature={numerator:3,denominator:4}
  if(beat) {
    const pat=p.patterns[0]!,bars=id==='break'?2:1
    Object.assign(pat,{name:'Drums',length:bars*16,color:'#cd967c'})
    p.tracks={0:{name:pat.name,color:pat.color,pattern:pat.id}}
    p.channels.forEach((c,i)=>{
      c.rackGroup='Drums'
      Object.assign(p.inserts[c.insert]!,{group:'Drums',name:c.name,color:c.color,route:12})
      c.volume=[.91,.62,.58,.53][i]!
    })
    Object.assign(p.inserts[12]!,{name:'Drum bus',color:pat.color,separator:true,dock:'right'})
    function hit(i:number,at:number,v:number) {pat.notes.push(stepNote(p.channels[i]!.id,at,60,1,v))}
    if(id==='house'){
      for(const n of [0,4,8,12]){hit(0,n,.9);hit(2,n+2,.7)}
      for(const n of [4,12])hit(1,n,.82)
      hit(3,15,.26)
    }else{
      p.swing=.26
      for(const n of [0,6,10,16,23,26,30])hit(0,n,n===23?.54:.88)
      for(const n of [4,12,20,28])hit(3,n,.84)
      for(const n of [3,9,19,25,31])hit(3,n,.27)
      for(let i=0;i<32;i+=2)hit(2,i,i%4?.67:.4)
      for(const n of [7,15,29])hit(2,n,.34)
    }
    p.clips.push({id:uid(),pattern:pat.id,start:0,length:pat.length,track:row++})
    instrument('bass','Sub bass')
    instrument('keys','Electric piano')
    instrument(id==='house'?'pad':'pluck',id==='house'?'Pad':'Pluck')
  }else {
    instrument(id==='waltz'?'flkeys':'keys',id==='tracking'?'Guide piano':id==='waltz'?'Piano':'Electric piano')
    if(id!=='tracking'){
      instrument('bass','Sub bass')
      instrument(id==='waltz'?'pad':'pluck',id==='waltz'?'Atmosphere':'Pluck')
      const c=instrument('pad',id==='waltz'?'String pad':'Soft pad')
      c.attack=.22
      c.release=.92
    }
  }
  const labels=id==='tracking'?['Lead vocal','Double','Harmony L','Harmony R','Guitar','Bass','Keys','Room']:id==='write'?['Lead vocal','Harmony']:[]
  if(labels.length)p.autoCrossfade=true
  for(const label of labels) {
    const insert=row+1
    Object.assign(p.inserts[insert]!,{name:label,color:palette[row%palette.length],group:'Recording',separator:row===p.channels.length})
    linkAudioTrack(p,row++,insert)
  }
  for(const c of p.channels)if(['keys','flkeys','pad','pluck'].includes(c.voice)){
    c.volume=.65
    p.inserts[c.insert]!.sends=[{insert:13,amount:c.voice==='pad'?.22:.14}]
  }
  Object.assign(p.inserts[13]!,{name:'Room',color:'#86b8bf',separator:true,dock:'right'})
  p.inserts[13]!.effects[0]={type:'reverb',amount:.38,mix:1,enabled:true}
  if(id==='write')p.markers=['Intro','Verse 1','Chorus','Verse 2','Chorus','Bridge','Chorus','Outro'].map((name,i)=>({
    name,id:uid(),step:(i?8*i-4:0)*stepsPerBar(p),color:palette[name==='Chorus'?3:name.startsWith('Verse')?1:i]!,
  }))
  return p
}

// Preserve instrument/track assignments and audio sources. Clearing the
// source's single trigger would make a sample disappear from the picker.
export function templateSnapshot(source:Project,clearScore:boolean):Project {
  const p=structuredClone(source)
  p.name='Untitled'
  if(clearScore){
    const sources=audioSources(p)
    for(const pat of p.patterns){
      if(!sources.has(pat.id))pat.notes=[]
      delete pat.events
    }
    for(const arrangement of [p,...p.alternates??[]]){
      arrangement.clips=[]
      arrangement.automation=[]
    }
  }
  return p
}

export function summarize(p:Project) {
  const strips:NonNullable<TemplateInfo['strips']>=[]
  const linked=new Set<number>(p.channels.map(c=>c.insert))
  for(const t of Object.values(p.tracks??{}))if(t.insert)linked.add(t.insert)
  for(const [i,bus] of p.inserts.entries()) {
    if(!i||(!linked.has(i)&&!bus.effects.some(Boolean)&&bus.name==='Insert '+i))continue
    const c=p.channels.find(item=>item.insert===i)
    strips.push({name:bus.name==='Insert '+i&&c?c.name:bus.name,color:bus.color??c?.color??'#7f939d'})
    if(strips.length===12)break
  }
  return {bpm:p.bpm,channels:p.channels.length,tracks:Object.keys(p.tracks??{}).length,strips}
}
export function builtInTemplates():TemplateInfo[] {
  return presets.map(([id,name,group,detail])=>({id,name,group,detail,...summarize(starter(id))}))
}
export function libraryTemplates(library?:Library):TemplateInfo[]{
  if(!library)return []
  const root=/(?:^|[\\/])templates?$/i.test(library.root||library.name)
  const entries:TemplateInfo[]=[]
  for(const [i,file] of library.entries.entries()){
    if(!/\.(?:flp|oriondaw)$/i.test(file.name))continue
    const path=file.relative.replaceAll('\\','/')
    if(!root&&!/(?:^|\/)templates?\//i.test(path))continue
    const sub=path.replace(/^.*?\btemplates?\//i,'').split('/').slice(0,-1).join(' / ')
    entries.push({libraryIndex:i,id:'lib-'+i,group:'Library',name:file.name.replace(/\.[^.]+$/,''),
      detail:[library.name,sub,file.name].filter(Boolean).join(' / ')})
  }
  return entries.sort((a,b)=>a.detail.localeCompare(b.detail,undefined,{numeric:true}))
}
