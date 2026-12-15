import { BookOpen, ChevronLeft, ChevronRight, FileUp, ZoomIn, ZoomOut, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { expandedRack } from './rackLoops'
import { clamp, type Channel, type Pattern, type Project } from './model'
import { writeExport } from './persistence'
import { notation, notationDefaults, notationGrids, type SheetOptions } from './editorsNotation'
import { engrave, pageMarks, type Book, type PrintSize } from './editorsEngraving'
import { musicXml, musicXmlParts, parseMusicXml, musicXmlLimit, xmlImport, type ScorePlacement, type XmlPart } from './editorsMusicXml'
import { scorePdf } from './editorsScorePdf'
import './editorsSheet.css'

type Props={
  project:Project;channel:Channel;pattern:Pattern;selected:Set<string>;head:number
  range?:{start:number;end:number};mode:'export'|'import'
  close:()=>void;apply:(plan:ReturnType<typeof xmlImport>)=>void
}

function Page({book,page,zoom}:{book:Book;page:number;zoom:number}){
  const marks=useMemo(()=>pageMarks(book,page),[book,page])
  return <svg style={{width:zoom+'%',height:'auto'}} role="img" aria-label={'Score page '+(page+1)}
    viewBox={'0 0 '+book.width+' '+book.height} fill="#1b1d20" strokeLinecap="round" strokeLinejoin="round">
    {marks.map((mark,i)=>'text' in mark?
      <text key={i} x={mark.x} y={mark.y} fontFamily="Helvetica,Arial,sans-serif" fontWeight={mark.bold?700:400}
        fontSize={mark.size}>{mark.text}</text>:
      <path key={i} fill={mark.white?'white':mark.stroke?'none':'#161719'} strokeWidth={mark.stroke}
        stroke={mark.stroke?'#161719':'none'} d={mark.points.map((a,j)=>(j?a.length===2?'L':'C':'M')+a.join(' ')).join(' ')}/>)}
  </svg>
}
const problem=(e:unknown)=>e instanceof Error?e.message:'Could not process the score.'

export function ScoreSheet({project:p,channel,pattern,selected,head,range,mode,close,apply}:Props){
  const ref=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  const importing=mode==='import'
  const [parts,read]=useState<XmlPart[]>([])
  const [focus,choose]=useState(0)
  const chosen=useMemo(()=>focus<0?parts:parts.slice(focus,focus+1),[parts,focus])
  const [placement,place]=useState<ScorePlacement>('new')
  const [colors,colorParts]=useState(false)
  const [title,setTitle]=useState(pattern.name)
  const [source,select]=useState(selected.size?'selection':range?'range':'channel')
  const [options,configure]=useState<SheetOptions>(notationDefaults)
  const [paper,choosePaper]=useState<PrintSize>('A4')
  const [space,setSpace]=useState(7)
  const [page,show]=useState(0)
  const [zoom,setZoom]=useState(100)
  const [message,report]=useState('')
  const [busy,setBusy]=useState(false)
  function set(patch:Partial<SheetOptions>){configure({...options,...patch});show(0)}
  const result=useMemo(()=>{
    try{
      if(importing){
        const part=chosen[0]
        if(!part)return {}
        const notes=chosen.flatMap(v=>v.notes)
        const markers=part.signatures.map(s=>({...s,id:'',pattern:'sheet',color:'',name:''}))
        return {score:notation({markers,bpm:p.bpm},{id:'sheet',length:Math.max(...chosen.map(a=>a.length))},notes,options)}
      }
      const area=source==='range'?range:undefined
      const original=source==='selection'
      const current=original?pattern:expandedRack(p,pattern.id).patterns.find(a=>a.id===pattern.id)!
      const notes=current.notes.filter(n=>original?selected.has(n.id):source==='pattern'||n.channel===channel.id)
      if(original&&notes.length){
        const span=notes.reduce((a,n)=>({start:Math.min(a.start,n.start),end:Math.max(a.end,n.start+n.length)}),{start:Infinity,end:0})
        return {score:notation(p,current,notes,options,span)}
      }
      return {score:notation(p,current,notes,options,area),notes,current}
    }catch(e){return {issue:problem(e)}}
  },[importing,chosen,p,source,channel.id,pattern,selected,range,options])
  const caption=importing?chosen[0]?.name??'':source==='pattern'?'All channels':channel.name
  const preview=useMemo(()=>{
    if(!result.score)return {issue:result.issue}
    try{return {book:engrave(result.score,{paper,space,title:title||pattern.name,label:caption})}}
    catch(e){return {issue:problem(e)}}
  },[result,space,title,caption,pattern.name,paper])
  const count=preview.book?.pages.length??1,at=clamp(page,0,count-1)
  function xml(name:string){
    if(!result.score)throw Error('Select some notes first.')
    if(source!=='pattern'||!result.notes||!result.current)return musicXml(result.score,name,caption)
    const byId=new Map<string,typeof result.notes>()
    for(const note of result.notes){
      if(note.slide||note.muted||!note.velocity)continue
      const batch=byId.get(note.channel)
      if(batch)batch.push(note)
      else byId.set(note.channel,[note])
    }
    if(byId.size*result.score.bars.length>18000)throw Error('Select fewer channels or measures for MusicXML export.')
    const pattern=result.current
    return musicXmlParts(p.channels.flatMap(channel=>{
      const notes=byId.get(channel.id)
      return notes?[{name:channel.name,score:notation(p,pattern,notes,options)}]:[]
    }),name)
  }
  async function save(pdf:boolean){
    if(!result.score||!preview.book)return
    setBusy(true);report('')
    try{
      const name=title.trim()||pattern.name
      const file=pdf?new Blob([scorePdf(preview.book)],{type:'application/pdf'}):
        new Blob([xml(name)],{type:'application/vnd.recordare.musicxml+xml'})
      if(await writeExport(name,pdf?'pdf':'musicxml',file))report(pdf?'Score PDF saved':'MusicXML saved')
    }catch(e){report(problem(e))}
    finally{setBusy(false)}
  }
  async function load(file:File){
    read([]);report('');setBusy(true)
    try{
      if(!/\.(musicxml|xml)$/i.test(file.name)||file.size>musicXmlLimit)throw Error('Choose an uncompressed .musicxml or .xml file under 32 MiB.')
      const data=parseMusicXml(await file.text())
      read(data);choose(0);show(0)
      setTitle(file.name.replace(/\.[^.]*$/,'').slice(0,80))
    }catch(e){report(problem(e))}
    finally{setBusy(false)}
  }
  function accept(){
    try{apply(xmlImport(p,pattern.id,channel.id,chosen,placement,head,colors))}
    catch(e){report(problem(e))}
  }
  return <dialog className="daw-note-dialog daw-sheet" ref={ref} aria-label={importing?'Import MusicXML':'Score sheet'}
    onCancel={close} onPointerDown={e=>e.stopPropagation()}
    onDragOver={e=>{e.preventDefault();e.stopPropagation()}} onDrop={e=>{
      e.preventDefault();e.stopPropagation()
      if(importing&&!busy&&e.dataTransfer.files[0])void load(e.dataTransfer.files[0])
    }}>
    <header><BookOpen size={15}/><b>{importing?'Import MusicXML':'Score sheet'} · {channel.name}</b>
      <button onClick={close} title="Close score sheet"><X size={13}/></button></header>
    <div className="sheet-layout">
      <div className="sheet-panel">
        {importing?<div>
          <input ref={input} hidden aria-label="MusicXML file" type="file" accept=".musicxml,.xml" onChange={e=>{
            const file=e.target.files?.[0]
            if(file)void load(file)
            e.target.value=''
          }}/>
          <button onClick={()=>input.current?.click()} disabled={busy}><FileUp size={13}/> Open MusicXML…</button>
          {parts.length>0&&<>
            <label>Part<select value={focus} onChange={e=>{choose(+e.target.value);show(0)}}>
              {parts.length>1&&<option value={-1}>All parts</option>}
              {parts.map((row,i)=><option key={i} value={i}>{row.name} · {row.notes.length}</option>)}
            </select></label>
            <label>Place<select value={placement} onChange={e=>place(e.target.value as ScorePlacement)}>
              <option value="new">New pattern</option><option value="insert">At playhead</option><option value="replace">Replace channel notes</option>
            </select></label>
            <label><input type="checkbox" checked={colors} onChange={e=>colorParts(e.target.checked)}/> Color by part and staff</label>
            <small>{chosen.reduce((sum,r)=>sum+r.notes.length,0)} notes · {chosen.reduce((sum,r)=>sum+r.skipped,0)} skipped<br/>
              {placement==='new'?'Includes time signatures.':'Keeps the current pattern meter.'} Repeats play once. Page options only affect the preview.</small>
          </>}
        </div>:<div>
          <label>Title<input className="dw-field" value={title} maxLength={80} onChange={e=>setTitle(e.target.value)}/></label>
          <label>Source<select value={source} onChange={e=>{select(e.target.value);show(0)}}>
            <option value="channel">This channel</option><option value="pattern">All pattern notes</option>
            {range&&<option value="range">Time selection</option>}
            {!!selected.size&&<option value="selection">Selected notes</option>}
          </select></label>
          <label>Paper<select value={paper} onChange={e=>choosePaper(e.target.value as PrintSize)}>
            <option>A4</option><option>Letter</option>
          </select></label>
        </div>}
        <div>
          <b>{importing?'Preview':'Notation'}</b>
          <label>Grid<select value={options.grid} onChange={e=>set({grid:+e.target.value})}>
            {notationGrids.map(([n,label])=><option key={n} value={n}>{label}</option>)}
          </select></label>
          <label>Staves<select value={options.staff} onChange={e=>set({staff:e.target.value as SheetOptions['staff']})}>
            <option value="split">Grand staff</option><option value="treble">Treble</option><option value="bass">Bass</option>
          </select></label>
          {options.staff==='split'&&<label>Split at<select value={options.divide} onChange={e=>set({divide:+e.target.value})}>
            {Array.from({length:49},(_,i)=>i+36).map(n=><option value={n} key={n}>
              {['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]}{Math.floor(n/12)} · MIDI {n}
            </option>)}
          </select></label>}
          <label>Spell with<select value={+options.flats} onChange={e=>set({flats:!!+e.target.value})}>
            <option value="0">Sharps ♯</option><option value="1">Flats ♭</option>
          </select></label>
          <label>Staff space<select value={space} onChange={e=>setSpace(+e.target.value)}>
            {[5,6,7,8].map(v=><option value={v} key={v}>{v} pt</option>)}
          </select></label>
          {!importing&&<small>Muted and slide notes are omitted. Grid rounding applies only to the export.
            {source==='pattern'&&' MusicXML keeps each channel on a separate part.'}</small>}
        </div>
      </div>
      <div className="sheet-pages">
        <div>
          <button title="Previous page" disabled={!at} onClick={()=>show(at-1)}><ChevronLeft size={13}/></button>
          <output>{at+1} / {count}</output>
          <button title="Next page" disabled={at+1>=count} onClick={()=>show(at+1)}><ChevronRight size={13}/></button>
          <i/>
          <button title="Zoom out score" disabled={zoom<=50} onClick={()=>setZoom(zoom-25)}><ZoomOut size={14}/></button>
          <button title="Fit score width" onClick={()=>setZoom(100)}>{zoom}%</button>
          <button title="Zoom in score" disabled={zoom>=200} onClick={()=>setZoom(zoom+25)}><ZoomIn size={14}/></button>
        </div>
        <main key={at}>
          {preview.book?<Page book={preview.book} page={at} zoom={zoom}/>:<p>{preview.issue??(busy?'Opening…':'Open a MusicXML score or drop an uncompressed .musicxml or .xml file here.')}</p>}
        </main>
      </div>
    </div>
    <footer>
      <span role="status" title={message}>{message||(result.score?
        result.score.count+(result.score.count===1?' note · ':' notes · ')+result.score.bars.length+(result.score.bars.length===1?' measure':' measures')+(!importing&&result.score.rounded?' · '+result.score.rounded+' rounded':''):'')}</span>
      <button onClick={close}>Close</button>
      {importing?<button className="accept" disabled={busy||!chosen.length} onClick={accept}>Import notes</button>:<>
        <button disabled={busy||!preview.book} onClick={()=>void save(false)}>Save MusicXML…</button>
        <button className="accept" disabled={busy||!preview.book} onClick={()=>void save(true)}>Save PDF…</button>
      </>}
    </footer>
  </dialog>
}
