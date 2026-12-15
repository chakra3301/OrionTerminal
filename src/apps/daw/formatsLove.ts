import { zlibSync } from 'fflate'
import { philterFields as destinations, studioSpecs, studioValue } from './fxStudio'
import { inflatePatch } from './formatsInflate'
import { clamp, type Effect } from './model'

type Curve=NonNullable<Effect['curve']>
const knobs=['Env','Cutoff','Res','Low','Band','High','Amp','Mix','Pan','Volume','Input','Send','Mode','Type']
const flags=['Alt','Enabled','Shape']
const oscillator=['Speed','Tension','Skew','Phase']
const modNames=['X','Y','Input']
const center=(d:number)=>d===0||d===2||d===3?.5:1
const revLengths=new Map([[2,60],[5,60],[6,60],[0xa0003,61],[0xb0003,62],[0xc0003,62]])
const finite=(v:number,min:number,max:number)=>Number.isFinite(v)&&v>=min&&v<=max

// A state has eight banks. Each bank contains a waveshaper followed by
// eight modulation destinations. Every destination has ten pattern slots,
// a free LFO and three source maps. Old curves use single precision.
export function readLovePhilter(input:DataView):Effect|undefined {
  if(input.byteLength<12||input.byteLength>256*1024)return
  const v=input.getUint32(0,true)
  const skip=revLengths.get(v)
  if(!skip)return
  try {
    const d=inflatePatch(new Uint8Array(input.buffer,input.byteOffset,input.byteLength))
    if(!d)return
    const word=(n:number)=>d.getInt32(n,true)
    let pos=skip
    // Field controls are independent of the optional preset comment.
    // Skip the rich text / UTF-16 section without retaining or decoding it.
    if(v<=5)pos+=4+d.getUint32(pos,true)
    else {
      const len=d.getUint8(pos++)
      pos+=len===255?2+d.getUint16(pos,true)*2:len*2
    }
    const params:Record<string,number>={}
    const set=(key:string,value:number)=>{
      const spec=studioSpecs.lovephilter[key]!
      if(!finite(value,spec.min,spec.max))throw new Error('Invalid filter control.')
      params[key]=value
    }
    set('level',word(0))
    set('lfoAmount',word(4))
    set('follower',word(8))
    set('followerAttack',word(12))
    set('followerRelease',word(16))
    set('pattern',word(20)-1)
    set('localX',word(24))
    set('localY',word(28))
    set('sampling',word(48))
    const maps:NonNullable<Effect['maps']>={}
    function map(key:string,kind:number,period?:string,constant?:number) {
      const rev=word(pos+4),n=word(pos+8)
      if(word(pos)!==kind||rev<1||rev>3||n<1||n>2048)throw new Error('Invalid filter map.')
      const size=rev===1?16:24
      pos+=12
      const points:Curve=[]
      let length=0
      for(let i=0;i<n;i++,pos+=size) {
        const dx=size===16?d!.getFloat32(pos,true):d!.getFloat64(pos,true)
        const y=size===16?d!.getFloat32(pos+4,true):d!.getFloat64(pos+8,true)
        const tension=d!.getFloat32(pos+size-8,true),shape=d!.getUint8(pos+size-4)
        if(!finite(dx,0,64)||!finite(y,0,1)||!finite(tension,-1,1)||shape>12)throw new Error('Invalid filter point.')
        length+=dx
        points.push({x:length,y,tension,shape})
      }
      pos+=20
      if(n<2||length<=0||length>64||!key||constant!==undefined&&points.every(p=>p.y===constant))return
      if(period)set(period,length)
      for(const p of points)p.x/=length
      maps[key]=points
    }
    for(let i=0;i<8;i++) {
      const bank='b'+i
      for(const key of knobs){set(bank+key,word(pos));pos+=4}
      for(const key of flags)set(bank+key,d.getUint8(pos++))
      map(bank+'Shape',3)
      set(bank+'Bipolar',d.getUint8(pos++))
      destinations.forEach((dest,j)=>{
        const name=bank+dest
        pos+=16
        for(let slot=0;slot<10;slot++) {
          map(name+slot,1,name+'Length'+slot)
          pos+=16
        }
        map(name+'LFO',2,name+'Period')
        oscillator.forEach((suffix,k)=>set(name+suffix,word(pos+4*k)))
        pos+=v===2?16:20
        for(const suffix of modNames)map(name+suffix,3,undefined,center(j))
      })
    }
    if(d.byteLength!==pos+(v===0xc0003?1:0))return
    return {type:'lovephilter',enabled:true,mix:1,amount:.5,params,maps}
  } catch {return}
}

const flat=(y:number):Curve=>[{x:0,y,shape:0,tension:0},{x:1,y,shape:0,tension:0}]
const straight:Curve=[{x:0,y:0,shape:0,tension:0},{x:1,y:1,shape:0,tension:0}]
const inactive:Curve=[{x:0,y:1,shape:0,tension:0}]

// Rebuild a v6 stream using supported controls and neutral editor state.
// Synthesis avoids carrying unknown data or preset descriptions forward.
export function writeLovePhilter(fx:Effect) {
  const storage=new Uint8Array(256*1024)
  const d=new DataView(storage.buffer)
  const setting=(key:string)=>studioValue('lovephilter',fx.params,key)
  let pos=0
  const ints=(...vals:number[])=>{for(const n of vals){d.setInt32(pos,Math.round(n),true);pos+=4}}
  const float=(v:number)=>{d.setFloat32(pos,v,true);pos+=4}
  const map=(kind:number,curve:Curve,length=1)=>{
    const loops=kind!==3&&curve.length>1
    ints(kind,3,curve.length)
    let last=0
    for(const p of curve) {
      d.setFloat64(pos,(p.x-last)*length,true)
      d.setFloat64(pos+8,p.y,true)
      pos+=16
      float(p.tension)
      ints(p.shape)
      last=p.x
    }
    if(loops)ints(1,-1,-1,0,curve.length-1)
    else if(kind===3)ints(0,-1,-1,-1,-1)
    else ints(1,0,-1,-1,-1)
  }
  ints(setting('level'),setting('lfoAmount'),setting('follower'),setting('followerAttack'),
    setting('followerRelease'),1+setting('pattern'),setting('localX'),setting('localY'),0,0,-1,0,setting('sampling'))
  storage.set([1,0,1,0,0,0,0,0,0],pos)
  pos+=9
  for(let i=0;i<8;i++) {
    const bank='b'+i
    for(const key of knobs)ints(setting(bank+key))
    for(const key of flags)storage[pos++]=setting(bank+key)
    map(3,fx.maps?.[bank+'Shape']??straight)
    storage[pos++]=setting(bank+'Bipolar')
    destinations.forEach((dest,j)=>{
      const name=bank+dest
      ints(1)
      float(center(j)===.5?0:1)
      float(1);float(1)
      for(let slot=0;slot<10;slot++) {
        const period=setting(name+'Length'+slot)
        const values=period>0?fx.maps?.[name+slot]:undefined
        map(1,values??inactive,clamp(period,1/1024,64))
        ints(128,128,0,128)
      }
      map(2,fx.maps?.[name+'LFO']??inactive,clamp(setting(name+'Period'),1/1024,64))
      ints(...oscillator.map(suffix=>setting(name+suffix)),0)
      for(const suffix of modNames)map(3,fx.maps?.[name+suffix]??flat(center(j)))
    })
  }
  const packed=zlibSync(storage.subarray(0,pos))
  const out=new Uint8Array(4+packed.length)
  out[0]=6
  out.set(packed,4)
  return out
}
