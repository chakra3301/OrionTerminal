import { copyClipLfo } from './automationLfo'
import type { MouseEvent } from 'react'
import { matches, projectedPoints, type Target } from './automation'
import { usePopup } from './controls'
import { clipSpan, freeTrack, placeAutomation, placementCount, type PlacedAutomation } from './editorsPlacement'
import { updateItems } from './editorsTimeline'
import type { EditorProps } from './Editors'
import type { Automation } from './model'

type Commands={
  focus:(lane:Target)=>void
  lfo:(lane:Target&{placement?:string})=>void
  select:(ids:Set<string>)=>void
  pick:(source?:string)=>void
}
export function usePlacementMenus(props:EditorProps,commands:Commands) {
  const {project,edit,range}=props
  const {focus,select,pick}=commands
  const {menu,message}=usePopup()
  function place(target:Target,after?:number) {
    const lane=project.automation.find(a=>matches(a,target))
    if(!lane?.clips?.length) {
      const track=freeTrack(project,after)
      if(track===undefined)return message('Automation clip','There is no free track. Drag the source from the picker to an existing track.')
      if(placementCount(project)>=100000)return message('Automation clip','The Playlist already contains 100,000 clips.')
      if(!lane&&project.automation.length>=1024)return message('Automation clip','The project already contains 1,024 controls.')
      edit(d=>{placeAutomation(d,target,range,track)})
    }
    focus(target)
  }
  function flatten(lane:Automation) {
    try {
      const curve=projectedPoints(project,lane)
      if(curve.length>50000||curve.some(n=>n.step>1_000_000))
        return message('Convert automation','Reduce the number of repetitions or trim clips to fit into one lane.')
      edit(d=>{
        const row=d.automation.find(a=>a.id===lane.id)
        if(!row)return
        if(curve.length)row.points=curve
        delete row.clips
        delete row.lfo
      })
      focus(lane)
      pick(undefined)
    } catch(e) {message('Convert automation',e instanceof Error?e.message:'Unable to project this curve.')}
  }
  function unique(item:PlacedAutomation) {
    edit(d=>{
      const a=d.automation.find(row=>row.id===item.source)
      const clip=a?.clips?.find(c=>c.id===item.id)
      if(!a||!clip)return
      if(clip.points){delete clip.points;delete clip.lfo}
      else {clip.points=a.points.map(n=>({...n}));clip.lfo=copyClipLfo(a.lfo)}
    })
  }
  function context(e:MouseEvent,a:Automation,item?:PlacedAutomation) {
    e.stopPropagation()
    const clips=a.clips??[]
    menu(e,[
      {text:'Edit automation lane',run:()=>focus(a)},
      {text:'LFO…',run:()=>commands.lfo({target:a.target,insert:a.insert,placement:item?.id})},
      {text:clips.length?'Show Playlist clip':'Place in Playlist',run:()=>place(a)},
      {text:'Select all instances',disabled:!clips.length,run:()=>select(new Set(clips.map(c=>c.id)))},
      ...(item?[
        {text:item.points?'Reconnect to shared source':'Make unique',run:()=>unique(item)},
        {text:'Reset trim',disabled:!item.offset&&item.length===(item.points?.at(-1)?.step||clipSpan(a,project)),run:()=>edit(d=>updateItems(d,null,[
          {...item,offset:0,length:item.points?.at(-1)?.step||clipSpan(a,project)},
        ]))},
        {text:'Mute clip',checked:item.muted,run:()=>edit(d=>updateItems(d,null,[{...item,muted:!item.muted}]))},
        {text:'Delete clip',run:()=>edit(d=>updateItems(d,null,[],new Set([item.id])))},
      ]:[]),
      ...(a.clips?[null,{text:'Convert to continuous lane',run:()=>flatten(a)}]:[]),
    ])
  }
  return {place,flatten,unique,context}
}
