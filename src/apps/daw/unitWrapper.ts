import { maxNativeState } from './unitNative'

// Passive E213 decoding. Chunk 55 contains the original installation path
// and must never participate in discovery, matching or restoration.
type Family='VST3'|'CLAP'|'VST2'|'Unknown'
type StateKind='Component'|'VST3 preset'|'CLAP stream'
export type WrappedPlugin={
  name:string
  vendor:string
  family:Family
  instrument:boolean
  reason?:string
  state?:{kind:StateKind;id:Uint8Array;data:Uint8Array}
}
type Bytes=Uint8Array|DataView
const view=(bytes:Bytes)=>new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
const word=(bytes:Bytes|undefined)=>bytes&&bytes.byteLength>=4?view(bytes).getUint32(0,true):-1
function chunks(bytes:Bytes){
  const v=view(bytes),result=new Map<number,Uint8Array>()
  let at=4
  while(at<bytes.byteLength){
    if(at+12>bytes.byteLength||result.size>=128)return
    const id=v.getUint32(at,true),length=v.getUint32(at+4,true)
    if(v.getUint32(at+8,true)!==0||length>bytes.byteLength-at-12||result.has(id))return
    result.set(id,new Uint8Array(bytes.buffer,bytes.byteOffset+at+12,length))
    at+=12+length
  }
  return result
}

// FL 8's old built-in VST effects have a single parameter bank, never a
// vendor chunk. Keep these passive numeric reads separate from the plugin
// host's review-and-restore path. No state bytes leave this decoder.
export function legacyWrapperDials(bytes:Bytes){
  if(word(bytes)!==8||bytes.byteLength>64*1024)return
  const bus=chunks(bytes)
  if(!bus||[...bus.keys()].some(n=>![1,2,30,31,32,50,51,53,54,55].includes(n)))return
  const kind=bus.get(50),id=bus.get(51),data=bus.get(53),name=bus.get(54)
  if(kind?.length!==16||kind.some(Boolean)||id?.length!==4||!name?.length||name.length>48||
    name.some(c=>c<32||c>126)||!data||data.length<50)return
  const v=view(data),flag=v.getInt32(5,true)
  if(v.getInt32(0,true)!==-9||(data[4]!==4&&data[4]!==5)||!(flag===-2||flag===0))return
  const countOffset=flag===-2?21:13
  if(data.subarray(9,countOffset).some(Boolean))return
  const n=v.getUint32(countOffset,true),first=countOffset+4,end=first+4*n
  if(!n||n>12||end+29!==data.length||v.getUint32(end,true)!==1)return
  const dials=Array.from({length:n},(_,i)=>v.getFloat32(first+i*4,true))
  if(dials.some(x=>!(x>=0&&x<=1)))return
  return {name:String.fromCharCode(...name),id:String.fromCharCode(...id),dials}
}
function label(bytes:Uint8Array|undefined,version:number){
  if(!bytes?.length||bytes.length>1024)return ''
  const decoded=new TextDecoder(version>=9?'utf-8':'windows-1252').decode(bytes)
  return decoded.split(/[\\/]/).at(-1)!.replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,100)
}
const preset=(data:Uint8Array)=>word(data)===0x33545356

export function readWrapper(bytes:Bytes,metadataOnly=false):WrappedPlugin|undefined{
  const version=word(bytes)
  if(version<6||version>12)return
  const bus=chunks(bytes)
  if(!bus)return
  const n=word(bus.get(50))
  const family:Family=n===7||n===8?'VST3':n===11||n===12?'CLAP':n===0||n===4?'VST2':'Unknown'
  const row:WrappedPlugin={name:label(bus.get(54),version)||'Unnamed plugin',vendor:label(bus.get(56),version),
    family,instrument:n===4||n===8||n===12}
  function reject(reason:string){row.reason=reason;return row}
  if(family==='VST2')return reject('This is a VST2 state. Choose a VST3 preset from the plugin vendor instead.')
  if(family==='Unknown')return reject('Unsupported wrapper format.')
  const data=bus.get(53)
  if(!data?.length)return reject('No saved sound in this wrapper.')
  const tooBig='State exceeds the 512 KiB limit.'
  if(data.length>maxNativeState*2)return reject(tooBig)
  const id=bus.get(family==='VST3'?52:58)
  if(!id?.length)return reject('Missing plugin class identifier.')
  const accept=(kind:StateKind,b:Uint8Array)=>{
    if(metadataOnly)return row
    // Copy just the usable data. A small patch must not pin an entire FLP.
    // Use fresh arrays even if the caller supplied a Node Buffer.
    row.state={kind,id:new Uint8Array(id),data:new Uint8Array(b)}
    return row
  }
  if(family==='CLAP'){
    if(id.length>4095||id.some(v=>v<33||v===127))return reject('Invalid CLAP identifier.')
    if(word(data)!==0||data.length<5)return reject('Unknown CLAP state format.')
    if(data.length>4+maxNativeState)return reject(tooBig)
    return accept('CLAP stream',data.subarray(4))
  }
  if(id.length!==16||!id.some(Boolean))return reject('Invalid VST3 identifier.')
  if(preset(data))return accept('VST3 preset',data)
  // Experimental VST3 layout. Version one contains a fixed description,
  // one component stream and an optional parameter-index table. Do not
  // guess at unframed data, controller bytes or other revisions.
  const reason='Unrecognized VST3 state. Use a .vstpreset from the plugin instead.'
  if(word(data)!==1)return reject(reason)
  const inner=chunks(data)
  if(!inner||[...inner.keys()].some(k=>k!==1&&k!==3&&k!==4))return reject(reason)
  const head=inner.get(1),component=inner.get(3),parameters=inner.get(4)
  if(head?.length!==64||word(head)!==1||!component?.length)return reject(reason)
  if(parameters&&(parameters.length<4||4+4*word(parameters)!==parameters.length))return reject(reason)
  if(preset(component))return accept('VST3 preset',component)
  if(component.length+4>maxNativeState)return reject(tooBig)
  return accept('Component',component)
}

export function wrapperWarning(bytes:Bytes):string{
  const row=readWrapper(bytes,true)
  if(!row||row.family==='Unknown')return 'Skipped an unidentified external plugin in Fruity Wrapper.'
  const title=row.name+' ('+row.family+' '+(row.instrument?'instrument':'effect')+')'
  return title+' was not loaded. '+(row.reason??'Use FLP / FST in Native plugins to review its saved state.')
}
