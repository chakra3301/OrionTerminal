import { useEffect,useMemo,useRef,useState } from 'react'
import { sidechainSources } from './audioRouting'
import { settings } from './fx'
import { pitchNotes, voiceCarriers } from './fxStudio'
import { inspectSlot } from './fxStudioScope'
import type { Effect, Project } from './model'
import './fxVoice.css'

type Props={
  fx:Effect
  project?:Project
  insert?:number
  patch:(v:Partial<Effect>)=>void
}
const note=(key:number)=>pitchNotes[key%12]!+Math.floor(key/12)

function VoiceMeter({fx}:{fx:Effect}){
  const canvas=useRef<HTMLCanvasElement>(null),latest=useRef(fx)
  latest.current=fx
  useEffect(()=>{
    const view=canvas.current!,ctx=view.getContext('2d')
    if(!ctx)return
    let id=0,tick=0,last=0
    const peaks=new Float32Array(103)
    function draw(now:number){
      id=requestAnimationFrame(draw)
      if(!ctx||document.hidden||now-last<33)return
      const decay=Math.exp(-Math.min(now-last,1000)/155)
      last=now
      const scale=Math.min(devicePixelRatio,2)
      const w=Math.round(view.clientWidth*scale),h=Math.round(view.clientHeight*scale)
      if(!w||!h)return
      if(view.width!==w||view.height!==h){view.width=w;view.height=h}
      const m=inspectSlot(latest.current)
      const active=m&&m[0]!==tick
      tick=m?.[0]??0
      const bands=Math.min(100,Math.round(m?.[1]||latest.current.params?.bands||47))
      ctx.clearRect(0,0,w,h)
      for(let i=0;i<3+bands;i++){
        const value=peaks[i]=Math.max(peaks[i]!*decay,active?m[i+2]??0:0)
        const level=Math.max(0,Math.min(1,1+Math.log10(Math.max(1e-4,value))/3))
        if(i<3){
          const y=h*(.7+i*.12)
          ctx.fillStyle='#0f1b22';ctx.fillRect(33*scale,y,w-33*scale,5*scale)
          ctx.fillStyle=['#91d3ff','#e2ac78','#a0e4bc'][i]!
          ctx.font=(9*scale)+'px system-ui'
          ctx.fillText(['MOD','CAR','OUT'][i]!,0,y+6*scale)
          ctx.fillRect(33*scale,y,(w-33*scale)*level,5*scale)
        }else{
          const x=(i-3)*w/bands
          ctx.fillStyle='#a8d8c523'
          ctx.fillRect(x,0,Math.max(1,w/bands-1),h*.6)
          ctx.fillStyle='#90deb5'
          ctx.fillRect(x,h*.6*(1-level),Math.max(1,w/bands-1),h*.6*level)
        }
      }
    }
    id=requestAnimationFrame(draw)
    return ()=>cancelAnimationFrame(id)
  },[])
  return <canvas ref={canvas} aria-label="Live band envelopes and input levels"/>
}

export function VoiceInputs({fx,project,insert=0,patch}:Props){
  const p=settings(fx)
  const sends=useMemo(()=>project?sidechainSources(project.inserts)[insert]??[]:[],[project?.inserts,insert])
  const split=!!p('interlace')
  const source=(key:'modBus'|'carrierBus')=>{
    const carrier=key==='carrierBus',selected=p(key)
    const missing=selected>sends.length
    const label=carrier?'Carrier':'Modulator'
    return <label data-missing={!split&&missing}>{label}
      <select aria-label={label+' source'} disabled={split} value={split?0:selected}
        onChange={e=>patch({params:{...fx.params,[key]:+e.target.value}})}>
        {carrier&&<option value={-1}>Internal synth</option>}
        <option value={0}>{split?(carrier?'Right input':'Left input'):'Main input'}</option>
        {sends.map((number,i)=><option key={number} value={i+1}>{i+1} · {project?.inserts[number]?.name||('Insert '+number)}</option>)}
        {missing&&<option value={selected}>Send {selected} missing</option>}
      </select>
    </label>
  }
  return <div className="dw-vc-sources">
    {source('modBus')}
    {source('carrierBus')}
    <button className="dw-studio-action" aria-pressed={split} title="Use left input as modulator and right as carrier"
      onClick={()=>patch({params:{...fx.params,interlace:+!split}})}>L / R</button>
    <VoiceMeter fx={fx}/>
  </div>
}

export function VoiceKeyboard({fx,patch}:Props){
  const p=settings(fx)
  const chord=Array.from({length:p('voices')},(_,i)=>p('note'+i))
  const active=p('carrierBus')<0&&!p('interlace')
  const none=voiceCarriers.length-1
  const [octave,change]=useState(()=>Math.max(0,Math.min(7,Math.floor((chord[0]??60)/12)-1)))
  const start=octave*12
  const keys=Array.from({length:Math.min(49,128-start)},(_,i)=>start+i)
  const count=keys.filter(k=>!note(k).includes('♯')).length
  const held=(notes:number[])=>{
    const params={...fx.params,carrierBus:-1,interlace:0,wave:p('wave')===none?0:p('wave'),voices:notes.length}
    for(let i=0;i<8;i++)delete (params as Record<string,number>)['note'+i]
    patch({params:{...params,...Object.fromEntries(notes.map((n,i)=>['note'+i,n]))}})
  }
  const select=(key:number)=>{
    if(!active||p('wave')===none)held([key])
    else if(chord.includes(key))held(chord.filter(n=>n!==key))
    else held([...chord.slice(-7),key])
  }
  let column=0
  return <div className="dw-vc-synth" data-active={active}>
    <div className="dw-vc-voice">
      <select aria-label="Internal carrier" value={active?p('wave'):-1}
        onChange={e=>{
          const wave=+e.target.value
          patch({mapNames:undefined,params:{...fx.params,carrierBus:-1,interlace:0,wave,
            voices:p('voices')||1}})
        }}>
        {!active&&<option value={-1} disabled>External input</option>}
        {voiceCarriers.map((name,i)=><option key={name} value={i}>{name==='None'?'Noise input only':name}</option>)}
      </select>
      <div><button aria-label="Show lower octave" disabled={!octave} onClick={()=>change(octave-1)}>−</button>
        <span>{note(start)}–{note(keys.at(-1)!)}</span>
        <button aria-label="Show higher octave" disabled={octave===7} onClick={()=>change(octave+1)}>+</button></div>
    </div>
    <div className="dw-vc-keys" role="group" aria-label="Hold up to eight carrier keys">
      {keys.map(k=>{
        const name=note(k),black=name.includes('♯')
        const left=(column-(black?.31:0))/count
        if(!black)column++
        return <button type="button" key={k} aria-label={'Carrier '+name}
          title={active?'Toggle '+name:'Select internal synth and play '+name} data-black={black}
          aria-pressed={active&&p('wave')!==none&&chord.includes(k)} onClick={()=>select(k)}
          style={{left:left*100+'%',width:(black?62:100)/count+'%'}}>
          {k%12===0?name:''}
        </button>
      })}
    </div>
    <div className="dw-vc-notes">
      <button className="dw-studio-action" disabled={!active||!chord.length} onClick={()=>held([])}>Clear</button>
      <span>{active?chord.length+' / 8':'Synth'}</span>
    </div>
  </div>
}
