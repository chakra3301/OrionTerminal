import { useState } from 'react'
import { ChevronLeft, ChevronRight, Volume2 } from 'lucide-react'
import { chTarget, matches } from './automation'
import { poiHighpass, poiLowpass, poiSteps } from './classicDelay'
import { ClassicMap } from './ClassicMap'
import { beepFrames } from './classicImageDsp'
import { exoOctave, exoPitch, simPitch, pluckTime, legacyAttack, legacyRelease } from './classicLegacyAudio'
import { isLegacy, legacyPages, legacyPatch, legacyPrograms, legacySwitches } from './classicLegacy'
import { analogPages, analogPresets, analogSwitches, isAnalog, setAnalogPreset } from './classicAnalog'
import { analogFrequency, analogLevel, analogRelease, analogTime, analogTune, analogVolume, keplerAttack, keplerRelease } from './classicOscillators'
import { bassBandDb, classicVolume } from './classicAudio'
import { classicControls, classicNames, classicScale, defaultClassic, isClassic, type ClassicVoice } from './classicSynth'
import { stringPitch, toxicAttack, toxicCoarse, toxicCutoff, toxicDecay, toxicOffset, toxicRelease, toxicTune } from './classicVoices'
import { Knob, Tool } from './controls'
import { mixerLevel, type MixerControls } from './MixerLevel'
import type { Automation, Channel } from './model'
import type { Edit } from './project'
import './classic.css'

type Props={
  channel:Channel; controls:MixerControls; lanes:Automation[]; edit:Edit
  preview:(channel:Channel,pitch?:number)=>void
}
const presets={
  ...analogPresets,...legacyPrograms,
  boobass:['Studio bass','Round bass','Bright strings','Low rider','Muted','Snap'],
  sakura:['Cedar wire','Steel pair','Warm nylon','Late bloom','Short pluck','Cloud harp'],
  toxic:['Clear FM','Metal bell','Reed','Saw layer','Low tine','Bowed fifth'],
}
export function classicPreset(kind:ClassicVoice,n:number){
  if(isLegacy(kind))return legacyPatch(kind,n)
  const p=defaultClassic(kind)
  p.name=presets[kind][n]!
  if(!n)return p
  if(isAnalog(kind)){
    setAnalogPreset(p,kind,n)
    return p
  }
  if(kind==='boobass'){
    p.values=[[.63,.46,.29],[.44,.56,.81],[.79,.23,.43],[.6,.34,.08],[.41,.72,.67]][n-1]!
  }else if(kind==='sakura'){
    Object.assign(p.values,[
      {4:1,6:.99,8:.25,11:.98,13:.27,17:.48,18:.86,19:.55,20:.44,43:.64,111:5/6},
      {4:.44,6:.81,8:.74,11:.6,13:.72,17:.12,20:.15,43:.32},
      {4:.7,6:.94,8:.48,11:.88,17:.55,18:.44,36:.62,37:.48,38:.54,43:.64},
      {4:.74,6:.42,8:.69,11:.37,16:.5,17:.15,18:.68,43:.28},
      {4:.98,6:1,8:.55,11:.99,13:.65,18:.97,19:.72,43:.89,111:5/6},
    ][n-1])
  }else{
    Object.assign(p.values,{26:1,74:0,80:.38,86:.12,92:.48,110:.41,91:.58,6:.48})
    Object.assign(p.values,[
      {32:.623,38:.68,79:.53,85:.04,91:.75,110:.78,6:.7},
      {22:.8,21:.46,300:1/3,32:.562,73:.13,86:.5,110:.43,306:8/32},
      {22:.76,21:.38,300:1/3,32:.5,38:.37,98:.76,97:.24,104:.53,110:.02,306:12/32,307:12/32},
      {31:.438,32:.5,79:.46,85:.2,80:.34,86:0,110:.6},
      {32:.538,73:.23,74:.2,79:.6,80:.6,86:.66,104:.58,110:.24,91:.71,6:.56},
    ][n-1])
  }
  return p
}
function bassPlot(v:number[]){
  const [bass,mid,high]=v.map((n,i)=>bassBandDb(i,n))
  const height=(x:number)=>{
    const hz=30*500**x
    const band=(center:number,width:number)=>1/(1+((hz/center-center/hz)*width)**2)
    return Math.max(0,Math.min(60,30-1.25*(bass!/(1+(hz/194)**3)+mid!*band(413,.42)+high!*band(1810,.56))))
  }
  return Array.from({length:201},(_,i)=>i+','+height(i/200).toFixed(2)).join(' ')
}
const toggled=(kind:string,i:number)=>isLegacy(kind)?legacySwitches[kind].includes(i):isAnalog(kind)?analogSwitches[kind].some(k=>k===i):
  kind==='sakura'&&(i===7||i===12)||kind==='toxic'&&i>=25&&i<=30
const label=(kind:ClassicVoice,i:number)=>classicControls[kind][i]!.replace(/^Op \d /,'')
  .replace(/^String (\d) decay/,'Decay $1').replace(/^FM (\d) → .*/,'FM $1')
const step=(kind:ClassicVoice,i:number)=>classicScale(kind,i)>1?1/classicScale(kind,i):.001
const time=(n:number)=>(n>=1?n.toFixed(2)+' s':Math.round(n*1000)+' ms')
function display(kind:ClassicVoice,i:number,x:number){
  if(kind==='boobass')return bassBandDb(i,x).toFixed(1)+' dB'
  if(isLegacy(kind)){
    if(kind==='beepmap'){
      const raw=Math.round(1+classicScale(kind,i)*x)
      if(i===1)return (beepFrames(raw)/44.1).toFixed(2)+' ms'
      return String(raw)
    }
    if(kind==='keplerexo'&&i===83)return exoOctave(x)+' st'
    if(kind==='keplerexo'&&i===13)return exoPitch(x)+' st'
    if(kind==='simsynth'&&i<21){
      if(i%7===1)return simPitch(x)+' st'
      if(i%7===6)return ['Triangle','Saw','Pulse','Sine','Noise','Sine'][Math.round(x*classicScale(kind,i))]!
    }
    const name=classicControls[kind][i]!
    if(name.startsWith('Fine'))return Math.round(200*x-100)+' ct'
    if(name==='Attack')return time(legacyAttack(kind,x))
    if(name==='Release')return time(legacyRelease(kind,x))
    if(kind==='plucked'&&i===0)return time(pluckTime(x))
    return Math.round(x*100)+'%'
  }
  if(isAnalog(kind)){
    if(i===analogLevel(kind))return x?(20*Math.log10(analogVolume(kind,x))).toFixed(1)+' dB':'Off'
    const name=classicControls[kind][i]!
    if(name==='Tune'||name==='Pitch B')return analogTune(kind,x)+' st'
    if(name==='Fine')return Math.round((x-.5)*200)+' ct'
    if(kind==='kepler'&&i===26)return time(keplerAttack(x))
    if(kind==='kepler'&&i===29)return time(keplerRelease(x))
    if(kind==='poizone'&&i===25)return time(analogRelease(x))
    if(kind==='poizone'&&(i===32||i===33))return poiSteps(x)+'/16'
    if(kind==='poizone'&&(i===36||i===37))return Math.round((i===36?poiHighpass:poiLowpass)(x))+' Hz'
    if(kind==='sawer'&&i===2)return time(toxicAttack(x))
    if(kind==='sawer'&&i===3)return time(toxicDecay(x))
    if(kind==='sawer'&&i===5)return time(.02+analogRelease(x))
    if(name==='Cutoff')return Math.round(analogFrequency(x))+' Hz'
    if(['Attack','Decay','Release'].includes(name))return time(analogTime(x))
    return Math.round(x*100)+'%'
  }
  if(i===0)return x?(20*Math.log10(classicVolume(x,kind))).toFixed(1)+' dB':'Off'
  if(kind==='toxic'){
    if(i===22)return Math.round(toxicCutoff(x))+' Hz'
    if(i===2||i===11)return toxicTune(x)+' st'
    if(i>=31&&i<=36)return toxicCoarse(x)+' st'
    if(i>=37&&i<=42)return Math.round(200*x-100)+' ct'
    if(i>=43&&i<=48)return toxicOffset(x).toFixed(1)+' Hz'
    if(i===3||i>=73&&i<=78)return time(toxicAttack(x))
    if(i===4||i>=79&&i<=84)return time(toxicDecay(x))
    if(i===6||i>=91&&i<=96)return time(toxicRelease(x))
    if(i===300)return ['Off','LP','BP','HP'][Math.round(x*3)]!
    if(i>=306&&i<=311)return ['Custom','Sine','Pair','Trio','Octaves','Soft','Triangle','Overtone','Square',null,'Pulse',null,'Saw'][Math.round(x*32)]??'Wave '+Math.round(x*32)
  }
  if(kind==='sakura'){
    if(i===1)return Math.round(x*200-100)+' ct'
    if(i===113)return stringPitch(x)+' st'
    if(i===111)return ((Math.round(x*6)-3)*6)+' st'
  }
  return Math.round(x*100)+'%'
}
export function ClassicPanel({channel:c,edit,preview,controls,lanes}:Props) {
  const kind=isClassic(c.voice)?c.voice:'boobass',base=defaultClassic(kind)
  const p=c.classic??base
  const names=presets[kind],index=names.indexOf(p.name)
  const [page,choose]=useState(0),[op,select]=useState(0)
  const assign=(n:number)=>{
    const classic=classicPreset(kind,(n+names.length)%names.length)
    edit(draft=>{
      const ch=draft.channels.find(a=>a.id===c.id)
      if(ch?.voice===kind)ch.classic=classic
    })
    preview({...c,classic})
  }
  const bass=kind==='boobass',fm=kind==='toxic'
  const pages=isLegacy(kind)?legacyPages[kind]:isAnalog(kind)?analogPages[kind]:undefined
  const groups=pages?Object.keys(pages):bass?[]:fm?['Operator','Envelope','FM','Filter']:['Exciter','String 1','String 2','Mix','Envelope']
  const pageIndex=page>=groups.length?0:page
  const row=(...indices:number[])=><section>{indices.map(i=>{
    const target={insert:c.insert,target:chTarget(c.id,`classic${i}`)}
    const name=label(kind,i)
    return <div key={i}>{mixerLevel(p.values[i]!,lanes.find(a=>matches(a,target)),controls,value=>
      toggled(kind,i)?<button aria-pressed={value>=.5} onClick={()=>controls.change(target,value>=.5?0:1)}
        onContextMenu={e=>controls.menu(e,target)}>{name}</button>:
      <label><span>{name}</span><Knob value={value} size={bass?47:29} step={step(kind,i)} reset={base.values[i]!}
        title={classicNames[kind]+' '+classicControls[kind][i]} set={(n,g)=>controls.change(target,n,g)}
        menu={e=>controls.menu(e,target)} display={x=>display(kind,i,x)}/>
        <output>{display(kind,i,value)}</output></label>)}</div>
  })}</section>
  return <div className={'dw-classic '+kind}>
    <header><b>{classicNames[kind]}</b>
      <Tool title="Previous instrument preset" onClick={()=>assign(index<0?-1:index-1)}><ChevronLeft size={14}/></Tool>
      <select aria-label="Instrument preset" value={index} onChange={e=>assign(+e.target.value)}>
        {index<0&&<option disabled value={-1}>{p.name}</option>}
        {names.map((s,i)=><option key={s} value={i}>{s}</option>)}
      </select>
      <Tool title="Next instrument preset" onClick={()=>assign(index+1)}><ChevronRight size={14}/></Tool>
      <Tool title="Preview instrument" onClick={()=>preview(c)}><Volume2 size={14}/></Tool>
    </header>
    {!bass&&<nav>{groups.map((name,i)=><button key={name} aria-pressed={pageIndex===i} onClick={()=>choose(i)}>{name}</button>)}</nav>}
    {kind==='beepmap'&&pageIndex===0?<ClassicMap image={p.image!} key={c.id}
      save={(image,reset)=>edit(draft=>{
        const patch=draft.channels.find(ch=>ch.id===c.id)?.classic
        if(patch?.kind==='beepmap'){
          patch.image=image
          if(reset)patch.values[7]=(image.height-1)/255
        }
      })}/>:pages&&<>{row(...Object.values(pages)[pageIndex]![0]!)}{row(...Object.values(pages)[pageIndex]![1]!)}</>}
    {bass&&<>
      <div className="dw-classic-screen"><svg role="img" aria-label="Bass EQ response" viewBox="0 0 200 60" preserveAspectRatio="none">
        <polyline points={bassPlot(p.values)}/>
      </svg></div>{row(0,1,2)}
    </>}
    {fm&&<>
      {pageIndex!==3&&<nav>{Array.from({length:6},(_,i)=><button key={i} aria-pressed={i===op} onClick={()=>select(i)}>Op {i+1}</button>)}</nav>}
      {pageIndex===0&&<>{row(25+op,306+op,31+op,37+op)}{row(103+op,97+op,43+op,61+op)}</>}
      {pageIndex===1&&<>{row(73+op,79+op,85+op,91+op)}{row(3,4,5,6)}</>}
      {pageIndex===2&&<>{row(...Array.from({length:6},(_,i)=>109+op*6+i))}{row(25+op,103+op,97+op)}</>}
      {pageIndex===3&&<>{row(300,22,21,2,11,0)}{row(103,104,105,106,107,108)}</>}
    </>}
    {kind==='sakura'&&<>
      {pageIndex===0&&<>{row(16,4,5,20,29)}{row(113,1,0)}</>}
      {pageIndex===1&&<>{row(6,7,8,9)}{row(16,19,20)}</>}
      {pageIndex===2&&<>{row(11,12,13,14)}{row(111,19,20)}</>}
      {pageIndex===3&&<>{row(17,18,19,20)}{row(113,1,0)}</>}
      {pageIndex===4&&<>{row(36,37,38,43)}{row(6,11,0)}</>}
    </>}
    <footer>{fm&&pageIndex===2?'Operator '+(op+1)+' receives modulation · feedback retained for FL':'Orion synthesis · approximate playback'}</footer>
  </div>
}
