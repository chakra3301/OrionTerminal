import type { ImageParam } from './spectralControls'
import type { imagePosition, SpectralImage } from './spectralImage'

export type SpectralVoice={
  image:Omit<SpectralImage,'pixels'|'name'|'source'>
  hz:number;spacing:number;elapsed:number;played:number;random:number
  levels:number[];phases:number[]
}
export type ImageParams=Partial<Record<ImageParam,Float32Array>>

// Self-contained for the Web Audio rendering thread and the CPU fallback.
// One oscillator per active image row. Scan rate is independent of pitch.
// Gain and pitch have separate interpolation; gains ramp between blocks.
export function spectralVoice(rate:number,voice:SpectralVoice,bytes:Uint8Array,position:typeof imagePosition){
  const {image,hz,spacing,levels,phases}=voice
  const {width,height,kind}=image
  const cells=width*height
  const audio=kind==='audio'
  const base=audio?hz/261.6255653005986*44100/(height+1)/2:hz
  const tau=2*Math.PI
  const phase=new Float64Array(height),gain=new Float32Array(height)
  const energy=new Float32Array(height),frequencies=new Float32Array(height)
  const levelsByPixel=new Float32Array(256)
  const random=voice.random
  const sampleCount=Math.max(1,width-1)
  let lastGain=-1
  const coefficients=(shape:number,t:number)=>{
    if(shape===0)return 0
    if(shape===1)return Math.sqrt(t*(2-t))
    if(shape===2)return .5-.5*Math.cos(Math.PI*t)
    if(shape===4)return t*t*(3-2*t)
    if(shape===5)return t*t
    if(shape===6)return t*(2-t)
    return t
  }
  const shift=(n:number)=>{
    const i=cells+2*n
    return ((bytes[i]!|bytes[i+1]!<<8)<<16>>16)/8192
  }
  const partial=(i:number,detune:number)=>{
    const ratio=1+i*spacing
    if(audio||image.mode===1)return ratio+detune
    if(image.mode===0)return ratio*2**(detune/12)
    if(image.mode===2)return ratio+detune*4
    return ratio*(1+detune*.01)
  }
  let sweep=voice.elapsed*image.speed/image.duration,offset=image.offset
  for(let k=0;k<height;k++){
    // The saved level/frequency planes have no per-pixel phase. Avoid a
    // pulse train when hundreds of equal-phase harmonics play together.
    const decorrelation=kind==='image'?0:.38196601125*k*(k+3)
    const angle=voice.played*base*(1+k*spacing)+(phases[k]??0)+decorrelation+random*Math.sin(k*35+10)
    phase[k]=angle-Math.floor(angle)
  }

  return function render(out:Float32Array,from:number,to:number,cents?:Float32Array,params?:ImageParams,shape?:(hz:number,k:number)=>number){
    for(let index=from;index<to;index+=64){
      const n=Math.min(64,to-index)
      const f=base*2**((cents?.[index]??cents?.[0]??0)/1200)
      const speed=params?.speed?.[0]??image.speed
      const smooth=params?.smooth?.[0]??image.smooth
      const duration=Math.max(.001,params?.duration?.[0]??image.duration)
      const targetOffset=params?.offset?.[0]??image.offset
      offset+=(targetOffset-offset)*Math.min(1,n/(rate*(.0001+smooth**2*.15)))
      const time=offset+(speed<0&&offset===0?1:0)+sweep
      sweep+=n*speed/rate/duration
      const x=position(time,image.start,image.end,image.loop,speed<0)*sampleCount
      const column=Math.max(0,Math.min(width-1,Math.floor(x)))
      const left=column*height,right=Math.min(width-1,column+1)*height
      const fraction=Math.max(0,Math.min(1,x-column))
      const t=coefficients(image.curve,fraction)
      const u=coefficients(image.pitchCurve,fraction)
      const bright=params?.gain?.[0]??image.gain
      const mix=params?.mix?.[0]??image.mix
      const sharp=params?.sharp?.[0]??image.sharp
      const freqScale=params?.scale?.[0]??image.scale
      const formant=params?.formant?.[0]??image.formant
      const blend=params?.formantMix?.[0]??image.formantMix
      const scale=2**(-formant/12)
      if(bright!==lastGain) {
        const gamma=(audio?1:kind==='image'?1:6)*2**(2*(1-bright))
        for(let j=1;j<256;j++){
          const level=audio?10**((j-255)*(96/254/20)):j/255
          levelsByPixel[j]=bright?level**gamma:0
        }
        lastGain=bright
      }
      let power=0
      const done=!image.loop&&(time>1||time<0)
      for(let k=0;k<height;k++){
        energy[k]=0
        if(done||f*(k*spacing-8)>rate*.5)continue
        const a=levelsByPixel[bytes[left+k]!]!,b=levelsByPixel[bytes[right+k]!]!
        let mag=a+(b-a)*t
        if(blend>0&&formant!==0){
          const j=Math.round((k+1)*scale)-1
          const moved=j<0||j>=height?0:levelsByPixel[bytes[left+j]!]!*(1-t)+levelsByPixel[bytes[right+j]!]!*t
          mag+=(moved-mag)*blend
        }
        if(sharp&&mag>0)mag=Math.max(0,mag+sharp*(b-a)*t*(1-t))
        if(mix<1)mag=mix*mag+(1-mix)*(levels[k]??0)
        if(mag<.000012)continue
        let detune=0
        if(image.pitch&&freqScale){
          const l=shift(left+k),r=shift(right+k)
          detune=(a===0?r:b===0?l:l+(r-l)*u)*freqScale
        }
        const freq=f*partial(k,detune)
        if(freq<8||freq>=rate*.49)continue
        frequencies[k]=freq
        const taper=Math.min(1,(rate*.49-freq)/(.02*rate))
        const value=mag*taper*(shape?shape(freq,k):1)
        power+=value*value
        energy[k]=value
      }
      const normal=(params?.level?.[0]??image.level)/Math.sqrt(Math.max(1,power))
      for(let k=0;k<height;k++){
        const old=gain[k]!
        const target=energy[k]!*normal
        if(!target&&!old)continue
        gain[k]=target
        const d=(target-old)/n
        const a=phase[k]!,inc=frequencies[k]!/rate
        const increment=tau*inc
        const rotR=Math.cos(increment),rotI=Math.sin(increment)
        let sine=Math.sin(a*tau),cosine=Math.cos(a*tau)
        for(let i=index,v=old;i<index+n;i++,v+=d){
          out[i]=out[i]!+sine*v
          const s=sine*rotR+cosine*rotI
          cosine=cosine*rotR-sine*rotI
          sine=s
        }
        const next=a+inc*n
        phase[k]=next-Math.floor(next)
      }
    }
  }
}
