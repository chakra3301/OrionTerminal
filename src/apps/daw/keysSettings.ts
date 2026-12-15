export interface KeysPatch { name:string; values:number[] }
export type KeysParameter=`piano${number}`
export const keyNames=['Decay','Release','Hardness','Velocity to hardness','Muffle','Velocity to muffle',
  'Sensitivity','Stereo','Tune','Detune','Stretch','Treble','Pan / Tremolo','LFO','Overdrive']
export const keyBanks=['Grand Piano','mda Piano','Rhodes (mda ePiano)','Roto Organ']
export const isKeysParameter=(key:string):key is KeysParameter=>/^piano(?:\d|1[0-4])$/.test(key)
export const keysIndex=(key:KeysParameter)=>Number(key.slice(5))
export const keysBank=(name:string)=>name==='Piano'?'mda Piano':name==='Rhodes'?'Rhodes (mda ePiano)':name

// State words use mixed units, while host automation is always normalized.
const domains=[
  [-1000,1000],[-1000,1000],[-1000,1000],[-1000,1000],[0,1000],[0,2000],
  [-1000,1000],[0,2000],[-100,100],[0,500],[-500,500],[-1000,1000],
  [-1000,1000],[0,65536],[0,1000],
] as const
export function keysUnits(i:number,position:number){
  const [low,high]=domains[i]!
  return Math.round(low+(high-low)*position)
}
export function keysPosition(i:number,value:number){
  const [low,high]=domains[i]!
  return (value-low)/(high-low)
}

export function defaultKeys(name=keyBanks[0]!):KeysPatch {
  const bank=keysBank(name)
  const raw=bank===keyBanks[1]?[0,0,0,-1000,784,502,-248,1000,0,123,0,0,0,0,0]:
    bank===keyBanks[2]?[0,0,0,0,200,1300,-500,1000,0,123,-500,0,-600,42598,0]:
    bank===keyBanks[3]?[-1000,0,-800,-800,875,502,-248,1000,0,50,0,0,0,0,0]:
    [-1000,250,0,-1000,0,1000,-500,0,0,123,0,0,0,0,0]
  return {name,values:raw.map((v,i)=>keysPosition(i,v))}
}

export function readKeys(bytes:Uint8Array):KeysPatch|undefined {
  if(bytes.length<66||bytes.length!==65+bytes[4]!)return
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  if(data.getUint32(0,true)!==1)return
  const offset=5+bytes[4]!
  let name:string
  try{name=new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(5,offset))}catch{return}
  if(!name.trim()||/[\x00-\x1f]/.test(name))return
  const values=domains.map((_,i)=>keysPosition(i,data.getInt32(offset+4*i,true)))
  if(values.some(x=>x<0||x>1))return
  return {name,values}
}

export function writeKeys(p:KeysPatch=defaultKeys()):Uint8Array {
  const name=new TextEncoder().encode(p.name)
  if(name.length>255||!p.name.trim()||/[\x00-\x1f]/.test(p.name)||p.values.length!==domains.length
      ||p.values.some(x=>!Number.isFinite(x)||x<0||x>1))throw new Error('Invalid FL Keys patch.')
  const bytes=new Uint8Array(65+name.length)
  const data=new DataView(bytes.buffer)
  data.setUint32(0,1,true)
  bytes[4]=name.length
  bytes.set(name,5)
  domains.forEach((_,i)=>data.setInt32(5+name.length+4*i,keysUnits(i,p.values[i]!),true))
  return bytes
}
