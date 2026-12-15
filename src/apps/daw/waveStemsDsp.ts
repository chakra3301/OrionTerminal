import { clamp, type Channel } from './model'
import { pcm16 } from './audioPlan'
import { allFrames, peakOf, type Wave, type Span } from './waveData'
import { stereoFrame } from './waveFft'
import type { AudioJob } from './wavePitch'

export const stemNames=['Drums','Bass','Center lead','Instruments'] as const
export type StemSettings={drums:number;bass:number;focus:number}
export const stemDefaults:StemSettings={drums:50,bass:170,focus:60}

export function stemNormalization(wave:Wave,channel?:Channel) {
  if(!channel?.normalize)return 1
  const n=wave.left.length
  const first=clamp(Math.round((channel.sampleStart??0)*n),0,n-1)
  const last=clamp(Math.round((channel.sampleEnd??1)*n),first+1,n)
  const peak=peakOf(wave,[first,last])
  return peak>1e-6?1/peak:1
}

function median5(a:number,b:number,c:number,d:number,e:number) {
  const lower=Math.max(Math.min(a,b),Math.min(c,d))
  const upper=Math.min(Math.max(a,b),Math.max(c,d))
  return Math.max(Math.min(lower,upper),Math.min(Math.max(lower,upper),e))
}

const size=2048,hop=size/4,radius=8,capacity=2*radius+1

// Harmonic/percussive source separation using temporal and frequency medians.
// Each mask operates on the original complex frame, retaining phase. The
// center estimate is the correlated, midrange portion of the harmonic sound.
// Return overlapping analysis windows but write only the requested PCM range.
export function* splitStems(source:Wave,settings:StemSettings,normalize=1,[first,last]:Span=allFrames(source)):AudioJob<Wave[]> {
  const {rate}=source,n=last-first
  if(first<0||last>source.left.length||n<=0)throw Error('Invalid stem range.')
  const output=stemNames.map(()=>({rate,left:new Float32Array(n),right:new Float32Array(n)}))
  const fft=stereoFrame(size)
  const frames=Array.from({length:capacity},fft.snapshot)
  const border=fft.snapshot()
  const drum=new Float64Array(size/2+1),bass=drum.slice(),lead=drum.slice()
  const sensitivity=2**((settings.drums-50)/14)
  const exponent=1+settings.focus*.09
  const crossover=drum.map((_,i)=>1/(1+(i*rate/size/settings.bass)**8))
  const vocal=drum.map((_,i)=>1/(1+(i*rate/size/8500)**8))
  const begin=Math.floor(first/hop)-1,end=Math.ceil(last/hop)+1
  const frame=(i:number)=>frames[(i-begin+capacity)%capacity]!
  const max=Math.floor((source.left.length-1)/hop)
  for(let i=begin-radius;i<=end+radius;i++){
    // Reflect the median history so a transient at frame zero doesn't
    // appear sustained just because the preceding frames are missing.
    const reflected=i<0?-i:i>max?2*max-i:i
    fft.analyze(source,clamp(reflected,0,max)*hop)
    fft.save(frame(i))
    const j=i-radius
    if(j<begin)continue
    const current=frame(j),power=current.power
    const a=frame(j-radius).power,b=frame(j-4).power,c=frame(j+4).power,d=frame(j+radius).power
    for(let k=0;k<power.length;k++){
      const v=power[k]!
      const time=median5(a[k]!,b[k]!,v,c[k]!,d[k]!)
      const spread=median5(power[Math.abs(k-6)]!,power[Math.abs(k-3)]!,v,power[k+3]??power[k-3]!,power[k+6]??power[k-6]!)
      const transient=spread*sensitivity
      const p=transient/(transient+time+.006*v+1e-20)
      const low=(1-p)*crossover[k]!
      const center=clamp(fft.correlation(current,k),0,1)**exponent
      drum[k]=p
      bass[k]=low
      lead[k]=(1-p-low)*center*vocal[k]!
    }
    // Border analysis uses real neighboring spectra for the medians, but
    // synthesis always needs the zero-padded samples at its actual position.
    const input=j<0||j>max?border:current
    if(input===border){fft.analyze(source,j*hop);fft.save(border)}
    fft.restore(input)
    fft.overlap(output[0]!,j*hop-first,drum)
    fft.restore(input)
    fft.overlap(output[1]!,j*hop-first,bass)
    fft.restore(input)
    fft.overlap(output[2]!,j*hop-first,lead)
    if((j-begin)%4===0)yield (j-begin)/(end-begin+1)
  }
  const drums=output[0]!,low=output[1]!,center=output[2]!,rest=output[3]!
  for(let i=0;i<n;i++){
    const mono=(center.left[i]!+center.right[i]!)*.5
    for(const side of sides){
      rest[side][i]=(source[side][first+i]!-drums[side][i]!-low[side][i]!-mono)*normalize
      drums[side][i]=drums[side][i]!*normalize
      low[side][i]=low[side][i]!*normalize
      center[side][i]=mono*normalize
    }
  }
  return output
}

const sides=['left','right'] as const
export function blendStems(stems:Wave[],enabled:boolean[],gains:number[]):Wave {
  const {rate,left:l}=stems[0]!,left=new Float32Array(l.length),right=left.slice()
  stems.forEach((stem,i)=>{
    if(!enabled[i])return
    const gain=10**((gains[i]??0)/20)
    for(let j=0;j<left.length;j++){
      left[j]=left[j]!+stem.left[j]!*gain
      right[j]=right[j]!+stem.right[j]!*gain
    }
  })
  return {rate,left,right}
}

// Keep only a short time slice of each float track resident during export.
// Analysis sees identical context either side of a chunk boundary.
export function* stemFiles(source:Wave,name:string,settings:StemSettings,normalize:number,enabled:boolean[],gains:number[]):AudioJob<File[]> {
  const length=source.left.length
  const parts=stemNames.map(():Blob[]=>[])
  const indices=stemNames.flatMap((_,i)=>enabled[i]?[i]:[])
  if(!indices.length)throw Error('Choose at least one stem.')
  if((length*4+44)*indices.length>170*1024*1024)
    throw Error('These tracks exceed the project size limit. Select fewer stems or a shorter section.')
  const chunk=source.rate*8
  for(let start=0;start<length;start+=chunk) {
    const end=Math.min(start+chunk,length)
    const job=splitStems(source,settings,normalize,[start,end])
    let data=job.next()
    while(!data.done){
      yield (start+data.value*(end-start))/length
      data=job.next()
    }
    for(const i of indices){
      const wave=data.value[i]!
      const gain=10**((gains[i]??0)/20)
      if(gain!==1)for(const key of sides)for(let j=0;j<wave.left.length;j++)wave[key][j]=wave[key][j]!*gain
      parts[i]!.push(pcm16(wave.left,wave.right,source.rate).slice(44))
    }
    yield end/length
  }
  const header=new DataView(new ArrayBuffer(44))
  for(const [at,word] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']] as const)
    for(let i=0;i<word.length;i++)header.setUint8(at+i,word.charCodeAt(i))
  for(const [at,value] of [[4,36+4*length],[16,16],[24,source.rate],[28,source.rate*4],[40,4*length]] as const)header.setUint32(at,value,true)
  for(const [at,value] of [[20,1],[22,2],[32,4],[34,16]] as const)header.setUint16(at,value,true)
  return indices.map(i=>new File([header,...parts[i]!],name+' - '+stemNames[i]+'.wav',{type:'audio/wav'}))
}
