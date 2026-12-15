import { clamp, type Effect } from './model'

export type Impulse=NonNullable<Effect['impulse']>
const rate=44100
export const impulseFrames=44100*8
const check=(ok:boolean)=>{
  if(!ok)throw new Error('Choose a mono or stereo PCM WAV or AIFF impulse, up to eight seconds.')
}

// Parse uncompressed files before decoding. This also handles AIFF in hosts
// whose decodeAudioData only accepts WAV, without allocating for a bogus size.
export function readImpulse(bytes:ArrayBuffer) {
  const data=new DataView(bytes)
  const tag=(at:number)=>String.fromCharCode(data.getUint8(at),data.getUint8(at+1),data.getUint8(at+2),data.getUint8(at+3))
  check(bytes.byteLength>=32&&bytes.byteLength<=32*1048576)
  const wav=tag(0)==='RIFF'&&tag(8)==='WAVE'
  const aif=tag(0)==='FORM'&&['AIFF','AIFC'].includes(tag(8))
  check(wav||aif)
  let little=wav,channels=0,frequency=0,bits=0,floating=false,offset=0,length=0,count=0
  const stop=data.getUint32(4,wav)+8
  check(stop<=bytes.byteLength)
  for(let at=12;at+8<=stop;){
    const kind=tag(at),size=data.getUint32(at+4,wav)
    const p=at+8
    check(p+size<=stop)
    if(kind==='fmt '&&wav){
      check(size>=16)
      let format=data.getUint16(p,true)
      if(format===65534&&size>=40)format=data.getUint16(p+24,true)
      check(format===1||format===3)
      floating=format===3
      channels=data.getUint16(p+2,true)
      frequency=data.getUint32(p+4,true)
      bits=data.getUint16(p+14,true)
    }else if(kind==='COMM'&&aif){
      check(size>=(tag(8)==='AIFC'?22:18))
      channels=data.getUint16(p)
      count=data.getUint32(p+2)
      bits=data.getUint16(p+6)
      const rateExp=data.getUint16(p+8)-16383-31
      frequency=Math.round((data.getUint32(p+10)+data.getUint32(p+14)/2**32)*2**rateExp)
      const type=tag(8)==='AIFC'?tag(p+18).toLowerCase():'none'
      check(['none','twos','sowt','fl32','fl64'].includes(type))
      little=type==='sowt'
      floating=type.startsWith('fl')
    }else if(kind==='data'&&wav){offset=p;length=size}
    else if(kind==='SSND'&&aif){
      check(size>=8)
      const skip=8+data.getUint32(p)
      offset=p+skip
      length=size-skip
    }
    at=p+size+(size%2)
  }
  check((channels===1||channels===2)&&frequency>=8000&&frequency<=192000&&length>0&&
    (floating?[32,64]:[8,16,24,32]).includes(bits))
  const width=bits/8,frames=Math.floor(length/(width*channels))
  check(frames>0&&frames<=frequency*8&&(!count||count===frames))
  const left=new Float32Array(frames),right=new Float32Array(frames)
  const sample=(p:number)=>{
    if(floating)return bits===32?data.getFloat32(p,little):data.getFloat64(p,little)
    if(bits===8)return (wav?data.getUint8(p)-128:data.getInt8(p))/128
    if(bits===16)return data.getInt16(p,little)/32768
    if(bits===24) {
      const high=data.getInt8(p+(little?2:0))
      return (high*65536+data.getUint16(p+(little?0:1),little))/8388608
    }
    return data.getInt32(p,little)/2147483648
  }
  let peak=0
  for(let i=0;i<frames;i++) {
    const at=offset+i*width*channels
    left[i]=sample(at);right[i]=channels===2?sample(at+width):left[i]!
    peak=Math.max(peak,Math.abs(left[i]!),Math.abs(right[i]!))
  }
  if(!Number.isFinite(peak)||peak<1e-9)throw new Error('The impulse is silent or contains invalid samples.')
  return {left,right,frequency,frames,peak}
}

export function storeImpulse(name:string,left:Float32Array,right:Float32Array):Impulse {
  check(left.length===right.length&&left.length>0&&left.length<=impulseFrames)
  let peak=0
  for(let i=0;i<left.length;i++)peak=Math.max(peak,Math.abs(left[i]!),Math.abs(right[i]!))
  check(Number.isFinite(peak)&&peak>0)
  const data=new DataView(new ArrayBuffer(left.length*4))
  for(let i=0;i<left.length;i++){
    data.setInt16(i*4,Math.round(left[i]!/peak*32767),true)
    data.setInt16(i*4+2,Math.round(right[i]!/peak*32767),true)
  }
  const bytes=new Uint8Array(data.buffer)
  let raw=''
  for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return {name:name.slice(0,180),frames:left.length,pcm:btoa(raw)}
}

export function decodeImpulse(name:string,bytes:ArrayBuffer) {
  const {left,right,frames,frequency,peak}=readImpulse(bytes)
  const convert=(channel:Float32Array)=>{
    if(frequency===rate)return channel
    const data=new Float32Array(Math.max(1,Math.round(frames*rate/frequency)))
    resizeImpulse(channel,data,false)
    return data
  }
  return {impulse:storeImpulse(name,convert(left),convert(right)),peak:Math.min(64,peak)}
}

export async function importImpulseWithPeak(file:File) {
  check(file.size<=32*1048576)
  const {left,right,frames,frequency,peak}=readImpulse(await file.arrayBuffer())
  if(frequency===rate)return {impulse:storeImpulse(file.name,left,right),peak:Math.min(64,peak)}
  const ctx=new OfflineAudioContext(2,Math.max(1,Math.round(frames*rate/frequency)),rate)
  const buffer=ctx.createBuffer(2,frames,frequency)
  buffer.getChannelData(0).set(left)
  buffer.getChannelData(1).set(right)
  const node=ctx.createBufferSource()
  node.buffer=buffer
  node.connect(ctx.destination)
  node.start()
  const audio=await ctx.startRendering()
  return {impulse:storeImpulse(file.name,audio.getChannelData(0),audio.getChannelData(1)),peak:Math.min(64,peak)}
}

export async function importImpulse(file:File){return (await importImpulseWithPeak(file)).impulse}

export function impulseData(ir:Impulse) {
  const raw=atob(ir.pcm)
  const left=new Float32Array(ir.frames),right=new Float32Array(ir.frames)
  const sample=(at:number)=>((raw.charCodeAt(at)|raw.charCodeAt(at+1)<<8)<<16>>16)/32768
  for(let i=0;i<ir.frames;i++){
    left[i]=sample(4*i)
    right[i]=sample(4*i+2)
  }
  return [left,right] as const
}

export const roomTimes=[.64,1.83,3.75,.095]
export function impulseLength(ir:Impulse|undefined,space:number,time:number) {
  return clamp((ir?ir.frames/rate:roomTimes[space]!)*time,1/rate,8)
}

export function resizeImpulse(input:Float32Array,output:Float32Array,reverse:boolean) {
  let energy=0
  const scale=input.length/output.length
  for(let i=0;i<output.length;i++){
    const t=i*scale
    const j=Math.floor(t)
    let value=0
    if(scale>1){
      // Integrate the full footprint instead of skipping short reflections
      // that fall between sample positions when shrinking a response.
      const end=Math.min(input.length,(i+1)*scale)
      for(let k=j;k<end;k++)value+=input[k]!*(Math.min(end,k+1)-Math.max(t,k))
      value/=scale
    }else value=input[j]!+(t-j)*((input[j+1]??0)-input[j]!)
    output[reverse?output.length-1-i:i]=value
    energy+=value*value
  }
  return energy
}

// Explicit early reflections and independent decorrelated late fields. Normalize
// each side's energy so increasing decay does not also increase the wet level.
export function impulseSide(rate:number,decay:number,size:number,diffusion:number,side:number) {
  let seed=0x5a71
  const random=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/0x80000000-1
  }
  for(let i=0;i<side*177;i++) random()
  const data=new Float32Array(Math.ceil(rate*decay))
  const density=Math.max(1,Math.round(1+18*(1-diffusion)**2))
  for (let i=0;i<data.length;i++) {
    const spread=i/data.length
    if (i%density===0 || random()<spread*.48) {
      data[i]=random()*(1-spread)**3*Math.min(1,(i+1)/(rate*(.001+.027*size)))
    }
  }
  for(const ms of [2,5,11,17,29,38,56,73]) {
    const index=Math.round((.33+1.3*size)*ms*.001*rate*(1+side*.077))
    if(index<data.length) data[index]=Math.sign(random())*(1-index/data.length)**2*(1.8-diffusion)
  }
  let energy=0
  for (const v of data) energy+=v*v
  const level=.88/Math.sqrt(Math.max(1,energy))
  for (let i=0;i<data.length;i++) data[i]=data[i]!*level
  return data
}


export function validImpulsePath(path:unknown):path is string {
  return typeof path==='string'&&path.length>0&&path.length<=512&&
    !/[:\\%<>|"*?\u0000-\u001f\u007f\ufffd]/.test(path)&&
    path.split('/').every(part=>!!part&&!/[. ]$/.test(part))&&
    /\.(wav|aif|aiff|aifc|wv|mp3|flac)$/i.test(path)
}
