import { useEffect, useRef, type RefObject } from 'react'
import { Camera, Maximize2, Minimize2 } from 'lucide-react'
import { Tool } from './controls'
import type { Monitor } from './fxDisplay'
import type { MixerControls } from './MixerLevel'
import type { Effect } from './model'
import { writeExport } from './persistence'
import { visualOf, visualDimensions } from './visualizer'
import { visualTimeline } from './visualTimeline'
import { LiveSpectrum } from './visualSound'
import { VisualRender } from './visualRender'
import { VisualFiles } from './visualMedia'

type Props=Monitor&{
  fx:Effect;timeline?:MixerControls['timeline'];full:boolean;zoom:()=>void
  frozen:boolean;message:(s:string)=>void
}
export function VisualScreen(props:Props){
  const {fx,insert=0,slot=0,audio,full,zoom,timeline}=props
  const image=useRef<HTMLCanvasElement>(null)
  const position=useRef<HTMLSpanElement>(null)
  const frequency=useRef<HTMLSpanElement>(null)
  const settings=useRef(props)
  settings.current=props
  const patch=visualOf(fx)
  const {width,height}=visualDimensions(patch,800)
  useEffect(()=>{
    const canvas=image.current!
    const renderer=new VisualRender()
    const files=new VisualFiles()
    const live=audio&&new LiveSpectrum(audio,insert,slot)
    let request=0,last=-1,previous=-1,frames=0,from=0,release=false
    let plan:ReturnType<typeof visualTimeline>|undefined,old:Props|undefined
    function render(now:number){
      const current=settings.current,fx=current.fx,p=visualOf(fx)
      const {source,mode,pattern,cursor,playing}=current.timeline??{}
      const change=old?.fx!==fx||old.timeline?.source!==source||old.timeline?.mode!==mode||old.timeline?.pattern!==pattern
      if(change){
        plan=visualTimeline(fx,insert,slot,source,mode,pattern)
        void files.sync(p).catch(e=>{if(!release&&settings.current.fx===fx)current.message(String(e.message))})
      }
      const step=cursor?.get()??0
      const time=plan!.time(step)
      const active=!!playing&&!current.frozen
      const fps=Math.min(p.fps,60)
      const force=change||old?.frozen!==current.frozen||previous!==time&&!active||old?.timeline?.playing!==playing
      old=current
      if(!force&&(current.frozen||now-last<(active?1000/fps-1:83)))return
      const signals=live?.read(plan!.inputs,active?time:now/1000)
      const state=plan!.sample(time,link=>audio?.controller(link.source,link.slot,link.output,link.channel),signals)
      renderer.draw(canvas,state,signals??new Map(),files.preview(p,time,active))
      if(position.current)position.current.textContent=String(Math.floor(time/60)).padStart(2,'0')+':'+(time%60).toFixed(2).padStart(5,'0')
      const elapsed=now-from
      frames++
      if(elapsed>=1000||force){
        if(frequency.current)frequency.current.textContent=active?(frames*1000/elapsed).toFixed(1)+' fps':current.frozen?'Frozen':'Paused'
        frames=0
        from=now
      }
      previous=time
      last=active&&last>0&&now-last<1.5*1000/fps?last+1000/fps:now
    }
    function paint(now:number){
      try{render(now);request=requestAnimationFrame(paint)}
      catch(e){settings.current.message(e instanceof Error?e.message:'Cannot draw this visual.')}
    }
    request=requestAnimationFrame(paint)
    return ()=>{release=true;cancelAnimationFrame(request);live?.destroy();renderer.destroy();files.destroy()}
  },[audio,insert,slot])
  async function snapshot(image:RefObject<HTMLCanvasElement|null>){
    if(!image.current)return
    try{
      const png=await new Promise<Blob|null>(r=>image.current!.toBlob(r,'image/png'))
      if(!png)throw Error('Cannot capture this preview.')
      if(await writeExport((timeline?.source.name??'Orion')+' frame','png',png))props.message('Saved preview frame.')
    }catch(e){props.message(e instanceof Error?e.message:'Frame export failed.')}
  }
  return <div className="dv-screen">
    <div><b>Visualizer</b><span ref={position}/><span ref={frequency}/>
      <Tool title="Save preview frame" onClick={()=>void snapshot(image)}><Camera size={13}/></Tool>
      <Tool title={full?'Exit large preview':'Enlarge preview'} onClick={zoom}>{full?<Minimize2 size={13}/>:<Maximize2 size={13}/>}</Tool>
    </div>
    <canvas ref={image} width={width} height={height} aria-label="Visualizer preview" onDoubleClick={zoom}/>
  </div>
}
