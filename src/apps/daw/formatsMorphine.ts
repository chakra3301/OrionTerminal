import { additivePart } from './additive'
import { Reader, safeName } from './formatsBinary'
import { clamp, type AdditivePart, type AdditiveSettings } from './model'
import { makeImage, packOffset, packPlanes } from './spectralImage'

type Frame={step:number;level:number;partials:Float32Array;detune:Float32Array;pan:number;power:number}
type Tone={frames:Frame[];steps:number;loop?:number;loopEnd?:number}
type Patch={name:string;additive?:AdditiveSettings;noise?:string;release:number}

function requireValue(ok:boolean) {
  if(!ok)throw new Error('Malformed Morphine state.')
}
class Chunk extends Reader {
  private readonly data:DataView
  constructor(b:Uint8Array){
    super(b)
    this.data=new DataView(b.buffer,b.byteOffset,b.length)
  }
  check(s:string){requireValue(this.tag()===s)}
  number(min=0,max=1){
    const value=this.data.getFloat32(this.bytes.length-this.remaining,true)
    this.take(4)
    requireValue(value>=min&&value<=max)
    return value
  }
  count(min:number,max:number){
    const n=this.dword(true)
    requireValue(n>=min&&n<=max)
    return n
  }
  chunk(tag:string) {
    const item=new Chunk(this.take(this.dword(true)))
    item.check(tag)
    return item
  }
  done(){requireValue(!this.remaining)}
}

// One byte of presence flags per eight partials. Pan and detuning use
// separate masks. Unassigned partials consume no floating-point values.
function vector(b:Chunk,min:number,store:boolean){
  const data=store?new Float32Array(128):undefined
  for(let i=0;i<128;i+=8){
    let mask=b.byte(),j=i
    while(mask){
      if(mask&1){
        const value=b.number(min)
        if(data)data[j]=value
      }
      j++
      mask>>>=1
    }
  }
  return data
}

function readTones(r:Chunk){
  const result:Tone[]=[]
  let total=0
  for(let generator=0;generator<4;generator++){
    const voice=r.chunk('0CVM'),zones=voice.chunk('0HZM')
    const count=zones.count(1,128)
    let low=0,nearest=Infinity
    let selected:Tone|undefined
    for(let z=0;z<count;z++){
      const high=low+zones.count(1,128)
      const distance=Math.max(0,low-60,61-high)
      const chosen=distance<nearest
      low=high
      const level=zones.number()
      const spectrum=zones.chunk('0PSM')
      const n=spectrum.count(1,2048)
      requireValue((total+=n)<=8192)
      let step=0
      const frames:Frame[]=[]
      for(let i=0;i<n;i++){
        const duration=spectrum.count(1,65536)
        const gain=spectrum.number()*level
        const bp=spectrum.chunk('0PBM')
        const partials=vector(bp,0,chosen)
        const pan=vector(bp,-1,chosen)
        const detune=vector(bp,-1,chosen)
        bp.done()
        if(partials&&pan&&detune){
          let p=0,power=0
          for(let k=0;k<128;k++){
            const weight=partials[k]!**2
            power+=weight
            p+=weight*pan[k]!
          }
          frames.push({step,level:gain,partials,detune,pan:power?p/power:0,power})
        }
        step+=duration
      }
      requireValue(spectrum.remaining===1060)
      spectrum.count(1060,1060)
      const loop=spectrum.dword(true),end=spectrum.dword(true),enabled=spectrum.dword(true)
      spectrum.take(20)
      const sensitivity=Array.from({length:128},()=>spectrum.number())
      for(let k=0;k<128;k++){
        const mask=spectrum.number()*(1-sensitivity[k]!*(1-100/128))
        for(const frame of frames)frame.partials[k]=frame.partials[k]!*mask*frame.level
      }
      spectrum.done()
      if(chosen){
        for(const frame of frames)frame.power=Math.hypot(...frame.partials)
        if(frames.some(f=>f.power>0)){
          selected={frames,steps:step,loop:enabled&&end>=loop&&loop<step?loop:undefined,loopEnd:Math.min(end,step)}
          nearest=distance
        }
      }
    }
    if(selected)result.push(selected)
    requireValue(low===128)
    zones.done()
    voice.count(28,28)
    voice.take(24)
    voice.done()
  }
  return result
}

// Resolve the sparse breakpoint sequence onto the additive editor's time
// grid. Limit the plane bytes to the input budget so a single, long-held
// frame cannot request an enormous image. The two controls are independent:
// tuning interpolates only between sounding endpoints.
function motionPart(t:Tone,name:string,budget:number) {
  const {frames,steps,loop,loopEnd}=t
  const peak=frames.reduce((a,b)=>a.power>=b.power?a:b)
  let height=1,pitch=false
  for(const frame of frames)for(let k=0;k<128;k++)if(frame.partials[k]) {
    height=Math.max(height,k+1)
    if(frame.detune[k])pitch=true
  }
  const width=Math.max(2,Math.min(2049,steps+1,Math.floor(budget/height/(pitch?3:1))))
  const image=makeImage(width,height,name,'native')
  const size=width*height
  const pixels=new Uint8Array(pitch?3*size:size)
  let i=0
  for(let x=0;x<width;x++) {
    const step=x*steps/(width-1)
    while(i+1<frames.length&&step>=frames[i+1]!.step)i++
    const a=frames[i]!,b=frames[i+1]??a
    const amount=a===b?0:clamp((step-a.step)/(b.step-a.step),0,1)
    for(let k=0;k<height;k++) {
      const at=x*height+k
      const first=a.partials[k]!,last=b.partials[k]!
      if(!first&&!last)continue
      const level=first+(last-first)*amount
      pixels[at]=Math.round(255*Math.sqrt(clamp(level/peak.power,0,1)))
      if(!pitch)continue
      const left=a.detune[k]!,right=b.detune[k]!
      const delta=first===0?right:last===0?left:left+(right-left)*amount
      packOffset(pixels,size+2*at,delta)
    }
  }
  // Native-style spectral planes apply 6 * 2^(2*(1-gain)) as an
  // exponent. Use a square-root encoding to preserve quiet harmonics.
  image.gain=1+Math.log2(3)/2
  image.level=Math.min(1,peak.power)
  image.duration=clamp(steps*.01,.01,300)
  image.pitch=pitch
  image.pixels=packPlanes(pixels)
  if(loop!==undefined&&loopEnd!==undefined) {
    image.start=loop/steps
    image.end=Math.max(loop+1,loopEnd)/steps
  } else if(frames.at(-1)!.power>0) {
    // A sustained last breakpoint holds until key release.
    image.start=1-.000001
  } else image.loop=0
  return additivePart(h=>clamp(peak.partials[h-1]!/peak.power,0,1),{
    image,pan:clamp(peak.pan,-1,1),attack:0,decay:.35,sustain:1,release:.24,phaseRandom:.15,
  })
}

// Retain an attack spectrum and the slower body in Orion's two additive
// parts. Measure time in hundredths of a second and scale the two banks
// together, so a quieter sustained spectrum retains its relative weight.
function fit(tones:Tone[],volume:number):AdditiveSettings {
  const initial=new Float64Array(64),body=new Float64Array(64)
  let power=0,attack=0,decay=0,pan=0
  for(const {frames,steps,loop} of tones){
    const top=frames.reduce((a,b)=>a.power>=b.power?a:b)
    const hold=loop??(top.step+(steps-top.step)*.55)
    let steady=frames[0]!
    for(const f of frames)if(f.step<=hold)steady=f
    for(let k=0;k<64;k++){
      const peak=top.partials[k]!,tail=steady.partials[k]!
      initial[k]=initial[k]!+Math.max(0,peak-tail)**2
      body[k]=body[k]!+tail*tail
    }
    const weight=top.power**2
    power+=weight
    pan+=weight*top.pan
    attack+=weight*top.step*.01
    decay+=weight*Math.max(.015,(hold-top.step)*.01)
  }
  const norm=Math.max(1,Math.sqrt(Math.max(...initial,...body)))
  const parts:AdditivePart[]=[]
  const common={attack:clamp(attack/power,0,8),pan:clamp(pan/power,-1,1),phaseRandom:.15}
  if(body.some(n=>n>0))parts.push(additivePart(h=>Math.sqrt(body[h-1]!)/norm,
    {...common,decay:.35,sustain:1,release:.25}))
  if(initial.some(n=>n>0))parts.push(additivePart(h=>Math.sqrt(initial[h-1]!)/norm,
    {...common,decay:clamp(decay/power,.015,12),sustain:0,release:.09}))
  return {parts,volume:Math.min(2,volume*norm)}
}

const ascii=(b:Uint8Array)=>safeName(new TextDecoder().decode(b),127)
export function readMorphine(bytes:Uint8Array,warnings:Set<string>):Patch|undefined {
  if(bytes.length<6500||bytes.length>4*1024*1024)return
  try {
    let r=new Chunk(bytes)
    if(r.tag()==='SSLF'){
      requireValue(r.dword(true)===r.remaining)
      r=new Chunk(r.take(r.remaining))
      r.check('0roM')
    } else requireValue(ascii(bytes.subarray(0,4))==='0roM')
    r.check('0RPM')
    const tones=readTones(r)
    r.chunk('0LMM')
    r.chunk('0DMM')
    const size=r.remaining
    if(![1456,1476].includes(size)||r.dword(true)!==size)return
    const volume=r.number()
    const params=r.take(r.remaining)
    const name=ascii(params.subarray(1192,1320))||'Morphine'
    if(!tones.length){
      const filename=ascii(params.subarray(164,1188))
      const noise=filename.split(/[\\/]/).at(-1)
      if(!noise||!/^([^<>:"|?*]+)\.wav$/i.test(noise))return
      warnings.add('Morphine noise presets require a matching WAV file. Relink the sample to hear it.')
      return {name,noise,release:.18}
    }
    if(tones.length<=2&&tones.some(t=>t.frames.length>2||t.frames.some(f=>f.detune.some(Boolean)||f.partials.subarray(64).some(Boolean)))){
      const parts=tones.map((tone,i)=>motionPart(tone,name+' '+(i+1),bytes.length/tones.length))
      const additive={parts,volume:volume*1.6/Math.sqrt(parts.length)}
      warnings.add('Morphine uses editable spectral images from the middle C zones. Breakpoint timing, loop positions and tuning are approximate. XY morphing, noise layers and effects are omitted.')
      return {name,additive,release:.24}
    }
    const additive=fit(tones,volume*1.6)
    if(!additive.parts.length)return
    warnings.add('Morphine uses approximate attack and body spectra near middle C. Dynamic morphs, partial tuning, noise layers and internal effects are omitted.')
    return {name,additive,release:Math.max(...additive.parts.map(part=>part.release))}
  } catch {return}
}
