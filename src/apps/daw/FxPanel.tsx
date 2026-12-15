import { VisualPanel } from './VisualPanel'
import { BookPanel } from './BookPanel'
import { isNoteBook } from './notebook'
import { useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Maximize, Minimize, RotateCcw, X } from 'lucide-react'
import { drag, Knob, Light, Tool } from './controls'
import { clamp, type Automation, type Effect } from './model'
import { effects } from './project'
import { automatable, bandsOf, controls, denormalize, eqChange, eqOrderNames, eqShape, eqShapes, eqWidth, filterNames, format, normalize, presets, settings, type Control, type DynamicsBand, type EqBand } from './fx'
import { fxTarget } from './automation'
import { PadPanel } from './PadPanel'
import { SurfacePanel } from './SurfacePanel'
import { isPad } from './controllerPad'
import { ControllerPanel } from './ControllerPanel'
import { AutomateEffect, type MixerControls } from './MixerLevel'
import type { Library } from './library'
import { DynamicsDisplay, GateDisplay, ImpulseDisplay } from './fxAdvancedPanel'
import { DistortionPlot, EnhancerDisplay, WaveMap } from './fxShapePanel'
import { studioType } from './fxStudio'
import { StudioPanel, studioSize } from './fxStudioPanel'
import { usesGain } from './fxMath'
import { compareEq } from './fxEqAudio'
import { DynamicsBanks, LimiterDisplay } from './fxDynamicsPanel'
import { effectScale,fromWire,toWire,type Conversion } from './flControlScale'
import { showSpaceParam } from './fxSpace'
import { EqDisplay, FxDisplay, bandColors, type Monitor } from './fxDisplay'
import './fx.css'

type Props = Monitor & {
  slotMenu?:(e:MouseEvent)=>void
  fx:Effect
  patch:(values:Partial<Effect>,group?:string)=>void
  close:()=>void
  title:string
  bpm?:number
  controls?:MixerControls
  library?:Library
  lanes?:Automation[]
}
type SetValue = (v:number,group?:string)=>void
const wet:Control = {name:'Mix',min:0,max:1,initial:1,unit:'%'}
const channelTabs=[
  ['Limiter','limitGain','limitCeiling','saturation','limitAttack','attackCurve','limitRelease','releaseCurve','hold'],
  ['Compressor','compThreshold','compRatio','compKnee','compAttack','compRelease','compCurve','compRms','sidechain'],
  ['Noise gate','gateThreshold','gateGain','gateRelease','safety'],
]

function Parameter({c,value,set,disabled,onContextMenu,scale}:{c:Control;value:number;set:SetValue;disabled?:boolean;onContextMenu?:(e:MouseEvent)=>void;scale?:Conversion}) {
  const text=format(c,value)
  if(c.choices)return <label className="dw-fxp-select" inert={disabled}>
    {c.name}
    <select aria-label={c.name} value={Math.round(value)} onContextMenu={onContextMenu} onChange={e=>set(Number(e.target.value))}>
      {c.choices.map((item,i)=><option value={i} key={item}>{item}</option>)}
    </select>
  </label>
  const position=(v:number)=>scale?toWire(normalize(c,v),scale):normalize(c,v)
  const amount=(n:number)=>denormalize(c,scale?fromWire(n,scale):n)
  return <div className="dw-fxp-param" inert={disabled}>
    <span>{c.name}</span>
    <Knob title={c.name} value={position(value)} step={c.step?c.step/(c.max-c.min):.001} size={27} reset={position(c.initial)} menu={onContextMenu}
      display={n=>format(c,amount(n))} set={(n,g)=>set(amount(n),g)}/>
    <output>{text}</output>
  </div>
}

export function FxPanel({fx,slotMenu,patch,close,title,bpm=120,controls:mixer,lanes,library,...monitor}:Props) {
  const {type}=fx
  const eq=type==='eq'
  const controller=type==='peak'||type==='formula'
  const [active,select]=useState(3)
  const [range,choose]=useState<DynamicsBand>('mid')
  const [tab,switchTab]=useState(0)
  const [full,maximize]=useState(false)
  const [area,setArea]=useState({width:0,height:0})
  const studio=studioType(type)
  const [box,setBox]=useState({width:type==='visualizer'?1176:isNoteBook(type)?506:type==='surface'?clamp((fx.surface?.width??520)+28,490,950):type==='xyctrl'?402:type==='xyzctrl'?442:controller?540:studio?studioSize[type][0]:type==='waveshaper'?736:type==='fastdist'?496:type==='soundgoodizer'?398:
    type==='limiter'||type==='delay'?734:type==='multiband'?680:eq||type==='stereo'||type==='convolver'||type==='reverb'||type==='chorus'||type==='compressor'?676:584,
    height:type==='visualizer'?548:type==='htmlnote'?180:isNoteBook(type)?373:type==='surface'?clamp((fx.surface?.height??266)+98,374,685):type==='xyctrl'?592:type==='xyzctrl'?448:type==='peak'?272:type==='formula'?374:studio?studioSize[type][1]:type==='waveshaper'?402:type==='fastdist'?291:type==='soundgoodizer'?306:
      type==='multiband'?340:type==='convolver'?455:eq?343:type==='reverb'||type==='chorus'&&fx.params?.native?342:type==='limiter'?316:269,left:NaN,top:NaN})
  const root=useRef<HTMLElement>(null)
  useLayoutEffect(()=>{
    const parent=root.current!.parentElement!
    const observe=()=>setArea({width:parent.clientWidth,height:parent.clientHeight})
    observe()
    const observer=new ResizeObserver(observe)
    observer.observe(parent)
    root.current!.focus({preventScroll:true})
    return ()=>observer.disconnect()
  },[])
  const width=Math.min(area.width,full?area.width:box.width)
  const height=Math.min(area.height,full?area.height:box.height)
  const fit=(v:number,space:number)=>Number.isFinite(v)?clamp(v,0,space):Math.round(space/2)
  const left=fit(box.left,area.width-width), top=fit(box.top,area.height-height)

  const p=settings(fx)
  const bands=bandsOf(fx)
  const change=(i:number,values:Partial<EqBand>,group?:string)=>{
    if(!mixer||!eq||values.type!==undefined||values.enabled!==undefined||values.order!==undefined) {
      patch({bands:bands.map((b,j)=>i===j?{...b,...values}:b)},group)
      return
    }
    const changeValue=(key:string,value:number)=>mixer.change({insert:monitor.insert??0,
      target:fxTarget(monitor.slot??0,'eq',key+i)},value,group)
    if(values.frequency!==undefined)changeValue('frequency',values.frequency)
    if(values.gain!==undefined)changeValue('gain',values.gain)
    if(values.q!==undefined)changeValue('width',eqWidth(bands[i]!.type).fromQ(values.q)/65536)
  }
  const band=bands[active]!
  const items=presets(type)
  const deck=type==='scratcher'
  const selected=fx.grossSlots||fx.impulse&&!deck?-1:items.findIndex(item=>item.mix===fx.mix && item.formula===fx.formula && JSON.stringify(item.curve)===JSON.stringify(fx.curve) &&
    JSON.stringify(item.maps)===JSON.stringify(fx.maps)&&JSON.stringify(item.pad)===JSON.stringify(fx.pad)&&JSON.stringify(item.surface)===JSON.stringify(fx.surface)&&
    JSON.stringify(item.params)===JSON.stringify(deck?{...fx.params,irPeak:undefined}:studio?fx.params??{}:fx.params) && JSON.stringify(item.bands)===JSON.stringify(fx.bands))
  const mixDefault=['delay','reverb','chorus','convolver'].includes(type)?.32:1
  const reset=()=>patch({surface:undefined,pad:undefined,formula:undefined,formulaInfo:undefined,formulaVersion:undefined,formulaPage:undefined,amount:eq?.5:.45,mix:mixDefault,bands:undefined,eqCompare:undefined,eqQuality:undefined,params:undefined,curve:undefined,impulse:undefined,impulsePath:undefined,nativeState:undefined,maps:undefined,mapNames:undefined,grossSlots:undefined})
  function load(index:number) {
    if(!items.length)return
    const {mix,params,bands,curve,maps,pad,surface,formula,formulaInfo}=items[(index+items.length)%items.length]!
    if(deck)patch({mix,params:{...params,irPeak:p('irPeak')}})
    else patch({mix,params,bands,curve,pad,surface,formula,formulaInfo,formulaVersion:undefined,formulaPage:undefined,amount:eq?.5:.45,impulse:undefined,impulsePath:undefined,nativeState:undefined,maps,mapNames:undefined,grossSlots:undefined,eqCompare:undefined,eqQuality:undefined})
    switchTab(0)
  }
  const name=effects[type]
  const bind=(key:string,draw:(value:number,set:SetValue,menu?:(e:MouseEvent)=>void)=>ReactNode)=>{
    if(mixer)return <AutomateEffect controls={mixer} lanes={lanes} insert={monitor.insert??0}
      slot={monitor.slot??0} fx={fx} parameter={key}>{draw}</AutomateEffect>
    return draw(p(key),(v,g)=>eq?change(active,eqChange(band,key,v),g):patch({params:{...fx.params,[key]:v}},g))
  }
  const parameter=(key:string,spec:Control,off=false)=>{
    if((type==='reverb'||type==='delay'||type==='chorus'||type==='compressor')&&!showSpaceParam(type,!!p('native'),key))return null
    if(key==='rPre'&&!p('rSync'))spec={...spec,display:v=>+(500*v/192).toFixed(1)+' ms'}
    if((type==='soundgoodizer'||type==='fastdist')&&key==='mode')return null
    if(type==='soundgoodizer'&&key==='amount')return null
    if(type==='gate'&&key.startsWith('step'))return null
    if(type==='convolver'&&(key==='irPeak'||key==='irDuration'||key==='irPdc'))return null
    if(type==='limiter'&&key!=='native'&&key!=='mix'&&
       !(p('native')?channelTabs[tab]!:['gain','ceiling','attack','release','knee','softness']).includes(key))return null
    if(type==='multiband'&&(key.endsWith('Listen')||
      !key.endsWith('Split')&&key!=='trim'&&key!=='mix'&&!key.startsWith(range)))return null
    const shorten=type==='multiband'&&!key.endsWith('Split')||type==='limiter'
    const c=shorten?{...spec,name:spec.name.replace(/^(Low|Mid|High|Comp|Limit|Gate) (.)/,(_,__,s:string)=>s.toUpperCase())}:spec
    const disabled=off||(type==='delay'&&key==='time'&&p('sync')!==0)||
      (type==='convolver'&&(key==='space'&&!!(fx.impulse||fx.impulsePath)||
        (key==='lowCut'||key==='highCut')&&!!p('irFlat')))||(type==='clipper'&&key==='softness'&&!!p('native'))||
      (type==='stereo'&&key==='pre'&&!p('native'))
    const scale=(type==='limiter'||type==='clipper')&&p('native')?effectScale(type,key):undefined
    if(mixer&&automatable(type,key,fx))return <AutomateEffect key={key} controls={mixer} lanes={lanes}
      insert={monitor.insert??0} slot={monitor.slot??0} fx={fx} parameter={key}>
      {(value,set,menu)=><Parameter c={c} value={value} set={set} disabled={disabled} scale={scale} onContextMenu={menu}/>}
    </AutomateEffect>
    return <Parameter key={key} c={c} value={key==='mix'?fx.mix:p(key)} disabled={disabled} scale={scale}
      set={(v,g)=>eq&&key!=='trim'&&key!=='legacyVolume'&&key!=='mix'?change(active,eqChange(band,key,v),g):patch(key==='mix'?{mix:v}:{params:{...fx.params,[key]:v}},g)}/>
  }
  return <section className="dw-frame front dw-plugin" ref={root} aria-label={name} tabIndex={-1}
    style={{left,top,width,height}} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close()}}}>
    <div className="dw-cap" onPointerDown={e=>{
      if(full || e.button!==0 || (e.target as Element).closest('button,select'))return
      drag(e,(dx,dy)=>setBox({...box,left:left+dx,top:top+dy}))
    }} onDoubleClick={e=>{if(!(e.target as Element).closest('select,button')) maximize(!full)}}>
      {slotMenu&&<Tool title="Effect options" onClick={slotMenu}><ChevronRight size={12} fill="currentColor"/></Tool>}
      <span className="dw-fxp-enable">
        {mixer?<AutomateEffect controls={mixer} lanes={lanes} insert={monitor.insert??0} slot={monitor.slot??0} fx={fx} parameter="enabled">
          {(value,set,menu)=><Light title="Enable effect" active={value>=.5} onClick={()=>set(value>=.5?0:1)} menu={menu}/>}
        </AutomateEffect>:<Light title="Enable effect" active={fx.enabled} onClick={()=>patch({enabled:!fx.enabled})}/>}
      </span>
      <b>{name}<span> · {title}</span></b>
      {!!items.length&&<><Tool title="Previous preset" onClick={()=>load(selected<0?-1:selected-1)}><ChevronLeft size={13}/></Tool>
      <select value={selected} aria-label="Effect preset" onChange={e=>load(Number(e.target.value))}>
        <option disabled value={-1}>Presets</option>
        {items.map((item,i)=><option key={item.name} value={i}>{item.name}</option>)}
      </select>
      <Tool title="Next preset" onClick={()=>load(selected+1)}><ChevronRight size={13}/></Tool></>}
      {!isNoteBook(type)&&type!=='visualizer'&&<Tool title="Reset effect" onClick={reset}><RotateCcw size={11}/></Tool>}
      <Tool title={full?'Restore effect':'Maximize effect'} onClick={()=>maximize(!full)}>{full?<Minimize size={11}/>:<Maximize size={11}/>}</Tool>
      <Tool title="Close effect" onClick={close}><X size={13}/></Tool>
    </div>
    <div className="dw-fxp-body">
      {type==='visualizer'?<VisualPanel {...monitor} library={library} fx={fx} patch={patch} controls={mixer} lanes={lanes}/>:
        type==='htmlnote'?<BookPanel type={type} book={fx.book} patch={patch}/>:
        isNoteBook(type)?bind('page',(page,set,menu)=><BookPanel type={type} book={fx.book} patch={patch} page={page} set={set} menu={menu}/>):
        type==='surface'?<SurfacePanel {...monitor} fx={fx} patch={patch} controls={mixer} lanes={lanes}/>:
        isPad(type)?<PadPanel key={type} {...monitor} fx={fx} patch={patch} controls={mixer} lanes={lanes} bpm={bpm}/>:
        controller?<ControllerPanel {...monitor} fx={fx} patch={patch} controls={mixer} lanes={lanes} bpm={bpm}/>:
        studio?<StudioPanel type={type} fx={fx} patch={patch} bpm={bpm} parameter={parameter} wet={wet}
          insert={monitor.insert} slot={monitor.slot} lanes={lanes} mixer={mixer} library={library}/>:<>
      {type==='limiter'&&!!p('native')&&<div className="dw-dyn-title"><div className="dw-fxp-listen">
        {channelTabs.map(([key],i)=><div key={key}>
          <button type="button" style={{color:['#9feaae','#83c2ff','#faac92'][i]}}
            aria-pressed={tab===i} onClick={()=>switchTab(i)}>{key}</button>
          {i===1&&!!p('sidechain')&&<small>Send {p('sidechain')}</small>}
        </div>)}
      </div><DynamicsBanks fx={fx} patch={patch}/></div>}
      {type==='waveshaper'?<WaveMap fx={fx} patch={patch}/>:
       type==='limiter'&&!!p('native')?<LimiterDisplay {...monitor} fx={fx} patch={patch} tab={tab} mixer={mixer} lanes={lanes}/>:
       type==='fastdist'?bind('mode',(value,set,menu)=>
         <DistortionPlot fx={{...fx,params:{...fx.params,mode:Math.round(value)}}} menu={menu}
           patch={v=>set(v.params!.mode!)}/>):
       type==='soundgoodizer'?(mixer?<AutomateEffect controls={mixer} lanes={lanes} insert={monitor.insert??0}
         slot={monitor.slot??0} fx={fx} parameter="amount">
          {(value,set,menu)=><EnhancerDisplay fx={fx} patch={patch} value={value} set={set} menu={menu}/>}
        </AutomateEffect>:<EnhancerDisplay fx={fx} patch={patch} value={p('amount')}
          set={(amount,g)=>patch({params:{...fx.params,amount}},g)}/>) :
       type==='multiband'?<DynamicsDisplay {...monitor} fx={fx} patch={patch} band={range} select={choose}/>:
       type==='gate'?<GateDisplay fx={fx} patch={patch} bpm={bpm}/>:
       type==='convolver'?<ImpulseDisplay fx={fx} patch={patch} library={library}/>:
       eq||type==='highpass'||type==='lowpass'?
        <EqDisplay {...monitor} fx={fx} active={active} select={select} change={change} patch={patch}/>:
        <FxDisplay {...monitor} fx={fx} bpm={bpm} patch={patch}/>}
      {type==='convolver'&&<div className="dw-fxp-row">
        {Object.entries(controls(type,fx.amount)).map(([key,c])=>key.startsWith('ir')?parameter(key,c):null)}
      </div>}
      {type==='reverb'&&!!p('native')&&<div className="dw-fxp-row">
        {['native','rInput','rLow','rHigh','rSync','rPre','rSize','rDiffusion','rMod','rSpeed'].map(key=>parameter(key,controls(type,fx.amount)[key]!))}
      </div>}
      {type==='chorus'&&!!p('native')&&<div className="dw-fxp-row">
        {['native','hDelay','hDepth','hStereo','hBand','hCut','hWet'].map(key=>parameter(key,controls(type,fx.amount)[key]!))}
      </div>}
      <div className="dw-fxp-row">
        {eq&&<>
          <div className="dw-fxp-select dw-eq-shape" style={{color:bandColors[active]}}>
            {bind('filter'+active,(value,set,menu)=><>
              <span><Light title={'Enable band '+(active+1)} active={!!Math.round(value)} menu={menu}
                onClick={()=>set(Math.round(value)?0:eqShape({...band,enabled:true}))}/> Band {active+1}</span>
              <select aria-label="Filter type" value={Math.round(value)?eqShapes[Math.round(value)]:band.type}
                onContextMenu={menu} onChange={e=>set(eqShape({...band,enabled:true,type:e.target.value as EqBand['type']}))}>
                {Object.entries(filterNames).map(([key,value])=><option key={key} value={key}>{value}</option>)}
              </select>
            </>)}
            {bind('order'+active,(value,set,menu)=><select aria-label="Filter order" value={Math.round(value)}
              onContextMenu={menu} onChange={e=>set(Number(e.target.value))}>
              {eqOrderNames.map((name,i)=><option key={i} value={i-3}>{name}</option>)}
            </select>)}
          </div>
          {(['frequency','gain','width'] as const).map(field=>{
            const key=field+active
            const spec=controls('eq',fx.amount)[key]!
            const name=field==='frequency'?'Frequency':field==='width'?'Bandwidth':'Gain'
            return parameter(key,{...spec,name},field==='gain'&&!usesGain(band.type))
          })}
          <div className="dw-fxp-select dw-eq-compare">
            <span>Compare</span>
            <div>
              {(['a','b'] as const).map(side=><button key={side} type="button" aria-label={'EQ bank '+side.toUpperCase()}
                aria-pressed={side===(fx.eqCompare?.active??'a')} onClick={()=>{if(side!==(fx.eqCompare?.active??'a'))patch(compareEq(fx,'swap'))}}>{side.toUpperCase()}</button>)}
              <button type="button" title="Copy current curve to the other bank" onClick={()=>patch(compareEq(fx,'copy'))}>{fx.eqCompare?.active==='b'?'B→A':'A→B'}</button>
            </div>
            <button type="button" title="2× oversampling" aria-pressed={!!((fx.eqQuality??0)&1)}
              onClick={()=>patch({eqQuality:((fx.eqQuality??0)^1) as Effect['eqQuality']})}>HQ</button>
          </div>
        </>}
        {Object.entries(controls(type,fx.amount)).map(([key,c])=>(!eq||key===(fx.params?.legacyVolume!==undefined?'legacyVolume':'trim'))&&
          !(type==='reverb'&&p('native')&&['native','rInput','rLow','rHigh','rSync','rPre','rSize','rDiffusion','rMod','rSpeed'].includes(key))&&
          !(type==='chorus'&&p('native')&&['native','hDelay','hDepth','hStereo','hBand','hCut','hWet'].includes(key))&&
          (type!=='convolver'||!key.startsWith('ir'))?parameter(key,c):null)}
        {parameter('mix',{...wet,initial:mixDefault})}
      </div>
      </>}
    </div>
    {!full&&<div className="dw-edge se" title="Resize effect" onPointerDown={e=>{
      if(e.button===0)drag(e,(dx,dy)=>setBox({left,top,width:clamp(width+dx,360,area.width-left),height:clamp(height+dy,234,area.height-top)}))
    }}/>}
  </section>
}
