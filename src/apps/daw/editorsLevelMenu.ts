import type { MouseEvent } from 'react'
import { dbGain, gainDb } from './clipGain'
import { usePopup, type MenuItem } from './controls'
import type { EditorProps } from './Editors'
import { clipTargets, fadeMs, fadeSteps, normalizeClips, setClipValue, type Fade } from './editorsClipLevels'
import { overlapPlan, type FadeCurve, type Partners } from './editorsFades'
import { fadeLimit, type ClipParameter } from './editorsTimeline'
import type { Channel, Clip, Project } from './model'
import type { TempoMap } from './tempo'
import { loadWave } from './waveAudio'

export type Handle=FadeCurve|ClipParameter
export const labels={gain:'Gain',fadeIn:'Fade in',fadeOut:'Fade out',fadeInCurve:'Fade in curve',fadeOutCurve:'Fade out curve'}
export const reset=(key:Handle)=>key==='gain'?1:0
const round=(n:number)=>Number(n.toFixed(3))
export const formatDb=(gain:number)=>gain?Number(gainDb(gain).toFixed(2))+' dB':'−∞ dB'
export const curveText=(v:number)=>Number((v*100).toFixed(2))+'%'
const curves=[[-1,'Very slow'],[-.25,'Slow'],[0,'Smooth'],[.25,'Fast'],[1,'Very fast']] as const
const clipClipboard:{gain?:number;ms?:number;curve?:number}={}
const curveFor=(k:Fade):FadeCurve=>k==='fadeIn'?'fadeInCurve':'fadeOutCurve'
export const isCurve=(k:Handle):k is FadeCurve=>k==='fadeInCurve'||k==='fadeOutCurve'
export const matching=(key:FadeCurve,c:Clip,other:Clip)=>
  Math.abs((c[key]??0)+(other[key==='fadeInCurve'?'fadeOutCurve':'fadeInCurve']??0))<1e-6

export function useLevelMenu(props:EditorProps,selected:Set<string>,audio:Map<string,Channel>,clock:TempoMap,
  latest:{current:Project},partners?:Map<string,Partners>){
  const {project:p,edit}=props
  const {rename,menu,message}=usePopup()
  const targets=(c:Clip)=>clipTargets(p,selected,audio,c)
  function controls(c:Clip,handle?:Handle):MenuItem[]{
    const rows=targets(c)
    const batch=rows.size>1?' · '+rows.size+' clips':''
    const each=(apply:(item:Clip)=>void)=>edit(d=>{for(const item of d.clips)if(rows.has(item.id))apply(item)})
    const mate=(k:FadeCurve)=>k==='fadeInCurve'?partners?.get(c.id)?.incoming:partners?.get(c.id)?.outgoing
    function put(key:Handle,value:number){
      if(isCurve(key)){
        const other=mate(key)
        const pair=other&&matching(key,c,other)?other.id:undefined
        edit(d=>{
          for(const clip of d.clips){
            if(rows.has(clip.id))clip[key]=value||undefined
            if(clip.id===pair)clip[key==='fadeInCurve'?'fadeOutCurve':'fadeInCurve']=-value||undefined
          }
        })
      }else each(item=>setClipValue(item,key,key==='gain'?value:fadeSteps(item,key,clock,value)))
    }
    function type(key:Handle,steps=false):MenuItem{
      const param=c[key]??reset(key)
      const gain=key==='gain',curve=isCurve(key)
      const unit=gain?'dB':curve?'%':steps?'steps':'ms'
      const min=gain?-96:curve?-100:0
      const limit=gain?36:curve?100:steps?fadeLimit(c,key):fadeMs(c,key,clock,fadeLimit(c,key))
      const v=gain?gainDb(param):curve?param*100:steps?param:fadeMs(c,key,clock)
      const label=gain?formatDb(param):round(v)+' '+unit
      return {text:handle?steps?'Set length in steps…':'Type in value…':labels[key]+'…',hint:label,run:()=>rename({
        title:labels[key]+batch+' · '+min+' to '+round(limit)+' '+unit,
        value:String(Number.isFinite(v)?round(v):'−∞'),
        save:raw=>{
          const n=Number(raw.replace(/(dB|ms|steps|%)$/i,'').replace('−','-').trim())
          if(gain&&/^[−-](∞|inf(inity)?)$/i.test(raw.trim()))return put(key,0)
          if(!Number.isFinite(n)||n<min||n>limit+.00051)return message('Invalid '+labels[key].toLowerCase(),
            'Choose a value from '+min+' to '+round(limit)+' '+unit+'.')
          if(steps&&!gain&&!curve)return each(item=>setClipValue(item,key,n))
          put(key,gain?dbGain(n):curve?n/100:n)
        },
      })}
    }
    function copy(key:Handle):MenuItem[]{
      const kind=key==='gain'?'gain':isCurve(key)?'curve':'ms'
      const value=key==='gain'?c.gain??1:isCurve(key)?c[key]??0:fadeMs(c,key,clock)
      const stored=clipClipboard[kind]
      return [
        {text:'Copy value',run:()=>{clipClipboard[kind]=value}},
        {text:'Paste value',hint:stored===undefined?'':kind==='gain'?formatDb(stored):kind==='curve'?curveText(stored):round(stored)+' ms',
          disabled:stored===undefined,run:()=>{if(stored!==undefined)put(key,stored)}},
      ]
    }
    function shape(key:FadeCurve):MenuItem[]{
      const v=c[key]??0
      return [...curves.map(([k,text])=>({text,hint:curveText(k),checked:Math.abs(v-k)<1e-5,run:()=>put(key,k)})),null,
        ...copy(key),type(key)]
    }
    const normalize=(group:boolean)=>props.runEditorJob?.('Analyzing sample peaks…',async(signal,status)=>{
      const apply=await normalizeClips(p,rows,audio,clock,group,signal,status,loadWave)
      signal.throwIfAborted()
      if(latest.current!==p)throw Error('The project changed. Normalize the selection again.')
      edit(apply)
    })
    const disabled=!!props.recording||!props.runEditorJob
    const normalizeActions:MenuItem[]=audio.has(c.pattern)?[
      {text:rows.size===1?'Normalize clip':'Normalize selection individually',disabled,run:()=>normalize(false)},
      ...(rows.size>1?[{text:'Normalize selection as a group',disabled,run:()=>normalize(true)}]:[]),
    ]:[]
    if(handle==='gain')return [
      {text:'Reset gain',hint:'⌥ Click',run:()=>put('gain',1)},
      ...normalizeActions,null,...copy('gain'),type('gain'),
    ]
    if(handle&&isCurve(handle))return shape(handle)
    if(handle){
      const auto=handle==='fadeIn'?'autoIn':'autoOut'
      const manual=c[handle]!==undefined&&!c[auto]
      const key=curveFor(handle)
      const plan=audio.has(c.pattern)?overlapPlan(p.clips,audio,new Set(rows.keys())):undefined
      return [
        {text:'Reset '+labels[handle].toLowerCase(),hint:'⌥ Click',run:()=>put(handle,0)},
        ...(plan?[{text:'Create crossfade',disabled:!plan.count,run:()=>edit(plan.apply)}]:[]),null,
        ...copy(handle),type(handle),type(handle,true),null,
        {text:'Manual',checked:manual,run:()=>each(item=>{
          if(manual){if(item[handle])item[auto]=true;else {delete item[handle];delete item[auto]}}
          else setClipValue(item,handle,item[handle]??0)
        })},
        {text:labels[key],hint:curveText(c[key]??0),children:shape(key)},
      ]
    }
    const clear=(gain:boolean)=>each(item=>{
      if(gain)delete item.gain
      delete item.fadeIn;delete item.fadeOut;delete item.autoIn;delete item.autoOut
      delete item.fadeInCurve;delete item.fadeOutCurve
    })
    return [type('gain'),...normalizeActions,null,type('fadeIn'),type('fadeOut'),
      ...(['fadeInCurve','fadeOutCurve'] as const).map(key=>({text:labels[key],hint:curveText(c[key]??0),children:shape(key)})),
      null,{text:'Reset fades',run:()=>clear(false)},{text:'Reset gain and fades',run:()=>clear(true)}]
  }
  return {targets,controls,show:(e:MouseEvent,c:Clip,key:Handle)=>{
    e.stopPropagation()
    e.preventDefault()
    menu(e,controls(c,key))
  }}
}
