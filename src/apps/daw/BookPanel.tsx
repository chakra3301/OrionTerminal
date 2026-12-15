import { useMemo, useRef, useState, type MouseEvent } from 'react'
import { Bold, Check, ChevronLeft, ChevronRight, Copy, Eye, Italic, Minus, Pencil, Plus, Underline } from 'lucide-react'
import { Light, Tool, usePopup } from './controls'
import { boldStyle, editRich, italicStyle, richText, toggleStyle, underlineStyle } from './bookRichText'
import { newBook, pageLimit, setPageText, type BookState, type NoteBookType } from './notebook'
import { clamp, uid, type Effect } from './model'
import './bookPanel.css'

type Props={
  type:NoteBookType
  book?:BookState
  patch:(values:Partial<Effect>,group?:string)=>void
  page?:number
  set?:(value:number,group?:string)=>void
  menu?:(e:MouseEvent)=>void
}
function HtmlPanel({book,change}:{book:BookState;change:(a:string)=>void}){
  const input=useRef<HTMLInputElement>(null)
  const [copied,set]=useState(false)
  async function copy(){
    try{await navigator.clipboard.writeText(book.address??'');set(true)}
    catch{input.current?.select()}
  }
  return <div className="dw-book-link">
    <label>Page address
      <input aria-label="Notebook address" ref={input} spellCheck={false} value={book.address??''} maxLength={2048}
        onChange={e=>{change(e.target.value);set(false)}}/>
    </label>
    <Tool title="Copy notebook address" onClick={copy}>{copied?<Check size={13}/>:<Copy size={13}/>} {copied?'Copied':'Copy'}</Tool>
    <small>Page addresses are stored as text. External pages stay closed.</small>
  </div>
}
export function BookPanel({type,book,patch,page=1,set,menu}:Props){
  const {menu:popup}=usePopup()
  const editor=useRef<HTMLTextAreaElement>(null)
  const [preview,view]=useState(false)
  const group=useRef('')
  const b=book??newBook(type)
  const update=(edits:Partial<BookState>,id?:string)=>patch({book:{...b,...edits}},id)
  const index=clamp(Math.round(page),1,100)
  const p=b.pages.find(p=>p.index===index),value=p?.text.replace(/\r\n?/g,'\n')??''
  const rich=type==='notebook'
  const formatted=useMemo(()=>p?.rtf?richText(p.rtf).runs:[],[p?.rtf])
  const show=rich&&preview||!b.editable
  const size=(delta:number)=>update({size:clamp(b.size+delta,6,96),version:rich?1000:1})
  const key=()=>group.current||=uid()
  function style(bit:number){
    const el=editor.current
    if(!el||show||!rich||!value)return
    const start=el.selectionStart,end=el.selectionEnd
    update(setPageText(b,index,value,toggleStyle(p?.rtf,value,start===end?0:start,start===end?value.length:end,bit)))
    view(true)
  }
  if(type==='htmlnote')return <HtmlPanel book={b} change={address=>update({address},key())}/>
  const at=(n:number)=>{group.current='';set?.(n)}
  return <div className="dw-notebook" onWheel={e=>{
    if(e.ctrlKey||e.metaKey){e.preventDefault();size(e.deltaY>0?-1:1)}
  }}>
    <div className="dw-book-text" style={{fontSize:b.size+'pt'}}>
      {show?<div className="dw-book-preview" key={index} tabIndex={0} role="document" aria-label={'Notes on page '+index}>
        {rich&&p?.rtf?formatted.map((run,i)=><span key={i} style={{
          fontWeight:run.style&boldStyle?700:400,fontStyle:run.style&italicStyle?'italic':undefined,
          textDecoration:run.style&underlineStyle?'underline':undefined,
        }}>{run.text}</span>):value}
      </div>:<textarea ref={editor} key={index} aria-label={'Notes on page '+index} value={value} maxLength={pageLimit}
        onBlur={()=>{group.current=''}}
        onKeyDown={e=>{
          if(!rich||!(e.ctrlKey||e.metaKey))return
          const bit=({b:boldStyle,i:italicStyle,u:underlineStyle} as Record<string,number>)[e.key.toLowerCase()]
          if(bit){e.preventDefault();style(bit)}
        }}
        onChange={e=>{
          const text=e.target.value
          const rtf=rich&&p?.rtf?editRich(p.rtf,value,text):undefined
          update(setPageText(b,index,rich?text:text.replaceAll('\n','\r'),rtf),key())
        }}/>}
    </div>
    <div className="dw-book-controls">
      <Tool title="Previous notebook page" disabled={index===1} onClick={()=>at(index-1)}><ChevronLeft size={13}/></Tool>
      <button type="button" className="dw-book-index" title="Go to page" onClick={e=>popup(e,[
        ...Array.from({length:10},(_,i)=>({
          text:'Pages '+(i*10+1)+'–'+(i*10+10),
          children:Array.from({length:10},(_,j)=>{
            const n=i*10+j+1
            const title=b.pages.find(p=>p.index===n)?.text.trim().split(/[\r\n]/)[0]?.slice(0,40)
            return {text:n+(title?' · '+title:''),checked:index===n,run:()=>at(n)}
          }),
        })),
      ])} onContextMenu={menu}>{index}</button>
      <Tool title="Next notebook page" disabled={index===100} onClick={()=>at(index+1)}><ChevronRight size={13}/></Tool>
      <input aria-label="Notebook page" type="range" min={1} max={100} step={1} value={index} onContextMenu={menu}
        onPointerDown={()=>{group.current=uid()}} onPointerUp={()=>{group.current=''}}
        onChange={e=>set?.(+e.target.value,group.current||undefined)}/>
      {rich&&b.editable&&<>
        {([['Bold',boldStyle,Bold],['Italic',italicStyle,Italic],['Underline',underlineStyle,Underline]] as const)
          .map(([name,bit,Icon])=><Tool title={name} key={name} disabled={show||!value} onClick={()=>style(bit)}><Icon size={12}/></Tool>)}
        <Tool title={preview?'Edit page':'Preview formatting'} active={preview} onClick={()=>view(!preview)}>
          {preview?<Pencil size={13}/>:<Eye size={13}/>}
        </Tool>
      </>}
      <Tool title="Smaller text" onClick={()=>size(-1)}><Minus size={12}/></Tool>
      <span className="dw-book-size">{b.size}</span>
      <Tool title="Larger text" onClick={()=>size(1)}><Plus size={12}/></Tool>
      <Light title="Edit notebook" active={b.editable} onClick={()=>{update({editable:!b.editable});view(false)}}/>
      Edit
    </div>
  </div>
}
