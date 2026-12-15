import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MenuItem, Popup } from './controls'
import { clipProbe } from './editorsAudio'
import { imageOf, type SourceDisplay } from './editorsSpectral'
import { clamp, type Channel, type Clip, type Pattern } from './model'
import type { TempoMap } from './tempo'
import { loadWave } from './waveAudio'
import { runAudioJob } from './wavePitch'

export function useSourceDisplays(audio:Map<string,Channel>,message:Popup['message']){
  const [views,store]=useState(new Map<string,SourceDisplay>())
  const [busy,wait]=useState<string>()
  const current=useRef<AbortController|null>(null)
  useEffect(()=>()=>current.current?.abort(),[])
  useEffect(()=>{
    if(!views.size)return
    const used=new Map<string,string|undefined>()
    for(const c of audio.values())used.set(c.id,c.sample)
    const next=new Map([...views].filter(([id,v])=>used.get(id)===v.sample))
    if(next.size!==views.size)store(next)
  },[audio,views])
  async function set(c:Channel,mode:'Combined'|'Stereo'|'Spectral'){
    current.current?.abort()
    const next=new Map(views)
    const cached=next.get(c.id)
    next.delete(c.id)
    if(!c.sample||mode==='Combined'){
      wait(undefined)
      return store(next)
    }
    const work=current.current=new AbortController()
    try{
      wait(c.id)
      const image=cached&&cached.sample===c.sample?cached:
        await runAudioJob(imageOf(await loadWave(c)),work.signal,()=>{})
      if(work.signal.aborted)return
      next.set(c.id,{...image,mode,sample:c.sample})
      // Bound bitmap storage. Retain no decoded sample buffers.
      if(next.size>64)next.delete(next.keys().next().value!)
      store(next)
    }catch(e){
      if(!work.signal.aborted)message('Audio clip preview',e instanceof Error?e.message:String(e))
    }finally{
      if(work===current.current){current.current=null;wait(undefined)}
    }
  }
  function menu(c:Channel):MenuItem{
    const active=views.get(c.id)?.mode??'Combined'
    return {text:'Waveform view',hint:busy===c.id?'Preparing…':active,disabled:!c.sample,children:
      (['Combined','Stereo','Spectral'] as const).map(text=>({
        text,checked:text===active,run:()=>void set(c,text),
      })),
    }
  }
  return {views,busy,menu}
}

type Props={a:Pattern;c:Channel;clip:Clip;bpm:number;clock:TempoMap;px:number;offset:number;width:number;mode:SourceDisplay
  gain:boolean;fades:boolean}
export const AudioImage=memo(function AudioImage({a,c,clip,bpm,clock,px,offset,width,mode,gain,fades}:Props){
  const ref=useRef<HTMLCanvasElement>(null)
  const spectral=mode.mode==='Spectral'
  const resolution=clamp(Math.ceil(width*1.5),8,2048)
  useLayoutEffect(()=>{
    const canvas=ref.current!,ctx=canvas.getContext('2d')
    if(!ctx)return
    const probe=clipProbe(a,c,clip,bpm,clock,gain,fades)
    const {left,right,bins,rows}=mode
    const data=spectral?ctx.createImageData(resolution,rows):undefined
    ctx.clearRect(0,0,resolution,rows)
    ctx.fillStyle=getComputedStyle(canvas).color
    const step=width/resolution/px
    for(let i=0;i<resolution;i++){
      const p=probe(offset/px+(i+.5)*step)
      if(!p||!p.gain)continue
      const x=clamp(Math.floor(p.index*left.length),0,left.length-1)
      if(data) {
        const level=20*Math.log10(p.gain)*255/90
        for(let y=0;y<rows;y++){
          const pos=(y*resolution+i)*4
          const power=clamp((bins[x*rows+y]!+level)/255,0,1)
          data.data[pos]=255
          data.data[pos+1]=85+power*166
          data.data[pos+2]=155+power*54
          data.data[pos+3]=255*Math.min(1,1.2*power**1.4)
        }
      }else{
        const after=probe(offset/px+(i+1.5)*step)
        const radius=Math.min(48,Math.max(0,Math.floor(Math.abs((after?.index??p.index)-p.index)*left.length/2)))
        let l=0,r=0
        for(let k=Math.max(0,x-radius);k<=Math.min(left.length-1,x+radius);k++){
          l=Math.max(l,left[k]!)
          r=Math.max(r,right[k]!)
        }
        const amp=(v:number)=>Math.min(1,v*p.gain)*rows*.24
        ctx.fillRect(i,rows*.25-amp(l),1,Math.max(1,2*amp(l)))
        ctx.fillRect(i,rows*.75-amp(r),1,Math.max(1,2*amp(r)))
      }
    }
    if(data)ctx.putImageData(data,0,0)
  },[a,c,clip,bpm,clock,px,offset,width,mode,gain,fades,spectral,resolution])
  return <canvas className="daw-ed-score" ref={ref} width={resolution} height={mode.rows}
    style={{width,marginLeft:offset}} aria-label={mode.mode+' audio preview'}/>
})
