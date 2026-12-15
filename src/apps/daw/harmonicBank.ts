import { spectrum } from './formatsAdditive'
import { exportNativeHarmonic, harmonicLayout, harmonicWord } from './formatsHarmonicEdit'
import { harmonicArticulators, partSpectra, type HarmonicArt } from './harmonicArt'
import { type AdditiveSettings, type AdditiveOrigin } from './model'
import { type SpectralImage } from './spectralImage'

type Image=Omit<SpectralImage,'name'|'source'|'pixels'>
export type HarmonicLayer={
  light:boolean;slot:0|1;dual:boolean;shift:number;v:Float64Array;tags:number[]
  art:HarmonicArt[];maps?:ReturnType<typeof partSpectra>;options:number[]
  image?:Image;levels?:number[];phases?:number[];custom?:Float32Array
}
type Bank={layers:HarmonicLayer[];origin:AdditiveOrigin}
const bankCache=new WeakMap<AdditiveSettings,Bank>()
export function harmonicBank(s:AdditiveSettings):Bank|undefined{
  const src=s.origin
  if(!src)return
  const from=bankCache.get(s)
  if(from?.origin===src)return from
  const layout=harmonicLayout(s)
  if(!layout||!exportNativeHarmonic(s))return
  const light=src.kind==='Harmless'
  const layers:HarmonicLayer[]=[]
  for(const [index,part] of s.parts.entries()) {
    const record=layout.trace.parts[index]
    const slot=record?.slot===1?1:0
    const v=new Float64Array(825),tags:number[]=[],options:number[]=[]
    v[772]=v[773]=v[774]=256
    v[782]=500
    v[783]=v[784]=v[787]=1000
    let custom:Float32Array|undefined
    if(record){
      for(let i=0;i<95;i++)v[i]=record.part.getInt32(i*4,true)
      for(let i=0;i<17;i++)options.push(record.part.getInt32(record.settings+i*4,true))
    }else if(light){
      const data=new DataView(layout.bytes.buffer,layout.bytes.byteOffset,layout.bytes.byteLength)
      for(let i=0;i<106;i++)v[i]=data.getInt32(4+i*4,true)
      if(data.getInt32(0,true)<9)v[104]=0
      if(data.byteLength>=4628&&data.getInt32(432,true)===524){
        custom=new Float32Array(1048)
        for(let i=0;i<1048;i++){
          const raw=data.getFloat32(436+i*4,true)
          custom[i]=Number.isFinite(raw)?Math.max(-8,Math.min(8,raw)):0
        }
      }
    }else return
    for(const {spec} of layout.fields.values())if(spec.slot===-1||spec.slot===slot){
      const n=spec.slot===1?spec.tag-386:spec.tag
      v[n]=harmonicWord(s,spec.tag)
      tags.push(n)
    }
    const layer:HarmonicLayer={light,slot,dual:s.parts.length===2,shift:layout.tone.shift,v,tags,
      art:record?harmonicArticulators(record):[],maps:record?partSpectra(record,256):undefined,options,custom}
    if(part.image?.pixels){
      const {pixels:_pixels,name:_name,source:_source,...image}=part.image
      layer.image=image;layer.levels=part.amplitudes;layer.phases=part.phases
    }
    layers.push(layer)
  }
  const bank={layers,origin:src}
  bankCache.set(s,bank)
  return bank
}

// Decode the built-in timbres once on the control thread, including the
// relative phases of odd and even partials.
export const lightTimbres=Array.from({length:11},(_,i)=>{
  const out=new Float32Array(512)
  for(let j=0;j<256;j++){
    const [a,p]=spectrum(i,j+1)
    out[j]=a;out[256+j]=p+.5
  }
  return out
})
export function harmonicTail(s:AdditiveSettings,releaseVelocity=.5){
  const layer=harmonicBank(s)?.layers[0]
  if(!layer?.light)return Math.max(...s.parts.map(x=>x.release))
  const sensitivity=layer.v[30]!>=.5?Math.max(0,2*(1-releaseVelocity)):1
  return Math.max(.06,Math.min(10,.018+.048*101**(layer.v[28]!/1000)*sensitivity))
}
