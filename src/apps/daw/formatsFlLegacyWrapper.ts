import { legacyWrapperDials } from './unitWrapper'
import { oldFloatDials, readLegacy, readCompressor } from './formatsLegacyEffects'
import { studioKeys, studioSpecs } from './fxStudio'
import type { Effect } from './model'

// Little-endian VST2 identifiers as stored in E213. Names and counts are
// required too. Bass Boost and Center even share an identifier.
const banks=[
  ['Fruity Fast LP','PLFF',2,'fastlp'],
  ['Fruity Free Filter','tFFF',4,'free'],
  ['Fruity Filter','tlFF',6,'filter'],
  ['Fruity Balance','laBF',2,'balance'],
  ['Fruity Mute 2','peoP',2,'mute2'],
  ['Fruity Bass Boost','CDnF',2,'bassboost'],
  ['Fruity Center','CDnF',1,'center'],
  ['Fruity Phase Inverter','IHPF',1,'phase'],
  ['Fruity Flanger','0AMS',12,'flanger'],
  ['Fruity Phaser','x413',9,'flphaser'],
  ['Fruity Compressor','CFfU',6,'compressor'],
  ['Fruity Chorus','CURF',12,'chorus'],
  ['Fruity Reeverb','eRfU',10,'reverb'],
] as const
type Kind=typeof banks[number][3]
export const legacyWrapped=new WeakMap<Effect,Kind>()
const apply=(type:Effect['type'],params:Record<string,number>):Effect=>({type,params,mix:1,amount:.5,enabled:true})

// Convert only bounded, named first-party float banks into stock DSP.
// The offsets and units differ from the later integer plugin formats.
function convert(kind:Kind,name:string,x:number[]):Effect|undefined {
  const n=(index:number,scale=1024)=>Math.round(scale*x[index]!)
  const floats=()=>new DataView(new Float32Array(x).buffer)
  switch(kind){
    case 'fastlp':case 'filter':case 'mute2':case 'bassboost':case 'flanger':case 'flphaser':{
      const params:Record<string,number>={}
      studioKeys[kind].slice(0,x.length).forEach((key,i)=>{params[key]=n(i,studioSpecs[kind][key]!.max)})
      if(kind==='filter')params.center=0
      return apply(kind,params)
    }
    case 'free':{
      const state=oldFloatDials(floats(),[1024,1024,1024,1024])
      if(!state)return
      state.setInt32(4,100+100*Math.min(6,Math.floor(7*x[0]!)),true)
      return readLegacy(name,state)
    }
    case 'balance':return apply('balance',{pan:(n(0,256)-128)/128,volume:n(1,320)/256})
    case 'phase':{
      const level=x[0]!>=.5?-12800:12800
      return apply('stereoshaper',{ll:level,rr:level})
    }
    case 'center':return apply('center',{remove:n(0,1)})
    case 'compressor':return readCompressor(floats())
    case 'chorus':case 'reverb':return readLegacy(name,floats())
  }
}
export function legacyWrapperEffect(bytes:DataView) {
  const bank=legacyWrapperDials(bytes)
  if(!bank)return
  const match=banks.find(([name,id,count])=>name===bank.name&&id===bank.id&&count===bank.dials.length)
  if(!match)return
  const effect=convert(match[3],bank.name,bank.dials)
  if(effect)legacyWrapped.set(effect,match[3])
  return effect
}
