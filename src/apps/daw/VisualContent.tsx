import { useRef, useState } from 'react'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'
import { nativeLibrary } from './library'
import { Tool } from './controls'
import { readVisualMedia } from './visualMedia'
import { validVisual, vizName, type VisualMedia, type VisualPatch } from './visualizer'

type Props={patch:VisualPatch;apply:(p:VisualPatch,group?:string)=>void;message:(s:string)=>void;add:(kind:string,img?:number)=>void}
export function VisualContent({patch:p,apply,message,add}:Props){
  const input=useRef<HTMLInputElement>(null)
  const replace=useRef<number>(-1)
  const [index,choose]=useState(0)
  const at=Math.max(0,Math.min(index,p.media.length-1)),m=p.media[at]
  const current=useRef(p)
  current.current=p
  async function read(files:File[]){
    if(!files.length)return
    try{
      const items=[]
      for(const file of files)items.push(await readVisualMedia(file))
      const now=current.current,media=now.media.slice()
      if(replace.current<0)media.push(...items)
      else media[replace.current]=items[0]!
      const next={...now,media}
      if(!validVisual(next))throw Error('Keep up to 512 files within 72 MiB of embedded visuals.')
      const pos=replace.current<0?media.length-items.length:replace.current
      apply({...next,layers:now.layers.map((l,i)=>{
        if(now.media.length<media.length&&l.image>=now.media.length&&now.layers.slice(0,i).some(x=>x.buffer))
          return {...l,image:l.image+media.length-now.media.length}
        return vizName(l.app)==='Image'&&now.media.length===0?{...l,image:pos}:l
      })})
      choose(pos)
      message(items.length+' local '+(items.length===1?'file':'files')+' loaded.')
    }catch(e){message(e instanceof Error?e.message:'Cannot open this file.')}
  }
  const open=(index=-1)=>{
    replace.current=index
    input.current!.value=''
    input.current!.multiple=index<0
    input.current!.click()
  }
  const change=(fields:Partial<VisualMedia>)=>apply({...p,media:p.media.map((x,i)=>i===at?{...x,...fields}:x)})
  const remove=()=>{
    apply({...p,media:p.media.filter((_,i)=>i!==at),
      layers:p.layers.map(l=>l.image<at?l:{...l,image:l.image===at?-1:l.image-1})})
    choose(Math.max(0,at-1))
  }
  return <div className="dv-content">
    <div className="dv-group">
      <div className="dv-sub"><b>Images &amp; videos</b>
        <button className="dv-btn" onClick={()=>open()}>Add files</button>
        <Tool title="Relink selected media" disabled={!m} onClick={()=>open(at)}><RefreshCw size={12}/></Tool>
        <Tool title="Remove selected media" disabled={!m} onClick={remove}><Trash2 size={12}/></Tool>
        <Tool title="Add image layer" disabled={!m} onClick={()=>add('Image',at)}><Plus size={13}/></Tool>
      </div>
      <input hidden type="file" ref={input} accept=".mp4,.mov,.m4v,.webm,.png,.jpeg,.jpg,.webp,.gif,.avif" onChange={e=>void read(Array.from(e.target.files??[]))}/>
      <div className="dv-files" onDragOver={e=>{e.preventDefault();e.stopPropagation()}} onDrop={e=>{
        e.preventDefault();e.stopPropagation();replace.current=-1;void read(Array.from(e.dataTransfer.files))
      }}>
        {!p.media.length&&<span>Drop local pictures or video here</span>}
        {p.media.map((x,i)=><button aria-pressed={i===at} key={i} onClick={()=>choose(i)}>
          <span>{String(i+1).padStart(2,'0')}</span>{x.name}{!x.data&&<em>{x.embedded?'Template':x.factory&&nativeLibrary?'Local':'Relink'}</em>}
        </button>)}
      </div>
      {m?.data?.startsWith('data:video/')&&<div className="dv-sub">
        <label>Start <input type="number" min="0" max="86400" step=".1" value={m.start??0} onChange={e=>change({start:Math.min(86400,Math.max(0,Number(e.target.value)))})}/> s</label>
        <label>Speed <input type="number" min=".05" max="16" step=".05" value={m.rate??1} onChange={e=>change({rate:Math.max(.05,Math.min(16,Number(e.target.value)))})}/> ×</label>
        <label><input type="checkbox" checked={m.loop!==false} onChange={e=>change({loop:e.target.checked})}/> Loop</label>
      </div>}
      <small>Video audio stays muted. Orion projects embed media. FL projects reference filenames.</small>
    </div>
    <div className="dv-group">
      <div className="dv-sub"><b>Text</b>
        <button className="dv-btn" onClick={()=>add('TextDraw')}>Add text layer</button></div>
      <textarea aria-label="Visualizer text" spellCheck={false} value={p.text.join('\n')} onChange={e=>{
        const text=e.currentTarget.value.split('\n').slice(0,512).map(line=>line.slice(0,8192))
        apply({...p,text},'visual-text')
      }}/>
    </div>
  </div>
}
