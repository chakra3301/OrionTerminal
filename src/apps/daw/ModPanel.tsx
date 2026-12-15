import { useState, type PointerEvent } from 'react'
import { chTarget } from './automation'
import { drag, Light, Knob, percent, Tool, usePopup } from './controls'
import { clamp, uid } from './model'
import { ChannelKnob } from './MixerLevel'
import { OscParameter, type OscProps } from './OscParameter'
import { initialRow, mirrorVolume, modAt, modFilters, modFor, modGroups, modTag,
  oscDials, oscKey, oscTime, oscTimeScale, oscTimeValue, oscUnit, type OscTarget } from './oscControls'
import { tension } from './oscEnvelope'
import type { Edit } from './project'
import './modPanel.css'

type Props=OscProps&{bpm:number;edit:Edit}
const shapes=['Sine','Triangle','Square']
const wavePaths=['M1 7 Q5 -4 9 7 T17 7','M1 7L5 1L13 13L17 7','M1 7V2H9V12H17V7']
const length=(seconds:number)=>seconds>=1?+seconds.toFixed(2)+' s':Math.round(seconds*1000)+' ms'
const caption=['','','Delay','Att','Hold','Dec','Sus','Rel','Amt','Delay','Att','Amt','Speed','','A','D','R']
const timeDial=(field:number)=>[2,3,4,5,7,9,10,12].includes(field)
function knobText(row:number,field:number,n:number,scale:number){
  if(field===12)return +(1/(oscTime(n)*scale)).toFixed(2)+' Hz'
  if(timeDial(field))return length(oscTime(n)*scale)
  if(row===4&&(field===8||field===11))return n+' ct'
  return percent(n/128)
}

type EditGroup=(entries:[number,number][],key?:string)=>void
function ModGraph({row,data,update}:{row:number;data:number[];update:EditGroup}){
  const coords=(n:number)=>4+Math.round(50*(data[n]!-100)/65436)
  const delay=coords(2),peak=delay+coords(3),held=peak+coords(4),sustain=held+coords(5)
  const rest=sustain+22,end=rest+coords(7),width=end+10
  const y=70-63*data[6]!/128
  const pos=[[delay,70],[peak,7],[held,7],[sustain,y],[end,70]]
  const fields=[2,3,4,5,7]
  function move(e:PointerEvent<HTMLButtonElement>,i:number){
    if(e.button!==0)return
    const field=fields[i]!,key=uid()
    const box=e.currentTarget.parentElement!.getBoundingClientRect()
    drag(e,(dx,dy,ev)=>{
      const scale=ev.shiftKey?.15:1
      const changes:[number,number][]=[[field,clamp(Math.round(data[field]!+dx/box.width*width/50*65436*scale),100,65536)]]
      if(i===3)changes.push([6,clamp(Math.round(data[6]!-dy/box.height*155*scale),0,128)])
      update(changes,key)
    })
  }
  function curve(from:number,to:number,min:number,max:number,field:number,down=false){
    return Array.from({length:32},(_,i)=>{
      const p=(i+1)/32
      const v=down?1-tension(1-p,data[field]!):tension(p,data[field]!)
      return 'L'+(from+(to-from)*p)+' '+(min+(max-min)*v)
    }).join('')
  }
  const path='M0 70L'+delay+' 70'+curve(delay,peak,70,7,14)+'H'+held+curve(held,sustain,7,y,15,true)+'H'+rest+curve(rest,end,y,70,16,true)
  return <div className={'dw-mod-graph'+(data[1]?' enabled':'')} role="group" aria-label={modGroups[row]+' envelope shape'}>
    <svg viewBox={'-3 0 '+width+' 77'} preserveAspectRatio="none" width="100%" height="100%">
      <path d={path+'H'+width} fill="none" vectorEffect="non-scaling-stroke"/>
    </svg>
    {pos.map(([x,y],i)=>{
      const field=fields[i]!,name=oscDials.get(modTag(row,field))!.name
      const value=length(oscTime(data[field]!))+(i===3?' · Sustain '+percent(data[6]!/128):'')
      return <button type="button" className="dw-mod-point" key={i} aria-label={name+' handle'} title={name+' · '+value}
        onPointerDown={e=>move(e,i)} style={{left:(x!+3)*100/width+'%',top:y!*100/77+'%'}}
        onDoubleClick={()=>update([[field,initialRow(row)[field]!]])}
        onKeyDown={e=>{
          const d=e.key==='ArrowLeft'||e.key==='ArrowDown'?-1:e.key==='ArrowRight'||e.key==='ArrowUp'?1:0
          if(!d)return
          e.preventDefault()
          e.stopPropagation()
          if(i===3&&(e.key==='ArrowUp'||e.key==='ArrowDown'))update([[6,clamp(data[6]!+d*(e.shiftKey?1:4),0,128)]])
          else update([[field,clamp(data[field]!+d*(e.shiftKey?16:512),100,65536)]])
        }}/>
    })}
  </div>
}
function LfoGraph({data,row}:{data:number[];row:number}){
  const period=oscTime(data[12]!),delay=oscTime(data[9]!),attack=oscTime(data[10]!)
  const span=Math.max(.3,delay+attack+Math.min(2,period*2))
  const path=Array.from({length:241},(_,j)=>{
    const x=j*span/240-delay
    const phi=Math.max(0,x)/period%1
    const wave=data[13]===1?1-4*Math.abs(((phi+.25)%1)-.5):data[13]===2?(phi<.5?1:-1):Math.sin(2*Math.PI*phi)
    const value=x<0?0:wave*Math.min(1,x/Math.max(.00001,attack))*data[11]!/(row===4?2400:128)
    return (j?'L':'M')+j+' '+(38-35*value)
  }).join('')
  return <svg className="dw-mod-graph enabled" viewBox="0 0 240 77" preserveAspectRatio="none">
    <path d={path} fill="none" vectorEffect="non-scaling-stroke"/>
  </svg>
}

export function ModPanel({channel,controls,bpm,edit}:Props){
  const [row,select]=useState(1)
  const {menu}=usePopup()
  const props={channel,controls}
  const bank=modFor(channel)
  const data=bank.slice(modAt(row,0),modAt(row,17))
  const flags=data[0]!
  const label=modGroups[row]!
  const scale=(field:number)=>oscTimeScale(flags,bpm,field>=9&&field<=13?2:1)
  const target=(key:OscTarget)=>({insert:channel.insert,target:chTarget(channel.id,key)})
  const change:EditGroup=(entries,group)=>{
    const batch=entries.map(([i,n])=>{
      const tag=modTag(row,i)
      return {target:target(oscKey(tag)),value:oscUnit(tag,n)}
    })
    if(controls.changeMany)controls.changeMany(batch,group)
    else batch.forEach(({target,value})=>controls.change(target,value,group))
  }
  const patch=(mutate:(state:number[])=>void)=>edit(p=>{
    const c=p.channels.find(x=>x.id===channel.id)
    if(!c)return
    const state=c.modulation??=modFor(c)
    mutate(state)
    if(row===1)mirrorVolume(c,p.bpm)
  })
  const toggle=(bit:number)=>patch(state=>{state[modAt(row,0)]=flags^bit})
  function flag(mask:number,name:string){
    return <span className="dw-mod-flag" key={mask}>{name}<Light title={label+' '+(mask===1?'envelope':'LFO')+' '+name.toLowerCase()}
      active={!!(flags&mask)} onClick={()=>toggle(mask)}/></span>
  }
  const preset=(attack:number,hold:number,decay:number,sustain:number,release:number)=>{
    change([[1,1],[2,100],[3,oscTimeValue(attack)],[4,oscTimeValue(hold)],[5,oscTimeValue(decay)],
      [6,Math.round(sustain*128)],[7,oscTimeValue(release)],[14,0],[15,0],[16,-64],...(row>1?[[8,row===4?1200:-96] as [number,number]]:[])])
  }
  function knob(field:number){
    const n=modTag(row,field),d=oscDials.get(n)!
    const time=timeDial(field)
    return <OscParameter {...props} key={field} n={n}>{(v,set,open)=>
      <label className={field>=14?'tension':''}>
        <Knob title={d.name} size={field>=14?16:23} value={v} min={d.min} max={d.max} step={time?16:1}
          reset={d.reset} display={v=>knobText(row,field,v,scale(field))} set={set}
          menu={e=>{
            if(!time){open(e);return}
            controls.menu(e,target(oscKey(n)),[{text:'Set duration',children:[.125,.25,.5,1,2,4,8,16,32].map(beats=>({
              text:beats+(beats===1?' beat':' beats'),run:()=>set(oscTimeValue(beats*60/bpm/scale(field))),
            }))}])
          }}/>
        {field<14&&<span>{caption[field]}</span>}
      </label>}
    </OscParameter>
  }
  function filter(n:number){
    const d=oscDials.get(n)!
    return <OscParameter {...props} n={n}>{(v,set,menu)=><label>
      <span>{n===110?'Mod X':'Mod Y'}</span>
      <Knob title={d.name} size={33} min={0} max={256} step={1} value={v} reset={d.reset} display={x=>percent(x/256)} set={set} menu={menu}/>
    </label>}</OscParameter>
  }
  return <section className="dw-mod" aria-label="Envelopes and LFOs">
    <header>
      {modGroups.map((name,i)=><Tool key={name} title={name+' modulation'} active={row===i} onClick={()=>select(i)}>{i===0?'Panning':name}</Tool>)}
      <span/>
      {(['pan','volume','bend'] as const).map(parameter=><label key={parameter}>
        <ChannelKnob channel={channel} parameter={parameter} title={'Channel '+parameter} controls={controls} lanes={controls.project?.automation??[]} size={19}/>
        {parameter==='pan'?'Pan':parameter==='volume'?'Vol':'Bend'}
      </label>)}
    </header>
    <div className={'dw-mod-main'+(!row?' pan':'')}>
      {row>0&&<div className="dw-mod-env">
        <div className="dw-mod-title">
          <OscParameter {...props} n={modTag(row,1)}>{(v,set,menu)=>
            <Light title={label+' envelope'} active={!!v} onClick={()=>set(v?0:1)} menu={menu}/>}
          </OscParameter>
          <span>Envelope</span>
          <button type="button" title="Envelope presets" onClick={e=>menu(e,[
            {text:'Pluck',run:()=>preset(.002,0,.33,0,.12)},
            {text:'Pad',run:()=>preset(.5,.1,1.2,.72,1.8)},
            {text:'Gate',run:()=>preset(0,0,0,1,.008)},
            {text:'Swell',run:()=>preset(.84,.06,.48,.32,.45)},
            {text:'Reset '+label,run:()=>patch(s=>s.splice(modAt(row,0),17,...initialRow(row)))},
          ])}>Presets ▸</button>
        </div>
        <ModGraph row={row} data={data} update={change}/>
        <div className="dw-mod-knobs">{(row===1?[2,3,4,5,6,7]:[2,3,4,5,6,7,8]).map(knob)}</div>
        <div className="dw-mod-bottom">{knob(14)}<span>Tension</span>{knob(15)}{knob(16)}{flag(1,'Tempo')}</div>
      </div>}
      <div className="dw-mod-lfo">
        <div className="dw-mod-title">
          <OscParameter {...props} n={modTag(row,13)}>{(v,set,menu)=><>
            {shapes.map((s,i)=><Tool title={label+' LFO '+s} active={v===i} key={s} onContextMenu={menu} onClick={()=>set(i)}>
              <svg viewBox="0 0 18 14" width="16" height="13"><path d={wavePaths[i]} stroke="currentColor" fill="none" strokeWidth={1.5}/></svg>
            </Tool>)}
          </>}</OscParameter>
          LFO
        </div>
        <LfoGraph row={row} data={data}/>
        <div className="dw-mod-knobs">{[9,10,11,12].map(knob)}</div>
        <div className="dw-mod-bottom">{flag(2,'Tempo')}{flag(32,'Global')}</div>
      </div>
      <div className="dw-mod-filter">
        <span>Filter</span>
        {filter(110)}
        {filter(111)}
        <OscParameter {...props} n={113}>{(v,set,menu)=><select aria-label="Filter type" value={v} onContextMenu={menu} onChange={e=>set(+e.target.value)}>
          {modFilters.map((mode,i)=><option key={mode} value={i}>{mode}</option>)}
        </select>}</OscParameter>
      </div>
    </div>
  </section>
}
