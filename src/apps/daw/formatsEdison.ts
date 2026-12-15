import type { Effect } from './model'

type Cache=NonNullable<Effect['edison']>
const prefix='data:audio/wav;base64,'
const limit=96*1024*1024
const versions=[4,6,10,11,12,13]
const prefixBytes=(version:number)=>version===4?16:version===13?24:20
const tailBytes=(version:number)=>version===4?368:version===6?376:377
const encoder=(bytes:Uint8Array)=>{
  const parts:string[]=[]
  for(let i=0;i<bytes.length;i+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))))
  return parts.join('')
}
function decode(data:string){
  if(data.length%4)throw new Error('Incomplete Edison data.')
  const n=data.length/4*3-(data.endsWith('==')?2:data.endsWith('=')?1:0)
  const bytes=new Uint8Array(n)
  for(let i=0;i<data.length;i+=32768) {
    const block=atob(data.slice(i,i+32768))
    for(let j=0;j<block.length;j++)bytes[i/4*3+j]=block.charCodeAt(j)
  }
  return bytes
}

// Treat native editor sessions as data, including a possible external path in
// the footer. Never follow a path or invoke any editor action from a preset.
function waveInfo(bytes:Uint8Array) {
  const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
  if(bytes.length<44||bytes.length>limit||v.getUint32(0)!==0x52494646||v.getUint32(8)!==0x57415645||
    v.getUint32(4,true)!==bytes.length-8)return
  let block=0,rate=0,size=-1,chunks=0
  for(let pos=12;pos<bytes.length;) {
    if(++chunks>16384||pos+8>bytes.length)return
    const tag=v.getUint32(pos),length=v.getUint32(pos+4,true)
    const start=pos+8
    if(start+length>bytes.length)return
    if(tag===0x666d7420) {
      if(block||length<16)return
      const format=v.getUint16(start,true),channels=v.getUint16(start+2,true),bits=v.getUint16(start+14,true)
      rate=v.getUint32(start+4,true)
      block=v.getUint16(start+12,true)
      if(!(format===1&&[8,16,24,32].includes(bits)||format===3&&bits===32)||channels<1||channels>2||
        rate<8000||rate>384000||block!==channels*bits/8)return
    } else if(tag===0x64617461){
      if(size>=0)return
      size=length
    }
    pos=start+length+(length&1)
  }
  if(!block||size<0||size%block)return
  return {rate,frames:size/block}
}

export function validEdison(x:Cache) {
  return !!x&&typeof x.name==='string'&&x.name.length<=160&&
    typeof x.sample==='string'&&x.sample.length<=prefix.length+limit/3*4&&x.sample.startsWith(prefix+'UklGR')&&
    (x.version===undefined||versions.includes(x.version))&&
    (x.footer===undefined||typeof x.footer==='string'&&x.footer.length<=65536&&x.footer.length>=Math.ceil(tailBytes(x.version??13)/3)*4)
}

export function readEdison(view:DataView):Effect|undefined {
  if(view.byteLength<64||view.byteLength>limit+65536)return
  const tag=view.getUint16(0,true)
  const version=tag===3?view.getUint32(2,true):view.getUint32(0,true)
  if(!versions.includes(version)||tag!==3&&version>11||tag===3&&version<10)return
  const offset=prefixBytes(version)
  const n=view.getUint32(version===4?12:16,true)
  const end=offset+n
  if(offset===24&&view.getUint32(20,true)!==0||end+tailBytes(version)>view.byteLength||view.byteLength-end>49152)return
  const audio=new Uint8Array(view.buffer,view.byteOffset+offset,n)
  if(!waveInfo(audio))return
  const footer=new Uint8Array(view.buffer,view.byteOffset+end,view.byteLength-end)
  return {type:'edison',enabled:true,mix:1,amount:.5,edison:{name:'Edison',sample:prefix+encoder(audio),version,footer:encoder(footer)}}
}

// Decode the transport defaults of the v4/v6 factory presets only. Loading
// never arms recording or opens an input, even if the native flag was set.
export function edisonRecording(x?:Cache) {
  const fallback={mode:'play' as 'play'|'level'|'now',seconds:30,rolling:false,db:-36}
  if(!x?.footer||x.version!==4&&x.version!==6||!validEdison(x))return fallback
  try{
    const bytes=decode(x.footer)
    if(bytes.length!==tailBytes(x.version))return fallback
    const tail=new DataView(bytes.buffer)
    const trigger=tail.getUint32(356,true)
    const rolling=tail.getUint32(364,true)===3
    const level=tail.getFloat32(32,true)
    return {mode:trigger===2?'level' as const:trigger===1?'now' as const:'play' as const,
      seconds:rolling?180:30,rolling,db:level>0&&level<1?Math.max(-72,Math.min(-1,Math.round(20*Math.log10(level)))):-36}
  }catch{return fallback}
}

export function edisonSample(file:Uint8Array,name:string):Cache {
  const info=waveInfo(file)
  if(!info?.frames)throw new Error('Choose a nonempty PCM or float WAV up to 96 MiB.')
  return {name:name.slice(0,160),sample:prefix+encoder(file)}
}

export function edisonContent(x:Cache) {
  if(!validEdison(x))throw new Error('Invalid Edison buffer.')
  const bytes=decode(x.sample.slice(prefix.length))
  const info=waveInfo(bytes)
  if(!info)throw new Error('The stored Edison WAV is incomplete.')
  return {...info,bytes}
}

function blank() {
  const bytes=new Uint8Array(44)
  const view=new DataView(bytes.buffer)
  view.setUint32(0,0x52494646)
  view.setUint32(4,36,true)
  view.setUint32(8,0x57415645)
  view.setUint32(12,0x666d7420)
  view.setUint32(16,16,true)
  view.setUint16(20,3,true)
  view.setUint16(22,2,true)
  view.setUint32(24,44100,true)
  view.setUint32(28,44100*8,true)
  view.setUint16(32,8,true)
  view.setUint16(34,32,true)
  view.setUint32(36,0x64617461)
  return {bytes,rate:44100,frames:0}
}
function editorDefaults(rate:number,frames:number) {
  const data=new Uint8Array(377)
  const view=new DataView(data.buffer)
  view.setFloat64(1,-1,true)
  view.setFloat64(9,-1,true)
  view.setFloat64(25,Math.max(frames,90)/rate,true)
  view.setFloat32(33,.02,true)
  // Four empty native envelope records with no loop or sustain index.
  for(let at=37;at<357;at+=80) {
    view.setUint32(at,6,true)
    view.setUint32(at+4,3,true)
    view.setUint32(at+8,2,true)
    view.setFloat64(at+20,.5,true)
    view.setFloat64(at+36,2/rate,true)
    view.setFloat64(at+44,.5,true)
    data[at+59]=2
    data.fill(255,at+64,at+80)
  }
  view.setUint32(357,1,true)
  view.setUint32(365,5,true)
  view.setUint32(369,3,true)
  return data
}
export function writeEdison(fx:Effect) {
  const x=fx.edison
  const {bytes,rate,frames}=x?edisonContent(x):blank()
  const version=x?.version??13
  const offset=prefixBytes(version)
  const tail=x?.footer?decode(x.footer):editorDefaults(rate,frames).slice(version<10?1:0,version===4?369:undefined)
  if(tail.length<tailBytes(version))throw new Error('Invalid Edison editor data.')
  const result=new Uint8Array(offset+bytes.length+tail.length)
  const view=new DataView(result.buffer)
  if(version>=12){view.setUint16(0,3,true);view.setUint32(2,version,true)}
  else view.setUint32(0,version,true)
  view.setUint32(version===4?12:16,bytes.length,true)
  result.set(bytes,offset)
  result.set(tail,offset+bytes.length)
  return result
}
