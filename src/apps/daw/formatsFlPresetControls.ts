import type { Channel } from './model'
import { compressedPreset } from './formatsFlPresetCompression'
import { ogunNames, ogunUnits } from './ogun'
import { isLegacy, legacyUnits } from './classicLegacy'
import { classicControls, classicKind, classicScale } from './classicSynth'
import { controlScale, percussionControls, percussionKind } from './percussion'
import { keyNames, keysUnits, readKeys } from './keysSettings'
import { miniNames } from './mini'
import { readHarmless } from './formatsAdditive'
import { readHarmor } from './formatsHarmor'
import { readFlex } from './formatsFlex'
import { flexNames } from './flex'
import { gmsNames } from './gms'
import { readClassic } from './formatsClassic'
import { readDx10 } from './formatsDx10'
import { readTransistor } from './formatsTransistor'
import { transistorNames, transistorTone } from './transistor'
import { readGms } from './formatsGms'
import { readMini } from './formatsMini'
import { readOsc3, writeOsc3 } from './formatsOsc3'
import { readPercussion } from './formatsPercussion'
import { channelScale } from './formatsMisc'

export type PresetControl=Readonly<{name:string;value:number;steps?:number}>
export type PresetBindings={
  controls:readonly PresetControl[]
  indices:readonly number[]
  compressed:boolean
  patch:(values:readonly number[])=>Uint8Array|undefined
  channel?:(channel:Channel)=>number[]|undefined
}
type Slot={offset:number;float:boolean|8;steps?:number;lo:number;hi:number;index:number;integral:boolean}
const block=(b:Uint8Array)=>new DataView(b.buffer,b.byteOffset,b.length)
const dx=['Attack','Decay','Release','Mod 1 coarse','Mod 1 fine','Mod 1 start','Mod 1 decay','Mod 1 sustain',
  'Mod 1 release',,,'Brightness','Thru',,'Mod 2 coarse','Mod 2 fine','Mod 2 start','Mod 2 decay','Mod 2 sustain','Mod 2 release']

// Only fixed-width fields with known bounds and an exact revision match are
// writable. Safeguard even partially decoded banks by skipping every slot
// whose raw value is outside its known range, including NaNs and sentinels.
export function presetBindings(name:string,source:Uint8Array,levelVersion?:number):PresetBindings {
  const compressed=compressedPreset(name,source)
  const b=compressed?.data??source
  const controls:PresetControl[]=[],slots:Slot[]=[]
  const v=block(b)
  const get=(view:DataView,slot:Slot)=>((slot.float===8?view.getFloat64(slot.offset,true):slot.float?view.getFloat32(slot.offset,true):
    view.getInt32(slot.offset,true))-slot.lo)/(slot.hi-slot.lo)
  const add=(index:number,label:string|undefined,offset:number,float:boolean|8=true,lo=0,hi=1,integral=!float,steps?:number)=>{
    if(!label||offset<0||offset+4>b.length||hi<=lo)return
    const slot={offset,float,lo,hi,index,integral,steps}
    const value=get(v,slot)
    if(!(value>=0&&value<=1))return
    controls.push(Object.freeze({name:label,value,steps:integral?hi-lo:steps}))
    slots.push(slot)
  }
  let values:((c:Channel)=>number[]|undefined)|undefined
  let channel:PresetBindings['channel']
  if(levelVersion!==undefined){
    // The two channel-level words in E219 use a smaller range before 5.3.
    // Automation clips use the same words for their lower and upper limits.
    const max=12800/channelScale(levelVersion),automation=name==='Automation Clip'
    add(0,automation?'Minimum':'Pan',0,false,0,max)
    add(1,automation?'Maximum':'Volume',4,false,0,max)
    if(!automation)add(2,'Pitch',8,false,-4800,4800)
  }else if(compressed?.sytrus){
    add(0,'Output',0,false,0,160)
    add(1,'Pitch',8,false,-24,24)
    add(2,'Mod X',760,false,0,512)
    add(3,'Mod Y',764,false,0,512)
    add(4,'Voices',692,false,1,9)
    add(5,'Stereo',696,false,0,128)
    add(6,'Detune',704,false,0,256)
    for(let i=0;i<6;i++){
      const row=12+36*i
      add(10+i,'Op '+(i+1)+' pan',row+24,false,-256,256)
      add(20+i,'Op '+(i+1)+' FX',row+28,false,-256,256)
      add(30+i,'Op '+(i+1)+' out',row+32,false,-256,256)
      for(let j=0;j<6;j++)add(40+6*i+j,'FM '+(j+1)+' → '+(i+1),row+4*j,false,-256,256)
    }
  }else if(compressed){
    const old=block(source).getUint32(0,true)<8
    ogunNames.forEach((label,i)=>{
      if(old&&i===2)return
      add(i,label,(old&&i>2?i-1:i)*4,false,ogunUnits(i,0),ogunUnits(i,1))
    })
    values=c=>c.ogun?.values
  }else if(/^Transistor Bass$/i.test(name)){
    const p=readTransistor(b,undefined,at=>transistorNames.forEach((label,i)=>add(i,label,at+4*i)))
    if(p)values=c=>c.transistor?.selected===p.selected&&c.transistor.programs[p.selected]!.tone===p.programs[p.selected]!.tone?
      transistorTone(c.transistor).values:undefined
  }else if(classicKind(name)){
    const p=readClassic(name,b)
    if(p) {
      const k=p.kind
      const first=k==='boobass'?4:k==='kepler'?33:k==='toxic'?(b.length===10050?8268:8260):12
      for(const [id,label] of Object.entries(classicControls[k])){
        const i=Number(id)
        if(isLegacy(k)){
          if(k==='beepmap'){
            const lo=i<2||i===7?1:0
            add(i,label,(i===7?15:i+1)*4,false,lo,lo+classicScale(k,i))
          }
          if(k==='keplerexo')add(i,label,49+4*i)
          if(k==='plucked')add(i,label,4*i,false,0,legacyUnits(k,i))
          if(k==='simsynth'&&i<45)add(i,label,8*i,8,0,legacyUnits(k,i),false,
            i===6||i===13||i===20?classicScale(k,i):undefined)
          if(k==='simsynth'&&i>=59&&i<=77)add(i,label,400+4*(i-50),false)
          continue
        }
        const max=k==='boobass'?65535:classicScale(k,i)
        add(i,label,first+4*i,k!=='boobass',0,max,max!==1)
      }
      values=c=>c.classic?.kind===k?c.classic.values:undefined
    }
  }else if(/^MiniSynth$/i.test(name)&&readMini(v)){
    miniNames.forEach((label,i)=>add(i,label,b.length-172+4*i))
    values=c=>c.mini
  }else if(/^GMS$/i.test(name)&&readGms(b)){
    gmsNames.forEach((label,i)=>add(i,label,b.length-1360+4*i,true,0,i===51?2:1))
    values=c=>c.gms?.values
  }else if(/^FL Keys$/i.test(name)&&readKeys(b)){
    keyNames.forEach((label,i)=>add(i,label,b.length-60+4*i,false,keysUnits(i,0),keysUnits(i,1)))
    values=c=>c.piano?.values
  }else if(/^FLEX$/i.test(name)&&readFlex(b)){
    flexNames.forEach((label,i)=>add(i,label,2114+4*i))
    values=c=>c.flex?.values
  }else if(/^Harmless$/i.test(name)&&readHarmless(v)){
    const knob=(i:number,label:string,lo=0,hi=1000)=>add(i,label,4*i,false,lo,hi)
    knob(37,'Output',0,2000)
    knob(39,'Pitch',-2400,2400)
    knob(40,'Detune',-2400,2400)
    knob(1,'Phase',-1000,1000)
    knob(27,'Attack')
    knob(28,'Decay')
    knob(29,'Release')
    knob(32,'Pluck')
    knob(55,'Cutoff',0,8192)
    knob(60,'Resonance')
    knob(66,'Voices',1,9)
    knob(67,'Width',0,128)
    knob(68,'Unison detune',0,256)
    for(let i=0;i<3;i++)knob(3+i,'Sub '+(i+1),0,2048)
    for(let i=0;i<6;i++)knob(6+i,'EQ '+(i+1),-1024,1024)
    knob(24,'Mask mix')
    for(let i=0;i<12;i++)knob(12+i,'Mask '+(i+1))
  }else if(/^Harmor$/i.test(name)&&readHarmor(v,120)){
    const flags=v.getUint32(4,true)
    let at=8
    for(let n=0;n<2;n++)if(flags&(1<<n)){
      const size=v.getUint32(at,true)
      at+=4
      const knob=(i:number,label:string,lo=0,hi=1000)=>add(i,(n?'B ':'A ')+label,at+4*i,false,lo,hi)
      knob(0,'Pan')
      knob(1,'Phase',-1000,1000)
      knob(4,'Timbre mix')
      for(let i=0;i<3;i++)knob(5+i,'Sub '+(i+1),0,2048)
      knob(34,'Voices',1,9)
      knob(37,'Width',0,256)
      knob(38,'Detune',0,256)
      knob(52,'Cutoff',0,8192)
      knob(57,'Resonance')
      knob(75,'Pluck')
      at+=size
    }
    if(flags&4){
      add(10,'A / B mix',at+40,false,0,1000)
      add(14,'Pitch',at+56,false,-2400,2400)
    }
  }else if(/^Fruity DX10$/i.test(name)&&readDx10(v)){
    dx.forEach((label,i)=>add(i,label,4+i*4,false,0,65536))
    add(21,'Octave',88,false,-4,4)
  }else if(/^3x Osc$/i.test(name)&&readOsc3(v,0)){
    for(let n=0;n<3;n++){
      const osc=(i:number,label:string,lo:number,hi:number)=>
        add(n*7+i,'Osc '+(n+1)+' '+label,4+4*(n*7+i),false,lo,hi)
      osc(0,'pan',-64,64)
      osc(2,'coarse',-24,24)
      osc(3,'fine',-100,100)
      osc(4,'phase',-64,64)
      osc(5,'detune',-50,50)
    }
    if(v.getUint32(0,true)>=12)add(20,'Phase randomness',84,false,0,64)
    channel=c=>{
      if(!c.osc3)return
      const copy=block(writeOsc3(c.osc3))
      return slots.map(s=>get(copy,s))
    }
  }else {
    const k=percussionKind(name)
    if((k==='fruitkick'||k==='bassdrum'||k==='drumpad')&&readPercussion(name,b)){
      const wrapped=v.getUint32(0,true)===0x464c5353
      const start=k==='fruitkick'?4:k==='bassdrum'?1292:wrapped?140:132
      const rev=k==='drumpad'?b[wrapped?8:0]!-48:3
      percussionControls[k].forEach((label,i)=>{
        if(rev===1&&i===12||rev<3&&i>=15&&i<18)return
        const field=i-Number(rev===1&&i>12)-(rev<3&&i>=18?3:0)
        const limits=controlScale(k,i)
        add(i,label,start+4*field,k!=='fruitkick',limits?.[0],limits?.[1],!!limits)
      })
      values=c=>c.percussion?.kind===k?c.percussion.values:undefined
    }
  }
  if(values)channel=c=>{
    const fields=values(c)
    return fields&&slots.map(s=>fields[s.index]!)
  }
  return {
    controls:Object.freeze(controls),indices:slots.map(s=>s.index),channel,compressed:!!compressed,
    patch(positions){
      if(positions.length!==slots.length)throw new Error('Preset layout mismatch.')
      if(slots.every((_,i)=>positions[i]===controls[i]!.value))return
      const edited=b.slice()
      const view=block(edited)
      slots.forEach(({offset,float,lo,hi,integral,steps},i)=>{
        const value=positions[i]!
        if(typeof value!=='number'||!(value>=0&&value<=1))throw new Error('Invalid preset control value.')
        if(value===controls[i]!.value)return
        const n=lo+(steps?Math.round(value*steps)/steps:value)*(hi-lo)
        if(float===8)view.setFloat64(offset,n,true)
        else if(float)view.setFloat32(offset,integral?Math.round(n):n,true)
        else view.setInt32(offset,Math.round(n),true)
      })
      if(edited.every((x,i)=>x===b[i]))return
      return compressed?compressed.encode(edited):edited
    },
  }
}
