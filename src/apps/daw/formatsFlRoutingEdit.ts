import type { Insert, Project } from './model'
import { mixerAddress } from './formatsFlAutomation'
import { same, type FlChanges } from './formatsFlLayout'

function links(strip:Insert) {
  const values=new Map<number,number>()
  if(!strip.noOutput)values.set(strip.route??0,1)
  for(const send of strip.sends??[])values.set(send.insert,send.amount)
  return values
}
const malformed='A mixer output is ambiguous, generated or missing its native route table.'
const reserved='This output has a sidechain, hidden send or automation that must be preserved.'
const viewOf=(v:Uint8Array)=>new DataView(v.buffer,v.byteOffset,v.length)

// Validate against the source matrix as well as Orion routing. A zero-level
// sidechain or a skipped plug-in input can still complete a feedback loop.
function acyclic(plan:FlChanges,max:number) {
  const {layout}=plan
  if(layout.duplicateOutputs.size)return false
  const seen=new Uint8Array(max+1)
  function walk(i:number):boolean {
    if(!i||seen[i]===2)return true
    const record=layout.mixerOutputs.get(i)
    if(seen[i]===1||!record||record.size>502)return false
    seen[i]=1
    const flags=plan.current(record)
    for(let to=1;to<flags.length;to++)if(flags[to]&&(to>max||!walk(to)))return false
    seen[i]=2
    return true
  }
  for(let i=1;i<=max;i++)if(!walk(i))return false
  return true
}

export function editRoutes(plan:FlChanges,before:Project,next:Project){
  const {layout}=plan
  const dirty=new Set<number>()
  for(const [i,old] of before.inserts.entries()){
    const after=next.inserts[i]
    if(after&&(!!old.noOutput!==!!after.noOutput||(old.route??0)!==(after.route??0)||!same(old.sends??[],after.sends??[])))dirty.add(i)
  }
  if(!dirty.size)return
  const main=layout.globals.get(225),initial=layout.globals.get(216)
  const max=layout.insertCount-2
  if(!main||main.size%12||layout.duplicateGlobals.has(225)||layout.duplicateGlobals.has(216)||
    initial&&initial.size%12||max<1||max>500||layout.version<10_000_000){
    plan.block(malformed)
    return
  }
  const offsets=new Map<number,number>(),addresses=new Map<number,number>()
  const occupied=new Set<number>()
  for(const field of [main,initial]){
    if(!field)continue
    const data=viewOf(plan.data(field))
    for(let at=0;at<data.byteLength;at+=12){
      const addr=data.getUint16(at+6,true)
      const strip=mixerAddress(addr)
      if(!dirty.has(strip))continue
      const prior=addresses.get(strip)
      if(prior!==undefined&&prior!==addr){plan.block(malformed);return}
      addresses.set(strip,addr)
      const destination=data.getUint16(at+4,true)-(addr>=0x7000?0x2000:0x1f40)
      if(destination<0||destination>max||addr<0x7000&&destination>125)continue
      const key=strip*512+destination
      if(field===initial||data.getUint32(at,true)||offsets.has(key))occupied.add(key)
      else offsets.set(key,at+8)
    }
  }
  const source=viewOf(plan.data(main))
  const added:{target:number;gain:number}[]=[]
  let topology=false
  for(const i of dirty){
    const field=layout.mixerOutputs.get(i),addr=addresses.get(i)
    if(!field||!field.size||field.size>502||layout.duplicateOutputs.has(i)||!i||i>max||
      i>=layout.generatedFrom||layout.expandedInputs.has(i)||!addr){
      plan.block(malformed);return
    }
    const old=before.inserts[i]!,strip=next.inserts[i]!
    const original=links(old),current=links(strip)
    const from=old.route??0,to=strip.route??0
    const legacy=addr<0x7000
    const base=addr*65536+(legacy?0x1f40:0x2000)
    const flags=plan.data(field)
    const primary=old.noOutput?undefined:offsets.get(i*512+from)
    // A missing gain on the primary output means unity. Keep individual
    // send gains in native mixer units independent of the track fader.
    const unity=12800
    if(!old.noOutput&&(flags[from]!==1||primary!==undefined&&source.getInt32(primary,true)!==unity||
      occupied.has(i*512+from)||layout.mixerLinks.has(base+from))){
      plan.block(reserved);return
    }
    if((old.noOutput||strip.noOutput)&&flags.some((v,n)=>!!v&&!original.has(n))){
      plan.block(reserved);return
    }
    const size=Math.max(flags.length,...Array.from(current.keys(),n=>n+1))
    if(legacy&&size>flags.length||size>502){plan.block(malformed);return}
    const out=new Uint8Array(size)
    out.set(flags)
    for(const target of new Set([...original.keys(),...current.keys()])){
      const oldGain=original.get(target),gain=current.get(target)
      if(oldGain===gain)continue
      const id=i*512+target,key=base+target
      const at=offsets.get(id)
      if(target>max||target>=layout.generatedFrom||legacy&&target>125||layout.expandedInputs.has(target)){
        plan.block(malformed);return
      }
      if(occupied.has(id)||layout.mixerLinks.has(key)||
        (oldGain!==undefined?flags[target]!==1||(at===undefined?12800:source.getInt32(at,true))!==Math.round(oldGain*unity):!!flags[target])){
        plan.block(reserved);return
      }
      if(gain===undefined){
        // Disable the cable only. Keep any dormant knob and other hidden
        // controls, rather than dropping or reordering source records.
        out[target]=0
        topology=true
        continue
      }
      const level=Math.round(gain*unity)
      if(level>16000||gain>0&&level<1||!strip.noOutput&&target<to&&level===unity){
        plan.block('Choose a distinguishable send level or set the level to zero for a sidechain.')
        return
      }
      if(!out[target])topology=true
      out[target]=1
      if(at!==undefined)plan.edit(main).setInt32(at,level,true)
      else added.push({target:key,gain:level})
    }
    plan.replace(field,out)
  }
  if(topology&&!acyclic(plan,max)){
    plan.block('The original mixer has an unknown cable or a possible feedback path.')
    return
  }
  if(added.length){
    // Changed bypass, fader and EQ controls may share the same E225.
    const previous=plan.current(main),out=new Uint8Array(previous.length+added.length*12)
    out.set(previous)
    const data=viewOf(out)
    for(const [i,control] of added.entries()){
      const at=previous.length+12*i
      data.setUint32(at+4,control.target,true)
      data.setInt32(at+8,control.gain,true)
    }
    plan.replace(main,out)
  }
  plan.support('Mixer outputs and send levels')
}
