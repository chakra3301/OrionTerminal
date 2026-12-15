import { Knob, Tool, Wave, percent } from './controls'
import { clamp, type Channel } from './model'
import { edgeNames, preRanges, type SamplerSettings } from './samplerSettings'

const toggles=[
  ['preDc','Remove DC','Remove DC offset'],
  ['preClip','Clip','Clip boosted samples'],
  ['preInvert','Invert','Invert polarity'],
  ['preSwap','Swap L/R','Swap left and right'],
  ['prePan','Stereo fade','Fade from left to right'],
  ['preLoop','Loop points','Use embedded WAV or crossfade loop points'],
] as const
const knobs=[
  ['preBoost','Boost','Sample boost'],
  ['preFadeIn','In','Sample fade in'],
  ['preFadeOut','Out','Sample fade out'],
  ['preTrim','Trim','Silence threshold'],
  ['preCrossfade','Crossfade','Crossfade loop'],
  ['preDelay','Stereo','Stereo delay'],
  ['prePogo','Pogo','Pogo pitch bend'],
  ['preRing','Ring','Ring modulator amount'],
  ['preFrequency','Freq','Ring modulator frequency'],
] as const
const display=(k:keyof typeof preRanges,n:number)=>{
  if(k==='preFrequency')return Math.round((n+8)*44100/5760)+' Hz'
  if(k==='preTrim')return n?(20*Math.log10(n/32768)).toFixed(1)+' dB':'Off'
  if(k==='preBoost')return '+'+(20*Math.log10(1+n/16)).toFixed(1)+' dB'
  if(k==='preDelay')return n?(n<0?'R ':'L ')+(Math.abs(n)/44.1).toFixed(2)+' ms':'Off'
  return percent(n/preRanges[k][1])
}

type Props={ch:Channel;preview:()=>void;set:(fields:Partial<SamplerSettings>,group?:string)=>void}
export function SamplerPrePanel({ch,preview,set}:Props) {
  const s=ch.sampler??{}
  const pos=s.preOffset??0
  const reset:SamplerSettings={preOffset:0,...ch.audioClip&&{preEdge:1,declick:undefined}}
  for(const [key] of knobs)reset[key]=preRanges[key][2]
  for(const [key] of toggles)reset[key]=false
  const contour=Array.from({length:101},(_,i)=>{
    const f=i/100
    const strength=Math.max(0,1-f*(s.preFadeOut??0)/256)*Math.max(0,1-(1-f)*(s.preFadeIn??0)/256)
    return (i?'L':'M')+i+' '+(99-96*strength)
  }).join('')
  const peaks=ch.peaks
  const selected=peaks?.length?Array.from({length:256},(_,i)=>{
    const f=(ch.sampleStart??0)+((ch.sampleEnd??1)-(ch.sampleStart??0))*(ch.reverse?1-i/255:i/255)
    return peaks[clamp(Math.floor(f*peaks.length),0,peaks.length-1)]!
  }):undefined
  return <div className="dw-sp-pre">
    <div className="dw-row dw-sampler-flags">
      {toggles.map(([key,label,title])=><Tool key={key} title={title} active={s[key]} onClick={()=>set({[key]:!s[key]})}>{label}</Tool>)}
    </div>
    <div className="dw-sp-strip dw-sp-process">
      {knobs.map(([key,label,title])=>{
        const [min,max,reset]=preRanges[key]
        const value=s[key]??reset
        return <label key={key}>
          <Knob title={title} size={28} value={value} min={min} max={max} reset={reset} step={1}
            display={v=>display(key,v)} set={(v,g)=>set(key==='preCrossfade'&&v&&!s.preCrossfade?{preLoop:true,preCrossfade:v}:{[key]:v},g)}/>
          {label}<output>{display(key,value)}</output>
        </label>
      })}
      <label>
        <Knob title="Sample start offset" size={28} value={pos} step={.001} set={(preOffset,g)=>set({preOffset},g)}/>
        Offset<output>{percent(pos)}</output>
      </label>
    </div>
    <button className="dw-sample-display" type="button" aria-label="Preview sample processing" title="Source waveform and sample fade envelope" onClick={preview}>
      {selected&&<Wave peaks={selected}/>}
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d={contour} vectorEffect="non-scaling-stroke" fill="none" stroke="#b3ed89" strokeWidth="1.5"/>
        {!!pos&&<rect x="0" y="0" width={100*pos} height="100" fill="#14232bc4"/>}
        {!!s.preCrossfade&&<rect x={100-100*s.preCrossfade/2048} y="0" width={100*s.preCrossfade/2048} height="100" fill="#ffbc5555"/>}
        <path d={'M'+pos*100+' 0v100'} stroke="#ffc771" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      </svg>
    </button>
    <div className="dw-row dw-sampler-flags">
      {ch.audioClip&&<label>Declick <select aria-label="Declick mode" value={s.declick===undefined?s.preEdge??'custom':'custom'}
        onChange={e=>set({preEdge:Number(e.target.value),declick:undefined})}>
        <option value="custom" disabled>Source knob</option>
        {edgeNames.map((name,i)=><option key={name} value={i}>{name}</option>)}
      </select></label>}
      <Tool title="Reset precomputed sample effects" onClick={()=>set(reset)}>Reset effects</Tool>
    </div>
  </div>
}
