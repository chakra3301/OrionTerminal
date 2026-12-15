import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { ChevronDown, FolderOpen, MousePointer2, Pencil, Plus, Repeat2 } from 'lucide-react'
import { chTarget, matches } from './automation'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { imageControl, imageKey, imageParams, imageScale, type ImageParam } from './spectralControls'
import { drag, Knob, percent, Tool, usePopup } from './controls'
import { clamp, uid } from './model'
import { decodeAudio } from './persistence'
import { analyzeImage, audioWave } from './spectralAnalysis'
import { frequencyModes, imageCurves, loops, packPlanes, unpackPlanes, type SpectralImage } from './spectralImage'
import { blankImage, drawSpectrum, imageTransform, importPicture, paintImage } from './spectralPaint'
import { runAudioJob } from './wavePitch'
import './harmonicImage.css'

type Props={
  image?:SpectralImage
  controls:MixerControls;channel:string;insert:number;part:number
  update:(next?:SpectralImage,group?:string)=>void
  preview:(next:SpectralImage)=>void
}
const playback=(n:number)=>Number(n.toFixed(3))+'×'
const seconds=(n:number)=>Number(n.toFixed(3))+' s'
const notes=(n:number)=>Number(n.toFixed(2))+' st'
type Numeric={ [K in keyof SpectralImage]-?:SpectralImage[K] extends number?K:never }[keyof SpectralImage]
const tabs=['Time','Level','Frequency','Loop'] as const
const initial='Drag audio or a picture here'
export function HarmonicImage({image:v,update,preview,controls,channel,insert,part}:Props) {
  const {menu,message}=usePopup()
  const canvas=useRef<HTMLCanvasElement>(null)
  const [draw,pen]=useState(false)
  const [pitch,viewPitch]=useState(false)
  const [width,brush]=useState(1)
  const [level,paint]=useState(200)
  const [tab,show]=useState(0)
  const [status,notice]=useState('')
  const [hover,over]=useState(false)
  const file=useRef<HTMLInputElement>(null)
  const busy=useRef<AbortController|null>(null)
  const pixels=useMemo(()=>v?.pixels?unpackPlanes(v):undefined,[v?.pixels,v?.width,v?.height,v?.pitch])
  const frequency=pitch&&v?.pitch===true
  useLayoutEffect(()=>{
    if(pixels&&canvas.current&&v)drawSpectrum(canvas.current,v.width,v.height,pixels,frequency)
  },[pixels,frequency])
  useEffect(()=>()=>busy.current?.abort(),[])
  const target=(key:ImageParam)=>({insert,target:chTarget(channel,imageKey(part,key))})
  const change=(next:Partial<SpectralImage>,group?:string)=>{if(v)update({...v,...next},group)}
  const choose=()=>file.current?.click()
  function create(){
    pen(true);viewPitch(false);notice('')
    update(blankImage())
  }
  async function read(f:File) {
    busy.current?.abort()
    const job=busy.current=new AbortController()
    notice('Reading '+f.name)
    try{
      const image=/\.(png|jpe?g|webp|bmp|gif)$/i.test(f.name)?await importPicture(f):
        await runAudioJob(analyzeImage(audioWave((await decodeAudio(f)).audio),f.name),job.signal,x=>notice('Analyzing '+percent(x)))
      if(job.signal.aborted)return
      update(image)
      pen(false);viewPitch(false);show(0)
    }catch(e){if(!job.signal.aborted)message('Cannot open spectrum',e instanceof Error?e.message:String(e))}
    finally{if(busy.current===job){busy.current=null;notice('')}}
  }
  function stroke(e:PointerEvent<HTMLCanvasElement>){
    if(!pixels||!v||e.button===1)return
    e.preventDefault()
    e.stopPropagation()
    const rect=e.currentTarget.getBoundingClientRect()
    const point=(x:number,y:number):[number,number]=>[
      Math.floor(clamp((x-rect.left)/rect.width,0,.99999999)*v.width),
      Math.floor(clamp(1-(y-rect.top)/rect.height,0,.99999999)*v.height),
    ]
    const group=uid()
    let last=point(e.clientX,e.clientY)
    const down=last[0]/v.width
    if(e.metaKey||e.ctrlKey){
      const region=(col:number)=>{
        const start=Math.min(down,col/v.width)
        const end=Math.max(down,col/v.width)+1/v.width
        change({start,end:Math.min(1,end),offset:start,loop:v.loop||1},group)
      }
      region(last[0])
      drag(e,(_x,_y,ev)=>region(point(ev.clientX,ev.clientY)[0]))
      return
    }
    if(draw){
      const copy=pixels.slice()
      const intensity=e.button===2||e.altKey?0:level
      const line=(next:[number,number])=>{
        paintImage(copy,v.width,v.height,last,next,intensity,width-1)
        drawSpectrum(canvas.current!,v.width,v.height,copy,false)
        last=next
      }
      viewPitch(false)
      line(last)
      drag(e,(_x,_y,ev)=>line(point(ev.clientX,ev.clientY)),()=>change({pixels:packPlanes(copy)},group))
      return
    }
    let lastPlay=-Infinity
    const scrub=(point:[number,number])=>{
      const offset=point[0]/Math.max(1,v.width-1)
      const next={...v,offset}
      if(e.button===2)next.formant=clamp(v.formant+24*(point[1]-last[1])/v.height,-48,48)
      if(e.button===2&&controls.changeMany)controls.changeMany([
        {target:target('offset'),value:offset},{target:target('formant'),value:imageControl('formant',next.formant)},
      ],group)
      else controls.change(target('offset'),offset,group)
      if(performance.now()-lastPlay>125){
        preview({...next,speed:0})
        lastPlay=performance.now()
      }
    }
    scrub(last)
    drag(e,(_x,_y,ev)=>scrub(point(ev.clientX,ev.clientY)))
  }
  const dial=(key:Numeric,label:string,min:number,max:number,reset:number,step=.01,display:(v:number)=>string=percent)=>{
    const name='Image '+label.toLowerCase()
    const k=key as ImageParam
    if(!imageParams.includes(k))return <label className="dw-hm-dial" key={key}>
      <Knob title={name} value={v![key]} min={min} max={max} reset={reset} step={step} display={display}
        size={23} set={(value,g)=>change({[key]:clamp(value,min,max)},g)}/>
      <span>{label}</span><small>{display(v![key])}</small>
    </label>
    const t=target(k)
    const lane=controls.project?.automation.find(a=>matches(a,t))
    const log=k==='speed'||k==='duration'
    return mixerLevel(imageControl(k,v![k]),lane,controls,x=>{
      const value=imageScale(k,x)
      return <label className="dw-hm-dial" key={key}>
        <Knob title={name} value={log?x:value} min={log?0:min} max={log?1:max} reset={log?imageControl(k,reset):reset}
          step={log?.001:step} display={log?y=>display(imageScale(k,y)):display} size={23}
          menu={e=>controls.menu(e,t)} set={(y,g)=>controls.change(t,log?y:imageControl(k,y),g)}/>
        <span>{label}</span><small>{display(value)}</small>
      </label>
    },t)
  }
  const select=(key:'loop'|'curve'|'pitchCurve'|'mode',label:string,list:string[])=>
    <label className="dw-hm-dial"><span>{label}</span>
      <select aria-label={'Image '+label.toLowerCase()} value={v![key]} onChange={e=>change({[key]:+e.target.value})}>
        {list.map((name,i)=><option key={i} value={i}>{name}</option>)}
      </select>
    </label>
  const details=v?v.width+' × '+v.height+' · '+seconds(v.duration):''
  return <div className={'dw-hm-grid dw-image'+(hover?' hover':'')}
    onDragOver={e=>{
      if(!e.dataTransfer.types.includes('Files'))return
      e.preventDefault();e.stopPropagation();over(true)
    }}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))over(false)}}
    onDrop={e=>{
      e.preventDefault();e.stopPropagation();over(false)
      const f=e.dataTransfer.files[0]
      if(f)void read(f)
    }}>
    <input ref={file} type="file" hidden accept="audio/*,.wav,.wv,.ogg,.flac,.aiff,.png,.jpg,.jpeg,.webp,.bmp,.gif"
      onChange={e=>{const f=e.target.files?.[0];if(f)void read(f);e.target.value=''}}/>
    <div className="dw-hm-heading">
      <Tool title="Load audio or picture" onClick={choose}><FolderOpen size={14}/></Tool>
      <Tool title="New spectral image" onClick={create}><Plus size={13}/></Tool>
      <Tool title="Scrub and audition" disabled={!pixels} active={!draw} onClick={()=>pen(false)}><MousePointer2 size={13}/></Tool>
      <Tool title="Draw partials · right-click to erase" disabled={!pixels} active={draw} onClick={()=>{pen(true);viewPitch(false)}}><Pencil size={13}/></Tool>
      <Tool title="Spectral image tools" onClick={e=>menu(e,[
        {text:'Load audio or picture…',run:choose},{text:'New spectral image',run:create},
        ...(v&&pixels?[
          null,
          {text:'Show frequency plane',disabled:!v.pitch,checked:frequency,run:()=>{viewPitch(!pitch);pen(false)}},
          {text:'Reverse time',run:()=>update(imageTransform(v,pixels,'reverse'))},
          {text:'Flip vertically',run:()=>update(imageTransform(v,pixels,'flip'))},
          {text:'Normalize levels',run:()=>update(imageTransform(v,pixels,'normalize'))},
          {text:'Remove frequency plane',disabled:!v.pitch,run:()=>update(imageTransform(v,pixels,'pitch'))},
          {text:'Reset playback',run:()=>change({offset:0,speed:1,start:0,end:1,loop:0})},
        ]:[]),
        ...(v?[null,{text:'Remove image',run:()=>update(undefined)}]:[]),
      ])}>Tools<ChevronDown size={12}/></Tool>
      <output title={v?.name}>{status||v?.name}</output>
      {draw&&pixels?<><input aria-label="Brush brightness" type="range" min="8" max="255" value={level} onChange={e=>paint(+e.target.value)}/>
        <select aria-label="Brush radius" value={width} onChange={e=>brush(+e.target.value)}>
          {[1,2,3,5,9,13].map(w=><option key={w}>{w}</option>)}
        </select></>:<small>{details}</small>}
    </div>
    <div className="dw-image-plot">
      {pixels&&v?<><canvas ref={canvas} onContextMenu={e=>e.preventDefault()} onPointerDown={stroke}
        aria-label="Spectral image" title="Drag to scrub · Ctrl/Cmd-drag for loop region · Pencil to paint"/>
        {v.loop!==0&&<i style={{left:percent(v.start),width:percent(v.end-v.start)}}/>}
        <b style={{left:percent(v.offset)}}/></>:
        <button type="button" className="dw-image-empty" onClick={choose}>
          <FolderOpen size={22}/><strong>{status||v?.source||initial}</strong>
          <span>{v?.source?'Locate the sample in your library or choose it here':'Time runs to the right. Bright rows add partials, starting at the bottom.'}</span>
        </button>}
    </div>
    <div className="dw-hm-options">
      {tabs.map((title,i)=><Tool key={i} title={'Image '+title} active={tab===i} onClick={()=>show(i)}>{title}</Tool>)}
      {v&&<Tool title="Cycle image loop mode" active={v.loop>0} onClick={()=>change({loop:((v.loop+1)%3) as 0|1|2})}>
        <Repeat2 size={12}/>{loops[v.loop]}</Tool>}
    </div>
    <div className="dw-hm-knobs">
      {!v?<button className="dw-image-new" onClick={create}>Draw a new spectrum</button>:
        tab===0?<>{dial('offset','Position',0,1,0,.001)}{dial('speed','Speed',-32,32,1,.01,playback)}
          {dial('duration','Length',.001,300,Math.min(300,v.width/100),.001,seconds)}
          {dial('smooth','Smooth',0,1,.12)}{dial('sharp','Sharp',-1,1,0)}
          <Tool title="Freeze spectrum" active={v.speed===0} onClick={()=>controls.change(target('speed'),imageControl('speed',v.speed?0:1))}>Hold</Tool></>:
        tab===1?<>{select('curve','Gain curve',imageCurves)}{dial('gain','Brightness',0,2,1)}
          {dial('mix','Gain mix',0,1,1)}{dial('level','Level',0,4,1)}</>:
        tab===2?<>{select('mode','Pitch mode',frequencyModes)}{select('pitchCurve','Pitch curve',imageCurves)}
          {dial('scale','Pitch scale',-2,2,1)}{dial('formant','Formant',-48,48,0,.1,notes)}{dial('formantMix','Formant mix',0,1,0)}</>:
        <>{select('loop','Loop mode',loops)}{dial('start','Loop start',0,v.end*.999999,0,.001)}
          {dial('end','Loop end',v.start+(1-v.start)*.000001,1,1,.001)}
          <Tool title="Select entire image" onClick={()=>change({start:0,end:1,offset:0})}>Full</Tool></>}
    </div>
  </div>
}
