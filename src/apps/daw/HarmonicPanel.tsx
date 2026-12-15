import { useRef,useState,type CSSProperties,type MouseEvent,type PointerEvent,type ReactNode } from 'react'
import { chTarget,matches } from './automation'
import { drag,Knob,Tool } from './controls'
import { harmonicControl,harmonicLayout } from './formatsHarmonicEdit'
import { harmonicCaption,harmonicRaw,harmonicUnit,type HarmonicSpec } from './harmonicParams'
import { clamp,uid,type AdditiveSettings,type Channel } from './model'
import { mixerLevel,type MixerControls } from './MixerLevel'
import './harmonicPanel.css'

type Props={channel:Channel;controls:MixerControls;index:number;settings:AdditiveSettings}
type Parameter={channel:Channel;controls:MixerControls;spec:HarmonicSpec}
type ParameterRender=(raw:number,set:(raw:number,group?:string)=>void,menu:(e:MouseEvent)=>void,title:string)=>ReactNode
const target=(channel:Channel,spec:HarmonicSpec)=>({target:chTarget(channel.id,spec.key),insert:channel.insert})
const display=(spec:HarmonicSpec,v:number)=>{
  if(spec.max<20)return String(v)
  if(['Pitch','Spacing','Res offset','Pitch env'].includes(spec.label))return v+' ct'
  if(spec.max===80000&&spec.min===10000)return (v/10000).toFixed(3)+'×'
  if(spec.max===8192)return (v*100/8192).toFixed(1)+'%'
  if(spec.label==='Pan')return v===500?'Center':Math.round(Math.abs(v-500)/5)+'% '+(v<500?'L':'R')
  if(spec.max===2000||spec.max===1000)return (v/10).toFixed(1)+'%'
  return String(v)
}
function Parameter({channel,controls,spec,children}:Parameter&{children:ParameterRender}){
  const t=target(channel,spec)
  const lane=controls.project?.automation.find(l=>matches(l,t))
  const title=harmonicCaption(channel.additive!.origin!.kind,spec)
  return mixerLevel(harmonicControl(channel,spec.key),lane,controls,x=>children(harmonicRaw(spec,x),
    (v,g)=>controls.change(t,harmonicUnit(spec,v),g),e=>controls.menu(e,t),title),t)
}

function Dial({spec,channel,controls,label,big}:Parameter&{label?:string;big?:boolean}) {
  return <Parameter channel={channel} spec={spec} controls={controls}>{(v,set,menu,title)=>
    <label className={'dw-hmp-dial'+(big?' main':'')} title={title}>
      <i style={{'--arc':290*harmonicUnit(spec,v)+'deg'} as CSSProperties}>
        <Knob title={title} min={spec.min} max={spec.max} value={v} reset={spec.initial} step={1}
          size={big?28:20} set={set} display={x=>display(spec,x)} menu={menu}/>
      </i><small>{label??spec.label}</small>
    </label>
  }</Parameter>
}
function Slider(props:Parameter&{label:string}) {
  const group=useRef<string|undefined>(undefined),{spec}=props
  return <Parameter {...props}>{(v,set,menu,title)=>
    <label className="dw-hmp-slider" title={title+' · '+display(spec,v)}>
      <input type="range" aria-label={title} min={spec.min} max={spec.max} step={1} value={v} aria-valuetext={display(spec,v)}
        onPointerDown={()=>{group.current=uid()}} onPointerUp={()=>{group.current=undefined}}
        onContextMenu={menu} onChange={e=>set(e.currentTarget.valueAsNumber,group.current)}
        onDoubleClick={()=>set(spec.initial)}/>
      <small>{props.label}</small>
    </label>
  }</Parameter>
}
function Pad({channel,controls,x,y}:{channel:Channel;controls:MixerControls;x:HarmonicSpec;y:HarmonicSpec}){
  const move=(e:PointerEvent)=>{
    if(e.button!==0)return
    e.preventDefault()
    const rect=e.currentTarget.getBoundingClientRect(),group=uid()
    const send=(point:{clientX:number;clientY:number})=>{
      const a=clamp((point.clientX-rect.left)/rect.width,0,1),b=clamp(1-(point.clientY-rect.top)/rect.height,0,1)
      const change=[{target:target(channel,x),value:a},{target:target(channel,y),value:b}]
      if(controls.changeMany)controls.changeMany(change,group)
      else for(const item of change)controls.change(item.target,item.value,group)
    }
    send(e)
    drag(e,(_,__,ev)=>send(ev))
  }
  return <Parameter channel={channel} controls={controls} spec={x}>{(a,_set,menu)=>
    <Parameter channel={channel} controls={controls} spec={y}>{b=>
      <div role="group" className="dw-hmp-pad" aria-label="Modulation X and Y" onPointerDown={move} onContextMenu={menu}>
        <i style={{left:a/5.12+'%',bottom:b/5.12+'%'}}/>
      </div>}
    </Parameter>}
  </Parameter>
}
type GroupProps={name:string;tint:string;children:ReactNode;area?:string}
function Group({name,tint,children,area}:GroupProps){
  return <div className="dw-hmp-bank" style={{'--tone':tint,gridArea:area} as CSSProperties}>
    <b>{name}</b><div>{children}</div>
  </div>
}
const blue='#60c6ee',green='#78d99e',purple='#cb85ce',gold='#e8bc62',yellow='#b0d95c'
const filters=['Crude LP','Crude BP','Crude notch','Crude HP','Smooth LP','Smooth BP','Smooth notch','Smooth HP',
  'Steep LP','Gentle LP','Soft LP','Ripple LP','Rounded BP','Soft shelf','Phaser','Comb','Wide band']
const lightTones=['Saw','Bright saw','Sharper saw','Pulse saw','Double saw','Pulse','Bright pulse','Rounded','Octave','Stack','Layered','Custom']

function PartialView({settings,index}:{settings:AdditiveSettings;index:number}){
  const part=settings.parts[index]!
  const peaks=part.amplitudes.map((level,i)=>Math.min(1,Math.sqrt(level*Math.sqrt(i+1))))
  return <svg aria-label="Part harmonics" className="dw-hmp-view" viewBox="0 0 100 250" preserveAspectRatio="none">
    {Array.from({length:22},(_,k)=>{
      const y=22+k*10.3
      const path=peaks.map((a,i)=>[(1+i*1.55).toFixed(2),(y-a*(9+6*Math.sin(k*.25+part.phases[i]!*6.28)+3*Math.sin(i*.65+k*.06))).toFixed(2)].join(' ')).join(' L')
      return <path key={k} stroke={'hsl('+(281+k*2)+' 70% '+(34+k*.95)+'%)'} strokeWidth=".88"
        d={'M0 '+y+' L'+path+' L100 '+y} fill="#170f20" vectorEffect="non-scaling-stroke"/>
    })}
  </svg>
}
function EnvelopeView({settings,index,controls,channel}:Props){
  const p=settings.parts[index]!
  const volume=(v:number)=>48-v*43
  const length=Math.max(.01,p.attack+p.decay+p.release)
  const x=1+70*p.attack/length,y=x+70*p.decay/length
  const held=volume(p.sustain),tail=held+Math.min(9,(48-held)*.25)
  const rec=harmonicLayout(settings)
  const slot=rec?.trace.parts[index]?.slot??0
  const point=(name:string,tag:number,h:number,v:number,vertical=false)=>{
    const s=rec?.fields.get('hm'+(tag+slot*386))?.spec
    if(!s)return
    return <circle key={name} cx={h} cy={v} r={2.2} onPointerDown={e=>{
      if(e.button!==0)return
      e.preventDefault()
      const group=uid(),value=harmonicControl(channel,s.key)
      drag(e,(dx,dy)=>controls.change(target(channel,s),clamp(value+(vertical?-dy:dx)/130,0,1),group))
    }} onDoubleClick={()=>controls.change(target(channel,s),harmonicUnit(s,s.initial))} onContextMenu={e=>controls.menu(e,target(channel,s))}>
      <title>{name}</title></circle>
  }
  return <svg className="dw-hmp-env" viewBox="0 0 105 53" preserveAspectRatio="none" aria-label="Part volume envelope">
    <path fill="#4596c344" stroke={blue} vectorEffect="non-scaling-stroke"
      d={`M1 48 L${x} 5 Q${x+(y-x)*.3} ${held} ${y} ${held} L${y+30} ${held} Q${y+34} ${tail} 103 48`}/>
    {point('Attack',103,x,5)}{point('Decay',104,y,held)}{point('Sustain',105,y+30,held,true)}{point('Release',106,102,48)}
  </svg>
}

export function HarmonicPanel(props:Props){
  const {settings,channel,index,controls}=props
  const source=harmonicLayout(settings)
  const [page,select]=useState<'main'|'pitch'|'image'|'fx'>('main')
  if(!source||!settings.parts[index])return <div className="dw-hmp-empty">Inactive part</div>
  const light=source.kind==='Harmless'
  const slot=source.trace.parts[index]?.slot??0
  const field=(n:number)=>source.fields.get('hm'+(n>=772?n:n+slot*386))?.spec
  const param=(spec:HarmonicSpec)=>({channel,spec,controls})
  const dial=(n:number,label?:string,big=false)=>{
    const spec=field(n)
    return spec?<Dial {...param(spec)} label={label} big={big} key={n}/>:null
  }
  const sliders=(start:number,names:string[])=><div className="dw-hmp-rails">
    {names.map((label,i)=>{
      const spec=field(start+i)
      return spec&&<Slider key={spec.key} {...param(spec)} label={label}/>
    })}
  </div>
  const choice=(n:number,labels:string[])=>{
    const spec=field(n)
    return spec&&<Parameter {...param(spec)}>{(v,set,menu,title)=>
      <select aria-label={title} value={v} onChange={e=>set(Number(e.currentTarget.value))} onContextMenu={menu}>
        {labels.slice(0,spec.max+1).map((name,i)=><option key={name} value={i}>{name}</option>)}
      </select>
    }</Parameter>
  }
  const phaser=(shift:number)=> <>
    {dial(71+shift,'Mix',true)}{dial(73+shift)}{dial(75+(shift?4:0),'Offset')}{dial(77+(shift?3:0),'Speed')}{dial(78+(shift?3:0),'Key')}
    {choice(72+shift,['Octave','Hertz','Harmonic'])}
  </>
  const toggle=(n:number,label:string)=>{
    const spec=field(n)
    return spec&&<Parameter {...param(spec)}>{(v,set,menu,title)=>
      <button className="dw-hmp-led" title={title} aria-label={title} onContextMenu={menu}
        aria-pressed={!!v} onClick={()=>set(v?0:1)}><i/>{label}</button>
    }</Parameter>
  }
  if(light)return <div className="dw-hmp dw-hmp-light" aria-label="Harmless controls">
    <div className="dw-hmp-light-top">
      <Group name="Timbre" tint={blue}>
        <div className="dw-lt-timbre">
          <div>{sliders(1,['LHP','1','3','4'])}{sliders(5,['1','2','3','4','5','6'])}</div>
          <div>{choice(104,lightTones)}{dial(0,'Phase')}</div>
        </div>
      </Group>
      <Group name="Harmonic mask" tint={blue}>
        <div className="dw-lt-stack">
          <div className="dw-lt-mask">{sliders(11,Array.from({length:12},(_,i)=>String(i+1)))}{dial(23)}{dial(24)}</div>
          <div>{dial(25,'Trem')}{dial(26,'Att',true)}{dial(27,'Dec',true)}{dial(28,'Rel',true)}{dial(31,'Pluck',true)}
            <div className="dw-lt-toggles">{toggle(29,'Att vel')}{toggle(30,'Rel vel')}</div>
            <div className="dw-lt-toggles">{toggle(32,'Plk vel')}{toggle(35,'Release')}</div>
          </div>
        </div>
      </Group>
      <Group name="Amp" tint={blue}>
        <div className="dw-lt-gain">{sliders(36,['Vol'])}{toggle(37,'Vel')}</div>
      </Group>
      <Group name="Pitch" tint={blue}>
        <div className="dw-lt-pitch">
          {sliders(38,['Pitch','Detune'])}
          <div>{dial(40,'Grit')}{dial(41,'Vib')}{dial(42,'LFO')}</div>
        </div>
      </Group>
    </div>
    <div className="dw-hmp-light-filters">
      <Group name="Filter" tint={green}>
        <div className="dw-lt-stack">
          <div>{toggle(47,'Alt')}{dial(48,'Att',true)}{dial(49,'Dec',true)}{dial(52,'Amt',true)}
            {dial(58,'LFO')}{dial(57,'Key')}{dial(56)}{dial(54,'Freq',true)}</div>
          <div>{dial(50,'Att ↗')}{dial(51,'Dec ↘')}{toggle(53,'Vel')}{choice(100,filters)}{toggle(55,'Hz')}</div>
        </div>
      </Group>
      <Group name="Resonance" tint={purple}>
        <div className="dw-lt-stack">
          <div>{dial(59,'Res',true)}{dial(61,'Offset')}{dial(62,'Osc')}
            <div className="dw-lt-toggles">{toggle(63,'Adapt')}{toggle(64,'Motion')}</div>
          </div>
          <div>{choice(101,['Classic','Spring','Pedestal','Sedge hat','Wide bump','Double cone','Well','Wormhole','Noise'])}{toggle(60,'Hz')}</div>
        </div>
      </Group>
      <Group name="Unison" tint={gold}>
        <div className="dw-lt-unison">
          <div>{dial(65,'Order',true)}{choice(70,['Classic','Uniform','Blurred'])}</div>
          {sliders(66,['Pan','Pitch','Phase','Var'])}
        </div>
      </Group>
    </div>
    <div className="dw-hmp-light-base">
      <Group name="Phaser" tint={yellow}>
        <div className="dw-lt-stack">
          <div>{dial(71,'Mix',true)}{dial(73)}{dial(75,'Offset')}{dial(77,'Speed')}{dial(78,'Key')}</div>
          <div>{choice(102,['Classic','Triangle','Eggs','Deep','Deeper','Condom','Twins','Cascade','Box','Freq'])}
            {choice(72,['Octave','Hertz','Harmonic'])}{dial(74,'LFO W')}{dial(76,'LFO O')}</div>
        </div>
      </Group>
      <Group name="Harmonizer" tint={yellow}>
        <div className="dw-lt-stack">
          <div>{dial(79,'Mix',true)}{dial(80)}{dial(83,'Str')}{dial(81)}{toggle(82,'Vel')}</div>
          <div>{choice(84,['Octave up','Odd 1','Odd 2','Series','Odd series'])}
            {choice(85,['Pre-filter','Pre-phaser','Pre-pluck','Final'])}</div>
        </div>
      </Group>
      <Group name="LFO" tint="#eda54d">
        <div className="dw-lt-stack">
          <div>{dial(88,'Att')}{dial(89,'Speed',true)}</div>
          <div>{choice(86,['Sine','Sine saw','Soft square','Saw','Square','Steps','Triangle','Curve','Random',
            'Filter envelope','Filter frequency','Voice random','Velocity','Pitch'])}{toggle(87,'Global')}</div>
        </div>
      </Group>
    </div>

    <div className="dw-hmp-light-fx">
      <Group name="Chorus" tint={purple}>{choice(90,['Off','Chorus','Thick','Deep chorus','Flanger','Flanger 2','Stereoized','Modulation','Surround','Vibrate'])}{dial(91,'Mix')}</Group>
      <Group name="Delay" tint={green}>{choice(92,['Off','Normal','Offset','Ping pong'])}{dial(93,'Vol')}{dial(94,'FB')}{dial(95)}</Group>
      <Group name="Reverb" tint={purple}>{choice(96,['Off','Hall','Large hall','Cathedral','Venue','Drum room','Small studio'])}{dial(97,'Vol')}</Group>
      <Group name="Comp" tint={blue}>{choice(103,['Off','Limiter','Compression','Multiband','Distortion'])}{dial(98,'Mix')}</Group>
    </div>
  </div>
  const picture=!!field(83)
  const x=field(772),y=field(773)
  const mode=!picture&&page==='image'?'main':page
  const filter=(off:number)=><Group name={off?'Filter 2':'Filter 1'} tint={green} key={off}>
    {dial(56+off,'Env')}{dial(55+off,'Key')}{dial(54+off)}{dial(52+off,'Freq',true)}
    {dial(57+off,'Res',true)}{dial(59+off,'Width')}{dial(60+off,'Offset')}
    {!off&&dial(62,'Osc')}
  </Group>
  return <div className="dw-hmp dw-hmp-full" aria-label="Harmor controls">
    <div className="dw-hmp-rack">
      <div className="dw-hmp-tone">
        <Group name="Timbre" tint={blue}>{dial(1,'Phase')}{dial(4,'Mix',true)}{sliders(5,['1','3','4','Prot','Clip'])}</Group>
        <Group name="Unison" tint={blue}>{dial(34,'Order',true)}{choice(35,['Classic','Blurred','Uniform','Random','Hz'])}
          {sliders(37,['Pan','Pitch','Phase'])}</Group>
        <Group name="Harmonics" tint={gold}>{dial(26,'Prism',true)}{dial(27,'Mix')}{dial(28)}{dial(29,'Str')}</Group>
        <Group name="Level" tint={blue}>{dial(0)}{dial(11,'Vol',true)}{dial(12,'Env')}{dial(17,'Trem')}</Group>
      </div>
      <div className="dw-hmp-filter">
        {filter(0)}{filter(12)}
        <div className="dw-hmp-strip">
          <Group name="Mix" tint={green}>{dial(74,'1 / 2')}{dial(75,'Pluck',true)}</Group>
          <Group name="Phaser" tint={yellow}>{phaser(5)}</Group>
        </div>
      </div>
    </div>
    <div className="dw-hmp-base">
      <Group name="Global" tint={gold}>{sliders(782,['A/B','Pre','Post'])}{dial(786,'Pitch')}{dial(787,'LFO')}</Group>
      {x&&y&&<Group name="Modulation" tint={blue}>
        <Pad channel={channel} controls={controls} x={x} y={y}/>
        <div className="dw-hmp-mod">{dial(772,'X')}{dial(773,'Y')}{dial(774,'Z')}</div>
      </Group>}
      <div className="dw-hmp-more">
        <div className="dw-hmp-modes">
          <Tool active={mode==='main'} title="Volume envelope" onClick={()=>select('main')}>ENV</Tool>
          <Tool active={mode==='pitch'} title="Pitch and harmonizer" onClick={()=>select('pitch')}>PITCH</Tool>
          <Tool active={mode==='fx'} title="Internal effects" onClick={()=>select('fx')}>FX</Tool>
          {picture&&<Tool active={mode==='image'} title="Native spectral controls" onClick={()=>select('image')}>IMAGE</Tool>}
          <small>{mode==='main'?'Volume':mode==='fx'?'Effects':mode==='image'?'Image time and frequency':'Pitch and harmonics'}</small>
        </div>
        {mode==='main'?<div className="dw-hmp-strip">
          <EnvelopeView {...props}/>
          <div className="dw-hmp-adsr">{[103,104,105,106].map((k,j)=>dial(k,'ADSR'[j]))}</div>
        </div>:mode==='pitch'?<div className="dw-hmp-strip">
          <Group name="Frequency" tint={gold}>{dial(40,'Ratio')}{dial(41,'Div')}{dial(42,'Spacing')}{dial(43,'Div')}
            {dial(44,'Pitch env')}{dial(45,'Vib')}{dial(46)}{dial(18,'Trem rate')}{dial(19,'Gap')}{dial(36,'Alt')}</Group>
          <Group name="Pattern" tint={gold}>{sliders(30,['1','2','3','4'])}</Group>
        </div>:mode==='fx'?<FxControls dial={dial} choice={choice}/>:<div className="dw-hmp-strip">
          <Group name="Image" tint={purple}>{Array.from({length:13},(_,i)=>dial(i+82))}</Group>
        </div>}
      </div>
    </div>
    <PartialView settings={settings} index={index}/>
  </div>
}
function FxControls({dial,choice}:{
  dial:(k:number,text?:string,big?:boolean)=>ReactNode
  choice:(k:number,options:string[])=>ReactNode
}){
  const [bank,select]=useState(0)
  return <div className="dw-hmp-fx">
    <div>{['DIST','CHOR','DLY','REV','COMP'].map((name,i)=>
      <Tool title={['Distortion','Chorus','Delay','Reverb','Compression'][i]!} key={i}
        active={bank===i} onClick={()=>select(i)}>{name}</Tool>)}</div>
    {bank===0?<Group name="Distortion" tint={purple}>{dial(789,'Amount',true)}{dial(790,'Asym')}{dial(791,'Wet')}{dial(793,'Filter')}</Group>:
      bank===1?<Group name="Chorus" tint={purple}>{dial(804,'Order')}{dial(805)}{dial(806)}{dial(807)}{dial(808)}{dial(809)}{dial(810,'Mix',true)}</Group>:
      bank===2?<Group name="Delay" tint={green}>{choice(811,['Off','On'])}{choice(812,['Normal','Invert','Pong'])}
        {dial(813,'Vol')}{dial(816,'FB')}{dial(814,'Time')}{dial(815,'Stereo')}</Group>:
      bank===3?<Group name="Reverb" tint={green}>{choice(794,['Off','On'])}{dial(798,'Size')}{dial(800)}{dial(796,'Cut')}{dial(799,'Diff')}{dial(801,'Damp')}{dial(797,'Width')}{dial(802,'Color')}{dial(795,'Wet',true)}</Group>:
      <Group name="Compression" tint={blue}>{dial(821,'Mix',true)}{dial(822)}{dial(823)}{dial(824)}</Group>}
  </div>
}
