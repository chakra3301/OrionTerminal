import { defaultFmFx, fxControls, type FmFx } from './fmFx'

// The three echoes are packed 23-byte records. The byte before the
// enable bit is a separate switch that we retain unchanged on source edits.
function each(v:number,fx:FmFx,before:FmFx|undefined,
  visit:(at:number,width:number,obj:Record<string,number>,key:string,lo:number,hi:number)=>void){
  function fields(base:number,obj:Record<string,number>,old:Record<string,number>|undefined,
    spec:(typeof fxControls)[keyof typeof fxControls],offsets?:number[]){
    spec.forEach(([key,,lo,hi],i)=>{
      if(old&&old[key]===obj[key])return
      const off=offsets?.[i]??4*i
      visit(base+off,offsets&&hi===1?1:4,obj,key,lo,hi)
    })
  }
  fields(724,fx.chorus,before?.chorus,fxControls.chorus)
  const start=({5:966,6:967,7:968,12:968,13:969,14:970,15:974,17:974,18:977} as Record<number,number>)[v]??978
  for(let j=0;j<3;j++)fields(start+23*j,fx.delay[j]!,before?.delay[j],fxControls.delay,[0,4,8,12,16,20,22])
  if(v>=12)fields(start+69,fx.reverb,before?.reverb,fxControls.reverb,[0,4,8,12,16,20,24,28,32,36])
}
export function readSytrusFx(v:number,view:DataView) {
  const fx=defaultFmFx()
  each(v,fx,undefined,(at,width,obj,key,lo,hi)=>{
    const n=width===1?view.getUint8(at):view.getInt32(at,true)
    obj[key]=Math.max(lo,Math.min(hi,n))
  })
  return fx
}
export function writeSytrusFx(v:number,view:DataView,fx:FmFx,before?:FmFx) {
  if(v<12&&before&&fxControls.reverb.some(([key])=>fx.reverb[key]!==before.reverb[key]))return false
  each(v,fx,before,(at,width,obj,key)=>{
    if(width===1)view.setUint8(at,obj[key]!)
    else view.setInt32(at,obj[key]!,true)
  })
  return true
}
