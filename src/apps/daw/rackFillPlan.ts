import { meterMap } from './editorsMeter'
import { audioSources } from './editorsSources'
import { clamp, uid, type Note, type Pattern, type Project, type RackLoop } from './model'
import { resizePattern } from './project'
import { isRackHit, noteEnd, rackPeriod } from './rackLoops'
import { cell, rackNote } from './rackSteps'

export type Sequence={
  mode:'Manual'|'Fill every'|'Euclidean'
  length:number;count:number;rotation:number;manual:boolean[];loop:boolean
}
const wrap=(i:number,n:number)=>((i%n)+n)%n
export function initialFill(notes:Note[],pattern:Pattern,period?:number):Sequence{
  const length=clamp(Math.ceil(period||pattern.length),1,64)
  const manual=Array<boolean>(length).fill(false)
  for(const n of notes)if(!n.muted&&cell(n)<length)manual[cell(n)]=true
  return {mode:'Manual',length,count:manual.filter(Boolean).length||Math.max(1,Math.round(length/4)),rotation:0,manual,loop:true}
}
export function fillCells(s:Sequence):boolean[]{
  const {length,rotation,count}=s
  if(s.mode==='Euclidean'){
    // Anchor the shorter gap to the downbeat, as in FL's 5-in-14
    // Advanced Fill example (steps 1, 3, 6, 9 and 12).
    const hits=Array<boolean>(length).fill(false)
    for(let i=0;i<count;i++)hits[wrap(Math.floor(i*length/count)+rotation,length)]=true
    return hits
  }
  return Array.from({length},(_,i)=>{
    const j=wrap(i-rotation,length)
    return s.mode==='Manual'?!!s.manual[j]:!(j%Math.max(1,count))
  })
}
export function turnFill(s:Sequence,rotation:number){
  return {...s,rotation:wrap(rotation,s.length)}
}
export function paintFill(s:Sequence,index:number,active:boolean):Sequence {
  const manual=fillCells({...s,rotation:0})
  manual[wrap(index-s.rotation,s.length)]=active
  return {...s,mode:'Manual',manual,count:manual.filter(Boolean).length}
}
export function rollFill(s:Sequence):Sequence{
  const count=fillCells(s).filter(Boolean).length||Math.max(1,Math.round(s.length/4))
  const indices=Array.from({length:s.length},(_,i)=>i)
  for(let i=s.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1))
    const a=indices[i]!
    indices[i]=indices[j]!
    indices[j]=a
  }
  return {...s,mode:'Manual',count,manual:indices.map(i=>i<count)}
}

// Preserve graph-editor variations and repeats on retained steps. A moved
// step carries its own articulation, swing, velocity and pitch.
function makeCells(channel:string,source:Note[],s:Sequence,keep:boolean){
  const rows:Note[][]=Array.from({length:s.length},()=>[])
  for(const n of source)if(isRackHit(n)&&cell(n)<s.length)rows[cell(n)]!.push(n)
  return fillCells(s).flatMap((active,i)=>{
    if(!active&&!keep)return []
    const stored=rows[wrap(i-s.rotation,s.length)]!
    if(!stored.length)return active?[rackNote(channel,i)]:[]
    return stored.map(n=>{
      const note={...n,start:Math.max(0,n.start-cell(n))+i}
      if(active)delete note.muted
      else note.muted=true
      return note
    })
  })
}

export type FillDraft={pattern:Pattern;overwrites:Set<string>;rendered:boolean}
export function projectFill(p:Project,pattern:Pattern,changes:Map<string,Sequence>):FillDraft|string{
  const overwrites=new Set<string>()
  if(!changes.size)return {pattern,overwrites,rendered:false}
  if(audioSources(p).has(pattern.id))return 'Choose a note pattern before filling steps on this audio clip.'
  const known=new Set(p.channels.filter(c=>!c.audioClip).map(c=>c.id))
  const next:Pattern={...pattern,notes:[]}
  const originals=new Map<string,Note[]>()
  for(const [id,s] of changes){
    if(!known.has(id))return 'Select a channel from this pattern.'
    if(!Number.isInteger(s.length)||s.length<1||s.length>64||!Number.isInteger(s.count)||s.count<0||s.count>s.length||
      !Number.isInteger(s.rotation)||s.rotation<0||s.rotation>=s.length)return 'Choose a length from 1 to 64 steps and a valid hit count.'
    next.length=Math.max(next.length,s.length)
    originals.set(id,[])
  }
  for(const note of pattern.notes){
    const original=originals.get(note.channel)
    if(original){
      if(!isRackHit(note))overwrites.add(note.channel)
      original.push(note)
    }else next.notes.push(note)
  }
  const limit=p.patterns.reduce((total,a)=>a.id===pattern.id?total:total-a.notes.length,250000)
  const meter=meterMap(p,pattern.id)
  const loop:RackLoop=pattern.rackLoop?.enabled?{...pattern.rackLoop,points:{...pattern.rackLoop.points}}:
    {mode:'advanced',enabled:true,points:Object.fromEntries(p.channels.map(c=>[c.id,'off']))}
  let rendered=false
  const full='This fill exceeds the note limit. Shorten the pattern or reduce the number of steps.'
  for(const [id,s] of changes){
    const notes=makeCells(id,originals.get(id)!,s,!!p.keepSteps)
    if(next.notes.length+notes.length>limit)return full
    for(const n of notes)next.notes.push(n)
    const repeat=s.loop&&s.length<next.length&&notes.length>0
    // A custom period ends within the final occupied bar. Print the
    // repetitions when a sparse phrase extends beyond that bar, or when
    // enabling looping would overwrite an existing disabled rack setup.
    const print=repeat&&(rackPeriod(s.length,noteEnd(notes),meter)!==s.length||pattern.rackLoop?.enabled===false)
    loop.points[id]=repeat&&!print?s.length:'off'
    if(print){
      rendered=true
      const cycles=Math.ceil(next.length/s.length)
      if(cycles*notes.length>limit+notes.length)return full
      for(let i=1;i<cycles;i++){
        const groups=new Map<string,string>()
        for(const n of notes){
          const start=n.start+i*s.length
          if(start>=next.length)continue
          if(next.notes.length>=limit)return full
          const copy={...n,id:uid(),start}
          for(const key of ['rackStep','group'] as const){
            const old=n[key]
            if(old) {
              if(!groups.has(old))groups.set(old,uid())
              copy[key]=groups.get(old)
            }
          }
          next.notes.push(copy)
        }
      }
    }
  }
  if(pattern.rackLoop?.enabled||Object.values(loop.points).some(v=>v!=='off'))next.rackLoop=loop
  return {pattern:next,overwrites,rendered}
}

export function acceptFill(d:Project,next:Pattern){
  const a=d.patterns.find(a=>a.id===next.id)
  if(!a)return
  if(next.length!==a.length)resizePattern(d,a.id,next.length)
  a.notes=next.notes
  a.rackLoop=next.rackLoop
}
