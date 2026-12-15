import { useLayoutEffect, useRef, useState } from 'react'
import { Scissors, X } from 'lucide-react'
import { clamp, type Channel } from './model'
import type { Edit } from './project'

type Cut={id:string;cut:number;cutBy:number}
export const cutRows=(channels:Channel[])=>channels.map(c=>({id:c.id,cut:c.sampler?.cut??0,cutBy:c.sampler?.cutBy??0}))
export function routeCut(rows:Cut[],source:string,target:string) {
  const output=rows.find(r=>r.id===source)
  if(!output||!rows.some(r=>r.id===target))return
  const occupied=new Set(rows.flatMap(r=>[r.cut,r.cutBy]))
  let group=output.cut
  if(!group)while(++group<=99&&occupied.has(group))continue
  if(group>99)return
  return rows.map(r=>({...r,cut:r.id===source?group:r.cut,cutBy:r.id===target?group:r.cutBy}))
}
export function cutEdit(rows:Cut[],channels:Channel[]) {
  const assignments=new Map(rows.map(r=>[r.id,r]))
  for(const c of channels) {
    const row=assignments.get(c.id)
    if(!row||row.cut===(c.sampler?.cut??0)&&row.cutBy===(c.sampler?.cutBy??0))continue
    c.sampler={...c.sampler,cut:row.cut,cutBy:row.cutBy}
  }
}

export function CutGroups({channels,source,close,edit}:{
  channels:Channel[];source:Channel;close:()=>void;edit:Edit
}) {
  const [rows,update]=useState(()=>cutRows(channels))
  const [warning,warn]=useState('')
  const [id,choose]=useState(source.id)
  const [query,filter]=useState('')
  const self=rows.find(c=>c.id===id)!
  const selected=channels.find(c=>c.id===id)!
  const dialog=useRef<HTMLDialogElement>(null)
  useLayoutEffect(()=>{
    const node=dialog.current!
    node.showModal()
    return ()=>node.close()
  },[])
  function change(row:Cut,patch:Partial<Cut>) {
    warn('')
    update(rows.map(r=>r.id===row.id?{...r,...patch}:r))
  }
  function cut(target:string) {
    const next=routeCut(rows,id,target)
    if(!next)return warn('All 99 groups are in use. Choose a group in the Cut column.')
    warn('')
    update(next)
  }
  const linked=rows.reduce((count,r)=>count+(self.cut&&r.cutBy===self.cut?1:0),0)
  return <dialog ref={dialog} className="daw-note-props daw-cut" aria-label="Channel cut groups" onCancel={close}
    onPointerDown={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()}>
    <form onSubmit={e=>{e.preventDefault();edit(d=>cutEdit(rows,d.channels));close()}}>
      <header><Scissors size={14}/><b>Channel cut groups</b><span/><button type="button" title="Close" onClick={close}><X size={13}/></button></header>
      <section>
        <p>Triggering a channel stops voices whose Cut by number matches its Cut group. Zero turns a group off.</p>
        <div className="cut-source">
          <select value={id} aria-label="Cut source" onChange={e=>choose(e.target.value)}>
            {channels.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button type="button" onClick={()=>cut(id)}>Cut itself</button>
          <button type="button" onClick={()=>change(self,{cut:0,cutBy:0})}>Unlink</button>
        </div>
        <div className="cut-row">
          <input aria-label="Find channel" value={query} onChange={e=>filter(e.target.value)} placeholder="Find channel"/>
          <span>Cut</span><span>Cut by</span><span>Route</span>
        </div>
        <div className="cut-table">
          {rows.map((r,i)=>{
            const c=channels[i]!
            if(!c.name.toLowerCase().includes(query.trim().toLowerCase()))return null
            const active=!!self.cut&&self.cut===r.cutBy
            const action=active?'Unlink':'Cut'
            return <div className="cut-row" key={r.id}>
              <button type="button" title={'Select '+c.name} aria-pressed={r.id===id} style={{borderLeftColor:c.color}}
                onClick={()=>choose(c.id)}>{c.name}</button>
              {(['cut','cutBy'] as const).map(key=><input type="number" min="0" max="99" step="1" value={r[key]}
                key={key} aria-label={c.name+(key==='cut'?' cut':' cut by')} onFocus={e=>e.currentTarget.select()}
                onChange={e=>change(r,{[key]:clamp(Math.round(+e.target.value),0,99)})}/>)}
              <button type="button" aria-pressed={active} title={action+' '+c.name+' with '+selected.name}
                onClick={()=>active?change(r,{cutBy:0}):cut(r.id)}>{action}</button>
            </div>
          })}
        </div>
        <p>{warning||selected.name+' · '+linked+' linked '+(linked===1?'channel':'channels')}</p>
      </section>
      <footer><button type="button" onClick={close}>Cancel</button><button type="submit">Accept</button></footer>
    </form>
  </dialog>
}
