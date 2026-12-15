import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Lock, Play, Plus, Unlock } from 'lucide-react'
import { drag } from './controls'
import { clamp, type Note } from './model'
import { noteName } from './editorsTimeline'
import { colors } from './editorsParameters'
import { chordName } from './editorsHarmony'
import { chordVoices, maxBlocks, resizeChord, type Block, type Harmony } from './editorsProgression'

type Props={
  s:Harmony;relative:boolean;times:number[];beat:number;unit:number;zoom:number
  melody:Note[];selected:number[];color:number
  zoomTo:(z:number)=>void;choose:(i:number,multi?:boolean)=>void;alternates:(i:number)=>void
  edit:(blocks:Block[],group?:string)=>void;invert:(i:number,delta:number)=>void
  play:(i:number)=>void;add:()=>void;pass:(i:number)=>void;transpose:(i:number,delta:number)=>void
}

export function ChordViewer(p:Props) {
  const {s,times,selected,zoom,beat,unit,relative}=p
  const [drop,at]=useState<number>()
  const view=useRef<HTMLDivElement>(null)
  const voices=useMemo(()=>chordVoices(s),[s])
  const range=voices.flatMap(v=>v.bass===undefined?v.main:[v.bass,...v.main])
  const low=Math.max(0,Math.min(...range,s.octave*12)-3)
  const high=Math.min(127,Math.max(...range,s.octave*12+12)+3)
  const height=100/(high-low+1)
  const total=times.at(-1)!-times[0]!
  const change=(index:number,block:Block)=>{
    const next=s.blocks.slice()
    next[index]=block
    p.edit(next)
  }
  const swap=(a:number,b:number)=>{
    const next=s.blocks.slice()
    ;[next[a],next[b]]=[next[b]!,next[a]!]
    p.edit(next)
    p.choose(b)
  }
  return <div ref={view} className="daw-harmony-track" onWheel={e=>{
    const hovered=(e.target as Element).closest<HTMLElement>('[data-harmony-index]')
    const index=hovered&&Number(hovered.dataset.harmonyIndex)
    if(e.ctrlKey||e.metaKey)p.zoomTo(clamp(zoom-Math.sign(e.deltaY)*.25,1,4))
    else if(e.shiftKey&&index!=null)p.invert(index,-Math.sign(e.deltaY))
    else if(e.altKey&&index!=null)p.transpose(index,-Math.sign(e.deltaY))
    else if(Math.abs(e.deltaY)>Math.abs(e.deltaX))e.currentTarget.scrollLeft+=e.deltaY
  }}>
    {s.blocks.map((b,i)=>{
      const selectedHere=selected.includes(i)
      const v=voices[i]!,from=times[i]!,to=times[i+1]!
      const title=chordName(b,relative?s:undefined)
      const notes=v.bass===undefined?v.main:[v.bass,...v.main]
      const label='Chord '+(i+1)+' · '+title
      return <div key={i} data-harmony-index={i} className={'daw-harmony-block'+(selectedHere?' active':'')+(i===drop?' swap':'')}
        role="group" aria-label={label} style={{width:'calc((100% - 30px) * '+(b.length*zoom/total)+')'}}
        onContextMenu={e=>{
          e.preventDefault()
          if(e.altKey)p.play(i)
          else if(e.metaKey||e.ctrlKey)p.zoomTo(1)
          else p.alternates(i)
        }}>
        <div className="daw-harmony-top">
          <button title={(b.locked?'Unlock ':'Lock ')+label} aria-pressed={!!b.locked} onClick={()=>change(i,{...b,locked:!b.locked})}>
            {b.locked?<Lock size={11}/>:<Unlock size={11}/>}
          </button>
          <button title={'Preview '+label} onClick={()=>p.play(i)}><Play size={10} fill="currentColor"/></button>
          <button title="Invert down" onClick={()=>p.invert(i,-1)}><ArrowDown size={12}/></button>
          <button title="Invert up" onClick={()=>p.invert(i,1)}><ArrowUp size={12}/></button>
        </div>
        <button className="daw-harmony-pitches" aria-pressed={selectedHere} aria-label={label}
          title={'Drag to swap · Double-click for alternatives · Shift-double-click adds a passing chord · Alt-right-click to preview'}
          onKeyDown={e=>{
            if(e.key==='Enter'||e.key===' ') {
              e.stopPropagation()
              p.choose(i,e.ctrlKey||e.metaKey)
            }
          }}
          onPointerDown={e=>{
            if(e.button!==0)return
            const multi=e.metaKey||e.ctrlKey
            p.choose(i,multi)
            let hover=i
            drag(e,(_x,_y,ev)=>{
              const hit=document.elementFromPoint(ev.clientX,ev.clientY)?.closest<HTMLElement>('[data-harmony-index]')
              if(!hit||!view.current?.contains(hit))return
              const over=Number(hit.dataset.harmonyIndex)
              if(over===hover)return
              hover=over
              if(multi)p.choose(hover,true)
              else at(hover===i?undefined:hover)
            },()=>{
              at(undefined)
              if(hover!==i&&!multi)swap(i,hover)
            })
          }} onDoubleClick={e=>e.shiftKey?p.pass(i):p.alternates(i)}>
          <strong>{title}</strong>
          <span className="daw-harmony-lines" style={{backgroundSize:'100% '+(height*12)+'%'}}>
            {p.melody.slice(0,350).map((n,j)=>n.start<to&&n.start+n.length>from&&n.pitch<=high&&n.pitch>=low&&
              <i key={'m'+j} className="melody" style={{
                top:(high-n.pitch)*height+'%',height:height+'%',left:Math.max(0,(n.start-from)/b.length*100)+'%',
                width:(Math.min(to,n.start+n.length)-Math.max(from,n.start))*100/b.length+'%',
              }}/>)}
            {notes.map((pitch,j)=><i key={j} className={v.bass!==undefined&&!j?'bass':''} style={{
              top:(high-pitch)*height+'%',height:height+'%',
              backgroundColor:v.bass!==undefined&&!j?'#f6b66e':colors[b.color??p.color],
            }}/>)}
          </span>
          <small>{notes.slice(0,6).map(n=>noteName(n)).join(' ')||'Rest'}</small>
        </button>
        <button className="daw-harmony-bottom" title="Show alternatives" onClick={()=>p.alternates(i)}>
          {Number((b.length/beat).toFixed(2))} bt <ChevronDown size={11}/>
        </button>
        <span className="daw-harmony-resize" title="Drag length · Hold Shift to keep next chord end · Alt for free length"
          onPointerDown={e=>{
            if(e.button!==0)return
            const width=e.currentTarget.parentElement!.getBoundingClientRect().width
            const group='resize-'+e.timeStamp
            p.choose(i)
            drag(e,(dx,_y,ev)=>p.edit(resizeChord(s.blocks,i,dx*b.length/width,ev.altKey?0:unit,ev.shiftKey),group))
          }}/>
      </div>
    })}
    <button className="daw-harmony-add" title="Append chord" onClick={p.add} disabled={s.blocks.length>=maxBlocks}>
      <Plus size={15}/>
    </button>
  </div>
}
