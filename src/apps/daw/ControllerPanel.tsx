import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from 'react'
import { Link2 } from 'lucide-react'
import { AutomateEffect, type MixerControls } from './MixerLevel'
import { portNames } from './ControllerLink'
import { Knob, Light } from './controls'
import { controllerDecay, controllerPeriod, controllerVolume, controlShape, lfoWave } from './controllerMath'
import { compileFormula, evaluateFormula } from './formula'
import { controls as specs, denormalize, format, normalize, settings } from './fx'
import type { Monitor } from './fxDisplay'
import { clamp, type Automation, type ControllerOutput, type Effect } from './model'

type Props=Monitor&{
  fx:Effect;patch:(values:Partial<Effect>,group?:string)=>void;controls?:MixerControls;lanes?:Automation[];bpm:number
}
const colors={peak:'#ffb640',sum:'#e4f5f4',lfo:'#c5ef62',formula:'#a7daea'}
const compact=(n:number)=>String(+n.toFixed(3))
const trace=(fx:Effect,bpm:number)=>{
  const p=settings(fx)
  if(fx.type==='formula'){
    const stack=new Float64Array(196)
    let ops
    try{ops=compileFormula(fx.formula??'a+b+c')}catch{return ()=>0}
    return (_:ControllerOutput,t:number)=>evaluateFormula(ops,stack,0,p('a'),p('b'),p('c'),4*t,bpm,t*240000/bpm)
  }
  const amount=controllerVolume(p('lfoAmount'))
  return (key:ControllerOutput,t:number)=>{
    const lfo=p('lfoBase')+amount*controlShape(lfoWave(4*t/controllerPeriod(p('speed'))+p('phase'),p('shape')),p('lfoTension'))
    const peak=p('peakBase')
    return clamp(key==='peak'?peak:key==='lfo'?lfo:peak+lfo,0,1)
  }
}
function Screen({audio,insert=0,slot=0,fx,bpm}:Monitor&{fx:Effect;bpm:number}){
  const canvas=useRef<HTMLCanvasElement>(null)
  const label=useRef<HTMLOutputElement>(null)
  const latest=useRef({fx,bpm})
  latest.current={fx,bpm}
  useEffect(()=>{
    const node=canvas.current!,ctx=node.getContext('2d')
    if(!ctx)return
    const ports:(keyof typeof colors)[]=latest.current.fx.type==='peak'?['peak','lfo','sum']:['formula']
    const n=220
    const paths=ports.map(()=>new Float32Array(n))
    let redraw=0,last=0,head=0,playing=false,snapshot:Effect|undefined
    const draw=(now:number)=>{
      redraw=requestAnimationFrame(draw)
      if(now-last<20)return
      last=now
      const w=node.clientWidth,h=node.clientHeight
      if(!w||!h)return
      const resize=w!==node.width||h!==node.height
      if(resize){node.width=w;node.height=h}
      const live=!!audio?.monitoring()
      const {fx,bpm}=latest.current
      if(!live){
        if(!playing&&!resize&&fx===snapshot)return
        const preview=trace(fx,bpm)
        paths.forEach((row,i)=>{
          for(let j=0;j<n;j++)row[j]=preview(ports[i]!,j/n)
        })
        snapshot=fx
        head=0
      } else {
        if(!playing)for(const row of paths)row.fill(0)
        paths.forEach((row,i)=>row[head]=audio?.controller(insert,slot,ports[i]!)??0)
        head=(head+1)%n
      }
      playing=live
      ctx.clearRect(0,0,w,h)
      paths.forEach((row,i)=>{
        ctx.strokeStyle=colors[ports[i]!]
        ctx.lineWidth=i===paths.length-1?1.5:1.1
        ctx.beginPath()
        for(let j=0;j<n;j++)ctx.lineTo(j*w/(n-1),h-2-row[(head+j)%n]!*(h-4))
        ctx.stroke()
      })
      label.current!.textContent=paths.at(-1)![(head+n-1)%n]!.toFixed(3)
    }
    redraw=requestAnimationFrame(draw)
    return ()=>cancelAnimationFrame(redraw)
  },[audio,insert,slot])
  return <div className="dw-ctrl-scope dw-ctrl-chart"><canvas aria-label="Controller monitor" ref={canvas}/><output ref={label}/></div>
}

export function ControllerPanel({fx,patch,controls,lanes,bpm,...monitor}:Props){
  const {insert=0,slot=0}=monitor
  const peak=fx.type==='peak'
  const c=specs(fx.type,.5),p=settings(fx)
  const adjust=(k:string,n:number,g?:string)=>patch({params:{...fx.params,[k]:n}},g)
  const dial=(key:string,name?:string)=>{
    const spec=c[key]!
    const draw=(v:number,set:(v:number,g?:string)=>void,menu?:(e:MouseEvent)=>void)=>{
      const label=spec.name
      const display=(n:number)=>{
        const x=denormalize(spec,n)
        if(!peak)return x.toFixed(3)
        if(key==='speed')return compact(controllerPeriod(x,controls?.project?.ppq))+' beats'
        if(key==='decay')return x<.01?'Hold':compact(1000/controllerDecay(x,bpm))+' ms'
        return format(spec,x)
      }
      const fill=normalize(spec,v)
      const start=spec.min<0?Math.min(fill,.5):0
      const end=spec.min<0?Math.max(fill,.5):fill
      return <div className={'dw-ctrl-dial '+key} key={key}>
        <div style={{'--start':(start*290)+'deg','--end':(end*290)+'deg'} as CSSProperties}>
          <Knob title={label} size={peak?29:40} value={fill} step={.001} reset={normalize(spec,spec.initial)}
            display={display} menu={menu} set={(n,g)=>set(denormalize(spec,n),g)}/>
          {!peak&&<b>{key}</b>}
        </div>
        {peak?<span>{name}</span>:<output>{display(fill)}</output>}
      </div>
    }
    return controls?<AutomateEffect key={key} fx={fx} insert={insert} slot={slot} controls={controls} lanes={lanes} parameter={key}>
      {draw}
    </AutomateEffect>:draw(p(key),(v,g)=>adjust(key,v,g))
  }
  const link=(output:ControllerOutput)=>{
    if(!controls?.internal)return null
    const opened=controls.project?.controllers?.filter(t=>t.source===insert&&t.slot===slot&&t.output===output)??[]
    const id=portNames[output]
    return <button type="button" key={id} title={'Link '+id+' to a control'} aria-label={'Link '+id}
      className={opened.length?'linked':''} onClick={()=>controls.internal!({from:{source:insert,slot,output}})}>
      <Link2 size={12}/>{id}{opened.length?' · '+opened.length:''}
    </button>
  }
  const saved=fx.formula??'a+b+c'
  const [expr,change]=useState(saved)
  const [help,show]=useState(false)
  const comments=(fx.formulaPage??0)===0
  useEffect(()=>change(saved),[saved])
  const msg=useMemo(()=>{
    try{compileFormula(expr||'0');return ''}
    catch(e){return e instanceof Error?e.message:'Invalid expression'}
  },[expr])
  const apply=()=>{if(!msg)patch({formula:expr})}
  return <div className={'dw-controller '+(peak?'peak':'formula')}>
    {peak?<><div className="dw-ctrl-knobs">
      <fieldset><legend>Peak</legend>
        {dial('peakBase','Base')}{dial('peakAmount','Vol')}{dial('peakTension','Tension')}{dial('decay','Decay')}
      </fieldset>
      <fieldset><legend>LFO</legend>
        {dial('lfoBase','Base')}{dial('lfoAmount','Vol')}{dial('lfoTension','Tension')}
        <label className="dw-ctrl-shape" title={c.shape!.choices![p('shape')]}>
          <svg viewBox="0 0 44 30"><path stroke="currentColor" fill="none" strokeWidth="2"
            d={Array.from({length:37},(_,i)=>(i?'L':'M')+(i+4)+' '+(25-20*lfoWave(i/(p('shape')===4?5:36),p('shape')))).join(' ')}/></svg>
          <span>Shape</span>
          <select aria-label="LFO shape" value={p('shape')} onChange={e=>adjust('shape',+e.target.value)}>
            {c.shape!.choices!.map((n,i)=><option key={n} value={i}>{n}</option>)}
          </select>
        </label>
        {dial('speed','Speed')}{dial('phase','Phase')}
      </fieldset>
    </div>
    <Screen {...monitor} fx={fx} bpm={bpm}/>
    <div className="dw-ctrl-foot">
      {link('sum')}{link('peak')}{link('lfo')}<i/>
      {['ramp','mute'].map(k=><label key={k}>{k==='mute'?'Mute':'Ramp'}<Light title={k==='mute'?'Mute detector audio':'Smooth controller output'}
        active={!!p(k)} onClick={()=>adjust(k,p(k)?0:1)}/></label>)}
    </div></>:<>
      <fieldset><legend>Input</legend>{dial('a')}{dial('b')}{dial('c')}</fieldset>
      <fieldset className="dw-ctrl-expression"><legend>Formula</legend>
        <input className="dw-field" aria-label="Formula" spellCheck={false} maxLength={1024} value={expr}
          onChange={e=>change(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();apply()}}}/>
        <div className="dw-ctrl-foot">
          <output role="status" title={msg}>{msg||(expr===saved?'Compiled OK':'Press Enter to compile')}</output><i/>
          <button title="Formula help" aria-pressed={help} onClick={()=>show(!help)}>?</button>
          <button disabled={!!msg} onClick={apply}>Compile</button>
        </div>
      </fieldset>
      <div className="dw-ctrl-notes">
        <Screen {...monitor} fx={fx} bpm={bpm}/>
        {help?<div>Use A, B and C for inputs. SongTime counts quarters and GetTempo returns BPM. Combine Pi, Sin, Cos, Abs, Round, Min, Max, Frac, Pow, Map, If, Rand or SeededRand with numbers. The output stays between 0 and 1.</div>:
          comments&&((fx.formulaVersion??4)<4?<div>Legacy preset comments are preserved when saving.</div>:
            <textarea aria-label="Controller comments" placeholder="Comments" value={fx.formulaInfo??''} spellCheck={false} maxLength={16384}
              onChange={e=>patch({formulaInfo:e.target.value},'controller-notes'+insert+':'+slot)}/>)}
      </div>
      <div className="dw-ctrl-foot">
        <button aria-pressed={!help&&comments} onClick={()=>{show(false);patch({formulaPage:0})}}>Comments</button>
        <button aria-pressed={!help&&!comments} onClick={()=>{show(false);patch({formulaPage:1})}}>Monitor</button>
        <i/>{link('formula')}
      </div>
    </>}
  </div>
}
