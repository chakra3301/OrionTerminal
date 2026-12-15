import { clamp, type AutomationPoint as Point, type AutomationLfo } from './model'
import { curveKinds } from './formatsCurve'

type Wire={wire:DataView;min:number;max:number}

// The original automation clip layout stores 32-bit beat deltas and
// values. Later envelopes widened both fields but kept float tension.
export function envelopeRows(wire:DataView,offset=9) {
  const start=offset+12
  if(wire.byteLength<start||wire.getUint32(offset,true)!==(offset===9?4:5))return
  const version=wire.getUint32(offset+4,true),count=wire.getUint32(offset+8,true)
  const size=version===1?16:24
  const tail=start+count*size
  if(![1,2,3].includes(version)||tail>wire.byteLength)return
  return {version,count,size,tail,start}
}

export function decodeEnvelope({wire,min,max}:Wire,limit:number,beat:number,offset=9):Point[]{
  const info=envelopeRows(wire,offset)
  if(!info||!info.count||info.count>limit)return []
  const {count,start,version,size}=info
  const out: Point[] = []
  let step = 0
  for (let i=0; i<count; i++) {
    const at = start+size*i
    const length = (version===1?wire.getFloat32(at,true):wire.getFloat64(at,true))*beat
    const raw = version===1?wire.getFloat32(at+4,true):wire.getFloat64(at+8,true)
    const amount = wire.getFloat32(at+size-8,true)
    const kind = wire.getUint8(at+size-4)
    if (![length,raw,amount].every(Number.isFinite) || Math.abs(amount)>1 || length<0 || step+length>1_000_000) return []
    const next = clamp(min + (max-min)*raw,0,1)
    if (i) {
      // FL stores the incoming shape on the destination point. Orion stores
      // the outgoing shape on the start point.
      const previous=out.at(-1)!
      if(kind===2)previous.shape='hold'
      else if((kind||amount)&&kind<curveKinds.length){
        previous.shape=curveKinds[kind]
        previous.tension=amount
      }
    }
    step += length
    out.push({step,value:next})
    if (out.length > limit) return []
  }
  return out
}

// The second envelope controls modulation depth. The flag preceding the
// main envelope selects addition or multiplication, not LFO enablement.
export function decodeClipLfo({wire,min,max}:Wire,limit:number,beat:number,warning:(s:string)=>void,retain=false) {
  const main=envelopeRows(wire)
  if(!main)return
  const sub=envelopeRows(wire,main.tail+36)
  if(!sub||sub.tail+36>wire.byteLength)return
  const field=(n:number)=>wire.getInt32(sub.tail+n*4,true)
  const enabled=field(1)===-1
  const amount=wire.getInt32(4,true),speed=field(5),curve=field(6),skew=field(7),pulse=field(8)
  if(!retain&&!enabled&&amount===64&&(!speed||speed===45819)&&!curve&&!skew&&!pulse&&sub.count===1&&
    !wire.getUint8(8)&&wire.getFloat64(sub.start+8,true)===1&&sub.version!==1&&min===0&&max===1)return
  const points=decodeEnvelope({wire,min:0,max:1},limit,beat,main.tail+36)
  if(!points.length||![0,-1].includes(field(1))||wire.getUint8(8)>1||wire.getUint32(0,true)!==1||
    amount<0||amount>128||speed<0||speed>65536||min<0||min>1||max<0||max>1||min===max||
    [curve,skew,pulse].some(v=>Math.abs(v)>128)) {
    if(enabled)warning('The automation LFO uses an unsupported range. Only its base envelope was imported.')
    return
  }
  return {enabled,amount,speed,curve,skew,pulse,additive:!!wire.getUint8(8),min,max,points} satisfies AutomationLfo
}

export function lfoWords(lfo?:AutomationLfo){
  if(!lfo)return [0,0,0,0]
  if(!Number.isInteger(lfo.speed)||lfo.speed<0||lfo.speed>65536||
     !Number.isInteger(lfo.amount)||lfo.amount<0||lfo.amount>128||
     [lfo.curve,lfo.skew,lfo.pulse].some(x=>!Number.isInteger(x)||Math.abs(x)>128)||
     ![lfo.min,lfo.max].every(x=>x>=0&&x<=1)||lfo.min===lfo.max||!lfo.points.length||lfo.points.length>50000)
    throw new Error('The automation LFO is outside the supported range.')
  return [lfo.speed,lfo.curve,lfo.skew,lfo.pulse]
}
