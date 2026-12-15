import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronUp, Dices, Play, Square, X } from 'lucide-react'
import { DawAudio } from './audio'
import { drag } from './controls'
import { clamp, type Note, type Pattern, type Project } from './model'
import type { Edit } from './project'
import { acceptFill, fillCells, initialFill, paintFill, projectFill, rollFill, turnFill, type Sequence } from './rackFillPlan'
import './rackFill.css'

type Props={
  p:Project;pattern:Pattern;rows:Map<string,Note[]>;periods:Map<string,number>;first:string;close:()=>void
  stopTransport?:()=>void;recording?:boolean;edit:Edit
}

function NumberBox({label,value,min,max,set}:{label:string;value:number;min:number;max:number;set:(n:number)=>void}){
  const [draft,update]=useState(String(value))
  useLayoutEffect(()=>update(String(value)),[value])
  const change=(n:number)=>{
    if(!Number.isFinite(n))return
    const valid=clamp(Math.round(n),min,max)
    update(String(valid))
    if(valid!==value)set(valid)
  }
  return <label><b>{label}</b><span className="dw-fill-number">
    <input type="number" min={min} max={max} value={draft} aria-label={label}
      onFocus={e=>e.currentTarget.select()} onBlur={()=>change(+draft)}
      onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();change(+draft);e.currentTarget.blur()}}}
      onChange={e=>{
        const text=e.target.value
        update(text)
        if(text&&Number.isInteger(+text)&&+text>=min&&+text<=max)set(+text)
      }}
      onPointerDown={e=>{
        if(e.button!==0)return
        drag(e,(_,dy)=>{if(Math.abs(dy)>3)change(value-Math.round(dy/5))})
      }}/>
    <button type="button" aria-label={'Increase '+label} onClick={()=>change(value+1)}><ChevronUp size={10}/></button>
    <button type="button" aria-label={'Decrease '+label} onClick={()=>change(value-1)}><ChevronDown size={10}/></button>
  </span></label>
}

function StepRing({seq,beat,set}:{seq:Sequence;beat:number;set:(s:Sequence)=>void}){
  const cells=fillCells(seq)
  const angle=(n:number)=>n*Math.PI*2/cells.length
  const position=(i:number,r:number)=>[150+r*Math.sin(angle(i)),150-r*Math.cos(angle(i))] as const
  const radius=Math.min(11,340/cells.length)
  const hits=cells.flatMap((v,i)=>v?[position(i,105)]:[])
  const rotate=(n:number)=>set(turnFill(seq,n))
  return <div className="dw-fill-ring">
    <svg viewBox="0 0 300 300" aria-hidden="true">
      <circle cx="150" cy="150" r="133" fill="#1c303d31" stroke="#263641" strokeWidth="2"/>
      <circle cx="150" cy="150" r="132" fill="none" stroke="#27374548" strokeWidth="13"/>
      <polygon points={hits.map(p=>p.join(',')).join(' ')} stroke="#c5c6b6" fill="#aee09d0b" strokeWidth="1.3"/>
      {hits.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={3.2} fill="#abbac2"/>)}
      <path d="M144 61L150 55L156 61" fill="none" stroke="#d2d8dc" strokeWidth="3"/>
    </svg>
    {cells.map((on,i)=>{
      const [x,y]=position(i,133)
      return <button key={i} data-step={i} aria-label={'Step '+(i+1)} aria-pressed={on} title={'Step '+(i+1)}
        className={'dw-fill-cell'+(Math.floor(i/4)%2?' warm':'')+(beat===i?' playing':'')}
        style={{left:x/3+'%',top:y/3+'%',width:radius*2/3+'%'}}
        onClick={e=>{if(!e.detail)set(paintFill(seq,i,!on))}}
        onPointerDown={e=>{
          if(e.button!==0&&e.button!==2)return
          e.preventDefault()
          const active=e.button===0&&!on
          let next=paintFill(seq,i,active),last=i
          set(next)
          drag(e,(_x,_y,point)=>{
            const key=document.elementFromPoint(point.clientX,point.clientY)?.closest<HTMLElement>('[data-step]')?.dataset.step
            if(key===undefined||+key===last||+key>=seq.length)return
            last=+key
            next=paintFill(next,last,active)
            set(next)
          })
        }} onContextMenu={e=>e.preventDefault()}/>
    })}
    <div className="dw-fill-knob" role="slider" tabIndex={0} title="Rotate sequence · Drag vertically · Double-click to reset"
      aria-label="Rotation" aria-valuemin={0} aria-valuemax={seq.length-1} aria-valuenow={seq.rotation}
      onPointerDown={e=>{
        if(e.button!==0)return
        e.currentTarget.focus()
        drag(e,(dx,dy)=>rotate(seq.rotation+Math.round((dx-dy)/5)))
      }}
      onKeyDown={e=>{
        if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
        e.preventDefault()
        rotate(e.key==='Home'?0:e.key==='End'?seq.length-1:seq.rotation+(['ArrowUp','ArrowRight'].includes(e.key)?1:-1))
      }}
      onWheel={e=>{if(e.deltaY)rotate(seq.rotation-Math.sign(e.deltaY))}}
      onDoubleClick={()=>rotate(0)}>
      <i style={{transform:'rotate('+360*seq.rotation/seq.length+'deg)'}}/>
      <span>{seq.rotation?'+'+seq.rotation:'0'}</span>
    </div>
  </div>
}

export function RackFill({p,pattern,first,rows,periods,edit,close,stopTransport,recording}:Props){
  const [selected,choose]=useState(first)
  const [changes,change]=useState(new Map<string,Sequence>())
  const [solo,toggle]=useState(false)
  const [confirmed,confirm]=useState(false)
  const [playing,setPlaying]=useState(false)
  const [position,move]=useState(-1)
  const [warning,warn]=useState('')
  const dialog=useRef<HTMLDialogElement>(null)
  const audio=useRef<DawAudio|null>(null)
  const frame=useRef(0)
  const request=useRef(0)
  const seq=changes.get(selected)??initialFill(rows.get(selected)??[],pattern,periods.get(selected))
  const result=useMemo(()=>projectFill(p,pattern,changes),[p,pattern,changes])
  const score=typeof result==='string'?undefined:result
  const preview=useMemo(()=>{
    if(!score)return
    const channels=solo?p.channels.map(c=>({...c,muted:false,solo:c.id===selected})):p.channels
    return {...p,channels,patterns:[score.pattern],automation:[],clips:[],alternates:[]}
  },[p,score,solo,selected])
  const update=(next:Sequence)=>{
    confirm(false)
    change(new Map(changes).set(selected,next))
  }
  function stop(){
    request.current++
    cancelAnimationFrame(frame.current)
    audio.current?.stop()
    setPlaying(false)
    move(-1)
  }
  function play(){
    if(!preview||recording)return
    if(playing){stop();return}
    stopTransport?.()
    const engine=audio.current??=new DawAudio({externalMidi:false})
    const token=++request.current
    warn('')
    setPlaying(true)
    function tick(){
      if(token!==request.current)return
      if(!engine.playing()){
        if(engine.lastError)warn(engine.lastError)
        stop()
        return
      }
      move(Math.floor(engine.position()))
      frame.current=requestAnimationFrame(tick)
    }
    void engine.play(preview,'pattern',pattern.id,0,true,false).then(tick).catch(error=>{
      if(token!==request.current)return
      warn(error instanceof Error?error.message:'Unable to play this sequence.')
      stop()
    })
  }
  useLayoutEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>{
      node.close()
      ++request.current
      cancelAnimationFrame(frame.current)
      audio.current?.dispose()
      audio.current=null
    }
  },[])
  useEffect(()=>{
    if(!playing)return
    if(recording||!preview){stop();return}
    audio.current?.update(preview,'pattern',pattern.id,true,false)
  },[preview,playing,recording,pattern.id])
  const length=(n:number)=>update({...seq,length:n,count:Math.min(n,seq.count),rotation:seq.rotation%n})
  const mode=(name:Sequence['mode'])=>update({...seq,mode:name,manual:fillCells({...seq,rotation:0}),
    count:name==='Fill every'?Math.min(4,seq.length):name==='Manual'?fillCells(seq).filter(Boolean).length:seq.count||1})
  const candidates=p.channels.filter(c=>!c.audioClip)
  const message=typeof result==='string'?result:recording?'Finish recording before previewing or applying a fill.':warning
  const longer=score&&score.pattern.length>pattern.length
  const replace=score?.overwrites.size??0
  const beat=position<0||!seq.loop&&position>=seq.length?-1:position%seq.length
  const changed=changes.size>0
  const ready=changed&&score&&!recording&&(!replace||confirmed)
  function accept(){
    if(!ready||!score)return
    edit(d=>acceptFill(d,score.pattern))
    close()
  }
  return <dialog ref={dialog} className="daw-note-props dw-advanced-fill" aria-label="Advanced fill"
    onPointerDown={e=>e.stopPropagation()} onCancel={close} onKeyDown={e=>{
      e.stopPropagation()
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
      if(e.key===' '&&!e.repeat){e.preventDefault();play()}
      if(e.key==='Enter'&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();accept()}
    }}>
    <header><b>Advanced fill</b><span>{changed?changes.size+' edited':''}</span><button title="Close" onClick={close}><X size={14}/></button></header>
    <section>
      <div className="dw-fill-group">
        <div className="dw-fill-source"><b>Preview</b>
          <select aria-label="Fill channel" value={selected} onChange={e=>choose(e.target.value)}>
            {candidates.map(c=><option key={c.id} value={c.id}>{c.name}{changes.has(c.id)?' •':''}</option>)}
          </select>
        </div>
        <StepRing seq={seq} set={update} beat={beat}/>
      </div>
      <div className="dw-fill-controls">
        <button title="Stop preview" onClick={stop}><Square size={11} fill="currentColor"/></button>
        <button title="Play fill (Space)" aria-pressed={playing} onClick={play} disabled={!!recording||!preview}><Play size={13} fill="currentColor"/></button>
        <button className="dw-fill-solo" aria-pressed={solo} onClick={()=>toggle(!solo)}><i/>Solo</button>
        <button title="Randomize steps" onClick={()=>update(rollFill(seq))}><Dices size={17}/></button>
        <button title="Manual editing" aria-pressed={seq.mode==='Manual'} onClick={()=>mode('Manual')}><Check size={17}/></button>
      </div>
      <div className="dw-fill-group dw-fill-settings">
        <div className="dw-fill-source"><b>Sequence</b><button type="button" aria-pressed={seq.loop}
          title="Repeat this sequence to fill the pattern" onClick={()=>update({...seq,loop:!seq.loop})}>Loop</button></div>
        <label><b>Fill type</b><select aria-label="Fill type" value={seq.mode} onChange={e=>mode(e.target.value as Sequence['mode'])}>
          <option>Manual</option><option>Fill every</option><option>Euclidean</option>
        </select></label>
        <NumberBox label="Sequence length" value={seq.length} min={1} max={64} set={length}/>
        {seq.mode==='Manual'?<div className="dw-fill-total">Active steps <output>{fillCells(seq).filter(Boolean).length}</output></div>:
          <NumberBox label={seq.mode==='Fill every'?'Step interval':'Set step count'} value={seq.count} min={seq.mode==='Euclidean'?0:1} max={seq.length}
            set={count=>update({...seq,count})}/>}
      </div>
      {message?<p role="alert">{message}</p>:!!replace?
        <label className="dw-fill-warning"><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/>Replace Piano roll notes on {replace} {replace===1?'channel':'channels'}</label>:
        longer?<p>Extends this pattern to {score.pattern.length} steps.</p>:score?.rendered?<p>Long cycles will repeat as editable steps.</p>:null}
    </section>
    <footer>
      <button type="button" title="Reset channel" aria-label="Reset channel" disabled={!changes.has(selected)} onClick={()=>{
        const next=new Map(changes)
        next.delete(selected)
        change(next)
        confirm(false)
      }}>Reset</button>
      <button type="button" title="Reset all channels" aria-label="Reset all channels" disabled={!changed} onClick={()=>{change(new Map());confirm(false)}}>All</button>
      <button type="button" onClick={close}>Cancel</button>
      <button type="submit" disabled={!ready} onClick={accept}>Accept</button>
    </footer>
  </dialog>
}
