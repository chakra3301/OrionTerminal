import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { AudioLines, ChevronDown, ChevronLeft, ChevronRight, FolderOpen, Save, Trash2, Volume2 } from 'lucide-react'
import { clamp, uid, type AdditivePart, type AdditiveSettings, type Channel } from './model'
import type { MixerControls } from './MixerLevel'
import type { Edit } from './project'
import { balanceText, drag, Knob, percent, Tool, usePopup } from './controls'
import { isAdditiveSettings, additiveFilters, additivePart, cloneAdditive, defaultAdditive, partialCount, partialRatio } from './additive'
import { copyPartial, customHarmonics, drawPartial, fromWave, harmonicKey, harmonicPresets, type HarmonicPreset } from './additivePresets'
import { decodeAudio, writeExport } from './persistence'
import { HarmonicImage } from './HarmonicImage'
import { HarmonicPanel } from './HarmonicPanel'
import { harmonicLayout, exportNativeHarmonic } from './formatsHarmonicEdit'
import './harmonic.css'

type Setting='amplitudes'|'phases'
type Commit=(mutate:(s:AdditiveSettings,p:AdditivePart)=>void,group?:string)=>void
type PartProps={part:AdditivePart;commit:Commit}
type Numeric={ [K in keyof AdditivePart]-?:AdditivePart[K] extends number?K:never }[keyof AdditivePart]
const defaults=additivePart()
const seconds=(v:number)=>v<1?Math.round(v*1000)+' ms':+v.toFixed(2)+' s'
const factor=(v:number)=>+v.toFixed(3)+'×'
function saved() {
  try{return customHarmonics(localStorage.getItem(harmonicKey))}
  catch{return []}
}
function dial(label:string,title:string,value:number,set:(n:number,group?:string)=>void,reset=0,min=0,max=1,step=.01,
  display:(n:number)=>string=percent,log=false) {
  const unit=(v:number)=>Math.log(v/min)/Math.log(max/min)
  const convert=(v:number)=>clamp(+(min*(max/min)**v).toPrecision(5),min,max)
  return <label key={title} className="dw-hm-dial">
    {log?<Knob title={title} size={23} value={unit(value)} reset={unit(reset)} step={.001}
      display={v=>display(convert(v))} set={(v,g)=>set(convert(v),g)}/>:
    <Knob title={title} size={23} value={value} min={min} max={max} step={step} reset={reset} set={set} display={display}/>}
    <span>{label}</span><small>{display(value)}</small>
  </label>
}

function Spectrum({part,commit,field,setField,solo}:{field:Setting;setField:(v:Setting)=>void;solo:(index:number)=>void}&PartProps) {
  const {menu}=usePopup()
  const [hover,select]=useState(0)
  const phase=field==='phases'
  const values=part[field]
  const draw=(e:PointerEvent<SVGSVGElement>)=>{
    if(e.button!==0&&e.button!==2)return
    e.preventDefault()
    const r=e.currentTarget.getBoundingClientRect()
    const group=uid()
    let next=values,prev=-1,last=0
    const paint=(x:number,y:number)=>{
      const i=clamp(Math.floor((x-r.left)*partialCount/r.width),0,partialCount-1)
      const v=e.button===2?0:clamp(1-(y-r.top)/r.height,0,1)**(phase?1:2)
      next=drawPartial(next,prev<0?i:prev,last,i,v)
      prev=i
      last=v
      select(i)
      const current=next
      commit((_,p)=>{p[field]=current},group)
    }
    paint(e.clientX,e.clientY)
    drag(e,(_,__,ev)=>paint(ev.clientX,ev.clientY))
  }
  const formula=(fn:(h:number,level:number)=>number)=>()=>commit((_,p)=>{
    p[field]=p[field].map((v,i)=>clamp(fn(i+1,v),0,1))
  })
  const peak=Math.max(...values,.0000001)
  const adjust=(value:number)=>commit((_,p)=>{p[field][hover]=clamp(value,0,1)})
  return <>
    <div className="dw-hm-heading">
      <Tool title="Harmonic levels" active={!phase} onClick={()=>setField('amplitudes')}>Levels</Tool>
      <Tool title="Harmonic phases" active={phase} onClick={()=>setField('phases')}>Phase</Tool>
      <Tool title="Spectrum tools" onClick={e=>menu(e,[
        {text:'Clear',run:formula(()=>0)},...(phase?[
          {text:'Alternate polarity',run:formula(h=>h%2?.5:0)},{text:'Cosine',run:formula(()=>.25)},
          {text:'Scatter phases',run:formula(()=>Math.random())},
        ]:[
          {text:'Fundamental',run:formula(h=>Number(h===1))},{text:'Harmonic series',run:formula(h=>1/h)},
          {text:'Only odd harmonics',run:formula((h,v)=>h%2?v:0)},{text:'Only even harmonics',run:formula((h,v)=>h%2?0:v)},
          {text:'Normalize',run:formula((_,v)=>v/peak)},{text:'Darken',run:formula((h,v)=>v/h**.25)},
          {text:'Brighten',run:formula((h,v)=>v*h**.25)},
        ]),
      ])}>Tools <ChevronDown size={11}/></Tool>
      <span>#{hover+1} · {factor(partialRatio(part,hover))}</span>
      <b>{phase?Math.round(values[hover]!*360)+'°':percent(values[hover]!)}</b>
      <Tool title="Audition selected partial" onClick={()=>solo(hover)}><Volume2 size={13}/></Tool>
    </div>
    <svg className={'dw-hm-spectrum'+(phase?' phase':'')} viewBox="0 0 512 105" preserveAspectRatio="none" role="slider"
      aria-label={phase?'Draw harmonic phase':'Draw harmonic levels'} tabIndex={0} aria-valuemin={0} aria-valuemax={1}
      aria-valuenow={values[hover]} aria-valuetext={'Partial '+(hover+1)+' · '+percent(values[hover]!)}
      onPointerMove={e=>{
        if(e.buttons)return
        const r=e.currentTarget.getBoundingClientRect()
        select(clamp(Math.floor((e.clientX-r.left)*partialCount/r.width),0,partialCount-1))
      }}
      onContextMenu={e=>e.preventDefault()} onPointerDown={draw} onKeyDown={e=>{
        const delta=e.shiftKey?.01:.05
        switch(e.key) {
          case 'ArrowRight':select(Math.min(63,hover+1));break
          case 'ArrowLeft':select(Math.max(0,hover-1));break
          case 'ArrowUp':adjust(values[hover]!+delta);break
          case 'ArrowDown':adjust(values[hover]!-delta);break
          case 'Delete':case 'Backspace':adjust(0);break
          case 'Enter':solo(hover);break
          default:return
        }
        e.preventDefault();e.stopPropagation()
      }}>
      <title>Draw with the left button. Right-drag to erase. Arrow keys adjust one harmonic.</title>
      {values.map((v,i)=>{
        const h=(phase?v:Math.sqrt(v))*100
        return <g key={i} transform={'translate('+(i*8)+' 0)'}>
          {i%8===0&&<path d="M0 0V105" stroke="#536269"/>}
          {hover===i&&<rect width="8" height="105" fill="#879aa34a"/>}
          {phase&&<rect x="1" y={101-99*Math.sqrt(part.amplitudes[i]!)} width="6" height={99*Math.sqrt(part.amplitudes[i]!)} fill="#5c826e"/>}
          <rect x="1" width="6" y={102-h} height={h+1} fill={hover===i?'#ffce71':'currentColor'}/>
          <rect x="1" y={101-h} width="6" height="2" fill={hover===i?'#fff1be':'#d9eed9'}/>
        </g>
      })}
    </svg>
  </>
}

function PartControls({part,commit}:{part:AdditivePart;commit:Commit}) {
  const [page,setPage]=useState(0)
  const control=(field:Numeric,label:string,min=0,max=1,step=.01,display:(v:number)=>string=percent,log=false)=>
    dial(label,'Part '+field,part[field],(v,g)=>commit((_,p)=>{p[field]=v},g),defaults[field],min,max,step,display,log)
  return <>
    <div className="dw-hm-options">
      {['Timbre','Envelope','Unison','Filter'].map((text,i)=><Tool key={text} title={text} active={page===i} onClick={()=>setPage(i)}>{text}</Tool>)}
      {page===0&&<Tool title="Place sub harmonics below the fundamental" active={part.below}
        onClick={()=>commit((_,p)=>{p.below=!p.below})}>Sub octaves</Tool>}
      {page===3&&<select aria-label="Harmonic filter" value={part.filter}
        onChange={e=>{const type=e.target.value as AdditivePart['filter'];commit((_,p)=>{p.filter=type})}}>
        {additiveFilters.map(type=><option key={type}>{type}</option>)}
      </select>}
    </div>
    <div className="dw-hm-knobs">
      {control('volume','Level',0,2)}
      {control('pan','Pan',-1,1,.01,balanceText)}
      <i/>
      {page===0?<>
        {control('ratio','Pitch',.1,8,.001,factor)}
        {control('spacing','Spacing',.1,8,.001,factor)}
        {part.subs.map((value,i)=>dial(factor(partialRatio(part,-1-i)),'Sub '+(i+1),value,(v,g)=>commit((_,p)=>{p.subs[i]=v},g),0,0,2))}
      </>:page===1?<>
        {control('attack','Attack',0,8,.001,seconds)}
        {control('decay','Decay',.001,12,.001,seconds,true)}
        {control('sustain','Sustain')}
        {control('release','Release',.001,8,.001,seconds,true)}
      </>:page===2?<>
        {control('unison','Voices',1,9,1,String)}
        {control('width','Width')}
        {control('detune','Detune',0,50,.1,x=>+x.toFixed(1)+' ct')}
        {control('phaseRandom','Random')}
      </>:<>
        {control('cutoff','Cutoff',20,20000,1,x=>Math.round(x)+' Hz',true)}
        {control('resonance','Res',.35,15,.01,x=>x.toFixed(2),true)}
        {control('sweep','Sweep',-6,6,.1,x=>+x.toFixed(1)+' oct')}
        {control('fall','Time',.005,8,.001,seconds,true)}
      </>}
    </div>
  </>
}

export function Harmonic({channel,edit,preview,controls}:{channel:Channel;edit:Edit;controls:MixerControls;preview:(ch:Channel)=>void}) {
  const {menu,message,rename}=usePopup()
  const [index,select]=useState(0)
  const [user,store]=useState(saved)
  const [field,setField]=useState<Setting>('amplitudes')
  const [status,notice]=useState('')
  const [imagePage,showImage]=useState(!channel.additive?.origin&&!!channel.additive?.parts[0]?.image)
  const file=useRef<HTMLInputElement>(null)
  const preset=useRef<HTMLInputElement>(null)
  const busy=useRef<AbortController|null>(null)
  const settings=channel.additive??defaultAdditive
  const source=useMemo(()=>settings.origin&&exportNativeHarmonic(settings)?harmonicLayout(settings):undefined,[settings])
  const onSource=!!source&&!imagePage
  const part=settings.parts[index]??additivePart()
  const names=source?.kind==='Harmless'?['A']:source?settings.parts.map((_,i)=>source.trace.parts[i]?.slot?'B':'A'):['A','B']
  useEffect(()=>{if(source&&index>=settings.parts.length)select(0)},[index,settings,source])
  const choices=harmonicPresets.concat(user)
  const active=useMemo(()=>{
    const str=(s:AdditiveSettings)=>JSON.stringify(s,(k,v)=>k==='pixels'||k==='state'?v?.length:v)
    const value=str(settings)
    return harmonicPresets.concat(user).findIndex(a=>a.settings.origin?.state===settings.origin?.state&&str(a.settings)===value&&
      a.settings.parts.every((p,i)=>p.image?.pixels===settings.parts[i]?.image?.pixels))
  },[settings,user])
  useEffect(()=>()=>busy.current?.abort(),[])
  const apply=(next:AdditiveSettings,group?:string)=>edit(p=>{
    const ch=p.channels.find(c=>c.id===channel.id&&c.voice==='additive')
    if(!ch)return
    ch.additive=next
    ch.release=Math.max(...next.parts.map(p=>p.release))
  },group)
  const commit:Commit=(mutate,group)=>{
    // Each edit runs against the latest project, including ongoing pointer drags.
    edit(p=>{
      const ch=p.channels.find(c=>c.id===channel.id&&c.voice==='additive')
      if(!ch)return
      const next=ch.additive??cloneAdditive(defaultAdditive)
      const part=next.parts[index]??=additivePart()
      const before=Math.max(...next.parts.map(p=>p.release))
      mutate(next,part)
      ch.additive=next
      const after=Math.max(...next.parts.map(p=>p.release))
      if(before!==after)ch.release=after
    },group)
  }
  const choose=(next:number)=>{
    if(!choices[next])return
    select(0)
    apply(cloneAdditive(choices[next]!.settings))
    showImage(!choices[next]!.settings.origin&&!!choices[next]!.settings.parts[0]?.image)
    notice('')
  }
  const save=(values:HarmonicPreset[])=>{
    try{
      if(values.length>96)throw new Error('The Harmonic preset library is full. Remove a preset before saving.')
      const data=JSON.stringify(values)
      if(data.length>1536*1024)throw Error('This preset exceeds the local library size. Use Save patch file in Part actions to keep the full image.')
      localStorage.setItem(harmonicKey,data)
      window.dispatchEvent(new Event('orion:daw-presets'))
      store(values)
    }catch(e){message('Cannot save presets',String(e))}
  }
  const saveFile=async()=>{
    try {
      const name=choices[active]?.name??channel.name
      const bytes=JSON.stringify({format:'orion-harmonic',version:1,name,settings})
      if(await writeExport(name,'orionharmonic',new Blob([bytes],{type:'application/json'})))notice('Saved')
    } catch(e){message('Cannot save patch',String(e))}
  }
  const openFile=async(f:File)=>{
    try{
      if(f.size>40*1024*1024)throw Error('Choose an Orion Harmonic patch up to 40 MiB.')
      const data=JSON.parse(await f.text())
      if(data?.format!=='orion-harmonic'||data.version!==1||!isAdditiveSettings(data.settings))
        throw Error('Invalid Orion Harmonic patch.')
      busy.current?.abort()
      apply(cloneAdditive(data.settings))
      select(0)
      showImage(!data.settings.origin&&!!data.settings.parts[0]?.image)
      notice('Loaded')
    }catch(e){message('Cannot open patch',String(e))}
  }
  const load=async(source:File)=>{
    busy.current?.abort()
    const job=busy.current=new AbortController()
    notice('Analyzing…')
    try{
      const {audio}=await decodeAudio(source)
      if(job.signal.aborted)return
      const rate=audio.sampleRate
      const samples=(side:number)=>audio.getChannelData(Math.min(audio.numberOfChannels-1,side)).subarray(0,rate*12)
      const {amplitudes,phases,frequency}=await fromWave({left:samples(0),right:samples(1),rate},job.signal)
      if(job.signal.aborted)return
      commit((_,p)=>{delete p.image;Object.assign(p,{amplitudes,phases,spacing:1})})
      showImage(false)
      notice(Math.round(frequency)+' Hz')
      setField('amplitudes')
      select(index)
    }catch(e){
      if(!job.signal.aborted) {notice('');message('Could not analyze audio',e instanceof Error?e.message:String(e))}
    }finally{if(busy.current===job)busy.current=null}
  }
  const solo=(i:number)=>{
    const one=copyPartial(part)
    one.amplitudes=one.amplitudes.map((_,j)=>i===j?.65:0)
    delete one.image
    one.subs=[0,0,0]
    one.unison=1
    one.volume=1
    one.filter='off'
    preview({...channel,additive:{volume:.67,parts:[one]}})
  }
  const mine=active>=harmonicPresets.length?choices[active]:undefined
  const convert=()=>{
    commit(s=>{delete s.origin})
    showImage(false)
    notice('Orion')
  }
  return <section className={'dw-hm'+(source?' imported':'')} aria-label="Harmonic synthesizer">
    <div className="dw-hm-top">
      <AudioLines size={16}/><strong>{source?.kind??'Harmonic'}</strong>
      <Tool title="Previous harmonic preset" onClick={()=>choose((Math.max(0,active)-1+choices.length)%choices.length)}><ChevronLeft size={14}/></Tool>
      <select aria-label="Harmonic preset" value={active} onChange={e=>choose(Number(e.target.value))}>
        <option value={-1} disabled>{source?channel.name:'Custom'}</option>
        {choices.map((item,i)=><option key={i} value={i}>{i<harmonicPresets.length?'':'★ '}{item.name}</option>)}
      </select>
      <Tool title="Next harmonic preset" onClick={()=>choose((active+1)%choices.length)}><ChevronRight size={14}/></Tool>
      <Tool title="Save harmonic preset" onClick={()=>rename({title:'Save harmonic preset',value:mine?.name??'',save:name=>
        save([...user.filter(a=>a.name!==name),{name,settings:cloneAdditive(settings)}])})}><Save size={13}/></Tool>
      {mine&&<Tool title="Delete harmonic preset" onClick={e=>menu(e,[{text:'Delete '+mine.name,run:()=>save(user.filter(a=>a!==mine))}])}><Trash2 size={13}/></Tool>}
      {source?<small title="Save as FLP to keep the original generator and its controls">FLP · {source.kind}</small>:<Knob title="Harmonic output" value={settings.volume} min={0} max={2} reset={.8} size={20}
        set={(v,g)=>apply({...settings,volume:v},g)}/>}
      <Tool title="Preview harmonic instrument" onClick={()=>preview(channel)}><Volume2 size={14}/></Tool>
    </div>
    <div className="dw-hm-page">
      <div className="dw-hm-parts">
        {names.map((letter,i)=><Tool key={i} title={'Part '+letter} active={index===i}
          onClick={()=>{select(i);if(source)showImage(false)}}>{letter}<i data-on={!!settings.parts[i]?.volume&&(!!settings.parts[i]?.image?.pixels||!!settings.parts[i]?.amplitudes.some(Boolean))}/></Tool>)}
        <Tool title="Part actions" onClick={e=>menu(e,[
          ...(source?[{text:'Convert to Orion partials (undoable)',run:convert}]:[
          {text:'Copy to '+(index?'A':'B'),run:()=>commit((next,p)=>{next.parts[1-index]=copyPartial(p)})},
          {text:'Swap A and B',run:()=>{commit(s=>{if(!s.parts[1])s.parts.push(additivePart());s.parts.reverse()});select(1-index)}},
          {text:'Clear this part',run:()=>commit((s)=>{s.parts[index]=additivePart()})}]),
          null,{text:'Open patch file…',run:()=>preset.current?.click()},
          {text:'Save patch file…',run:()=>void saveFile()},
        ])}><ChevronDown size={13}/></Tool>
        {source&&<Tool title="Imported instrument controls" active={onSource} onClick={()=>showImage(false)}>SYNTH</Tool>}
        {(!source||part.image)&&<Tool title="Image and audio resynthesis" active={imagePage} onClick={()=>showImage(!imagePage)}>IMG</Tool>}
        {!source&&<Tool title="Analyze a recorded note" onClick={()=>file.current?.click()}><FolderOpen size={14}/>Audio</Tool>}
        <input hidden type="file" accept="audio/*,.wav,.aiff,.ogg,.flac,.wv" ref={file}
          onChange={e=>{const selected=e.target.files?.[0];if(selected)void load(selected);e.target.value=''}}/>
        <input hidden type="file" accept=".orionharmonic" ref={preset}
          onChange={e=>{const selected=e.target.files?.[0];if(selected)void openFile(selected);e.target.value=''}}/>
        <small>{status}</small>
      </div>
      {onSource?<HarmonicPanel controls={controls} channel={channel} index={index} settings={settings}/>:imagePage?<HarmonicImage key={index} image={part.image} controls={controls} part={index} channel={channel.id} insert={channel.insert}
        update={(image,group)=>commit((_,p)=>{
          if(!image){delete p.image;return}
          if(!p.image&&!p.amplitudes.some(Boolean))p.amplitudes[0]=1
          p.image=image
        },group)}
        preview={image=>preview({...channel,release:.06,additive:{volume:.55,parts:[{...part,image,attack:.005,release:.06}]}})}/>:
      <div className="dw-hm-grid">
        <Spectrum part={part} commit={commit} field={field} setField={setField} solo={solo}/>
        <PartControls part={part} commit={commit}/>
      </div>}
    </div>
  </section>
}
