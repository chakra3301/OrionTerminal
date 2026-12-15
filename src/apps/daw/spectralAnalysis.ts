import { clamp } from './model'
import { makeImage, maxPixels, packOffset, packPlanes, type SpectralImage } from './spectralImage'
import { stereoFrame } from './waveFft'
import type { Wave } from './waveData'
import type { AudioJob } from './wavePitch'

const tau=2*Math.PI
const wrap=(phase:number)=>phase-Math.round(phase)
const logAmplitude=(n:number)=>Math.log(Math.max(n,1e-14))*.5

// Convert an audio clip to independently pitched, time-varying partials.
// Compare the phases on both sides of the stereo FFT, weighting by signal
// power. The two channels can be hard-panned or in antiphase.
export function* analyzeImage(wave:Wave,name:string,reference?:SpectralImage):AudioJob<SpectralImage> {
  const size=reference?.height===255?512:1024
  const height=size/2-1
  const frames=wave.left.length
  const duration=frames/wave.rate
  const width=reference?.width??Math.max(2,Math.ceil(frames/256))
  if(width*height>maxPixels||!Number.isFinite(duration)||duration<.001||duration>300)
    throw Error('Choose a shorter sample for resynthesis (up to 47 seconds at high precision).')
  const fft=stereoFrame(size),hop=frames/width
  let prev=fft.snapshot(),s=fft.snapshot()
  const cells=width*height,packed=new Uint8Array(cells*3)
  let peak=0
  for(let i=0;i<width;i++) {
    const center=Math.round(i*hop)
    const step=Math.max(1,center-Math.round((i-1)*hop))
    const power=fft.analyze(wave,center)
    fft.save(s)
    for(let k=1;k<=height;k++) {
      const v=power[k]!
      if(v<1e-10||v<power[k-1]!||v<=power[k+1]!)continue
      const a=logAmplitude(power[k-1]!),b=logAmplitude(v),c=logAmplitude(power[k+1]!)
      const detune=clamp((a-c)/Math.min(-1e-12,2*(a+c-2*b)),-.5,.5)
      const bin=i*height+k-1
      const amplitude=Math.exp(b-.25*(a-c)*detune)
      const level=clamp(Math.round(255+20*Math.log10(amplitude)*254/96),1,255)
      packed[bin]=level
      peak=Math.max(peak,level)
      // Unwrap the phase increment around the expected bin rotation.
      // Fall back to a parabolic estimate on new transients.
      let offset=detune
      if(i&&prev.power[k]!>v*.01) {
        const j=size-k
        const re=prev.real[k]!*s.real[k]!+prev.imag[k]!*s.imag[k]!+prev.real[j]!*s.real[j]!+prev.imag[j]!*s.imag[j]!
        const im=prev.real[k]!*s.imag[k]!-prev.imag[k]!*s.real[k]!-prev.real[j]!*s.imag[j]!+prev.imag[j]!*s.real[j]!
        const dev=wrap(Math.atan2(im,re)/tau-k*step/size)*size/step
        if(Math.abs(dev-detune)<.45)offset=dev
      }
      packOffset(packed,cells+bin*2,offset)
    }
    const old=prev;prev=s;s=old
    if(!(i%8))yield i/width
  }
  if(!peak)throw Error('This sample has no audible frequency peaks.')
  const v=reference?{...reference}:makeImage(width,height,name,'audio')
  Object.assign(v,{width,height,kind:'audio',pitch:true,duration,pixels:packPlanes(packed)})
  if(!reference)v.loop=0
  return v
}
export function audioWave(audio:AudioBuffer):Wave {
  return {rate:audio.sampleRate,left:audio.getChannelData(0),right:audio.getChannelData(Math.min(1,audio.numberOfChannels-1))}
}
export function imageFromRgba(data:Uint8ClampedArray,width:number,height:number,name:string) {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||width>32768||height<1||height>516||
    width*height>maxPixels||data.length!==width*height*4)throw Error('Choose a smaller spectral image.')
  const bytes=new Uint8Array(width*height)
  for(let x=0;x<width;x++)for(let y=0;y<height;y++) {
    const i=((height-1-y)*width+x)*4
    bytes[x*height+y]=Math.round((.2126*data[i]!+.7152*data[i+1]!+.0722*data[i+2]!)*data[i+3]!/255)
  }
  return {...makeImage(width,height,name),pixels:packPlanes(bytes)}
}
