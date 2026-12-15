import { Reader, safeName } from './formatsBinary'

// Patcher's module, socket and cable IDs occupy different namespaces.
// In particular, host socket 1000 and module 1000 can both be present.
export const patchInput=-1, patchOutput=-2
export type PatchModule={
  id:number; generator:boolean; name:string; label:string; data:Uint8Array; mix:number
}
type Socket={owner:number;kind:number;index:number;input:boolean}
export type PatchConnection={from:number;to:number;gain:number;port?:number;auxiliary?:boolean}
export type PatchControl={from:number;port:number;to:number;parameter:number;gain:number}
export type Patch={
  modules:Map<number,PatchModule>;audio:PatchConnection[];midi:Map<number,{to:number;output:number}[]>
  control:boolean; modulation?:PatchControl[]; skipped:boolean; external:boolean
  exposed?:Map<number,{module:number;parameter:number}>
  outputs?:Map<number,string>
}

function* records(data:Uint8Array) {
  const reader=new Reader(data)
  let count=0
  while(reader.remaining) {
    if(++count>8192)throw new Error('Too many Patcher records.')
    const tag=reader.dword(true),length=reader.dword(true)
    if(reader.dword(true)!==0)throw new Error('Patcher record too large.')
    const body=reader.take(length)
    yield {tag,body,view:new DataView(body.buffer,body.byteOffset,body.length)}
  }
}
function label(data:Uint8Array) {
  const decoder=new TextDecoder(data[1]===0?'utf-16le':'windows-1252')
  // Legacy modules identify plug-ins by DLL path. Only use the basename as
  // an identifier for our explicit native-codec allowlist. Never open a file.
  const name=safeName(decoder.decode(data.subarray(0,2048)),1024)
  return safeName(name.split(/[\\/]/).at(-1)!.replace(/\.dll$/i,''))
}

export function readPatcher(data:Uint8Array):Patch {
  if(data.length<16||data.length>48*1024*1024)throw new Error('Invalid or oversized Patcher preset.')
  const revision=new DataView(data.buffer,data.byteOffset,4).getUint32(0,true)
  if(![1,3,4].includes(revision))throw new Error('Unsupported Patcher revision.')
  const modules=new Map<number,PatchModule>()
  const sockets=new Map<number,Socket>()
  const controllerIn=new Map<number,Socket>(),controllerOut=new Map<number,Socket>()
  const published=new Map<number,number>(),ambiguous=new Set<number>()
  const links:PatchConnection[]=[]
  const outputPorts=new Map<number,{id:number;name:string}>()
  let total=0
  const socket=(id:number,p:Socket)=>{
    if(p.kind===2){
      if(p.input&&controllerIn.has(id))ambiguous.add(id)
      ;(p.input?controllerIn:controllerOut).set(id,p)
    }
    const prev=sockets.get(id)
    // Controller input and output can share an ID. Audio and MIDI
    // sockets must still be unambiguous for routing.
    if(prev) {
      if(prev.kind===2&&p.kind===2)return
      throw new Error('Duplicate Patcher socket.')
    }
    sockets.set(id,p)
  }
  for(const outer of records(data.subarray(4))) {
    if(outer.tag===1100&&outer.body.length===32){
      // This is an exposed FL parameter, not a cable or a module index.
      const socket=outer.view.getUint32(0,true),number=outer.view.getUint32(8,true)
      const plain=[4,12,16,20,24,28].every(i=>!outer.view.getUint32(i,true))
      published.set(number,plain&&!published.has(number)?socket:-1)
    }
    if(outer.tag!==0)continue
    let module:PatchModule|undefined
    let port:{id:number;name:string}|undefined
    for(const {tag,body,view} of records(outer.body)) {
      if(++total>65536)throw new Error('Patcher graph is too large.')
      const n=(i:number)=>view.getUint32(i*4,true)
      if(tag===5000) {
        const id=n(1)
        if(module||modules.size>=512||modules.has(id))throw new Error('Invalid Patcher module list.')
        module={id,generator:n(0)===3,name:'',label:'',data:new Uint8Array(),mix:1}
        modules.set(id,module)
      } else if(tag===1400) {
        port=undefined
        const host=n(3)
        if(host===6||host===7)socket(n(0),{owner:host===6?patchOutput:patchInput,kind:n(2),index:0,input:host===6})
        else if(host===4&&n(2)===0&&(n(4)&255)===2){
          // The insertion point is a host socket. Its label may refer to
          // the author's mixer and must never select a local destination.
          const ordinal=n(4)>>>8
          if(!ordinal||ordinal>501)continue
          port={id:-1024-ordinal,name:'Out '+ordinal}
          socket(n(0),{owner:port.id,kind:0,index:0,input:true})
          outputPorts.set(n(0),port)
        }
      } else if(tag===1402&&port) {
        port.name=label(body)||port.name
      } else if(tag===1300) {
        const gain=view.getFloat32(16,true)
        if(!Number.isFinite(gain)||Math.abs(gain)>64)throw new Error('Invalid Patcher cable gain.')
        if(!(n(5)&1)&&gain>0)links.push({from:n(2),to:n(0),gain:Math.min(gain,2)})
      } else if(module) {
        if(tag===5004)module.name=label(body)
        if(tag===5008||tag===5010)module.label=label(body)
        if(tag===5005)module.data=body
        if(tag===5007) {
          const mix=view.getFloat32(0,true)
          if(!Number.isFinite(mix))throw new Error('Invalid Patcher module mix.')
          module.mix=Math.max(0,Math.min(1,mix))
        }
        if(tag===5009)socket(n(2),{owner:module.id,kind:n(0),index:n(1),input:!!(n(4)&1)})
      }
    }
  }
  const out:Patch={modules,audio:[],midi:new Map(),control:false,skipped:false,external:false}
  for(const [index,id] of published){
    const p=controllerIn.get(id)
    if(!p||ambiguous.has(id)||!modules.has(p.owner)||index>=0x8000||p.index>=0x8000)continue
    ;(out.exposed??=new Map()).set(index,{module:p.owner,parameter:p.index})
  }
  for(const link of links) {
    const from=sockets.get(link.from),to=sockets.get(link.to)
    if(from?.kind===2&&to?.kind===2){
      out.control=true
      const a=controllerOut.get(link.from),b=controllerIn.get(link.to)
      // Controller outputs carry the public output number above bit 28.
      // The destination is a direct zero-based parameter index.
      if(!a||!b||a.index>=0x10000100||b.index>65535){out.skipped=true;continue}
      const port=a.index>=0x10000000?a.index-0x10000000:a.index
      if(port>255||(out.modulation?.length??0)>=8192){out.skipped=true;continue}
      ;(out.modulation??=[]).push({from:a.owner,port,to:b.owner,parameter:b.index,gain:link.gain})
      continue
    }
    if(!from||!to||from.input||!to.input||from.kind!==to.kind) {out.skipped=true;continue}
    if(from.kind===1) {
      const list=out.midi.get(from.owner)??[]
      list.push({to:to.owner,output:from.index})
      out.midi.set(from.owner,list)
      continue
    }
    const output=modules.get(from.owner)
    const band=from.index>=1&&from.index<=3&&output?.name.toLowerCase()==='frequency splitter'
    // Stereo Shaper publishes four potential difference outputs, but
    // only the port chosen in its state carries a signal. Ignore stale
    // connections to the other three before walking reachable modules.
    let difference=false
    if(from.index>=1&&from.index<=4&&output?.name.toLowerCase()==='fruity stereo shaper'){
      const state=output.data
      if(state.byteLength===36){
        const view=new DataView(state.buffer,state.byteOffset,state.byteLength)
        if(!view.getUint32(0,true)){
          if(view.getUint32(28,true)!==from.index)continue
          difference=true
        }
      }
    }
    const auxiliary=to.index===1&&modules.get(to.owner)?.name.toLowerCase()==='vocodex'
    if(from.kind||(from.index&&!band&&!difference)||(to.index&&!auxiliary)||modules.get(to.owner)?.generator) {out.skipped=true;continue}
    if(out.audio.length>=2048)throw new Error('Too many Patcher audio cables.')
    const endpoint=outputPorts.get(link.to)
    if(endpoint)(out.outputs??=new Map()).set(endpoint.id,endpoint.name)
    out.audio.push({from:from.owner,to:to.owner,gain:link.gain,...(band||difference)?{port:from.index}:{},...auxiliary?{auxiliary:true}:{}})
    if(from.owner===patchInput)out.external=true
  }
  // Include auxiliary destinations when pruning. The expansion step
  // detaches these virtual endpoints before creating any mixer routes.
  for(const id of out.outputs?.keys()??[])out.audio.push({from:id,to:patchOutput,gain:1})
  return out
}

// Prune unconnected modules in both directions before decoding any private
// state. Keep graph traversal linear in its size rather than enumerating paths.
export function patchPaths(p:Patch,starts:number[]) {
  const outgoing=new Map<number,PatchConnection[]>(),incoming=new Map<number,PatchConnection[]>()
  for(const link of p.audio) {
    for(const [map,id] of [[outgoing,link.from],[incoming,link.to]] as const) {
      const edges=map.get(id)??[]
      edges.push(link)
      map.set(id,edges)
    }
  }
  const live=new Set(starts)
  for(const id of live)for(const edge of outgoing.get(id)??[])live.add(edge.to)
  const used=new Set([patchOutput])
  for(const id of used)for(const edge of incoming.get(id)??[])if(live.has(edge.from))used.add(edge.from)
  const degree=new Map<number,number>()
  const edges=new Map<number,PatchConnection[]>()
  for(const id of used) {
    degree.set(id,incoming.get(id)?.filter(e=>used.has(e.from)).length??0)
    if(id!==patchOutput)edges.set(id,outgoing.get(id)?.filter(e=>used.has(e.to))??[])
  }
  const ordered=new Set(Array.from(used).filter(id=>!degree.get(id)))
  for(const id of ordered)for(const edge of edges.get(id)??[]) {
    const left=degree.get(edge.to)!-1
    degree.set(edge.to,left)
    if(!left)ordered.add(edge.to)
  }
  if(ordered.size!==used.size)throw new Error('Patcher feedback routes are unsupported.')
  if(used.size<=1)throw new Error('No supported Patcher path reaches the audio output.')
  if(used.size>129)throw new Error('Patcher has over 128 active modules.')
  ordered.delete(patchOutput)
  return {ordered,edges}
}

export function checkCableGain({ordered,edges}:ReturnType<typeof patchPaths>,silent:Set<number>) {
  // A diamond-shaped DAG can multiply one source exponentially despite
  // containing no feedback. Bound the maximum sum of parallel cable gains.
  const level=new Map<number,number>()
  for(const id of ordered)if(!silent.has(id))for(const edge of edges.get(id)??[]) {
    const sum=(level.get(edge.to)??0)+(level.get(id)??1)*edge.gain
    if(sum>64)throw new Error('Patcher parallel routing exceeds safe cable gain.')
    level.set(edge.to,sum)
  }
}
