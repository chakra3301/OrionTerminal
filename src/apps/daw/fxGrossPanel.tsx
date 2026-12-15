import { useEffect,useRef,useState,type MouseEvent } from 'react'
import { settings } from './fx'
import { WaveMap } from './fxShapePanel'
import { inspectSlot } from './fxStudioScope'
import { InternalPort } from './fxPitchPanel'
import { AutomateEffect } from './MixerLevel'
import type { Effect } from './model'
import type { DeckProps } from './fxStudioLoopPanel'
import './fxGross.css'

type Props=DeckProps & {fx:Effect;patch:(values:Partial<Effect>,group?:string)=>void}
type Mode='time'|'volume'
type Slot=NonNullable<Effect['grossSlots']>[string]
const defaultSlot:Slot={trigger:5,position:5,hold:0,oneShot:false,keyHeld:false,linked:false}
const empty=[{x:0,y:1,shape:2,tension:0},{x:1,y:1,shape:2,tension:0}]
const modes=['time','volume'] as const
const titles={time:'Time',volume:'Volume'}
const periods=['Off','¼ beat','½ beat','1 beat','2 beats','4 beats']

function swap<T>(table:Record<string,T>|undefined,first:string,second:string){
  if(!table)return
  const changed={...table}
  if(table[first]===undefined)delete changed[second]
  else changed[second]=table[first]!
  if(table[second]===undefined)delete changed[first]
  else changed[first]=table[second]!
  return changed
}

export function GrossPanel({fx,patch,mixer,lanes,insert=0,slot=0}:Props){
  const root=useRef<HTMLDivElement>(null)
  const rename=useRef<HTMLInputElement>(null)
  const [mode,select]=useState<Mode>('time')
  const p=settings(fx)
  const slotKey=mode+'Slot',id=Math.round(p(slotKey)),name=mode+id
  const info=fx.grossSlots?.[name]??defaultSlot
  const set=(v:Partial<Slot>)=>patch({grossSlots:{...fx.grossSlots,[name]:{...info,...v}}})
  const flag=(k:string,label:string,title:string)=>
    <button type="button" title={title} aria-pressed={!!p(k)} onClick={()=>patch({params:{...fx.params,[k]:1-p(k)}})}>{label}</button>
  const current=useRef({fx,mode,id})
  current.current={fx,mode,id}
  useEffect(()=>{
    const panel=root.current!
    let timer=0
    const tick=()=>{
      const {fx,mode,id}=current.current
      const data=inspectSlot(fx)
      const cells=panel.querySelectorAll<HTMLButtonElement>('.dw-gross-cells button')
      for(let i=0;i<cells.length;i++){
        const head=i<36?0:3
        cells[i]!.toggleAttribute('data-sounding',!!data&&data[head]===i%36)
        cells[i]!.toggleAttribute('data-queued',!!data&&data[head+1]===i%36)
      }
      const at=mode==='time'?0:3
      if(data&&data[at]===id){
        panel.style.setProperty('--head-x',(data[at+2]!*100)+'%')
        panel.style.setProperty('--head-y',((mode==='time'?data[7]!:1-data[6]!)*100)+'%')
        panel.setAttribute('data-read','')
      }else panel.removeAttribute('data-read')
      timer=window.setTimeout(tick,data?36:140)
    }
    tick()
    return ()=>clearTimeout(timer)
  },[])
  function bank(which:Mode) {
    const parameter=which+'Slot',selected=Math.round(p(parameter))
    function paint(value:number,change:(v:number)=>void,menu?:(e:MouseEvent)=>void){
      return <section className={'dw-gross-bank '+which}>
        <header>
          <button type="button" aria-pressed={mode===which} onClick={()=>select(which)}>{titles[which]}</button>
          <span>{fx.mapNames?.[which+selected]||'Slot '+(selected+1)}</span>
        </header>
        <div className="dw-gross-cells" onContextMenu={menu}>
          {Array.from({length:36},(_,i)=>{
            const key=which+i,title=fx.mapNames?.[key],configured=fx.maps?.[key]
            const filled=configured&&configured.some(q=>q.y!==1)
            return <button key={key} type="button" data-filled={!!filled}
              aria-label={titles[which]+' slot '+(i+1)+(title?' '+title:'')}
              title={(title||'Slot '+(i+1))+' · Ctrl-click to swap · Middle-click to rename'}
              aria-pressed={i===selected} data-target={i===Math.round(value)}
              onMouseDown={e=>{if(e.button===1){e.preventDefault();select(which);change(i)
                requestAnimationFrame(()=>rename.current?.select())}}}
              onClick={e=>{
                select(which)
                if((e.ctrlKey||e.metaKey)&&selected!==i){
                  const from=which+selected
                  patch({maps:swap(fx.maps,from,key),mapNames:swap(fx.mapNames,from,key),
                    grossSlots:swap(fx.grossSlots,from,key),params:{...fx.params,[parameter]:i}})
                }else change(i)
              }}>
              <span>{title||i+1}</span>
            </button>
          })}
        </div>
      </section>
    }
    return mixer?<AutomateEffect controls={mixer} lanes={lanes} insert={insert} slot={slot} fx={fx} parameter={parameter}>
      {paint}
    </AutomateEffect>:paint(selected,v=>patch({params:{...fx.params,[parameter]:v}}))
  }
  function sync(k:'position'|'trigger',label:string){
    return <label>{label}
      <select value={info[k]} onChange={e=>set({[k]:Number(e.target.value)})}>
        {periods.map((text,i)=><option key={i} value={i}>{text}</option>)}
      </select>
    </label>
  }
  return <div ref={root} className={'dw-gross '+mode}>
    <div className="dw-gross-banks">{bank('time')}{bank('volume')}</div>
    <div className="dw-gross-right">
      <div className="dw-studio-bar">
        <div className="dw-studio-tabs">{modes.map(k=><button key={k} type="button" onClick={()=>select(k)}
          aria-pressed={k===mode}>{titles[k]} {Math.round(p(k+'Slot'))+1}</button>)}</div>
        <input ref={rename} aria-label="Slot name" placeholder={'Slot '+(id+1)} value={fx.mapNames?.[name]??''} maxLength={160}
          onChange={e=>patch({mapNames:{...fx.mapNames,[name]:e.target.value}})}/>
        <button type="button" className="dw-studio-action" disabled={!fx.maps?.[name]}
          onClick={()=>{const maps={...fx.maps};delete maps[name];patch({maps})}}>Clear curve</button>
      </div>
      <WaveMap tape={mode} key={name} describe={(x,y)=>+(x*4).toFixed(2)+' beats · '+
        (mode==='volume'?Math.round(100*y)+'%':+((1-y)*8).toFixed(3)+' beats back')}
        fx={{type:'waveshaper',enabled:true,mix:1,amount:0,params:{bipolar:0},curve:fx.maps?.[name]??empty}}
        patch={({curve},group)=>{if(curve)patch({maps:{...fx.maps,[name]:curve}},group)}}/>
      <div className="dw-gross-options">
        {sync('trigger','Trigger')}{sync('position','Position')}
        <button type="button" aria-pressed={info.oneShot} title="Return to slot 1 after four beats" onClick={()=>set({oneShot:!info.oneShot})}>One-shot</button>
        {mode==='time'&&<>
          <button type="button" aria-pressed={info.linked} title="Select the corresponding volume slot" onClick={()=>set({linked:!info.linked})}>Link</button>
          <label>Hold<select value={info.hold} onChange={e=>set({hold:Number(e.target.value)})}>
            {['Off','Last','Next'].map((t,i)=><option key={i} value={i}>{t}</option>)}
          </select></label>
        </>}
      </div>
      <div className="dw-gross-options">
        {flag('clicks','De-click','Smooth the level at playhead jumps')}
        {flag('advance','Advance','Advance the time curve by 2 ms')}
        {flag('dc','Remove DC','Remove low-frequency offsets after jumps and freezes')}
        <InternalPort fx={fx} project={mixer?.project} patch={patch}/>
        <button type="button" aria-pressed={info.keyHeld} title="Return to the selected slot on key release"
          onClick={()=>set({keyHeld:!info.keyHeld})}>Key held</button>
        <span title="Volume slots use notes 12–47. Time slots use notes 48–83.">C1–B3 level · C4–B6 time</span>
      </div>
    </div>
  </div>
}
