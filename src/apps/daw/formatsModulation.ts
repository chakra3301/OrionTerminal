import type { Channel } from './model'
import { hasModPanel, initialModulation, mirrorVolume, modAt, oscDials } from './oscControls'
import { writeOsc3 } from './formatsOsc3'

const clamp=(x:number,min:number,max:number)=>Math.min(max,Math.max(min,x))

// Modern 3x Osc keeps a private copy of all five sampler records.
// Older revisions and the regular Sampler keep the same words in
// repeated envelope events and the final three filter dials in levels.
function readRecord(d:DataView,offset:number,row:number,bank:number[]){
  if(d.byteLength<offset+56)return
  for(let i=0;i<17&&offset+4*i+4<=d.byteLength;i++){
    const at=modAt(row,i)
    const raw=d.getInt32(offset+i*4,true)
    const dial=oscDials.get(23+at)
    bank[at]=i===1?(raw?-1:0):dial?clamp(raw,dial.min,dial.max):clamp(raw,-65536,65536)
  }
  if(d.byteLength-offset===56){
    // Early instruments used shape flags before adding the tension knobs.
    const at=modAt(row,0),flags=bank[at]!
    bank[at]=flags&~(8|16|64)
    bank[at+14]=flags&8?-101:0
    bank[at+15]=flags&64?-101:0
    bank[at+16]=flags&16?-101:0
  }
}

export function readModulation(channel:Channel,bpm:number,embedded?:DataView,
  rows?:DataView[],levels?:DataView){
  if(!hasModPanel(channel))return
  const osc=channel.voice==='osc3'
  const bank=initialModulation()
  const modern=osc&&embedded?.byteLength===460&&embedded.getInt32(0,true)===14
  if(modern){
    for(let row=0;row<5;row++)readRecord(embedded,96+row*68,row,bank)
    for(let i=0;i<6;i++)bank[85+i]=clamp(embedded.getInt32(436+4*i,true),-65536,65536)
  }else{
    rows?.slice(0,5).forEach((view,i)=>readRecord(view,0,i,bank))
    if(levels&&levels.byteLength>=24){
      bank[87]=levels.getInt32(12,true)
      bank[88]=levels.getInt32(16,true)
      bank[90]=levels.getInt32(20,true)
    }
  }
  bank[87]=clamp(bank[87]!,0,256)
  bank[88]=clamp(bank[88]!,0,256)
  bank[90]=clamp(bank[90]!,0,7)
  // Ignore dormant default blocks so old imports and plain sample clips
  // stay on the lightweight playback path.
  if(!modern&&bank[87]===256&&!bank[88]&&!bank[90]&&![0,1,2,3,4].some(row=>
    bank[modAt(row,11)]||row>0&&bank[modAt(row,1)]&&(row!==1||
      bank[17]!&1||bank[19]!>100||bank[31]||bank[32]||bank[33])))return
  channel.modulation=bank
  if(bank[18])mirrorVolume(channel,bpm)
}

export function writeOscState(c:Channel){
  const header=writeOsc3(c.osc3)
  if(!c.modulation)return header
  const bytes=new Uint8Array(460)
  bytes.set(header)
  bytes[0]=14
  bytes[92]=Number(c.osc3?.highQuality??true)
  const data=new DataView(bytes.buffer)
  c.modulation.forEach((v,i)=>data.setInt32(96+4*i,v,true))
  return bytes
}

export function writeModRows(bank:number[],emit:(data:Uint8Array)=>void){
  for(let i=0;i<5;i++){
    const row=new Uint8Array(68)
    const data=new DataView(row.buffer)
    for(let field=0;field<17;field++)data.setInt32(field*4,bank[modAt(i,field)]!,true)
    emit(row)
  }
}
