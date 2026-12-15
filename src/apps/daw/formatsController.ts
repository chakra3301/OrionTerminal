import { isValidEffect, settings } from './fx'
import type { Effect } from './model'

export const peakKeys=['peakBase','peakAmount','peakTension','decay','lfoBase','lfoAmount','lfoTension','speed','shape','phase','mute','ramp']
const factors=[65536,128,128,1,65536,256,128,1,1,65536]
export const formulaKeys=['a','b','c']

// The early Formula Controller stores a length-prefixed RTF byte string.
// Retain that inert text for preset round-trips. Never load it in a viewer.
export function readController(type:'peak'|'formula',view:DataView):Effect|undefined {
  const params:Record<string,number>={}
  const effect:Effect={type,amount:.5,mix:1,enabled:true,params}
  if(type==='peak') {
    if(view.byteLength!==42)return
    peakKeys.forEach((key,i)=>params[key]=i<10?view.getInt32(4*i,true)/factors[i]!:view.getUint8(30+i))
  } else {
    if(view.byteLength<19||view.byteLength>133000)return
    const version=view.getUint32(0,true)
    if(version<1||version>4)return
    effect.formulaVersion=version
    formulaKeys.forEach((key,i)=>params[key]=view.getInt32(4+4*i,true)/65536)
    let at=16
    const text=(max:number,wide=false,long=false)=>{
      let n=long?255:view.getUint8(at++)
      if(n===255){n=view.getUint32(at,true);at+=4}
      if(n>max||at+n*(wide?2:1)>view.byteLength)throw new RangeError()
      let s=''
      for(let i=0;i<n;i++) {
        s+=String.fromCharCode(wide?view.getUint16(at,true):view.getUint8(at))
        at+=wide?2:1
      }
      return s
    }
    try {
      effect.formula=text(1024)
      effect.formulaInfo=text(65536,version===4,version<4)
      if(version>=2)effect.formulaPage=view.getUint8(at++)
      if(at!==view.byteLength)return
    } catch{return}
  }
  return isValidEffect(effect)?effect:undefined
}

export function writeController(fx:Effect) {
  const get=settings(fx)
  if(fx.type==='peak'){
    const bytes=new Uint8Array(42),view=new DataView(bytes.buffer)
    peakKeys.forEach((key,i)=>{
      if(i<10)view.setInt32(4*i,Math.round(get(key)*factors[i]!),true)
      else view.setUint8(30+i,Math.round(get(key)))
    })
    return bytes
  }
  const version=fx.formulaVersion??4
  const formula=fx.formula??'a+b+c'
  const info=fx.formulaInfo??''
  if(formula.length>1024||info.length>65536)throw new Error('Formula Controller text is too long for FL Studio.')
  const bytes=new Uint8Array(32+formula.length+2*info.length)
  const view=new DataView(bytes.buffer)
  view.setUint32(0,version,true)
  formulaKeys.forEach((key,i)=>view.setInt32(4+4*i,Math.round(get(key)*65536),true))
  let at=16
  const text=(s:string,wide=false,long=false)=>{
    if(!long)bytes[at++]=Math.min(255,s.length)
    if(long||s.length>=255){view.setUint32(at,s.length,true);at+=4}
    for(let i=0;i<s.length;i++){
      const ch=s.charCodeAt(i)
      if(wide){view.setUint16(at,ch,true);at+=2}
      else if(ch<=255)bytes[at++]=ch
      else throw new Error('Use ASCII characters in the controller expression.')
    }
  }
  text(formula)
  text(info,version===4,version<4)
  if(version>=2)bytes[at++]=fx.formulaPage??0
  return bytes.subarray(0,at)
}
