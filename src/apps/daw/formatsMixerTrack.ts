// Mixer track states (FST mode 64) hold a whole strip. Unlike a project,
// they have no send graph. Normalize saved bus addresses to insert 1 and
// pass only slot, level and EQ controls through the project decoder.
import { savedSlots } from './formatsFlSlots'
import { isEffectSlot, LEGACY_EFFECT_SLOTS } from './slotCount'
import { Reader, safeName } from './formatsBinary'
import { MixerEffects, writeEffect } from './formatsFlEffects'
import { importMixer } from './formatsFlMixer'
import { flEvents } from './formatsFlReader'
import { FLWriter, writeSlot } from './formatsFlWriter'
import { defaultBands, eqPosition } from './insertEq'
import { clamp, emptyProject, type Insert } from './model'

function stripParams(view:DataView) {
  if(view.byteLength%12||view.byteLength>12*16384)throw new Error('Invalid mixer preset controls.')
  const dest=new DataView(new ArrayBuffer(view.byteLength))
  // Early factory presets (3–5) have eight slots, fader at 1F60,
  // 128 = full mix. Later factory files use 1FC0 and 12800.
  let legacy=false
  for(let pos=0;pos<view.byteLength;pos+=12){
    if(view.getUint16(pos+4,true)===0x1f60)legacy=true
    if(view.getUint16(pos+4,true)===0x1fc0){legacy=false;break}
  }
  for(let pos=0;pos<view.byteLength;pos+=12){
    if(view.getUint32(pos,true)!==0)continue
    const slot=view.getUint16(pos+6,true)&63
    let code=view.getUint16(pos+4,true),value=view.getInt32(pos+8,true)
    if(legacy){
      if(code>=0x1f60&&code<=0x1f82)code+=96
      if(code===0x1f01||code===0x1fc0||code===0x1fc1)value*=100
    }
    const fx=code===0x1f00||code===0x1f01||code===0x8000||code===0x8001
    if(!fx&&(code<0x1fc0||code>0x1fe2)||Math.abs(value)>0x7fffffff)continue
    dest.setUint16(pos+4,code,true)
    dest.setUint16(pos+6,0x2040+(fx?slot:0),true)
    dest.setInt32(pos+8,value,true)
  }
  return dest
}

export function importMixerTrack(bytes:Uint8Array,bpm=120) {
  if(bytes.length<22)return
  if(bytes.length>128*1024*1024)throw new Error('Mixer preset exceeds 128 MiB.')
  const file=new Reader(bytes)
  if(file.tag()!=='FLhd')return
  const header=new Reader(file.take(file.dword(true)))
  if(header.word(true)!==64)return
  const p=emptyProject(),row=p.inserts[1]!,warnings=new Set<string>()
  const effects=new MixerEffects()
  const slots=new Set<number>()
  let params:DataView|undefined,flags=12,slot=-1,plugin='',label='',color='',state:DataView|undefined
  function finish(index:number){
    if(!plugin)return
    if(!isEffectSlot(index)||slots.has(index))throw new Error('Invalid mixer preset slot.')
    slots.add(index)
    effects.begin(plugin)
    if(label)effects.label(label)
    if(color)effects.color(color)
    if(state)effects.state(state,bpm)
    effects.finish(1,index)
    slot=-1;plugin='';state=undefined;label='';color=''
  }
  for(const {id,view,value,payload} of flEvents(file)){
    switch(id){
      case 201:case 203:case 204: {
        if(payload.length>2048)throw new Error('Mixer preset name is too long.')
        const name=safeName(new TextDecoder(payload[1]===0||payload.length%2===0&&payload.at(-2)===0&&payload.at(-1)===0?'utf-16le':'windows-1252').decode(payload),160)
        if(id===203){
          if(plugin)label=name
        }else if(id===204){
          if(name)row.name=name
        }else {
          finish(slot)
          plugin=name
        }
        break
      }
      case 212:if(view.byteLength>=8)slot=view.getUint32(4,true);break
      case 213:state=view;break
      case 98:finish(value);break
      case 128:
        if(plugin)color='#'+[0,8,16].map(shift=>((value>>>shift)&255).toString(16).padStart(2,'0')).join('')
        break
      case 149:
        row.color='#'+[0,8,16].map(shift=>((value>>>shift)&255).toString(16).padStart(2,'0')).join('')
        break
      case 95:if(value)row.icon=value;break
      case 27:flags=value;break
      case 236:
        if(view.byteLength>=8)flags=view.getUint32(4,true)
        if(view.byteLength>=4){
          const latency=view.getFloat32(0,true)
          if(latency&&Number.isFinite(latency))row.latency=clamp(latency,-2000,2000)
        }
        break
      case 225:
        if(params)throw new Error('Duplicate mixer controls in preset.')
        params=stripParams(view)
        break
    }
  }
  finish(slot)
  if(!slots.size&&!params?.byteLength)throw new Error('Empty mixer preset.')
  if(flags&1)row.invert=true
  if(flags&2)row.swap=true
  if(!(flags&4))row.bypass=true
  importMixer(p,new Map(),new Map(),params,3,warnings,undefined,effects)
  if(slots.size&&!row.effects.some(Boolean))throw new Error('This track contains no supported effects. '+[...warnings].join(' '))
  const missing=[...slots].filter(i=>!row.effects[i])
  if(missing.length)warnings.add('Skipped slots '+missing.map(i=>i+1).join(', ')+'.')
  return {state:row,warnings:[...warnings]}
}

export function exportMixerTrack(row:Insert,bpm=120){
  const count=savedSlots(row),extended=count>LEGACY_EFFECT_SLOTS
  const out=new FLWriter(false,extended,extended)
  out.numeric(28,1);out.numeric(37,1);out.numeric(42,0)
  if(row.color)out.numeric(149,parseInt(row.color.slice(5,7)+row.color.slice(3,5)+row.color.slice(1,3),16))
  if(row.icon)out.numeric(95,row.icon)
  if(row.name)out.text(204,row.name)
  const flags=new Uint8Array(12),view=new DataView(flags.buffer)
  view.setFloat32(0,row.latency??0,true)
  view.setUint32(4,72|(row.bypass?0:4)|(row.invert?1:0)|(row.swap?2:0),true)
  out.blob(236,flags)
  if(extended)out.numeric(53,count)
  const params=new Uint8Array(12*(2*count+12))
  const controls=new DataView(params.buffer)
  let next=0
  function add(code:number,value:number,slot=0){
    controls.setUint32(next+4,(extended?0x70400000:0x20400000)+slot*65536+code,true)
    controls.setInt32(next+8,Math.round(value),true)
    next+=12
  }
  for(let i=0;i<count;i++){
    const fx=row.effects[i]
    if(fx){
      const plugin=writeEffect(fx,bpm)
      if(!plugin)throw new Error('Slot '+(i+1)+' cannot be written to FST. Choose Orion Mix to keep all effects.')
      writeSlot(out,plugin,1,i,fx)
    }
    out.numeric(98,i)
    add(0x1f00,fx?.enabled===false?0:1,i)
    add(0x1f01,(fx?.mix??1)*12800,i)
  }
  add(0x1fc0,row.volume*12800)
  add(0x1fc1,row.pan*6400)
  add(0x1fc2,(row.separation??0)*64)
  const bands=row.eq??defaultBands()
  bands.forEach((b,i)=>add(0x1fd0+i,b.gain*100))
  bands.forEach((b,i)=>add(0x1fd8+i,eqPosition(b.frequency)*65536))
  bands.forEach((b,i)=>add(0x1fe0+i,b.width*65536))
  out.blob(225,params)
  return out.finish(64,1,96)
}
