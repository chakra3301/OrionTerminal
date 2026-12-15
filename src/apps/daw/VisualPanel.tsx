import { useEffect, useRef, useState } from 'react'
import { Film, Snowflake } from 'lucide-react'
import { Knob, Tool } from './controls'
import type { Automation, Effect } from './model'
import { nativeLibrary, type Library } from './library'
import type { Monitor } from './fxDisplay'
import type { MixerControls } from './MixerLevel'
import { writeExport } from './persistence'
import { makeVisual, visualLooks, visualOf, visualDimensions, type VisualPatch } from './visualizer'
import { VisualControl, VisualLayers, addVisualLayer, revealVisual, updateVisual } from './VisualLayers'
import { VisualContent } from './VisualContent'
import { VisualWizard } from './VisualSceneWizard'
import { VisualScreen } from './VisualScreen'
import { drawsVisual } from './visualRender'
import { movieSupported } from './videoEncoder'
import { renderVideo } from './visualExport'
import './visual.css'

type Props=Monitor&{
  fx:Effect;patch:(v:Partial<Effect>,group?:string)=>void
  controls?:MixerControls;lanes?:Automation[];library?:Library
}
const options=<T extends string|number,>(current:T,choices:T[])=>[...new Set([...(choices.includes(current)?[]:[current]),...choices])].map(n=>
  <option key={n} value={n}>{n}</option>)
const tabs=['Main','Add content','Settings','Render log','Wizard']
export function VisualPanel({insert=0,slot=0,...rest}:Props){
  const [active,select]=useState(0)
  const [preview,audition]=useState<Effect>()
  const [full,maximize]=useState(false)
  const [frozen,freeze]=useState(false)
  const [mbps,quality]=useState(6)
  const [log,note]=useState<string[]>([])
  const [progress,report]=useState<{label:string;n:number}>()
  const root=useRef<HTMLDivElement>(null)
  const job=useRef<AbortController|null>(null)
  const {fx,controls,audio}=rest
  const timeline=controls?.timeline
  const message=(s:string)=>note(list=>list.at(-1)===s?list:[...list.slice(-39),s])
  const props={...rest,insert,slot,message}
  const p=visualOf(fx)
  const {width,height}=visualDimensions(p)
  const apply=(fields:Partial<VisualPatch>,group?:string)=>updateVisual(props,{...p,...fields},[],group)
  const ready=movieSupported()
  const missing=p.layers.filter(l=>!drawsVisual(l.app)).length
  const wait=p.media.filter(m=>!m.data&&!m.embedded&&!(nativeLibrary&&m.factory)).length
  const summary=width+' × '+height+' · '+Math.min(60,p.fps)+' fps · '+(timeline?.mode==='pattern'?'Pattern':timeline?.range?'Selection':'Song')
  useEffect(()=>()=>job.current?.abort(),[])
  function load(i:number){
    const preset=makeVisual(i)
    if(updateVisual(props,{...p,layers:preset.layers},p.layers.map(x=>x.id))){
      select(i===5&&!p.media.length?1:0)
      revealVisual(root.current,preset.layers[0]?.id)
      message('Loaded '+visualLooks[i]+'.')
    }
  }
  async function encode(){
    if(!timeline||job.current)return
    const task=new AbortController()
    job.current=task
    const {signal}=task
    message('Rendering '+summary+'.')
    report({label:'Preparing',n:0})
    try{
      let last=0
      const blob=await renderVideo(fx,insert,slot,timeline,mbps,signal,(label,n)=>{
        if(n!==1&&performance.now()-last<80)return
        last=performance.now()
        report({label,n})
      })
      signal.throwIfAborted()
      report({label:'Saving',n:1})
      message(await writeExport(timeline.source.name,'mp4',blob)?'Saved MP4 · '+(blob.size/1048576).toFixed(2)+' MiB.':'Save canceled.')
    }catch(e){message(signal.aborted?'Export canceled.':e instanceof Error?e.message:'Movie export failed.')}
    finally{job.current=null;report(undefined)}
  }
  const fps=<select aria-label="Video frame rate" value={p.fps} onChange={e=>apply({fps:+e.target.value})}>
    {options(p.fps,[12,24,25,30,50,60])}</select>
  const aspect=<select aria-label="Video aspect ratio" value={p.aspect} onChange={e=>apply({aspect:e.target.value})}>
    {options(p.aspect,['16:9','4:3','1:1','3:4','4:5','9:16','21:9'])}</select>
  return <div className={'dv-root'+(full?' large':'')} ref={root}>
    <div className="dv-editor">
      <div className="dv-tabs">{tabs.map((t,i)=><button key={t} aria-pressed={i===active} onClick={()=>select(i)}>{t}</button>)}
        <select aria-label="Visualizer preset" value="" onChange={e=>load(+e.target.value)}>
          <option value="" disabled>Presets</option>
          {visualLooks.map((look,i)=><option key={i} value={i}>{look}</option>)}
        </select>
      </div>
      <div className="dv-work">
        {active===0?<VisualLayers {...props}/>:active===1?
          <VisualContent patch={p} apply={apply} message={message} add={(kind,id)=>{
            select(0)
            revealVisual(root.current,addVisualLayer(props,kind,id))
          }}/>:active===2?<div className="dv-settings">
          <b>Video export</b>
          <label>Aspect ratio {aspect}</label>
          <label>Output width<select aria-label="Video width" value={p.width} onChange={e=>apply({width:+e.target.value})}>
            {options(p.width,[360,480,540,640,720,960,1080,1280,1440,1920])}
          </select></label>
          <label>Frame rate {fps}</label>
          <label>Target bitrate<select aria-label="Video bitrate" value={mbps} onChange={e=>quality(+e.target.value)}>
            {[1,2,4,6,8,12,16,24].map(n=><option key={n} value={n}>{n} Mbps</option>)}
          </select></label>
          <div>{summary}</div>
          <small>MP4 · H.264 · AAC stereo at 48 kHz. Up to 1920 pixels per side and 60 fps. The export uses the current transport mode and time selection.</small>
          <small>Up to 256 MiB per video. About {Math.floor(256*8/(mbps+.2))} seconds at this target bitrate.</small>
          {!ready&&<small>H.264 or AAC is unavailable in this browser.</small>}
        </div>:active===4?<VisualWizard fx={fx} library={rest.library} source={timeline?.source} audition={audition} message={message}
          use={(scene,name)=>{
            const next=visualOf(scene)
            if(updateVisual(props,next,p.layers.map(x=>x.id),undefined,scene)){
              select(0)
              revealVisual(root.current,next.layers[0]?.id)
              message('Loaded '+name+' · '+next.layers.length+' layers.')
            }
          }}/>:<div className="dv-log">
          {log.length?log.map((s,i)=><div key={i}>{s}</div>):'Ready.'}
        </div>}
        <aside>
          <button className="dv-btn" onClick={()=>select(2)}><Film size={13}/>Video</button>
          <button className="dv-btn primary" disabled={!progress&&(!timeline||!ready||active===4)}
            onClick={()=>progress?job.current?.abort():void encode()}>{progress?'Cancel':'Export video'}</button>
          <Tool active={frozen} title="Freeze preview" onClick={()=>freeze(!frozen)}><Snowflake size={20}/></Tool>
          {active!==2&&<><label>Frame rate{fps}</label><label>Aspect ratio{aspect}</label></>}
          {active!==4&&[1,0].map(tag=><div className="dv-camera" key={tag}>
            {tag?'Rotate':'Zoom'}
            <VisualControl tag={tag} props={props}>{(v,set,menu)=>
              <Knob title={tag?'Camera rotation':'Camera zoom'} size={30} value={v} set={set} menu={menu} reset={.5}/>}
            </VisualControl>
          </div>)}
          <b>ORION</b>
        </aside>
      </div>
      <button className="dv-status" title={log.at(-1)??summary} onClick={()=>select(3)}>
        {progress?<><progress value={progress.n} max={1}/>{progress.label} · {Math.round(progress.n*100)}%</>:
          log.at(-1)??(missing||wait?[missing?missing+' unsupported layers':'',wait?wait+' files to relink':''].filter(Boolean).join(' · '):summary)}
      </button>
    </div>
    <VisualScreen fx={active===4&&preview?preview:fx} insert={insert} slot={slot} audio={audio} timeline={timeline} full={full}
      zoom={()=>maximize(!full)} frozen={frozen||!!progress} message={message}/>
  </div>
}
