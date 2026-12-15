import { createDrumKit, drumLayer } from './drumKit'
import { makeChannel, type Channel } from './model'
import { dataUrl } from './persistence'
import { waveFile } from './waveAudio'
import { modify, sliceWave, type Span, type Wave } from './waveData'
import { slices } from './waveSlices'

export function sliceAudio(wave:Wave,selection:Span,soften:boolean) {
  const audio=sliceWave({wave,selection})
  return soften?modify({wave:audio,selection:[0,0]},'declick').wave:audio
}

// Build the new instruments off-project so a failed import leaves the rack
// untouched. Each slice is self-contained and only encoded once.
export async function sliceKits(wave:Wave,cuts:number[],stem:string,insert:number,soften:boolean) {
  const parts=slices(wave,cuts)
  const kits:Channel[]=[]
  for(let first=0;first<parts.length;first+=32) {
    const suffix=' · Slices'+(parts.length>32?' '+(kits.length+1):'')
    const channel=makeChannel('sample',stem.slice(0,160-suffix.length)+suffix,insert)
    channel.attack=0
    channel.release=.045
    const drum=createDrumKit()
    channel.drum=drum
    for(const [index,pad] of drum.pads.entries()) {
      const n=first+index
      const range=parts[n]
      pad.pitch=60+index
      pad.tune=0
      pad.cut=pad.cutBy=0
      pad.layers=[]
      pad.name=''
      if(!range)continue
      const audio=sliceAudio(wave,range,soften)
      const label=String(n+1).padStart(2,'0')
      pad.name='Slice '+label
      const layer=drumLayer('sample')
      layer.source=stem.slice(0,238)+' - '+label+'.wav'
      layer.duration=audio.left.length/audio.rate
      layer.sample=await dataUrl(waveFile(audio))
      const count=Math.min(512,audio.left.length)
      layer.peaks=Array.from({length:count},(_,i)=>{
        const a=Math.floor(i*audio.left.length/count)
        const b=Math.floor((i+1)*audio.left.length/count)
        let max=0
        for(let k=a;k<b;k++)max=Math.max(max,Math.abs(audio.left[k]!),Math.abs(audio.right[k]!))
        return Math.round(Math.min(1,max)*1000)/1000
      })
      pad.layers.push(layer)
    }
    kits.push(channel)
  }
  return kits
}
