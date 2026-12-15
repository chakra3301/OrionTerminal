import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeftRight, PaintBucket, X } from 'lucide-react'
import type { MenuItem, Popup } from './controls'
import { audioMacro, unusedChannels } from './editorsMacros'
import { edgeNames } from './samplerSettings'
import { rackGradient, rackRandom, sortRack, transposeRack, type RackOrder } from './rackArrange'
import { palette, type Project, type Channel, type Pattern } from './model'
import type { Edit } from './project'
import type { RackCommand } from './rackCommands'
import { ink } from './editorsPalette'

type Options={
  p:Project;a:Pattern;rows:Channel[];ids:string[];edit:Edit;report:(s:string)=>void;rename:Popup['rename']
  run:(cmd:RackCommand)=>void;select:(ids:string[])=>void;gradient:(ids:string[])=>void
}
export function rackMenu({p,a,rows,ids,edit,report,rename,run,select,gradient}:Options){
  const visible=new Set(rows.map(c=>c.id)),selected=new Set(ids)
  const active=rows.filter(c=>selected.has(c.id))
  const clips=active.filter(c=>c.voice==='sample'&&c.audioClip&&!c.slices)
  const disabled=!ids.length
  const apply=(patch:(row:Channel,i:number)=>void)=>edit(d=>{
    let n=0
    for(const row of d.channels)if(selected.has(row.id))patch(row,n++)
  })
  const transpose=(pattern?:string)=>rename({
    title:'Transpose selected · '+(pattern?'this pattern':'all patterns')+' · semitones',value:'0',save:value=>{
      const plan=transposeRack(p,selected,Number(value),pattern)
      if(typeof plan==='string')report(plan)
      else if(+value)edit(plan)
    },
  })
  const swing=(amount:number)=>{
    if(!Number.isFinite(amount)||amount<0||amount>100)return report('Swing mix must be between 0 and 100%.')
    apply(row=>{row.misc={...row.misc,swing:Math.round(128*amount/100)}})
  }
  const choose=(id:string[])=>id.length?select(id):report('No channels match this selection.')
  const order:RackOrder[]=['Color','Name','Track number','Type']
  const arrange:MenuItem[]=[
    {text:'Select',children:[
      {text:'All visible channels',hint:'⌘A',disabled:!visible.size,run:()=>run('selectAll')},
      {text:'Selected channel only',run:()=>run('selectNone')},
      {text:'Invert selection',run:()=>choose(rows.filter(c=>!selected.has(c.id)).map(c=>c.id))},
      {text:'With notes in this pattern',run:()=>{
        const used=new Set(a.notes.map(n=>n.channel))
        choose(rows.filter(c=>used.has(c.id)).map(c=>c.id))
      }},
      {text:'Unused channels',run:()=>choose(unusedChannels(p))},
    ]},
    {text:'Move selected up',disabled,hint:'⌥↑',run:()=>run('moveUp')},
    {text:'Move selected down',disabled,hint:'⌥↓',run:()=>run('moveDown')},
    {text:'Sort by',disabled:rows.length<2,hint:visible.size===p.channels.length?'':'Visible rows',children:order.map(by=>({
      text:by,run:()=>edit(d=>sortRack(d,visible,by)),
    }))},
    {text:'Color selected',disabled,children:[
      {text:ids.length===1?'Choose color…':'Gradient…',run:()=>gradient(ids)},
      {text:'Random',run:()=>{
        const colors=rackRandom(ids.length)
        apply((c,i)=>{c.color=colors[i]!})
      }},
      {text:'Match mixer tracks',disabled:!active.some(c=>p.inserts[c.insert]?.color),run:()=>apply(c=>{
        c.color=p.inserts[c.insert]?.color??c.color
      })},
    ]},
    {text:'Mute selected',disabled,run:()=>apply(c=>{c.muted=true;c.solo=false})},
    {text:'Unmute selected',disabled,run:()=>apply(c=>{c.muted=false})},
    {text:'Transpose selected',disabled,children:[
      {text:'All patterns…',run:()=>transpose()},
      {text:'Current pattern…',run:()=>transpose(a.id)},
    ]},
    {text:'Channel timing',disabled,children:[
      {text:'Swing mix',children:[
        ...[0,25,50,75,100].map(n=>({text:n+'%',checked:active.every(c=>(c.misc?.swing??128)===n*128/100),run:()=>swing(n)})),
        {text:'Custom…',run:()=>rename({title:'Swing mix · percent',value:String(Math.round((active[0]?.misc?.swing??128)*100/128)),save:s=>swing(Number(s.replace(/%$/,'')))})},
      ]},
      {text:'Truncate swing notes',children:[true,false].map(on=>({text:on?'On':'Off',checked:active.every(c=>!!c.misc?.truncate===on),
        run:()=>apply(c=>{c.misc={...c.misc,truncate:on}}),
      }))},
      {text:'Declicking',disabled:!clips.length,hint:'Audio clips',children:edgeNames.map((text,i)=>({
        text,checked:!!clips.length&&clips.every(c=>c.sampler?.declick===undefined&&c.sampler?.preEdge===i),run:()=>edit(d=>audioMacro(d,selected,i)),
      }))},
    ]},
  ]
  return arrange
}

export function RackGradient({ids,channels,close,edit}:{ids:string[];channels:Channel[];close:()=>void;edit:Edit}){
  const selected=new Set(ids)
  const rows=channels.filter(c=>selected.has(c.id))
  const [from,start]=useState(rows[0]?.color??palette[0]!)
  const [to,end]=useState(rows.at(-1)?.color??palette[2]!)
  const [solid,lock]=useState(rows.length===1)
  const [side,choose]=useState<'Start'|'End'>('Start')
  const colors=rackGradient(from,solid?from:to,rows.length)
  const ref=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const node=ref.current!
    node.showModal()
    return ()=>node.close()
  },[])
  return <dialog ref={ref} className="daw-note-props dw-rack-gradient" aria-label="Channel colors" onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <form onSubmit={e=>{
      e.preventDefault()
      edit(d=>{
        let i=0
        for(const c of d.channels)if(selected.has(c.id))c.color=colors[i++]!
      })
      close()
    }}>
      <header><PaintBucket size={14}/><b>Channel colors</b><span>{rows.length} selected</span><button title="Close" type="button" onClick={close}><X size={13}/></button></header>
      <section>
        <div className="dnp-row">
          <label>Start <input aria-label="Start color" type="color" onFocus={()=>choose('Start')} value={from} onChange={e=>start(e.target.value)}/></label>
          {rows.length>1&&<>
            <button type="button" title="Swap colors" disabled={solid} onClick={()=>{start(to);end(from)}}><ArrowLeftRight size={13}/></button>
            <label>End <input aria-label="End color" type="color" disabled={solid} onFocus={()=>choose('End')} value={to} onChange={e=>end(e.target.value)}/></label>
            <button type="button" aria-pressed={solid} onClick={()=>{choose('Start');lock(!solid)}}>Solid color</button>
          </>}
        </div>
        <div className="dw-rack-swatches">
          {!solid&&<button type="button" title="Switch endpoint" onClick={()=>choose(side==='Start'?'End':'Start')}>{side}</button>}
          {palette.map(t=><button type="button" key={t} style={{backgroundColor:t}} title={t} onClick={()=>side==='Start'?start(t):end(t)}/>)}
        </div>
        <div className="dw-rack-paint">{rows.map((row,i)=>
          <span key={row.id} style={{backgroundColor:colors[i],color:ink(colors[i]!)}}>{row.name}</span>)}</div>
      </section>
      <footer><button type="button" onClick={()=>{start(rows[0]!.color);end(rows.at(-1)!.color)}}>Reset</button>
        <button type="button" onClick={close}>Cancel</button><button type="submit" disabled={!rows.length}>Accept</button></footer>
    </form>
  </dialog>
}
