import { useLayoutEffect, useRef, useState } from 'react'
import type { DawAudio } from './audio'
import type { Pick } from './catalog'
import type { Project } from './model'
import { renderPickerPreview } from './pickerPreview'

export function canPreview(item:Pick|undefined) {
  return item?.group==='Patterns'||item?.group==='Channels'&&!['midiout','native','keyctrl','envctrl'].includes(item.channel.voice)
}

export function usePickerPreview(player:DawAudio|undefined,p:Project,hovered:Pick|undefined) {
  const [automatic,setAutomatic]=useState(false)
  const [active,setActive]=useState<string>()
  const [pending,prepare]=useState(false)
  const [warning,warn]=useState('')
  const elapsed=useRef<HTMLDivElement>(null)
  const guard=useRef<AbortController|null>(null)
  const frame=useRef(0)
  const timer=useRef(0)
  function cancel() {
    cancelAnimationFrame(frame.current)
    clearTimeout(timer.current)
    guard.current?.abort()
    guard.current=null
  }
  function stop() {
    cancel()
    setActive(undefined)
    prepare(false)
    warn('')
  }
  async function start(item:Pick) {
    stop()
    if(!player||!canPreview(item))return
    const control=guard.current=new AbortController()
    const {signal}=control
    setActive(item.id)
    prepare(true)
    try {
      const mix=await renderPickerPreview(p,item,signal)
      if(!mix||signal.aborted)return
      let peak=0
      for(let ch=0;ch<mix.numberOfChannels;ch++){
        const data=mix.getChannelData(ch)
        for(let i=0;i<data.length;i++)peak=Math.max(peak,Math.abs(data[i]!))
      }
      if(!(peak>1e-7)||!Number.isFinite(peak))throw new Error('Silent preview. Check the source and mixer routing.')
      const monitor=await player.listen(mix,0,.48/Math.max(1,peak),1,false,false,signal)
      if(signal.aborted)return
      prepare(false)
      function update() {
        if(signal.aborted)return
        const cursor=monitor?.position()
        if(cursor===undefined)return stop()
        if(elapsed.current)elapsed.current.style.transform='scaleX('+cursor+')'
        frame.current=requestAnimationFrame(update)
      }
      update()
    } catch(e) {
      if(signal.aborted)return
      stop()
      warn(e instanceof Error?e.message:String(e))
    }
  }
  function toggle(item:Pick) {
    if(item.id===active)stop()
    else void start(item)
  }
  useLayoutEffect(()=>{
    stop()
    if(!player)setAutomatic(false)
    return cancel
  },[p,player])
  useLayoutEffect(()=>{
    warn('')
    if(!automatic||!player)return
    stop()
    if(hovered&&canPreview(hovered))timer.current=window.setTimeout(()=>void start(hovered),320)
    return cancel
  },[p,player,hovered,automatic])
  return {toggle,active,pending,warning,stop,elapsed,automatic,auto:()=>{
    stop()
    setAutomatic(!automatic)
  }}
}
