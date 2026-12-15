import { defaultOgun, ogunPosition, ogunUnits, type OgunPatch } from './ogun'
import { ogunRoot, ogunX } from './ogunSpectrum'

// An independent, deterministic sound browser using the entire unsigned
// 32-bit range. Generation is local. No sample, preset bank or native plugin
// is read. Imported spectra stay in place until the user requests a tone.
export function autoTone(seed:number,magic=0):OgunPatch {
  if(!Number.isInteger(seed)||seed<0||seed>0xffffffff||!(magic>=0&&magic<=1))throw new Error('Invalid Orion tone number.')
  let state=seed
  const next=()=>{
    state=(state+0x9e3779b9)>>>0
    let n=Math.imul(state^(state>>>16),0x21f0aaad)
    n=Math.imul(n^(n>>>15),0x735a2d97)
    return ((n^(n>>>15))>>>0)/4294967296
  }
  const range=(a:number,b:number)=>a+Math.floor(next()*(1+b-a))
  const p=defaultOgun()
  p.auto={seed,magic}
  p.richness=range(8,13)
  const set=(i:number,n:number)=>p.values[i]=ogunPosition(i,n)
  set(3,range(40,410));set(4,range(0,420));set(5,range(330,810))
  set(6,range(5300,8250));set(7,range(3010,6900));set(8,range(-790,60))
  set(9,range(0,1000));set(10,range(1,9999));set(11,range(1,9999))
  set(12,range(1,4));set(13,range(65,128));set(14,range(12,74));set(15,range(0,255))
  set(16,range(0,92));set(17,range(158,248));set(18,range(5,94));set(19,range(0,2))
  const map=[0,0,0,0],decay=[0,.65,0,0],release=[0,.68,0,0]
  const base=1/ogunRoot(p.richness)
  const detune=next()**3*.42
  const tilt=next()*.86+.15
  const count=range(5,28)
  for(let i=1;i<=count;i++){
    const h=i===1?base:base*(i+detune*(next()-.5))
    const x=ogunX(h,true)
    const width=(.04+.2*next())/base
    const amount=i===1?1:(.2+.8*next())/i**tilt
    map.push(ogunX(h-width*base,true),0,0,0,x,amount,0,0,ogunX(h+width*base,true),0,0,0)
    decay.push(x,i===1?.8:next(),0,0)
    release.push(x,i===1?.65:next(),0,0)
  }
  for(const data of [map,decay,release])data.push(1,0,0,0)
  p.maps=[[0,.8,0,0,1,0,0,0],map,decay,release]
  p.envelope={attack:.002+.52*next()**4,decay:.22+next(),release:.13+1.5*next(),sustain:.22+.6*next(),level:1}
  return p
}

// Magic is a non-destructive performance macro. Bake the same adjustments
// into the native exchange timbre but keep editable values in Orion files.
export function autoTimbre(p:OgunPatch):OgunPatch {
  const magic=p.auto?.magic
  if(!magic)return p
  const values=p.values.slice()
  const add=(i:number,x:number)=>{
    values[i]=ogunPosition(i,ogunUnits(i,Math.max(0,Math.min(1,values[i]!+magic*x))))
  }
  add(3,-.37);add(5,.4);add(6,.11);add(7,.22);add(12,.33);add(13,.5);add(14,.27)
  return {...p,values,auto:{...p.auto!,magic:0}}
}
