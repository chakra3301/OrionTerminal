import { isEffectSlot } from './slotCount'
import { Reader } from './formatsBinary'
import { flEvents } from './formatsFlReader'
import { readWrapper, type WrappedPlugin } from './unitWrapper'
import { encodeUnitState,standardPreset } from './unitStandard'
import type { Unit,UnitDetails } from './unit'
import type { StoredPatch } from './unitPresets'

export type WrapperRow=WrappedPlugin & {position:string;keys?:string[];channel?:number;insert?:number;slot?:number}
export const maxWrapperFile=128*1024*1024
const hex=(data:Uint8Array)=>Array.from(data,n=>n.toString(16).padStart(2,'0')).join('')
const maxStates=16*1024*1024

async function identify(row:WrapperRow){
  if(!row.state)return
  const id=row.state.id
  if(row.family==='CLAP'){
    // The helper binds CLAP snapshots to SHA-256 of the class ID bytes.
    if(!globalThis.crypto?.subtle){
      row.reason='CLAP matching requires a secure browser context.'
      row.state=undefined
      return
    }
    row.keys=[hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(id))))]
  }else{
    // The first three GUID fields in a Windows VST3 are little-endian.
    const windows=id.slice()
    windows.subarray(0,4).reverse()
    windows.subarray(4,6).reverse()
    windows.subarray(6,8).reverse()
    row.keys=[hex(id),hex(windows)]
  }
}

export async function wrapperRows(bytes:Uint8Array){
  if(bytes.length>maxWrapperFile)throw new Error('Choose a project or preset under 128 MiB.')
  const file=new Reader(bytes)
  const invalid=()=>new Error('Choose a standalone FL Studio project or plugin preset.')
  if(file.tag()!=='FLhd')throw invalid()
  const header=new Reader(file.take(file.dword(true)))
  if(header.remaining<6)throw invalid()
  const kind=header.word(true)
  if(![0,32,48].includes(kind))throw invalid()
  const rows:WrapperRow[]=[]
  let current=false,channel=-1,mixer=-1,total=0
  let location:{insert:number;slot:number}|undefined, pending:WrapperRow|undefined
  function locate(row:WrapperRow,insert:number,slot:number){
    if(kind||insert<0||insert>500||!isEffectSlot(slot)||row.instrument)return
    row.insert=insert
    row.slot=slot
    row.position=(insert?'Insert '+insert:'Master')+' · slot '+(slot+1)
  }
  for(const {id,payload,view,value} of flEvents(file)){
    if(id===64||id===236||id===98||id===99||id===233){
      // Recent projects address a slot after its payload. This is more
      // reliable than a wrapper's own (sometimes stale) E212 position.
      if(id===98&&pending)locate(pending,mixer,value)
      if(id===236)mixer++
      current=false
      pending=undefined
      channel=id===64?value:-1
    }
    if(id===201){
      location=undefined
      pending=undefined
      current=payload.length<=64&&/^fruity wrapper\0*$/i.test(
        new TextDecoder(payload[1]===0?'utf-16le':'windows-1252').decode(payload))
    }
    if(!current)continue
    if(id===212&&payload.length>=8&&(payload.length<20||!(view.getUint32(16,true)&16))){
      const insert=view.getUint32(0,true),slot=view.getUint32(4,true)
      if(insert<=500&&isEffectSlot(slot))location={insert,slot}
    }
    if(id!==213)continue
    current=false
    if(rows.length>=256)throw new Error('More than 256 wrapped plugins. Use an individual preset instead.')
    const item=readWrapper(payload)
    if(!item){
      rows.push({name:'Unknown plugin',family:'Unknown',vendor:'',instrument:false,
        reason:'Unsupported or damaged wrapper.',position:'Wrapper '+(rows.length+1)})
      continue
    }
    total+=item.state?.data.length??0
    if(total>maxStates)throw new Error('More than 16 MiB of external states. Use individual presets instead.')
    pending={...item,position:kind?'Preset':'Wrapper '+(rows.length+1)}
    if(!kind&&item.instrument&&channel>=0){
      pending.channel=channel
      pending.position='Channel '+(channel+1)
    }else if(location)locate(pending,location.insert,location.slot)
    rows.push(pending)
  }
  if(!rows.length)throw new Error('No top-level Fruity Wrapper states found in this file.')
  await Promise.all(rows.map(identify))
  return rows
}

export function wrapperMatches(row:WrapperRow,unit?:Unit,details?:UnitDetails){
  if(!row.state||row.reason||!unit||!details?.classKey||!/^[a-f0-9]{64}$/.test(details.classKey)||
    row.family!==unit.format||(details.kind??unit.kind)!==(row.instrument?'instrument':'effect'))return false
  const key=row.family==='VST3'?details.vstId?.toLowerCase():details.classKey
  return !!key&&!!row.keys?.includes(key)
}

export function wrapperSound(row:WrapperRow,unit:Unit,details:UnitDetails):StoredPatch{
  const source=row.state
  if(!source||!wrapperMatches(row,unit,details))throw new Error('Open the exact plugin class for this state.')
  const name=row.name.slice(0,80)
  if(source.kind==='VST3 preset')return standardPreset(unit,details,source.data,name+'.vstpreset')
  let bytes=source.data
  if(source.kind==='Component'){
    bytes=new Uint8Array(4+source.data.length)
    new DataView(bytes.buffer).setUint32(0,source.data.length,true)
    bytes.set(source.data,4)
  }
  return {name,params:[],state:encodeUnitState(details.classKey!,bytes)}
}
