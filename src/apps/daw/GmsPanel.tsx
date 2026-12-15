import { useState, type PointerEvent } from 'react'
import { ChevronLeft, ChevronRight, Volume2 } from 'lucide-react'
import { chTarget, matches } from './automation'
import { mixerLevel, type MixerControls } from './MixerLevel'
import { clamp, uid, type Automation, type Channel } from './model'
import { drag, Knob, Tool } from './controls'
import type { Edit } from './project'
import { defaultGms, gmsAttack, gmsCoarse, gmsCutoff, gmsDecay, gmsFx, gmsModes, gmsNames, gmsOctave,
  gmsPitch, gmsRelease, gmsTargets, gmsVoices, gmsWaves, gmsWavesLfo, type GmsPatch } from './gms'
import { gmsPreset, gmsPresets } from './gmsPresets'
import { gmsWave } from './gmsTones'
import { gmsEnvelope } from './gmsAudio'
import './gms.css'

type Props={
  channel:Channel; controls:MixerControls; lanes:Automation[]; edit:Edit
  preview:(channel:Channel)=>void
}
const pages=['Osc','Mix','Amp','Filter','EG','LFO','FX','EQ']
const neutral=defaultGms()
const en=(x:number)=>x<1?Math.round(x*1000)+' ms':x.toFixed(2)+' s'
const toggle=[14,18,19,26,27,30,31,40,47,53]
const short:Record<number,string>={
  8:'Level',13:'Res',14:'Track',15:'Type',16:'Depth',17:'Depth',18:'Invert',19:'Invert',20:'Attack',21:'Attack',
  22:'Decay',23:'Decay',24:'Target',25:'Target',26:'Reset',27:'Reset',28:'Depth',29:'Depth',30:'Invert',31:'Invert',
  32:'Shape',33:'Shape',34:'Rate',35:'Rate',36:'Sync',37:'Sync',38:'Target',39:'Target',40:'Wide',
  42:'Detune',43:'Spread',46:'Phase',47:'Invert',48:'Osc 2',49:'Osc 3',50:'Amount',51:'Mod',
  52:'Phase',53:'Reset',55:'Coarse',56:'Fine',57:'Coarse',58:'Fine',59:'Coarse',60:'Fine',
}
function display(i:number,v:number){
  if(toggle.includes(i))return v>=.5?'On':'Off'
  if(i===0||i===8)return ((v-(i?.5:.75))*(i?50:80)).toFixed(1)+' dB'
  if(i===1)return Math.round((v-.5)*200)+'%'
  if(i===2)return gmsPitch(v)+' st'
  if([4,20,21].includes(i))return en(gmsAttack(v))
  if([5,22,23].includes(i))return en(gmsDecay(v))
  if(i===7)return en(gmsRelease(v))
  if(i===12)return Math.round(gmsCutoff(v))+' Hz'
  if(i===15)return ['Low','Band','High'][Math.round(2*v)]!
  if([24,25,38,39].includes(i))return gmsTargets[Math.round(3*v)]!
  if(i===32||i===33)return gmsWavesLfo[Math.round(3*v)]!
  if(i===36||i===37)return ['Free','Beat','Bar'][Math.round(2*v)]!
  if(i===41)return String(gmsVoices(v))
  if(i===44)return String(gmsOctave(v))
  if(i===51)return gmsModes[Math.min(2,Math.round(4*v))]!
  if(i>=55)return i%2?gmsCoarse(v)+' st':Math.round((v-.5)*100)+' ct'
  return Math.round(v*100)+'%'
}
const step=(i:number)=>[24,25,32,33,38,39].includes(i)?1/3:
  [15,36,37].includes(i)?.5:i===41?1/15:i===44||i===51?.25:.001

export function GmsPanel({channel:c,controls,lanes,edit,preview}:Props) {
  const p=c.gms??defaultGms(),v=p.values
  const [page,show]=useState(0)
  const [eg,changeEg]=useState(Number(p.syncEnv)),[lfo,changeLfo]=useState(Number(p.syncLfo))
  const fx=p.page??0
  const change=(fn:(p:GmsPatch)=>void,g?:string)=>edit(draft=>{
    const ch=draft.channels.find(ch=>ch.id===c.id)
    if(ch?.voice==='gms')fn(ch.gms??=defaultGms())
  },g)
  const set=(i:number,n:number,g?:string)=>change(s=>s.values[i]=n,g)
  const assign=(index:number)=>{
    const gms=gmsPreset((index+gmsPresets.length)%gmsPresets.length)
    change(next=>{delete next.page;Object.assign(next,gms)})
    preview({...c,gms})
  }
  const index=gmsPresets.indexOf(p.name)
  const dial=(i:number)=>{
    const t={insert:c.insert,target:chTarget(c.id,`gms${i}`)}
    const label=short[i]??gmsNames[i]!
    return <div key={i}>{mixerLevel(v[i]!,lanes.find(a=>matches(a,t)),controls,value=>
      toggle.includes(i)?<button className="dw-gms-switch" aria-pressed={value>=.5} title={gmsNames[i]}
        onClick={()=>controls.change(t,value>=.5?0:1)} onContextMenu={e=>controls.menu(e,t)}>{label}</button>:
      <label>{label}<Knob title={'GMS '+gmsNames[i]} size={25} value={value} reset={neutral.values[i]!} step={step(i)}
        set={(n,g)=>controls.change(t,n,g)} display={x=>display(i,x)} menu={e=>controls.menu(e,t)}/>
        <output>{display(i,value)}</output></label>)}</div>
  }
  const row=(...indices:number[])=><section>{indices.map(dial)}</section>
  const curve=(fn:(t:number)=>number)=><svg viewBox="0 0 128 48" preserveAspectRatio="none" aria-hidden="true">
    <polyline points={Array.from({length:129},(_,i)=>i+','+(46-44*fn(i/128)).toFixed(1)).join(' ')}/>
  </svg>
  const bank=(name:string,current:number,toggle:(n:number)=>void)=><div className="dw-gms-nav">
    {[0,1].map(i=><button key={i} aria-pressed={current===i} onClick={()=>{
      toggle(i)
      change(s=>{if(name==='EG')s.syncEnv=!!i;else s.syncLfo=!!i})
    }}>{name} {i+1}</button>)}
  </div>
  const xy=(event:PointerEvent<HTMLDivElement>)=>{
    if(event.button!==0)return
    const r=event.currentTarget.getBoundingClientRect(),g=uid()
    const move=(x:number,y:number)=>change(s=>{
      s.values[117+fx]=clamp((x-r.left)/r.width,0,1)
      s.values[127+fx]=clamp((r.bottom-y)/r.height,0,1)
      s.values[147+fx]=1
    },g)
    move(event.clientX,event.clientY)
    drag(event,(_x,_y,e)=>move(e.clientX,e.clientY))
  }
  const x=v[117+fx]!,y=v[127+fx]!
  const attack=gmsAttack(v[4]!),hold=attack+Math.min(3,3*gmsDecay(v[5]!))
  const release=gmsRelease(v[7]!)
  return <div className="dw-gms">
    <header>
      <b>GMS</b>
      <Tool title="Previous Orion GMS sound" onClick={()=>assign(index<0?-1:index-1)}><ChevronLeft size={14}/></Tool>
      <select aria-label="GMS sound" value={index} onChange={e=>assign(+e.target.value)}>
        {index<0&&<option value={-1} disabled>{p.name}</option>}
        {gmsPresets.map((name,i)=><option key={name} value={i}>{name}</option>)}
      </select>
      <Tool title="Next Orion GMS sound" onClick={()=>assign(index+1)}><ChevronRight size={14}/></Tool>
      <Tool title="Preview GMS" onClick={()=>preview(c)}><Volume2 size={15}/></Tool>
    </header>
    <div className="dw-gms-nav">
      {pages.map((name,i)=><button key={name} aria-pressed={page===i} onClick={()=>show(i)}>{name}</button>)}
    </div>
    {page===0&&p.waves.map((name,i)=><section key={i} className="dw-gms-wave">
      <strong>{i+1}</strong>
      <div className="dw-gms-picker">
        {curve(t=>.5+.49*gmsWave(name,t))}
        <select aria-label={'GMS waveform '+(i+1)} value={name} onChange={e=>{const n=e.target.value;change(s=>s.waves[i]=n)}}>
          {gmsWaves.map(n=><option key={n}>{n}</option>)}
        </select>
      </div>
      {dial(55+2*i)}{dial(56+2*i)}
    </section>)}
    {page===1&&<>{row(48,49,45,51,50)}{row(41,42,43,44,40)}{row(46,47,52,53)}</>}
    {page===2&&<>
      <div className="dw-gms-scope">{curve(t=>{
        const sec=t*(hold+5*release)
        return gmsEnvelope(v,Math.min(sec,hold))*Math.exp(-Math.max(0,sec-hold)/release)
      })}</div>{row(4,5,6,7,8)}{row(0,1,2)}
    </>}
    {page===3&&<>
      <div className="dw-gms-scope">{curve(t=>{
        const u=2**((t-v[12]!)*10),mode=Math.round(v[15]!*2)
        const a=1/(1+u**3)
        return .08+.7*(mode===0?a:mode===1?4*a*(1-a):1-a)+.14*v[13]!*Math.exp(-600*(t-v[12]!)**2)
      })}</div>
      {row(12,13,14,15)}{row(16,17,28,29)}
    </>}
    {page===4&&<>{bank('EG',eg,changeEg)}{row(24+eg,16+eg,18+eg)}{row(20+eg,22+eg)}</>}
    {page===5&&<>{bank('LFO',lfo,changeLfo)}{row(38+lfo,28+lfo,30+lfo,26+lfo)}{row(32+lfo,34+lfo,36+lfo)}</>}
    {page===6&&<>
      <section><select aria-label="GMS effect" value={fx} onChange={e=>{const n=+e.target.value;change(s=>s.page=n)}}>
        {gmsFx.map((n,i)=><option key={n} value={i}>{v[147+i]!>=.5?'● ':''}{n}</option>)}
      </select>
        <button aria-pressed={v[147+fx]!>=.5} onClick={()=>set(147+fx,v[147+fx]!>=.5?0:1)}>Glue</button>
      </section>
      <div className="dw-gms-pad" title="Drag to enable and adjust the effect" onPointerDown={xy}>
        <i style={{left:x*100+'%',bottom:y*100+'%'}}/>
      </div>
      <section>{[117+fx,127+fx].map((k,i)=><label key={k}>{i?'Y':'X'}
        <Knob title={'GMS '+gmsFx[fx]+(i?' Y':' X')} size={25} value={v[k]!} step={.001} reset={.5} set={(n,g)=>set(k,n,g)}/>
      </label>)}</section>
    </>}
    {page===7&&<>
      <section><button aria-pressed={v[206]!>=.5} onClick={()=>set(206,v[206]!>=.5?0:1)}>Equalizer</button></section>
      <section>{['60','220','1.5k','8k','12k'].map((name,i)=><label key={name}>{name} Hz
        <Knob title={'GMS EQ '+name+' Hz'} size={25} value={v[207+i]!} reset={.5} step={.001} set={(n,g)=>set(207+i,n,g)}/>
        <output>{((v[207+i]!-.5)*24).toFixed(1)}</output>
      </label>)}</section>
    </>}
    <footer>Orion waveforms · approximate GMS playback</footer>
  </div>
}
