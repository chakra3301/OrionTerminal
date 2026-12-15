import { clamp } from './model'
import { mapAll, midiKeys, tones, type LevelMap } from './routingVfx'
import type { LayerBranch } from './routingLayers'
import { curve } from './formatsCurve'
import { patchInput, type Patch } from './formatsPatcher'

export type VfxOutput=Partial<Omit<LayerBranch,'target'|'enabled'>>
type Outputs=(VfxOutput|null)[]

// Key Mapper v2 stores twelve rows of signed pitches, not twelve fixed
// intervals. Each row starts with a 32-bit count, followed by 16-bit notes
// relative to C of the current octave.
function keyMapper(d:DataView,warnings:Set<string>):Outputs|undefined {
  if(d.byteLength<72||d.getUint32(0,true)!==2||d.getUint32(4,true)!==1)return
  const transpose=d.getInt32(12,true),mode=d.getUint32(16,true)
  if(Math.abs(transpose)>12||mode>4)return
  const rows:number[][]=[]
  let at=24
  for(let i=0;i<12;i++){
    if(at+4>d.byteLength)return
    const count=d.getUint32(at,true)
    at+=4
    if(count>48||at+count*2>d.byteLength)return
    const row:number[]=[]
    for(let j=0;j<count;j++,at+=2){
      const note=d.getInt16(at,true)
      if(note< -24||note>35)return
      row.push(note)
    }
    if(count>tones)warnings.add('Key Mapper chords are limited to eight pitches.')
    rows.push(mode>1?row.slice(0,1):row)
  }
  if(at!==d.byteLength)return
  if(mode>1||d.getUint32(20,true))
    warnings.add('Key Mapper uses the first pitch for random and cycling modes. Glide is omitted.')
  const keys=mapAll(i=>rows[i%12]!.map(x=>i-i%12+x+transpose))
  const levels=mode===1?midiKeys.map(i=>1/Math.sqrt(Math.max(1,rows[i%12]!.length))):undefined
  return [{keys,...levels?{keyGain:levels}:{}}]
}

function colorMapper(d:DataView):Outputs|undefined {
  if(d.byteLength!==132||d.getUint32(0,true)!==0)return
  const masks=Array<number>(16).fill(0)
  const remapColors=Array.from({length:16},(_,i)=>d.getUint32(68+4*i,true))
  for(let i=0;i<16;i++){
    const output=d.getUint32(4+4*i,true)
    if(output>15||remapColors[i]!>15)return
    masks[output]=masks[output]!|(1<<i)
  }
  const changed=remapColors.some((n,i)=>n!==i)
  return masks.map(colors=>colors?{colors,...changed?{remapColors:remapColors.slice()}:{}}:null)
}

function scaler(d:DataView,warnings:Set<string>):Outputs|undefined {
  if(d.byteLength!==173||d.getUint32(0,true)!==1||d.getUint32(4,true)!==1002||
    d.getUint32(17,true)!==1001||d.getUint32(21,true)!==144)return
  const levels:LevelMap={}
  const fields=['velocity','release','fine','pan','modX','modY'] as const
  for(const [i,field] of fields.entries()){
    const n=(j:number)=>d.getInt32(29+24*i+4*j,true)
    if(n(0)<0||n(0)>8192||Math.abs(n(1))>16384||Math.abs(n(2))>8192||Math.abs(n(3))>8192)return
    if(n(4))warnings.add('VFX Level Scaler humanization is omitted.')
    if(n(0)===(i<2?0:4096)&&n(1)===8192&&!n(2)&&!n(3))continue
    levels[field]={center:n(0)/40.96-100,gain:Math.abs(n(1))/81.92,invert:n(1)<0,
      amount:n(2)/81.92,timeCurve:n(3)/81.92}
  }
  warnings.add('VFX Level Scaler curves are approximate.')
  return [Object.keys(levels).length?{levels}:{}]
}

function splitter(d:DataView,warnings:Set<string>):Outputs|undefined {
  if(d.byteLength<2676||d.byteLength>512*1024)return
  const rev=d.getUint32(0,true)
  if(rev!==3&&rev!==0x100003)return
  let at=rev===3?4:5
  function envelope(divisor:number) {
    if(at+12>d.byteLength||d.getUint32(at,true)!==3)return
    const count=d.getUint32(at+8,true)
    if(count<2||count>2048||at+32+count*24>d.byteLength)return
    at+=12
    let x=0
    const points:{x:number;y:number;tension:number;kind:number}[]=[]
    for(let i=0;i<count;i++,at+=24){
      const dx=d.getFloat64(at,true),y=d.getFloat64(at+8,true)
      const tension=d.getFloat32(at+16,true),kind=d.getUint8(at+20)
      if(!(dx>=0&&dx<=1.001&&y>=0&&y<=1&&Math.abs(tension)<=1))return
      x+=dx
      points.push({x,y,tension,kind})
    }
    at+=20
    if(Math.abs(x-1)>.001)return
    // Distances are fractions of an eleven-octave (132-key) keyboard.
    let j=0
    return midiKeys.map(i=>{
      const x=i/divisor
      while(j+1<points.length&&points[j+1]!.x<=x+1e-6)j++
      const left=points[j]!,right=points[j+1]
      if(!right||right.kind===2||x<=left.x)return left.y
      const t=curve(right.kind,right.tension,(x-left.x)/(right.x-left.x))
      return clamp(left.y+t*(right.y-left.y),0,1)
    })
  }
  const out:Outputs=[]
  for(let i=0;i<16;i++) {
    const keys=envelope(132)
    if(!keys)return
    const velocity=envelope(128)
    if(!velocity||at+7>d.byteLength)return
    const transpose=d.getInt32(at,true),absolute=!!d.getUint8(at+4)
    if(Math.abs(transpose)>48)return
    if(d.getUint16(at+5,true))warnings.add('Keyboard Splitter uses fixed zones. Probability settings are omitted.')
    at+=7
    const active=midiKeys.filter(j=>keys[j]!>0)
    const vel=midiKeys.filter(j=>j&&velocity[j]!>0)
    if(!active.length||!vel.length){out.push(null);continue}
    const zone:VfxOutput={low:active[0],high:active.at(-1),transpose}
    if(active.length!==zone.high!-zone.low!+1||active.some(j=>keys[j]!==1))zone.keyGain=keys
    if(velocity.some(v=>v!==1))zone.velocityGain=velocity
    if(absolute)zone.absoluteVelocity=true
    out.push(zone)
  }
  if(at===d.byteLength)return out
}

export function readVfx(name:string,bytes:Uint8Array,warnings:Set<string>) {
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  switch(name.toLowerCase()){
    case 'vfx key mapper':return keyMapper(d,warnings)
    case 'vfx keyboard splitter':return splitter(d,warnings)
    case 'vfx color mapper':return colorMapper(d)
    case 'vfx level scaler':return scaler(d,warnings)
  }
}

function chain(a:VfxOutput,b:VfxOutput):VfxOutput|undefined {
  const result:VfxOutput={...a}
  if(b.colors!==undefined){
    let mask=0
    for(let i=0;i<16;i++)if(((a.colors??65535)&1<<i)&&(b.colors&1<<(a.remapColors?.[i]??i)))mask|=1<<i
    if(!mask)return
    result.colors=mask
    if(b.remapColors)result.remapColors=a.remapColors?.map(n=>b.remapColors![n]!)??b.remapColors.slice()
  }
  if(b.levels){
    if(a.levels)return
    result.levels=b.levels
  }
  if(b.low!==undefined){
    if(a.low!==undefined||a.keys||a.keyGain||a.levels)return
    return {...result,...b}
  }
  if(b.keyGain){
    if(a.keys)return
    result.keyGain=midiKeys.map(i=>(a.keyGain?.[i]??1)*(b.keyGain![i+(a.transpose??0)]??0))
  }
  if(b.keys){
    const transpose=a.transpose??0
    result.transpose=0
    result.keys=mapAll(i=>(a.keys?.[i]??[i]).flatMap(p=>b.keys![p+transpose]??[p+transpose]))
  }
  return result
}

// Traverse only voice links from the host. Unknown generators, MIDI output,
// control plugins and disconnected subgraphs cannot introduce new sources.
export function routedInstruments(g:Patch,warnings:Set<string>,root=patchInput,budget={remaining:1024}){
  const direct=new Map<number,VfxOutput>()
  const cache=new Map<number,Outputs|undefined>()
  const queue:{id:number;route:VfxOutput;depth:number}[]=[{id:root,route:{},depth:0}]
  for(const {id,route,depth} of queue) {
    for(const edge of g.midi.get(id)??[]) {
      if(--budget.remaining<0||depth>16)throw new Error('Too many Patcher voice links.')
      const target=g.modules.get(edge.to)
      if(!target){g.skipped=true;continue}
      let next=route
      if(id===root&&id!==patchInput&&edge.output!==0)continue
      if(id!==root) {
        const output=cache.get(id)?.[edge.output-1]
        if(!output)continue
        const mapped=chain(route,output)
        if(!mapped){g.skipped=true;continue}
        next=mapped
      }
      if(target.generator) {
        const first=direct.get(target.id)
        if(first) {
          if(first.colors!==undefined&&next.colors!==undefined&&
            JSON.stringify({...first,colors:undefined})===JSON.stringify({...next,colors:undefined})){
            // Separate color outputs can converge on the same generator.
            direct.set(target.id,{...first,colors:first.colors|next.colors})
          } else g.skipped=true
          continue
        }
        direct.set(target.id,next)
      } else if(target.name.toLowerCase().startsWith('vfx ')){
        if(!cache.has(target.id))cache.set(target.id,readVfx(target.name,target.data,warnings))
        if(!cache.get(target.id)){g.skipped=true;continue}
        queue.push({id:target.id,route:next,depth:depth+1})
      } else g.skipped=true
    }
  }
  return direct
}

// Standalone self-playing patches can drive instruments with internal
// MIDI Out links. Expose each source on a separate key. Read only its
// connected voice sockets, never its state, controller data or port.
export function manualRoutes(g:Patch,warnings:Set<string>) {
  const routes=new Map<number,VfxOutput>(),budget={remaining:1024}
  const audible=new Set(g.audio.map(e=>e.from))
  let key=60
  for(const source of g.modules.values()) {
    if(source.name.toLowerCase()!=='midi out'||!g.midi.has(source.id))continue
    const group=routedInstruments(g,warnings,source.id,budget)
    let used=false
    for(const [id,route] of group) {
      if(!audible.has(id)||routes.has(id)||g.modules.get(id)?.name.toLowerCase()==='midi out')continue
      if(key>=76)throw new Error('Too many Patcher manual triggers.')
      const playable=(i:number)=>i>=(route.low??0)&&i<=(route.high??127)&&(route.keyGain?.[i]??1)>0&&
        (route.keys?.[i]?.length??1)>0
      const pitch=playable(60)?60:midiKeys.find(playable)
      if(pitch===undefined)continue
      const mapped=route.keys?.[pitch]??[pitch]
      const assigned:VfxOutput={...route,low:key,high:key,keys:{[key]:mapped.slice()}}
      // Color is already represented by the chosen input branch. A new
      // plain trigger must work independently of the piano roll pen color.
      delete assigned.colors
      delete assigned.remapColors
      if(route.keyGain)assigned.keyGain=midiKeys.map(i=>route.keyGain![i===key?pitch:i]!)
      routes.set(id,assigned)
      used=true
    }
    if(used)key++
  }
  return routes
}
