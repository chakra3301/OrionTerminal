import type { lightMotion,lightUnison,lightEnvelope,lightHarmonizer } from './harmlessMotion'
import type { HarmonicLayer } from './harmonicBank'
import type { harmonicMotion } from './harmonicArt'
import type { harmonicResponse } from './harmonicFilter'
import type { harmonicColor,harmonicShape } from './harmonicShape'
import type { curve,shapeProgress } from './formatsCurve'
import type { imagePosition } from './spectralImage'
import type { spectralVoice, ImageParams } from './spectralKernel'

export type HarmonicNote={
  layer:HarmonicLayer;key:number;hz:number;start:number;velocity:number;gate:number;releaseVelocity?:number
  elapsed:number;played:number;bpm:number;seed:number
}
export type HarmonicModules={
  light:typeof lightMotion;unison:typeof lightUnison;envelope:typeof lightEnvelope;harmonize:typeof lightHarmonizer;shape:typeof harmonicShape;color:typeof harmonicColor;filter:typeof harmonicResponse
  motion:typeof harmonicMotion;curve:typeof curve;progress:typeof shapeProgress
  image:typeof spectralVoice;position:typeof imagePosition;timbres:Float32Array[]
}
export type HarmonicInput=Record<string,Float32Array>

// One stereo player per active part. All partials run forward from their
// current phase even as modulation changes pitch, a mask, or the filter.
export function harmonicVoice(rate:number,note:HarmonicNote,lib:HarmonicModules,pixels?:Uint8Array){
  const {layer,key,hz,elapsed,played,gate,bpm,velocity}=note
  const {light,slot,dual,shift,v,art,image}=layer
  let seed=note.seed
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const noise=random()
  const motion=lib.motion(art,key,velocity,bpm,noise,lib.progress,lib.curve)
  const shape=lib.shape(layer,lib.timbres),color=lib.color(layer,key,lib.filter)
  const tau=2*Math.PI,count=260
  const phases=new Float64Array(count*9),amplitudes=new Float64Array(count*9),init=new Uint8Array(count*9)
  const randomPhase=Float64Array.from({length:count*9},random)
  const spreadVoice=lib.unison(),harmonize=lib.harmonize()
  const detuneSteps=[43.85,-53.45,46.45,-59.05,51.55,-56.45,44.35,-55.85,48.85]
  const levels=[0,1,.634,.45996,.36024,.29586,.251,.21786,.19249,.1724]
  const lastL=new Float64Array(9),lastR=new Float64Array(9)
  const scale=(value:number)=>Math.max(0,Math.min(1,value))
  const tags=layer.tags.map(i=>({i,key:'n'+i}))
  const hasVolume=art.some(a=>a.id===1&&a.env)
  const partTime=elapsed+gate
  const buffer=new Float32Array(512)
  const pictures:ReturnType<typeof spectralVoice>[]=[]
  const plane:ImageParams={}
  const imageBend=new Float32Array(1)
  const imageBase=image?v.slice():undefined
  if(image)for(const k of ['offset','speed','smooth','sharp','gain','mix','scale','formant','formantMix'] as const)
    plane[k]=new Float32Array(1)
  let sample=0,oldOrder=1
  const previous=Float64Array.from(v)
  let dirty=true
  let body:ReturnType<typeof shape>
  const render=(left:Float32Array,right:Float32Array,first:number,end:number,bend:Float32Array|undefined,p:HarmonicInput)=>{
    const n=end-first
    if(n<=0||n>buffer.length)return
    for(const tag of tags){
      const value=p[tag.key]?.[0]
      if(value!==undefined&&Number.isFinite(value))v[tag.i]=value
      if(previous[tag.i]!==v[tag.i])dirty=true
    }
    const time=elapsed+(sample+n)/rate
    const cents=bend?.[first]??bend?.[0]??0
    const delta=(light?v[38]!:v[786]!)-shift*100
    const voices=Math.max(1,Math.min(9,Math.round(light?v[65]!:v[34]!)))
    const center=motion(v,time,partTime,0)
    const mod=light?lib.light(v,time,key,velocity,noise,lib.curve,0,v[87]!>=.5?note.start:0):undefined
    const gainMix=light||!dual?1:scale((slot?v[782]!:1000-v[782]!)/500)
    const master=light?(3**(v[36]!/1000)-1)/2:v[783]!*v[11]!*v[12]!/1e9
    const delay=light?0:Math.max(0,v[2]!)/1000
    let amp=(light?.5306:.53989)*gainMix*master*levels[voices]!
    if(light){
      if(v[37]!>=.5)amp*=(11**(velocity*1.28)-1)/10
      amp*=lib.envelope(v,time,partTime,velocity,note.releaseVelocity??.5)
    }else if(!hasVolume)amp*=Math.exp(-Math.max(0,time-partTime)/.005)
    if(time<delay)amp=0
    if(!Number.isFinite(amp))amp=0
    if(!light||dirty||v[24]!==0||v[81]!==0)body=shape(v,center,time,mod?.positive)
    dirty=false
    previous.set(v)
    const filter=color(v,center,time,partTime,velocity,mod)
    const harmonized=light&&v[79]!>0
    const stage=harmonized?Math.round(v[85]!):0
    const spectrum=harmonized&&!stage?harmonize(body.volume,v,velocity,mod!.positive):body.volume
    const spread=light?v[66]!/128:v[37]!/256
    const thick=light?v[67]!:v[38]!
    const detune=light?(41**(thick/256)-1)/40:(11**(thick/256)-1)/10
    const drift=light?0:Math.sin(tau*time*2**(v[46]!/200))*v[45]!*.1
    const pitch=light?mod!.pitch:v[44]!*center[24]!+drift*center[25]!
    const base=hz*(light?1:v[40]!/10000/Math.max(1,v[41]!))*2**((cents+delta+pitch)/1200)
    const spacing=light?2**(v[39]!/1200):v[42]!/10000/Math.max(1,v[43]!)
    const phaseRandom=(light?v[0]!:v[1]!)/1000
    const phasing=light?v[68]!/128:v[39]!/1000
    const trem=light?v[25]!/1000:v[17]!/1000
    const tremTime=light?time*5+.107:time*2**(v[18]!/1600)
    const stereo=light?0:v[19]!/1000
    const tremL=light?1+trem*(1.25*Math.abs(Math.cos(Math.PI*tremTime))-1):1-trem*(.5-.5*Math.sin(tau*tremTime))
    const tremR=light?1+trem*(1.25*Math.abs(Math.sin(Math.PI*tremTime))-1):1-trem*(.5-.5*Math.sin(tau*(tremTime+stereo)))
    if(image&&imageBase){
      const control=(k:keyof ImageParams,a:number,b:number)=>{plane[k]![0]=(p[k]?.[0]??image[k])+a-b}
      control('offset',v[83]!/1048576+center[27]!,imageBase[83]!/1048576)
      control('speed',v[84]!/10000*2**(v[85]!/10000)*center[28]!,image.speed)
      control('smooth',v[82]!/1000,imageBase[82]!/1000)
      control('sharp',v[86]!/1000,imageBase[86]!/1000)
      control('gain',v[88]!/500,imageBase[88]!/500)
      control('mix',v[89]!/1000,imageBase[89]!/1000)
      control('scale',v[92]!*center[30]!/1000,imageBase[92]!/1000)
      control('formant',v[93]!/100+center[29]!*48,imageBase[93]!/100)
      control('formantMix',v[94]!/1000,imageBase[94]!/1000)
      image.curve=Math.round(v[87]!)
      image.mode=Math.round(v[90]!) as 0|1|2|3
      image.pitchCurve=Math.round(v[91]!)
      plane.level=p.level;plane.duration=p.duration
    }
    for(let k=0;k<Math.max(oldOrder,voices);k++){
      const side=voices===1?0:k*2/(voices-1)-1
      const index=k*count
      const m=voices===1||light?center:motion(v,time,partTime,side)
      const width=m[26]!
      const alt=light?v[70]!:v[35]!
      const unison=light?spreadVoice(voices,k,Math.round(alt),detune,phasing):undefined
      const offset=alt===2?-side*45:alt===3?randomPhase[index]!*100-50:detuneSteps[k]!*Math.abs(side)
      const variation=light&&v[69]!?lib.light(v,time,key,velocity,noise,lib.curve,side*v[69]!/256,v[87]!>=.5?note.start:0).pitch-pitch:0
      const f=unison?base*unison.ratio*(variation?2**(variation/1200):1):base*2**(offset*detune*width/1200)
      const volume=amp*(light?1:m[1]!)
      const angle=scale((1+(light?0:v[0]!/500-1+m[0]!)+spread*side)*.5)*Math.PI*.5
      const l=k<voices?volume*tremL*Math.SQRT2*Math.cos(angle):0
      const r=k<voices?volume*tremR*Math.SQRT2*Math.sin(angle):0
      const fromL=lastL[k]!,fromR=lastR[k]!
      lastL[k]=l;lastR[k]=r
      if(!l&&!r&&!fromL&&!fromR)continue
      buffer.fill(0,0,n)
      if(image&&pixels){
        const player=pictures[k]??=lib.image(rate,{
          image,hz,spacing,elapsed,played,random:randomPhase[index]!*phaseRandom,
          levels:layer.levels!,phases:layer.phases!,
        },pixels,lib.position)
        imageBend[0]=1200*Math.log2(Math.max(.00001,f/hz))
        player(buffer,0,n,imageBend,plane,filter)
      }else{
        const volumes=stage?harmonize(body.volume,v,velocity,mod!.positive,
          j=>filter(f*(1+j*spacing+body.pitch[j]!),j,0,stage)):spectrum
        const highest=Math.min(256,1+Math.floor((rate*.49/Math.max(1,f)-1)/Math.max(.001,spacing)))
        const self=v[62]!/2048*filter.self
        for(let j=-4;j<Math.max(0,highest);j++){
          const id=index+j+4
          const ratio=j<0?(!light&&layer.options[6]===1?2**j:-j-.5):1+j*spacing+body.pitch[j]!
          let freq=j===-4?filter.oscillator:f*ratio
          if(j>=0&&filter.shift)freq*=filter.shift(freq,j)
          const amount=j===-4?self:j<0?v[(light?1:4)-j]!/1024/Math.max(1,ratio):volumes[j]!
          if(!amount&&!amplitudes[id])continue
          const cutoff=scale((rate*.49-freq)/(.03*rate))
          const target=freq<4?0:amount*cutoff*(j===-4?1:filter(freq,Math.max(0,j),j<0?0:stage))
          const old=!sample&&light?target:amplitudes[id]!
          if(!old&&!target)continue
          let phase=phases[id]!
          if(!init[id]){
            const randomness=phaseRandom<0?-phaseRandom*randomPhase[id]!:ratio*phaseRandom*randomPhase[index]!
            phase=freq*(played+sample/rate)+randomness+(unison?.phase??phasing*k/voices)*ratio
            init[id]=1
          }
          const inc=freq/rate
          const angle=tau*(phase+(j<0?0:body.phase[j]!))
          let sin=Math.sin(angle),cos=Math.cos(angle)
          const a=Math.cos(tau*inc),b=Math.sin(tau*inc)
          const next=phase+inc*n
          phases[id]=next-Math.floor(next)
          amplitudes[id]=target
          const dg=(target-old)/n
          for(let i=0,g=old;i<n;i++,g+=dg){
            buffer[i]=buffer[i]!+g*sin
            const t=sin*a+cos*b
            cos=cos*a-sin*b;sin=t
          }
        }
      }
      const dl=(l-fromL)/n,dr=(r-fromR)/n
      for(let i=0;i<n;i++){
        const v=buffer[i]!
        left[first+i]=left[first+i]!+v*(fromL+i*dl)
        right[first+i]=right[first+i]!+v*(fromR+i*dr)
      }
    }
    // Bound exceptional boosted harmonics without coloring the ordinary
    // linear range. The mixer and its insert effects can still add gain.
    for(let i=first;i<end;i++){
      const a=left[i]!,b=right[i]!
      const peak=Math.max(Math.abs(a),Math.abs(b))
      const ceiling=light?4:1.4
      if(peak>ceiling){
        const g=(ceiling+.35*Math.tanh((peak-ceiling)/.35))/peak
        left[i]=a*g;right[i]=b*g
      }
    }
    oldOrder=voices
    sample+=n
  }
  return render
}
