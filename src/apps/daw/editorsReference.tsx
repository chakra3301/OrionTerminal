import { memo, useEffect, useRef, useState, type RefObject } from 'react'
import { usePopup, type MenuItem } from './controls'
import { audioExt, decodeAudio, writeExport } from './persistence'
import { exportMidi } from './formats'
import type { EditorProps } from './Editors'
import type { Channel, Pattern, Project } from './model'

const eventName='orion:piano-reference'
export function routePianoDrop(files:File[],x:number,y:number) {
  if(files.length!==1||!audioExt.test(files[0]!.name))return false
  const element=document.elementFromPoint(x,y)?.closest('[data-daw-timeline="piano"]')
  if(!element)return false
  element.dispatchEvent(new CustomEvent(eventName,{detail:files[0],bubbles:true}))
  return true
}

type Wave={name:string;seconds:number;peaks:number[]}
function peaks(audio:AudioBuffer) {
  const count=Math.min(12288,audio.length)
  const result=new Float32Array(count)
  for(let ch=0;ch<Math.min(2,audio.numberOfChannels);ch++) {
    const data=audio.getChannelData(ch)
    for(let i=0;i<count;i++) {
      const start=Math.floor(i*data.length/count),end=Math.floor((i+1)*data.length/count)
      let value=result[i]!
      for(let j=start;j<end;j++)value=Math.max(value,Math.abs(data[j]!))
      result[i]=value
    }
  }
  return Array.from(result)
}
type View={x:number;y:number;width:number;height:number}
type Props={wave:Wave;px:number;offset:number;length:number;view:View}
const Background=memo(function Background({wave,px,offset,length,view}:Props) {
  const left=Math.max(0,offset*px-view.x),end=Math.min(view.width,(offset+length)*px-view.x)
  if(end<=left||length<=0)return null
  const count=wave.peaks.length
  const scale=count/(length*px)
  const lines:string[]=[]
  for(let x=left;x<end;x++) {
    const from=Math.floor((x+view.x-offset*px)*scale)
    const to=Math.min(count,Math.ceil((x+1+view.x-offset*px)*scale))
    let value=0
    for(let k=Math.max(0,from);k<to;k++)value=Math.max(value,wave.peaks[k]!)
    const h=Math.min(48,Math.round(value*45))
    if(h)lines.push('M'+Math.floor(x)+' '+(50-h)+'v'+(h*2))
  }
  return <svg style={{position:'absolute',pointerEvents:'none',left:view.x,top:view.y,opacity:.36}}
    aria-label={'Background waveform · '+wave.name} width={view.width} height={view.height}
    viewBox={'0 0 '+view.width+' 100'} preserveAspectRatio="none">
    <path d={lines.join('')} stroke="#85bcd7" strokeWidth={1.2}/>
    <path d={'M'+left+' 50H'+end} stroke="#accbde" strokeWidth={.25}/>
  </svg>
})

export function useWaveReference(project:Project,pattern:Pattern,piano:boolean,grid:RefObject<HTMLDivElement|null>) {
  const {message}=usePopup()
  const input=useRef<HTMLInputElement>(null)
  const token=useRef(0)
  const [wave,set]=useState<Wave>()
  const [show,visible]=useState(true)
  const [fit,stretch]=useState(false)
  const [offset,position]=useState(0)
  function reset() {
    token.current++
    position(0)
    stretch(false)
    visible(true)
  }
  function useAudio(c:Channel) {
    if(!c.peaks||!c.duration)return message('Background waveform','This sample has no waveform preview.')
    reset()
    set({name:c.name,seconds:c.duration,peaks:c.peaks})
  }
  async function load(file:File) {
    const id=++token.current
    try {
      const {audio}=await decodeAudio(file)
      if(id!==token.current)return
      reset()
      set({name:file.name,seconds:audio.duration,peaks:peaks(audio)})
    } catch(e) {
      if(id===token.current)message('Background waveform',e instanceof Error?e.message:'Unable to decode audio.')
    }
  }
  useEffect(()=>{
    if(!piano)return
    const el=grid.current!
    const handle=(e:Event)=>{void load((e as CustomEvent<File>).detail)}
    el.addEventListener(eventName,handle)
    return ()=>{token.current++;el.removeEventListener(eventName,handle)}
  },[piano])
  function toggle() {
    if(wave)visible(!show)
    else input.current?.click()
  }
  function menu(head:number|null):MenuItem[] {
    return [
      {text:'Load background waveform…',run:()=>input.current?.click()},
      {text:'Background waveform',checked:!!wave&&show,hint:'⌥N',run:toggle},
      ...wave?[
        {text:'Fit waveform to pattern',checked:fit,run:()=>{position(0);stretch(!fit)}},
        {text:'Align waveform at playhead',disabled:head===null,run:()=>{stretch(false);position(head??0)}},
        {text:'Clear waveform',run:()=>{reset();set(undefined)}},
      ]:[],
    ]
  }
  return {
    toggle,menu,load,useAudio,
    input:piano&&<input type="file" hidden ref={input} accept="audio/*,.wav,.wv,.aif,.aiff,.opus,.flac"
      aria-label="Load waveform" onChange={e=>{
        const file=e.target.files?.[0]
        if(file)void load(file)
        e.target.value=''
      }}/>,
    visual:(view:View,px:number)=>wave&&show&&<Background wave={wave} view={view} px={px} offset={offset}
      length={fit?pattern.length:wave.seconds*project.bpm/15}/>,
  }
}

export function usePianoReference(props:EditorProps&{piano:boolean},grid:RefObject<HTMLDivElement|null>,selected:Set<string>) {
  const {project,channel,pattern,piano,runEditorJob}=props
  const reference=useWaveReference(project,pattern,piano,grid)
  function exportNotes() {
    runEditorJob?.('Exporting piano roll…',async(signal)=>{
      const notes=pattern.notes.filter(n=>n.channel===channel.id&&(!selected.size||selected.has(n.id)))
      if(!notes.length)throw new Error('Select notes on the current channel to export.')
      const score={...project,patterns:[{...pattern,notes,events:undefined}],clips:[],automation:[],alternates:[],layers:[],
        channels:[{...channel,solo:false,muted:false,insert:0}],inserts:[{...project.inserts[0]!,muted:false,solo:false}]}
      const midi=exportMidi(score,'pattern',pattern.id,props.range)
      signal.throwIfAborted()
      await writeExport(pattern.name+' - '+channel.name,'mid',new Blob([new Uint8Array(midi)],{type:'audio/midi'}))
    })
  }
  return {...reference,exportNotes}
}
