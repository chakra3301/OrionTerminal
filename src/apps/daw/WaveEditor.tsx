import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as Pointer } from 'react'
import {
  AudioLines, AudioWaveform, ClipboardPaste, Copy, Crop, Download, FlipHorizontal2, Layers, Magnet, Maximize2, Minus,
  MoveHorizontal, Pencil, Play, Redo2, Repeat, Scissors, Sparkles, Spline, Square, Undo2, VolumeX, X, ZoomIn,
} from 'lucide-react'
import { drag } from './controls'
import { dragAcross } from './editorsDrag'
import { pasteAudio, revealFrame, startScrub, stepSelection, type Paste } from './waveGestures'
import { clamp, type Channel, type Note, type Project } from './model'
import { writeExport } from './persistence'
import { drumHits, loadWave, waveFile, type PadHit } from './waveAudio'
import {
  allFrames, fitView, modify, peakOf, saveHistory, sliceWave, zeroCrossing, zoomView,
  type Operation, type Region, type Span, type Wave,
} from './waveData'
import { cutList, equalCuts, maxSlices, moveCuts, onsetCuts, sliceAt, slices } from './waveSlices'
import { drawWave } from './waveDraw'
import { sliceAudio, sliceKits } from './waveKit'
import { WaveTune } from './WaveTune'
import { WaveRepair } from './WaveRepair'
import { WaveEnvelope } from './WaveEnvelope'
import { WaveStems } from './WaveStems'
import { drawSamples, pencilSample } from './waveEnvelopeDsp'
import { noiseProfile, type Noise } from './waveRepairDsp'
import { cueWave } from './sliceAudio'
import { editorWave } from './waveCapture'
import './wave.css'

type Destination='replace'|'add'|'playlist'
type Props={
  capture?:import('./EdisonPanel').CapturedAudio
  signature?:Project['signature']; channel:Channel; channels?:Channel[]; mode?:'warp'|'slice'|'stems'; bpm?:number; onSave:(file:File,destination:Destination)=>void
  stemClip?:boolean; onStems?:(files:File[],muteOriginal?:boolean)=>Promise<void>
  onSlices?:(files:File[])=>void; onKit?:(kits:Channel[])=>void; close:()=>void
  onScore?:(notes:Note[],length:number)=>void
}
const errorText=(e:unknown)=>e instanceof Error ? e.message : String(e)
const spanLength=([a,b]:Span)=>b-a
const duration=(frames:number,rate:number)=>(frames/rate).toFixed(3)+' s'
const ordered=(a:number,b:number):Span=>a<b ? [a,b] : [b,a]

function WaveCanvas({wave,view,mode}:{wave:Wave; view:Span; mode:'wave'|'spectrum'|'overview'}) {
  const ref=useRef<HTMLCanvasElement>(null)
  const [a,b]=view
  useLayoutEffect(()=>{
    const node=ref.current!
    let frame=0
    function paint() {
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>drawWave(node,wave,[a,b],mode))
    }
    const observer=new ResizeObserver(paint)
    observer.observe(node)
    paint()
    return ()=>{observer.disconnect();cancelAnimationFrame(frame)}
  },[wave,a,b,mode])
  return <canvas ref={ref} aria-hidden="true"/>
}

function timeMarks([a,b]:Span,rate:number) {
  const ideal=(b-a)/rate/7
  const order=10**Math.floor(Math.log10(ideal))
  const step=([1,2,5,10].find(div=>div*order>=ideal)??10)*order
  const labels=[]
  for (let n=Math.ceil(a/rate/step); n*step*rate<b; n++) {
    const seconds=n*step
    const text=seconds.toFixed(Math.min(6,Math.max(0,-Math.floor(Math.log10(step)))))+'s'
    labels.push(<span key={n} style={{left:((seconds*rate-a)/(b-a)*100)+'%'}}>{text}</span>)
  }
  return labels
}

export function WaveEditor(props:Props) {
  const {channel,close,capture}=props
  const [wave,setWave]=useState<Wave|undefined>(capture?.audio)
  const [error,setError]=useState('')
  const [pad,choose]=useState(0)
  const pads=useMemo(()=>drumHits(channel),[channel])
  const selector=(disabled=false)=>pads.length?<select aria-label="Render drum pad" value={pad} disabled={disabled}
    title={disabled?'Undo your edits before changing pads':'Render the selected pad and its velocity layers'}
    onChange={e=>choose(+e.target.value)}>
    {pads.map((hit,i)=><option key={i} value={i}>{hit.name}</option>)}
  </select>:null
  useEffect(()=>{
    if(capture){setWave(capture.audio);return}
    let alive=true
    setError('')
    setWave(undefined)
    void loadWave(channel,pads[pad]).then(data=>{if(alive)setWave(data)}).catch(e=>{if(alive)setError(errorText(e))})
    return ()=>{alive=false}
  },[channel.id,channel.sample,channel.font,pad,capture])
  return <div className="daw-wave-layer" onPointerDown={e=>{e.stopPropagation();if(e.target===e.currentTarget)e.preventDefault()}} onContextMenu={e=>e.preventDefault()}
    onBlur={e=>{
      if(e.relatedTarget)return
      const layer=e.currentTarget
      // WebKit can leave focus on the page after accepting a numeric field
      // or clicking the plot. Keep editor shortcuts in the visible dialog.
      requestAnimationFrame(()=>{
        if(document.activeElement===document.body&&layer.isConnected)
          layer.querySelector<HTMLElement>('[role="dialog"]:not([hidden])')?.focus({preventScroll:true})
      })
    }}>
    {wave ? <Editor {...props} initial={wave} pad={pads[pad]} selector={selector}/> : <section className="daw-wave daw-wave-wait" role="dialog" aria-label="Audio editor"
      onKeyDown={e=>{e.stopPropagation(); if(e.key==='Escape')close();if(e.key==='Tab')e.preventDefault()}}>
      <header><AudioLines size={16}/> Audio editor <b>{channel.name}</b>{selector()}<button type="button" title="Close" autoFocus onClick={close}><X size={15}/></button></header>
      <p role={error?'alert':'status'}>{error || (channel.sample?'Decoding audio…':'Rendering channel…')}</p>
    </section>}
  </div>
}

function Editor({initial,capture,channel,channels,signature,mode,close,onSave,onSlices,onKit,onScore,onStems,stemClip,pad,selector,bpm=120}: Props & {initial:Wave;pad?:PadHit;selector:(disabled:boolean)=>React.ReactNode}) {
  const dialog=useRef<HTMLElement>(null)
  const plot=useRef<HTMLDivElement>(null)
  const cursor=useRef<HTMLDivElement>(null)
  const [initialCuts]=useState(()=>{
    if(capture?.markers?.length)return cutList(capture.markers,initial.left.length)
    const p=channel.slices
    if(!p?.regions.length||p.regions.length>maxSlices||p.regions[0]!.start!==0)return
    return cutList(p.regions.map(r=>r.start*initial.rate/p.rate),initial.left.length)
  })
  const [region,setRegion]=useState<Region>({wave:initial,selection:[0,0],cuts:initialCuts})
  const [view,setView]=useState<Span>(allFrames(initial))
  const [past,setPast]=useState<Region[]>([])
  const [future,setFuture]=useState<Region[]>([])
  const [clipboard,setClipboard]=useState<Wave>()
  const [maximized,maximize]=useState(false)
  const [scrubbing,setScrubbing]=useState(false)
  const scrubStop=useRef<(()=>void)|undefined>(undefined)
  const arrowAnchor=useRef<number|undefined>(undefined)
  const previousClick=useRef<{time:number;x:number;outside:boolean}|undefined>(undefined)
  const [spectral,setSpectral]=useState(false)
  const [slicing,setSlicing]=useState(!!initialCuts||mode==='slice')
  const [tuning,setTuning]=useState(mode==='warp')
  const [cleaning,setCleaning]=useState(false)
  const [envelopes,setEnvelopes]=useState(false)
  const [separating,separate]=useState(!!onStems&&mode==='stems')
  const [pencil,setPencil]=useState(false)
  const originalView=useRef<Span|undefined>(undefined)
  const [profile,remember]=useState<Noise>()
  const [pieces,setPieces]=useState(8)
  const [sensitivity,setSensitivity]=useState(60)
  const [soften,setSoften]=useState(false)
  const [loop,setLoop]=useState(false)
  const [snap,setSnap]=useState(false)
  const [gain,setGain]=useState(3)
  const [speed,setSpeed]=useState(0)
  const [status,setStatus]=useState('')
  const [error,setError]=useState('')
  const [discard,setDiscard]=useState(false)
  const [sending,setSending]=useState(false)
  const [playing,setPlaying]=useState(false)
  const hidden=cleaning||tuning||envelopes||separating
  const ctx=useRef<AudioContext|null>(null)
  const source=useRef<{voice:AudioBufferSourceNode;level:GainNode}|null>(null)
  const version=useRef(0)
  const animation=useRef(0)
  const latestView=useRef(view)
  const {wave,selection,cuts=[]}=region
  const {rate}=wave
  const total=wave.left.length
  const length=spanLength(selection)
  const span=spanLength(view)
  const peak=useMemo(()=>peakOf(wave),[wave])
  const stem=(channel.name+(pad?' - '+pad.name:'')).replace(/\.[a-zA-Z0-9]{2,5}$/,'').replace(/[/\\:*?"<>|]/g,'_').trim() || 'Sample'
  const stop=useCallback(()=>{
    version.current++
    cancelAnimationFrame(animation.current)
    if(scrubStop.current){
      scrubStop.current()
      scrubStop.current=undefined
      if(ctx.current?.state==='running')void ctx.current.suspend().catch(()=>{})
    }
    setScrubbing(false)
    const active=source.current
    if (active) {
      active.voice.onended=null
      active.voice.stop()
      active.voice.disconnect()
      active.level.disconnect()
      source.current=null
      if (ctx.current?.state==='running')void ctx.current.suspend().catch(()=>{})
    }
    if (cursor.current)cursor.current.hidden=true
    setPlaying(false)
  },[])

  useLayoutEffect(()=>{
    dialog.current?.focus({preventScroll:true})
    return ()=>{
      stop()
      if(ctx.current) void ctx.current.close().catch(()=>{})
      ctx.current=null
    }
  },[stop])

  useLayoutEffect(()=>{
    latestView.current=view
    const node=plot.current!
    const wheel=(e:WheelEvent)=>{
      e.preventDefault()
      const x=(e.clientX-node.getBoundingClientRect().left)/node.clientWidth
      const delta=e.deltaX || (e.shiftKey ? e.deltaY : 0)
      if(delta) {
        const offset=delta/node.clientWidth*span
        setView(fitView([view[0]+offset,view[1]+offset],total))
      } else if (e.deltaY) setView(zoomView(view,e.deltaY<0?1.3:1/1.3,view[0]+x*span,total))
    }
    node.addEventListener('wheel',wheel,{passive:false})
    return ()=>node.removeEventListener('wheel',wheel)
  },[view,span,total])

  async function play() {
    if (playing) { stop(); return }
    const id=++version.current
    const a=selection[0]===total ? 0 : selection[0]
    const b=length ? selection[1] : total
    try {
      setError('')
      setPlaying(true)
      const audio=ctx.current ??=new AudioContext()
      await audio.resume()
      if (version.current!==id)return
      const buffer=audio.createBuffer(2,b-a,rate)
      buffer.copyToChannel(wave.left.subarray(a,b),0)
      buffer.copyToChannel(wave.right.subarray(a,b),1)
      const voice=audio.createBufferSource()
      const level=audio.createGain()
      level.gain.value=.8
      voice.buffer=buffer
      voice.loop=loop
      voice.connect(level)
      level.connect(audio.destination)
      voice.onended=()=>{if (id===version.current)stop()}
      const start=audio.currentTime
      voice.start(start)
      source.current={voice,level}
      function follow() {
        if (!cursor.current || id!==version.current)return
        const frame=a+Math.floor((audio.currentTime-start)*rate)%(b-a)
        const [first,last]=latestView.current
        cursor.current.hidden=frame<first || frame>=last
        cursor.current.style.left=(frame-first)/(last-first)*100+'%'
        animation.current=requestAnimationFrame(follow)
      }
      follow()
    } catch(e) {
      if (version.current===id){stop();setError(errorText(e))}
    }
  }

  function scrub(e:Pointer<HTMLButtonElement>){
    if(e.button!==0||sending)return
    stop()
    const audio=ctx.current??=new AudioContext()
    const token=++version.current
    const width=plot.current!.clientWidth
    const start=selection[0]>=view[0]&&selection[0]<view[1]?selection[0]:view[0]
    let frame=start
    const seek=(dx:number)=>{
      if(token!==version.current||!cursor.current)return
      frame=clamp(Math.round(start+dx*span/width),view[0],view[1]-1)
      cursor.current.hidden=false
      cursor.current.style.left=(frame-view[0])/span*100+'%'
    }
    seek(0)
    setScrubbing(true)
    const done=()=>{
      if(token!==version.current)return
      stop()
      if(!length)select([frame,frame])
    }
    window.addEventListener('blur',done)
    const release=startScrub(audio,wave,()=>frame)
    scrubStop.current=()=>{window.removeEventListener('blur',done);release()}
    void audio.resume().catch(error=>{if(token===version.current){stop();setError(errorText(error))}})
    drag(e,seek,done)
  }
  function select(selection:Span) {
    arrowAnchor.current=undefined
    stop()
    setStatus('')
    setRegion(r=>({...r,selection}))
  }
  function display(next:Region) {
    arrowAnchor.current=undefined
    setRegion(next)
    if(next.wave.left.length!==total){
      setPencil(false)
      originalView.current=undefined
      setView(allFrames(next.wave))
    }
    setError('')
    setStatus('')
  }
  function history(redo:boolean) {
    const target=(redo?future:past)[0]
    if (!target || sending)return
    stop()
    if(redo) {
      setPast(saveHistory(past,region))
      setFuture(future.slice(1))
    } else {
      setFuture(saveHistory(future,region))
      setPast(past.slice(1))
    }
    display(target)
  }
  function copy() {
    setClipboard(sliceWave(region))
    setStatus('Copied '+duration(length||total,rate))
  }
  function acquire() {
    if(!length)return setError('Select a section of background noise first.')
    try {
      remember(noiseProfile(wave,selection))
      select([0,0])
      setError('')
      setStatus('Noise profile · '+duration(length,rate)+' · Choose a range or clean up the full sample')
    } catch(e) {setError(errorText(e))}
  }
  function clean(){stop();setCleaning(true)}
  function editEnvelopes(){stop();setEnvelopes(true)}
  function apply(op:Operation,amount?:number,paste:Paste='insert') {
    if(sending)return
    stop()
    try {
      const next=op==='paste'?pasteAudio(region,clipboard,paste):moveCuts(region,modify(region,op,amount),op)
      if (op==='cut') setClipboard(sliceWave(region))
      setPast(saveHistory(past,region))
      setFuture([])
      display(next)
    } catch(e) {setError(errorText(e))}
  }
  function closeDialog() {
    if (sending)return
    stop()
    if (capture?.changed||region.wave!==initial || region.cuts!==initialCuts)setDiscard(true)
    else close()
  }

  function keep() {
    setDiscard(false)
    dialog.current?.focus({preventScroll:true})
  }

  async function send(destination:Destination|'export') {
    if (sending)return
    setSending(true)
    stop()
    setError('')
    try {
      const full=destination==='replace' || !length
      const source=channel.slices
      const audio=capture&&destination==='replace'?editorWave(wave):waveFile(full?wave:sliceWave(region))
      const blob=full&&(source&&(initialCuts||cuts.length)||capture&&cuts.length)?await cueWave(wave,{
        bpm:source?.bpm??bpm,beats:source?.beats??Math.min(999,total/rate*bpm/60),
        regions:[0,...cuts].map((start,i)=>({name:source?.regions[i]?.name??'Take '+(i+1),start,key:i,reverse:false})),
      },total,audio):audio
      const name=stem+(!full && length<total?' - selection':'')
      if (destination==='export') {
        if(await writeExport(name,'wav',blob))setStatus('WAV exported')
      } else {
        const file=new File([blob],name+'.wav',{type:'audio/wav'})
        await onSave(file,destination)
      }
    } catch(e) {setError(errorText(e))}
    finally {setSending(false)}
  }

  function setCuts(next:number[]) {
    if (sending)return
    stop()
    setPast(saveHistory(past,region))
    setFuture([])
    display({...region,cuts:cutList(next,total)})
  }
  function detect() {
    const found=onsetCuts(wave,sensitivity/100)
    if (found.length)setCuts(found)
    else setError('No separate attacks found. Raise sensitivity or try equal parts.')
  }
  function markSelection(both=false) {
    const next=[...cuts,selection[0]]
    if(both)next.push(selection[1])
    const bounded=new Set(next.filter(x=>x>0&&x<total))
    if(bounded.size>=maxSlices)return setError('Up to '+maxSlices+' slices per sample.')
    if(bounded.size!==cuts.length)setCuts([...bounded])
    setSlicing(true)
  }
  function dragCut(e:Pointer<HTMLButtonElement>,index:number) {
    e.stopPropagation()
    if (sending)return
    if (e.button===2)return setCuts(cuts.filter((_,i)=>i!==index))
    if (e.button!==0)return
    stop()
    if(e.metaKey||e.ctrlKey){select([cuts[index]!,cuts[index+1]??total]);return}
    const width=plot.current!.clientWidth
    let changed=false
    dragAcross(e,plot.current!,dx=>{
      const position=clamp(Math.round(cuts[index]!+dx/width*span+latestView.current[0]-view[0]),0,total)
      const next=cuts.slice()
      next[index]=clamp(snap?zeroCrossing(wave,position):position,(cuts[index-1]??0)+1,(cuts[index+1]??total)-1)
      if(!changed){
        setPast(saveHistory(past,region))
        setFuture([])
        changed=true
      }
      setRegion({...region,cuts:next})
    },undefined,false,panSelection)
  }
  async function sendSlices(kit=false) {
    if (sending || !cuts.length) return
    stop()
    setSending(true)
    setError('')
    try {
      if(kit&&onKit) {
        await onKit(await sliceKits(wave,cuts,stem,channel.insert,soften))
        return
      }
      if(!onSlices)return
      const files=slices(wave,cuts).map((range,index)=>{
        const part=sliceAudio(wave,range,soften)
        return new File([waveFile(part)],stem+' - '+String(index+1).padStart(2,'0')+'.wav',{type:'audio/wav'})
      })
      await onSlices(files)
    } catch (e) {setError(errorText(e))}
    finally {setSending(false)}
  }

  function zoom(factor:number) {
    const middle=length?(selection[0]+selection[1])/2:selection[0]
    setView(zoomView(view,factor,middle>view[0] && middle<view[1]?middle:(view[0]+view[1])/2,total))
  }
  function detail(anchor:number){
    const radius=Math.max(8,Math.floor((plot.current?.clientWidth??900)/12))
    setView(fitView([anchor-radius,anchor+radius],total))
  }
  function togglePencil(){
    stop()
    if(pencil){
      if(originalView.current)setView(originalView.current)
      originalView.current=undefined
    }else{
      setSpectral(false)
      originalView.current=view
      const x=length?(selection[0]+selection[1])/2:selection[0]
      if(span*3>(plot.current?.clientWidth??900))detail(x>=view[0]&&x<view[1]&&(length||x)?x:(view[0]+view[1])/2)
    }
    setPencil(!pencil)
    setStatus('')
  }
  function redraw(e:Pointer<HTMLDivElement>){
    if(sending||e.button!==0)return
    e.preventDefault()
    stop()
    const canvas=e.currentTarget.querySelector('canvas')!
    const rect=canvas.getBoundingClientRect()
    if(e.clientY<rect.top)return
    if(span>rect.width){
      detail(view[0]+span*(e.clientX-rect.left)/rect.width)
      return
    }
    const ch=e.clientY-rect.top<rect.height/2?'left':'right'
    const other=ch==='left'?'right':'left'
    const copy={...wave,[ch]:wave[ch].slice()}
    if(e.shiftKey)copy[other]=wave[other].slice()
    const sample=(x:number,y:number)=>pencilSample(view,rect.width,rect.height,ch,x-rect.left,y-rect.top)
    let last=sample(e.clientX,e.clientY),frame=0
    const write=(x:number,y:number)=>{
      const next=sample(x,y)
      drawSamples(copy[ch],last,next)
      if(e.shiftKey)drawSamples(copy[other],last,next)
      last=next
      cancelAnimationFrame(frame)
      frame=requestAnimationFrame(()=>drawWave(canvas,copy,view,'wave'))
    }
    write(e.clientX,e.clientY)
    drag(e,(_dx,_dy,ev)=>write(ev.clientX,ev.clientY),()=>{
      cancelAnimationFrame(frame)
      setPast(saveHistory(past,region))
      setFuture([])
      display({...region,wave:copy})
    })
  }
  function panSelection(distance:number) {
    const current=latestView.current
    const delta=distance*span/plot.current!.clientWidth
    const steps=Math.sign(delta)*Math.max(1,Math.round(Math.abs(delta)))
    const next=fitView([current[0]+steps,current[1]+steps],total)
    if(current[0]===next[0])return false
    latestView.current=next
    setView(next)
    return true
  }
  function mark(e:Pointer<HTMLDivElement>) {
    dialog.current?.focus({preventScroll:true})
    if(pencil&&e.button===2){togglePencil();return}
    if(pencil&&e.button===0&&!e.altKey)return redraw(e)
    if(e.button===2){ select([0,0]);return }
    const rect=e.currentTarget.getBoundingClientRect()
    if(e.button===1){
      e.preventDefault()
      const center=view[0]+(e.clientX-rect.left)/rect.width*span
      drag(e,(dx,dy)=>{
        const scaled=zoomView(view,2**(-dy/90),center,total)
        const delta=dx/rect.width*spanLength(scaled)
        setView(fitView([scaled[0]-delta,scaled[1]-delta],total))
      })
      return
    }
    if(e.button!==0)return
    const position=(x:number)=>{
      const frame=clamp(Math.round(latestView.current[0]+(x-rect.left)/rect.width*span),0,total)
      return snap ? zeroCrossing(wave,frame) : frame
    }
    const click=position(e.clientX)
    const nearA=Math.abs(click-selection[0]), nearB=Math.abs(click-selection[1])
    const edge=length && Math.min(nearA,nearB)*rect.width/span<7
    const outside=!!length&&(click<selection[0]||click>selection[1])
    const previous=previousClick.current
    if(!previous||e.timeStamp-previous.time>550||Math.abs(previous.x-e.clientX)>4)
      previousClick.current={x:e.clientX,time:e.timeStamp,outside}
    const cursorOnly=e.ctrlKey||e.metaKey
    const anchor=!cursorOnly&&(edge||e.shiftKey||outside)?nearA<nearB?selection[1]:selection[0]:click
    const slide=e.shiftKey&&!outside&&!edge&&!!length&&!cursorOnly
    const dragStart=outside&&!e.shiftKey&&!edge?click:anchor
    select(slide?selection:ordered(anchor,click))
    dragAcross(e,e.currentTarget,(dx,_dy,event)=>{
      if(Math.abs(dx)<1&&view[0]===latestView.current[0])return
      const frame=position(event.clientX)
      const from=clamp(selection[0]+frame-click,0,total-length)
      const bounds:Span=slide?[from,from+length]:ordered(dragStart,frame)
      setRegion(r=>({...r,selection:bounds}))
    },undefined,false,panSelection)
  }
  function scrollOverview(e:Pointer<HTMLDivElement>) {
    const bounds=e.currentTarget.getBoundingClientRect()
    const time=(e.clientX-bounds.left)/bounds.width*total
    const side=(e.target as HTMLElement).dataset.side
    const anchor=time>=view[0] && time<=view[1]?view[0]:time-span/2
    const move=(dx:number)=>{
      const amount=dx/bounds.width*total
      const left=anchor+amount
      if(side==='left')setView(fitView([clamp(view[0]+amount,0,Math.max(0,view[1]-16)),view[1]],total))
      else if(side==='right')setView(fitView([view[0],clamp(view[1]+amount,Math.min(total,view[0]+16),total)],total))
      else setView(fitView([left,left+span],total))
    }
    move(0)
    drag(e,move)
  }
  function nudge(delta:number,extend:boolean) {
    const anchor=extend?arrowAnchor.current??(delta<0?selection[1]:selection[0]):undefined
    const stepped=stepSelection(selection,anchor,delta,total)
    select(stepped.selection)
    arrowAnchor.current=anchor
    setView(revealFrame(view,stepped.pos,total))
  }

  function handle(e:KeyboardEvent<HTMLElement>) {
    e.stopPropagation()
    const key=e.key.toLowerCase()
    const mod=e.metaKey||e.ctrlKey
    if (key==='tab') {
      const nodes=Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input,select')).filter(el=>el.offsetWidth>0&&!el.closest('[inert]'))
      const first=nodes[0], last=nodes.at(-1)
      if (e.shiftKey && (e.target===first || e.target===dialog.current)) {last?.focus();e.preventDefault()}
      if (!e.shiftKey && e.target===last){first?.focus();e.preventDefault()}
      return
    }
    if (discard) {
      if(key==='escape')keep()
      return
    }
    if (key==='escape'){if(pencil)togglePencil();else closeDialog()}
    else if (sending)return
    else if (e.altKey && e.code==='KeyU')acquire()
    else if (mod && key==='u')clean()
    else if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)return
    else if (!mod&&!e.altKey&&key==='p')togglePencil()
    else if (!mod&&!e.altKey&&key==='e')editEnvelopes()
    else if (key===' ') {if(!e.repeat)void play()}
    else if (mod && key==='z')history(e.shiftKey)
    else if (mod && key==='y')history(true)
    else if (mod && key==='s')void send('export')
    else if (mod && key==='a')select(allFrames(wave))
    else if (mod && key==='c')copy()
    else if (e.altKey && e.code==='KeyV')apply('paste',0,'replace')
    else if (e.shiftKey && e.code==='KeyV')apply('paste',0,'mix')
    else if (mod && e.code==='KeyV')apply('paste')
    else if (e.shiftKey&&mod&&(key==='delete'||key==='backspace')){
      const next=cuts.filter(x=>x<selection[0]||x>selection[1])
      if(cuts.length!==next.length)setCuts(next)
    }
    else if (key==='insert'){if(length)apply('insertSilence',length/rate)}
    else if (mod && (key==='delete'||key==='backspace')) {if(length)apply('crop')}
    else if (e.shiftKey && (key==='delete'||key==='backspace')) {if(length)apply('silence')}
    else if ((mod && key==='x') || key==='delete' || key==='backspace') {if (length)apply('cut')}
    else if (mod && key==='e')editEnvelopes()
    else if (mod && key==='n')apply('normalize')
    else if (mod && key==='f')apply('fadeIn')
    else if (e.altKey && e.code==='KeyF')apply('fadeOut')
    else if (e.altKey && e.code==='KeyT'){stop();setTuning(true)}
    else if (e.altKey && e.code==='ArrowLeft')apply('reverse')
    else if (!mod && e.code==='KeyM')markSelection(e.altKey)
    else if (!mod && e.shiftKey && key==='c')void send('playlist')
    else if (e.altKey && e.code==='KeyL'){stop();setLoop(!loop)}
    else if (key==='home')nudge(-total,e.shiftKey)
    else if (key==='end')nudge(total,e.shiftKey)
    else if (key==='arrowleft'||key==='arrowright')nudge((key==='arrowleft'?-1:1)*(mod?Math.max(1,Math.round(rate/1000)):1),e.shiftKey)
    else if (key==='arrowdown')select([0,0])
    else if (key==='arrowup')setView(length?fitView(selection,total):allFrames(wave))
    else if (key==='enter'&&e.target===dialog.current)maximize(!maximized)
    else if (key==='=' || key==='+')zoom(2)
    else if (key==='-')zoom(.5)
    else if (key==='0')setView(allFrames(wave))
    else return
    e.preventDefault()
  }

  const action=(name:string,op:Operation,disabled=false)=><button type="button" title={op==='fadeIn'?'Fade in (Ctrl+F)':op==='fadeOut'?'Fade out (Alt+F)':name} disabled={disabled} onClick={()=>apply(op)}>{name}</button>
  const edgeField=(which:0|1)=>{
    const title=which?'End frame':'Start frame'
    const value=selection[which]
    return <label>{which?'End':'Start'}
      <input type="number" key={value} aria-label={title} title={title} min={0} max={total} step={1} defaultValue={value}
        onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
        onBlur={e=>{
          const n=clamp(Math.round(Number(e.target.value)||0),0,total)
          e.target.value=String(n)
          if (n===value)return
          select(which?[Math.min(selection[0],n),n]:[n,Math.max(selection[1],n)])
        }}/>
    </label>
  }

  return <><section role="dialog" aria-modal="true" aria-label="Audio editor" className={'daw-wave dw-wave-edit'+(maximized?' maximized':'')} hidden={hidden} inert={hidden}
    ref={dialog} tabIndex={-1} onKeyDown={handle} onKeyUp={e=>e.stopPropagation()}>
    <header inert={discard} onDoubleClick={e=>{if(!(e.target as Element).closest('button,select'))maximize(!maximized)}}>
      <AudioLines size={16}/> Audio editor <b>{channel.name}</b>
      {selector(sending||region.wave!==initial||cuts.length>0)}
      <button type="button" title="Maximize audio editor (Enter)" aria-pressed={maximized} onClick={()=>maximize(!maximized)}><Maximize2 size={13}/></button>
      <button type="button" title="Close audio editor"  disabled={sending} onClick={closeDialog}><X size={15}/></button>
    </header>
    <div className="dw-wav-scroll" inert={discard}>
      <div className="dw-wav-tools">
        <div className="dw-wav-block">
          <button title="Loop selection" aria-pressed={loop} onClick={()=>{stop();setLoop(!loop)}}><Repeat size={14}/></button>
          <button title="Play selection (Space)" aria-pressed={playing} onClick={()=>void play()}><Play size={13} fill="currentColor"/></button>
          <button title="Scrub · Hold and drag horizontally from selection start" style={{touchAction:'none',cursor:'ew-resize'}}
            aria-pressed={scrubbing} onPointerDown={scrub}><AudioWaveform size={14}/></button>
          <button title="Stop playback"  onClick={stop}><Square size={11} fill="currentColor"/></button>
        </div>
        <div className="dw-wav-block">
          <button title="Undo edit" disabled={!past.length} onClick={()=>history(false)}><Undo2 size={15}/></button>
          <button title="Redo edit" disabled={!future.length} onClick={()=>history(true)}><Redo2 size={15}/></button>
          <button title="Cut selection" disabled={!length} onClick={()=>apply('cut')}><Scissors size={14}/></button>
          <button title="Copy" onClick={copy}><Copy size={14}/></button>
          <button title="Paste insert (Ctrl+V) · Right-click to overwrite (Alt+V) · Shift-click to mix (Shift+V)"
            disabled={!clipboard} onClick={e=>apply('paste',0,e.shiftKey?'mix':'insert')} onContextMenu={()=>apply('paste',0,'replace')}><ClipboardPaste size={14}/></button>
          {clipboard&&<select aria-label="Paste options" className="dw-wav-paste" value="" onChange={e=>apply('paste',0,e.target.value as Paste)}>
            <option value="" disabled>▾</option><option value="insert">Insert · Ctrl+V</option><option value="replace">Overwrite · Alt+V</option>
            <option value="mix">Mix · Shift+V</option><option value="splice">Replace selection</option>
          </select>}
          <button title="Crop to selection (Ctrl+Delete)" disabled={!length} onClick={()=>apply('crop')}><Crop size={14}/> Crop</button>
        </div>
        <div className="dw-wav-block">
          {action('Trim silence','trim')}
          {action('Fade in','fadeIn')}
          {action('Fade out','fadeOut')}
          {action('De-click','declick')}
          <button title="Reverse (Alt+Left)" onClick={()=>apply('reverse')}><FlipHorizontal2 size={15}/> Reverse</button>
          <button title="Silence (Shift+Delete)" onClick={()=>apply('silence')}><VolumeX size={15}/></button>
        </div>
        <div className="dw-wav-block">
          <button title="Normalize stereo peak (Ctrl+N)" onClick={()=>apply('normalize')}><Sparkles size={13}/> Normalize</button>
          {action('Remove DC','dc')}
          <button title="Clean up (Ctrl+U) · Right-click to capture selected noise (Alt+U)" disabled={sending}
            onClick={clean} onContextMenu={e=>{e.preventDefault();if(!sending)acquire()}}>Clean up{profile?' •':''}</button>
        </div>
        <div className="dw-wav-block">
          <button title="Audio envelopes (E)" disabled={sending} onClick={editEnvelopes}><Spline size={14}/> Envelopes</button>
          <button title="Redraw samples (P)" aria-pressed={pencil} disabled={sending} onClick={togglePencil}><Pencil size={14}/></button>
        </div>
      </div>
      <div className="dw-wav-tools secondary">
        <div className="dw-wav-block">
          <label>Gain <input type="number" min="-60" max="24" step=".5" defaultValue={gain} onBlur={e=>e.currentTarget.value=String(gain)} onChange={e=>setGain(clamp(Number(e.target.value),-60,24))}/> dB</label>
          <button title="Apply gain" disabled={!gain} onClick={()=>apply('gain',gain)}>Apply</button>
        </div>
        <div className="dw-wav-block">
          <label>Pitch <input type="number" min="-24" max="24" step="1" defaultValue={speed} onBlur={e=>e.currentTarget.value=String(speed)} onChange={e=>setSpeed(clamp(Number(e.target.value),-24,24))}/> st</label>
          <button title="Apply pitch and speed together" disabled={!speed} onClick={()=>apply('speed',speed)}>Resample</button>
          <button title="Tune individual notes and warp timing independently (Alt+T)" disabled={sending} onClick={()=>{stop();setTuning(true)}}><Spline size={13}/> Pitch &amp; time</button>
          {onStems&&<button title="Separate stems into Playlist tracks" disabled={sending} onClick={()=>{stop();separate(true)}}><Layers size={13}/> Stems</button>}
        </div>
        <select value="" aria-label="Stereo processing" onChange={e=>{
          const value=e.target.value
          if (value==='wide' || value==='narrow')apply('width',value==='wide'?1.5:.5)
          else if (value)apply(value as Operation)
        }}>
          <option value="" disabled>Stereo</option>
          <option value="mono">Convert to mono</option>
          <option value="swap">Swap channels</option>
          <option value="left">Keep left</option>
          <option value="right">Keep right</option>
          <option value="wide">Widen 150%</option>
          <option value="narrow">Narrow 50%</option>
          <option value="invert">Invert polarity</option>
        </select>
        <button title="Insert 250 ms at selection start · Right-click for the selection length (Insert)" onClick={()=>apply('insertSilence',.25)} onContextMenu={()=>{if(length)apply('insertSilence',length/rate)}}>Insert 250 ms</button>
        <div className="dw-wav-block">
          {(onSlices||onKit) && <button title="Slice to channels" aria-pressed={slicing} onClick={()=>setSlicing(!slicing)}><Scissors size={14}/> Slice</button>}
          <button title="Snap selection to zero crossings" aria-pressed={snap} onClick={()=>setSnap(!snap)}><Magnet size={14}/></button>
          <button title="Waveform" aria-pressed={!spectral} onClick={()=>setSpectral(false)}><AudioLines size={14}/></button>
          <button title="Spectral view" aria-pressed={spectral} onClick={()=>{if(pencil)togglePencil();setSpectral(true)}}>Spectrum</button>
        </div>
      </div>
      {slicing && <div className="dw-wav-tools slices">
        <div className="dw-wav-block">
          <label>Sensitivity <input type="range" aria-label="Transient sensitivity" min="0" max="100" value={sensitivity}
            onChange={e=>setSensitivity(+e.target.value)}/>{sensitivity}%</label>
          <button onClick={detect} title="Place markers at transients">Detect beats</button>
        </div>
        <div className="dw-wav-block">
          <select aria-label="Number of slices" value={pieces} onChange={e=>setPieces(+e.target.value)}>
            {[2,3,4,6,8,12,16,24,32,48,64].map(n=><option key={n} value={n}>{n} parts</option>)}
          </select>
          <button onClick={()=>setCuts(equalCuts(wave,pieces))}>Split evenly</button>
        </div>
        <div className="dw-wav-block">
          <button disabled={cuts.length>=maxSlices-1 || !selection[0] || selection[0]===total || cuts.includes(selection[0])}
            title="Add marker (M) · Both edges (Alt+M)" onClick={()=>markSelection()}>Add marker</button>
          <button disabled={!cuts.length} onClick={()=>setCuts([])}>Clear</button>
        </div>
        <button aria-pressed={soften} onClick={()=>setSoften(!soften)} title="Add short fades to each exported slice">De-click slices</button>
        {onSlices&&<button disabled={sending || !cuts.length} onClick={()=>void sendSlices()}>Send {cuts.length+1} slices to rack</button>}
        {onKit&&<button disabled={sending || !cuts.length} title="Map slices chromatically from C5, 32 per kit"
          onClick={()=>void sendSlices(true)}>Send slices to {cuts.length>=32?'2 kits':'kit'}</button>}
      </div>}
      <div className="dw-wav-info">
        <span>{rate} Hz</span><span>32-bit float</span><span>Stereo</span>
        <strong className={peak>1?'over':''}>{peak ? (20*Math.log10(peak)).toFixed(1) : '−∞'} dBFS{peak>1?' · clipping':''}</strong>
        <b>{total.toLocaleString()} frames</b><span>{duration(total,rate)}</span>
      </div>
      <div className={'dw-wav-plot'+(pencil?' pencil':'')} ref={plot} onPointerDown={mark} onDoubleClick={e=>{
        if(pencil)return
        const rect=e.currentTarget.getBoundingClientRect()
        select(slicing?sliceAt(wave,cuts,view[0]+(e.clientX-rect.left)/rect.width*span):previousClick.current?.outside?[0,0]:allFrames(wave))
        previousClick.current=undefined
      }}
        title={pencil?'Draw on the left or right waveform · Shift draws both · Alt selects · Right-click exits':'Drag to select · Shift-drag to move · Ctrl-click for cursor · Middle-drag to pan and zoom · Arrows move one frame'}>
        <div className="dw-wav-ruler">{timeMarks(view,rate)}</div>
        <div className="dw-wav-canvas"><WaveCanvas wave={wave} view={view} mode={spectral?'spectrum':'wave'}/></div>
        <div className={'dw-wav-range'+(length?' selected':'')} style={{left:(selection[0]-view[0])/span*100+'%',width:length/span*100+'%'}}/>
        {slicing && cuts.map((cut,i)=><button key={i} className="dw-wav-cut" aria-label={'Slice marker '+(i+1)}
          title={'Frame '+cut+' · Ctrl-click to select · Drag to move · Right-click to remove'}
          style={{left:(cut-view[0])/span*100+'%'}} onPointerDown={e=>dragCut(e,i)}
          onDoubleClick={e=>{e.stopPropagation();select([cut,cuts[i+1]??total])}} onClick={e=>{if(!e.detail)select([cut,cuts[i+1]??total])}}>{i+2}</button>)}
        <div ref={cursor} className="dw-wav-cursor" hidden/>
      </div>
      <div className="dw-wav-overview" title="Drag to scroll · Drag either edge to zoom" onPointerDown={scrollOverview}>
        <WaveCanvas wave={wave} view={allFrames(wave)} mode="overview"/>
        <i style={{left:view[0]/total*100+'%',width:span/total*100+'%'}}>
          <b data-side="left"/><b data-side="right"/>
        </i>
      </div>
      <div className="dw-wav-tools bounds">
        <button onClick={()=>select(allFrames(wave))}>Select all</button>
        {edgeField(0)}{edgeField(1)}
        <span>{length?duration(length,rate)+' selected':'No selection'}</span>
        <div className="dw-wav-block">
          <button title="Zoom out" onClick={()=>zoom(.5)}><Minus size={14}/></button>
          <button title="Zoom in" onClick={()=>zoom(2)}><ZoomIn size={14}/></button>
          <button title="Zoom to selection" disabled={!length} onClick={()=>setView(fitView(selection,total))}><MoveHorizontal size={14}/></button>
          <button title="Fit sample" onClick={()=>setView(allFrames(wave))}><Maximize2 size={14}/></button>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        <small role="status">{status || (pencil?'Draw samples · Shift for stereo · Right-click to exit':slicing?'Double-click a slice to select it. Drag markers or right-click to remove.':length?'WAV, Rack and Playlist use the selection':'Drag to select audio')}</small>
        <button disabled={sending} onClick={()=>void send('export')} title="Export a 16-bit stereo WAV"><Download size={13}/> Save WAV</button>
        <button disabled={sending} onClick={()=>void send('add')}>Add to rack</button>
        <button disabled={sending} title="Send to Playlist (Shift+C)" onClick={()=>void send('playlist')}>Send to Playlist</button>
        {!channel.drum&&(!capture||capture.slot!==undefined)&&<button disabled={sending} className="primary"
          title={capture?'Store the full edited audio in this effect slot':'Replace the source with the full edited audio'}
          onClick={()=>void send('replace')}>{capture?'Keep in Edison':'Replace sample'}</button>}
      </footer>
    </div>
    {discard && <div className="dw-wav-confirm" role="alertdialog" aria-label="Discard audio edits">
      <div><b>Discard audio edits?</b>
        <button onClick={keep} autoFocus>Keep editing</button>
        <button onClick={close}>Discard</button>
      </div>
    </div>}
  </section>
  {separating&&onStems&&<WaveStems region={region} name={stem} placement={stemClip?channel:undefined}
    send={onStems} close={()=>{
      if(mode==='stems')return close()
      separate(false)
      requestAnimationFrame(()=>dialog.current?.focus({preventScroll:true}))
    }}/>}
  {envelopes&&<WaveEnvelope region={region} name={stem} previous={past.find(p=>p.wave!==wave)?.wave} clipboard={clipboard}
    close={next=>{
      if(next){
        setPast(saveHistory(past,region))
        setFuture([])
        display(next)
        setStatus('Envelopes applied')
      }
      setEnvelopes(false)
      requestAnimationFrame(()=>dialog.current?.focus({preventScroll:true}))
    }}/>}
  {cleaning&&<WaveRepair region={region} name={stem} profile={profile} remember={p=>{
    remember(p)
    if(p)select([0,0])
  }} close={next=>{
    if(next){
      setPast(saveHistory(past,region))
      setFuture([])
      display(next)
      setStatus('Clean up applied')
    }
    setCleaning(false)
    requestAnimationFrame(()=>dialog.current?.focus({preventScroll:true}))
  }}/>}
  {tuning&&<WaveTune region={region} bpm={bpm} signature={signature} name={stem} onSave={onSave}
    channel={channel.id} channels={channels} onScore={onScore}
    close={next=>{
      if(next) {
        setPast(saveHistory(past,region))
        setFuture([])
        display(next)
        setStatus('Pitch and time applied')
      }
      setTuning(false)
      requestAnimationFrame(()=>dialog.current?.focus({preventScroll:true}))
    }}/>}
  </>
}
