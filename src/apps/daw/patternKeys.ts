import type { Popup } from './controls'
import { meterMap } from './editorsMeter'
import { clamp, makePattern, stepsPerBar, uid, type Pattern, type Project } from './model'
import { copyPattern, removePattern } from './project'
import type { EditorSession, Transport } from './session'
import type { Windows } from './Windows'

export function barSeek(p:Project,position:number,forward:boolean) {
  const clock=meterMap(p)
  const here=clock.at(position)
  return forward?here.next:clock.at(here.start-1/1024).start
}

export function emptyPattern(p:Project,start:number) {
  const inUse=new Set([p,...p.alternates??[]].flatMap(r=>r.clips.map(c=>c.pattern)))
  return p.patterns.find((a,i)=>i>=start&&!a.notes.length&&!a.events?.length&&!inUse.has(a.id))
}

export function patternKey(e:KeyboardEvent,s:EditorSession,t:Transport,win:Windows,popup:Popup) {
  const mod=e.metaKey||e.ctrlKey
  const k=e.key.toLowerCase()
  if(e.altKey)return false
  const {project:p,pattern:a,edit,selectPattern}=s
  const at=p.patterns.indexOf(a)
  const choose=(index:number)=>{
    const pat=p.patterns[index]
    if(pat)selectPattern(pat.id)
    else if(index>=0&&index<1024){
      const fill=Array.from({length:index+1-p.patterns.length},(_,i)=>makePattern(p.patterns.length+i+1,stepsPerBar(p)))
      edit(d=>d.patterns.push(...fill))
      selectPattern(fill.at(-1)!.id)
    }
  }
  function rename(b:Pattern){
    popup.rename({title:'Pattern name',value:b.name,color:b.color,save:(name,color)=>edit(d=>{
      const row=d.patterns.find(t=>t.id===b.id)
      if(row)Object.assign(row,{name,color})
    })})
  }
  if(!mod&&e.code.startsWith('Numpad')){
    const key=e.code.slice(6)
    if(/^[1-9]$/.test(key))choose(+key-1)
    else if(key==='Add'||key==='Subtract')choose(at+(key==='Add'?1:-1))
    else if(key==='0'&&!e.shiftKey)t.seek(Math.min(t.total,t.step+1),s.mode)
    else if((key==='Multiply'||key==='Divide')&&(!t.stepEdit||t.playing)){
      const next=barSeek(p,t.step,key==='Multiply')
      t.seek(clamp(next,0,Math.max(0,s.mode==='song'?t.total:next)),'song')
    }else return false
  }else if(!mod&&k==='f2')rename(a)
  else if(k==='f4'){
    if(e.repeat)return true
    const old=emptyPattern(p,e.shiftKey?0:at+1)
    if(!old&&p.patterns.length>=1024)return true
    const pat=old??makePattern(p.patterns.length+1,stepsPerBar(p))
    if(!old)edit(d=>d.patterns.push(pat))
    selectPattern(pat.id)
    win.open('rack')
    if(!mod&&!e.shiftKey)rename(pat)
  }else if(mod&&e.shiftKey&&!['playlist','live'].includes(win.front??'')&&!win.front?.startsWith('piano')){
    if(k==='c'){
      if(e.repeat||p.patterns.length>=1024)return true
      const id=uid()
      edit(d=>{copyPattern(d,a,undefined,id)})
      selectPattern(id)
    }else if(k==='insert'){
      if(e.repeat||p.patterns.length>=1024)return true
      const pat=makePattern(p.patterns.length+1,stepsPerBar(p))
      edit(d=>d.patterns.splice(at,0,pat))
      selectPattern(pat.id)
    }else if(k==='delete'||k==='backspace'){
      if(e.repeat||p.patterns.length<=1)return true
      edit(d=>removePattern(d,a.id))
      selectPattern(p.patterns[at===0?1:at-1]!.id)
    }else if(k==='arrowup'||k==='arrowdown'){
      const to=at+(k==='arrowup'?-1:1)
      if(p.patterns[to])edit(d=>{d.patterns.splice(to,0,d.patterns.splice(at,1)[0]!)})
    }else return false
  }else return false
  return true
}
