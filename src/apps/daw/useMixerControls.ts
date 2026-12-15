import { useEffect, useRef, useState } from 'react'
import { automationBatch, initPattern, canCommit, commit, touch, pair, type LearnQueue } from './midiSurfaceLinks'
import type { LinkRequest } from './ControllerLink'
import { numericText, valueScales } from './mixerValues'
import { ensurePunch, eventTime, patternPunch } from './recordControls'
import { approachPad } from './controllerPad'
import { normalized, activeTarget, decodeTarget, controllable, setController, targets, targetValue, changeMixer, chTarget, level, link, matches, type Target } from './automation'
import { placeAutomation, freeTrack, placementCount } from './editorsPlacement'
import type { MenuItem, usePopup } from './controls'
import { performanceProject, usesAutomation } from './patternEvents'
import { uid } from './model'
import type { MixerControls } from './MixerLevel'
import type { EditorSession, Transport } from './session'

export function useMixerControls(s:EditorSession,t:Transport,focused:boolean,report:(message:string)=>void,showPlaylist:(target:Target)=>void, menu:ReturnType<typeof usePopup>['menu'], openEvents:(target:Target)=>void,internal:(request:LinkRequest)=>void,typed?:ReturnType<typeof usePopup>['typed']) {
  const {project:p,edit,mode}=s
  let view=p
  try{view=performanceProject(p,mode,s.pattern.id)}catch{/* reported by transport */}
  const [learn,setLearn]=useState<Target>()
  const learning=useRef<Target|undefined>(undefined)
  const [batch,setBatch]=useState<LearnQueue>()
  const queue=useRef<LearnQueue|undefined>(undefined)
  const last=useRef<Target|undefined>(undefined)
  const group=useRef({cc:-1,channel:-1,time:0,key:''})
  const copied=useRef<number|undefined>(undefined)
  const bends=useRef(new Map<string,{id:string;key:string;range:number}>())
  const name=(target:Target)=>p.inserts[target.insert]?.name+' · '+(targets(p,target.insert).find(r=>r.target===target.target)?.name??target.target)
  function assign(queueState?:LearnQueue){queue.current=queueState;setBatch(queueState)}
  const cancel=()=>{learning.current=undefined;setLearn(undefined);assign()}
  function multilink(initial?:Target[]){
    if(!initial&&queue.current){cancel();return}
    cancel()
    assign(touch({targets:[],pairs:[]},initial??[]))
  }
  function makeClips(selected:Target[]){
    if(!selected.length)return
    const result=automationBatch(p,selected,t.songRange)
    cancel()
    if(typeof result==='string')return report(result)
    if(result.count)edit(d=>{d.automation=result.automation})
    showPlaylist(selected[0]!)
    report(result.count?'Created '+result.count+' automation clip'+(result.count===1?'':'s'):'These controls already have automation.')
  }
  function initTargets(selected:Target[]){
    if(!selected.length)return
    const result=initPattern(p,s.pattern,selected)
    cancel()
    if(typeof result==='string')return report(result)
    edit(d=>{const a=d.patterns.find(a=>a.id===s.pattern.id);if(a)a.events=result.events})
    report('Set initial values in '+s.pattern.name+' · '+(selected.length===1?name(selected[0]!):selected.length+' controls'))
  }
  function actions():MenuItem[]{
    const selected=queue.current?.targets??(last.current&&activeTarget(p,last.current)?[last.current]:[])
    const first=selected[0]
    const label=selected.length===1?name(first!):selected.length+' controls'
    return [
      {text:label,disabled:true,run:()=>{}},
      {text:'Create automation clips',disabled:!first,run:()=>makeClips(selected)},
      {text:'Init pattern with these positions',disabled:!first,run:()=>initTargets(selected)},
      {text:'Edit events…',disabled:!first,children:selected.map(target=>({
        text:name(target),run:()=>{cancel();openEvents(target)},
      }))},
      queue.current?{text:'Cancel multilink',hint:'Esc',run:cancel}:null,
    ]
  }
  useEffect(()=>{
    if(!focused||learn&&!activeTarget(p,learn)||batch?.targets.some(t=>!activeTarget(p,t)))cancel()
  },[focused,learn,batch,p])
  function hardware(target:Target,value:number,key?:string){
    changeMany([{target,value}],key,true)
  }
  function change(target:Target,value:number,key?:string) {
    changeMany([{target,value}],key)
  }
  const gestures=useRef(new Map<string,{key:string;step:number}>())
  useEffect(()=>{gestures.current.clear()},[mode,t.armed,t.playing,s.pattern.id,p.arrangement?.id,t.recordOptions])
  function changeMany(values:{target:Target;value:number}[],key?:string,external=false) {
    if(!external&&values.length){
      last.current=values[0]!.target
      const batch=queue.current
      if(batch){
        const next=touch(batch,values.map(v=>v.target))
        if(next!==batch)assign(next)
        return
      }
    }
    const options=t.recordOptions
    const now=t.armed&&options.filter!=='notes'?t.audio.inputStep():undefined
    if(now===undefined){
      edit(d=>{for(const {target,value} of values)changeMixer(d,target,value)},key)
      return
    }
    // All targets in a multi-fader move share the same timestamp and undo.
    const events=mode==='pattern'||options.events
    const pattern=events?s.pattern.id:undefined
    const local=events&&mode==='song'?patternPunch(p,s.pattern,now):{step:now}
    if(!local){report('Free a Playlist track before recording pattern events.');return}
    const at=eventTime(p,local.step,options.quantize,s.snap)
    const changes=values.map(({target,value})=>{
      const id=target.insert+':'+target.target
      const last=gestures.current.get(id)
      const previous=key&&last?.key===key?last.step:undefined
      if(key)gestures.current.set(id,{key,step:at})
      else gestures.current.delete(id)
      return {target,value,previous}
    })
    const clip='create' in local?local.create:undefined
    edit(d=>{
      if(clip)ensurePunch(d,clip)
      for(const {target,value,previous} of changes)changeMixer(d,target,value,at,pattern,{options,previous})
    },key)
  }
  const current=useRef({p,change:hardware})
  current.current={p,change:hardware}
  const travel=useRef(new Map<string,number>())
  useEffect(()=>()=>{
    for(const f of travel.current.values())cancelAnimationFrame(f)
    travel.current.clear()
  },[focused])
  function movePad(binding:Target&{channel:number;cc:number},slot:number,value:number,group:string) {
    const id=binding.insert+':'+binding.target
    const pending=travel.current.get(id)
    if(pending!==undefined)cancelAnimationFrame(pending)
    let last=performance.now()-16
    const advance=(now:number)=>{
      const {p,change}=current.current
      const pad=p.inserts[binding.insert]?.effects[slot]
      travel.current.delete(id)
      if(pad?.type!=='xyzctrl'||!p.links?.some(b=>b.cc===binding.cc&&b.channel===binding.channel&&matches(b,binding)))return
      const step=approachPad(targetValue(p,binding),value,now-last,1-(pad.params?.externalSpeed??.25))
      last=now
      change(binding,step,group)
      if(step!==value)travel.current.set(id,requestAnimationFrame(advance))
    }
    advance(performance.now())
  }
  function wheel(source:string,amount:number) {
    // Keep the gesture on the instrument that received it, even if the
    // Channel rack selection changes before the wheel springs back.
    const held=bends.current.get(source)
    if(!amount&&!held)return
    const row=held??{id:s.channel.id,key:uid(),range:s.channel.bendRange??2}
    if(amount)bends.current.set(source,row)
    else bends.current.delete(source)
    const c=p.channels.find(c=>c.id===row.id)
    if(c)hardware({insert:c.insert,target:chTarget(row.id,'bend')},amount*row.range,row.key)
  }
  function controller(channel:number,cc:number,v:number) {
    const batch=queue.current
    if(batch){
      const next=pair(batch,channel,cc)
      if(next===batch)return
      if(next.pairs.length<next.targets.length){assign(next);return}
      cancel()
      if(!canCommit(p,next.pairs))return report('Could not link these controls. Check available controller slots.')
      edit(d=>commit(d,next.pairs))
      report('Linked '+next.pairs.length+' MIDI control'+(next.pairs.length===1?'':'s')+' · Undo to restore prior links')
      return
    }
    const target=learning.current
    if(target) {
      cancel()
      edit(d=>link(d,{...target,channel,cc}))
      report(name(target)+' linked to MIDI channel '+(channel+1)+' · CC '+cc)
      return
    }
    const binding=p.links?.find(x=>x.cc===cc&&x.channel===channel)??(cc===1&&s.channel.voice==='mini'
      ?{target:chTarget(s.channel.id,'wheel'),insert:s.channel.insert}:undefined)
    if(!binding)return
    const now=performance.now()
    if(channel!==group.current.channel||cc!==group.current.cc||now-group.current.time>350)
      group.current={cc,channel,time:now,key:uid()}
    group.current.time=now
    const dest=decodeTarget(binding.target)
    if(dest?.kind==='effect'&&dest.effect==='xyzctrl'&&dest.key.length===1)
      movePad({...binding,channel,cc},dest.slot,v,group.current.key)
    else hardware(binding,level(binding.target,v),group.current.key)
  }
  const controls=(midi:boolean,enable:()=>Promise<boolean>):MixerControls=>({
    change,changeMany,internal,
    recording:t.armed&&t.recordOptions.filter!=='notes',
    modulate:focused&&t.playing&&p.controllers?.length?{audio:t.audio,cursor:t.cursor}:undefined,
    project:view,
    timeline:{source:p,cursor:t.cursor,mode,playing:t.playing,pattern:s.pattern.id,range:t.range},
    cursor:t.playing&&usesAutomation(view,mode)&&focused?t.cursor:undefined,
    menu:(e,target,extra=[],apply=v=>change(target,v))=>{
      e.stopPropagation()
      const dest=decodeTarget(target.target)
      if(dest?.kind==='slot'){
        const items:MenuItem[]=[]
        for(const key of ['mix','enabled'] as const){
          const choice={insert:target.insert,target:`slot:${dest.slot}:${key}` as const}
          if(p.automation.some(row=>matches(row,choice)))
            items.push({text:'Show '+key+' automation',run:()=>showPlaylist(choice)})
          if(s.pattern.events?.some(row=>matches(row,choice)))
            items.push({text:'Edit '+key+' events…',run:()=>openEvents(choice)})
        }
        if(items.length)menu(e,items)
        return
      }
      const lane=p.automation.find(row=>matches(row,target))
      const binding=p.links?.find(row=>matches(row,target))
      const current=p.controllers?.find(row=>matches(row,target))
      const saved=copied.current
      const dial=targetValue(p,target)
      const position=normalized(target.target,dial)
      menu(e,[
        ...extra,
        {text:'Reset',run:()=>apply(targetValue(p,target,true))},
        ...(typed?[{text:'Type in value…',run:()=>typed({title:name(target),value:dial,scales:valueScales(target.target),save:apply})}]:[]),
        {text:'Copy value',hint:numericText(position),run:()=>{copied.current=position;report('Copied '+numericText(position)+' · '+name(target))}},
        {text:'Paste value',hint:saved===undefined?undefined:numericText(saved),disabled:saved===undefined,run:()=>{if(saved!==undefined)apply(level(target.target,saved))}},
        null,
        {text:'Edit events…',run:()=>openEvents({...target})},
        {text:lane?'Show automation':'Create automation clip',run:()=>{
          if(!lane&&p.automation.length>=1024){report('The project already has 1,024 automation clips.');return}
          if(!lane||lane.clips?.length===0){
            if(freeTrack(p)===undefined||placementCount(p)>=100000){report('Free up a Playlist track and a clip before placing automation.');return}
            edit(d=>{placeAutomation(d,target,t.songRange)})
          }
          showPlaylist({...target})
        }},
        {text:'Delete automation',disabled:!lane,run:()=>edit(d=>{d.automation=d.automation.filter(a=>!matches(a,target))})},
        null,
        ...(controllable(target)?[{text:'Link to controller…',checked:!!current,run:()=>internal({target})}]:[]),
        ...(current?[{text:'Unlink internal controller',run:()=>edit(d=>{setController(d,target)})}]:[]),
        {text:'Link to MIDI controller…',run:()=>{
          cancel()
          learning.current=target
          setLearn(target)
          if(!midi)void enable().then(ok=>{if(!ok&&learning.current===target)cancel()})
        }},
        {text:binding?'Unlink MIDI channel '+(binding.channel+1)+' · CC '+binding.cc:'Unlink MIDI controller',disabled:!binding,
          run:()=>edit(d=>{d.links=d.links?.filter(b=>!matches(b,target))})},
      ])
    },
  })
  const waiting=batch?.targets[batch.pairs.length]
  const progress=waiting&&batch?'Move MIDI control '+(batch.pairs.length+1)+' of '+batch.targets.length+' · '+name(waiting)+
    (batch.pairs.length?'':' · or touch more targets'):'Touch software controls in order, then move each MIDI control · Esc cancels'
  return {controls,controller,wheel,cancel,multilink,batch,makeClips,initTargets,actions,last,hardware,learning:batch?progress:learn?'Move a MIDI control to link '+name(learn):''}
}
