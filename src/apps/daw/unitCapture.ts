import { pcm16 } from './audioPlan'
import { validateFont, type SoundFontPatch } from './font'
import { clamp } from './model'
import { dataUrl } from './persistence'
import { renderUnitKey, unitRate, type Unit, type UnitPatch } from './unit'

export type CaptureSettings={
  low:number; high:number; interval:number; layers:number; hold:number; release:number; loop:boolean; extend:boolean
}
export const capturePresets:Record<string,CaptureSettings>={
  'Quick sketch':{low:36,high:84,interval:12,layers:1,hold:1.5,release:.3,loop:false,extend:true},
  'Keys':{low:36,high:84,interval:4,layers:2,hold:2.5,release:.45,loop:false,extend:true},
  'Sustained':{low:36,high:84,interval:3,layers:2,hold:3,release:.8,loop:true,extend:true},
  'Detailed piano':{low:21,high:108,interval:3,layers:2,hold:3,release:.45,loop:false,extend:true},
  'Percussion':{low:36,high:59,interval:1,layers:3,hold:1.5,release:.15,loop:false,extend:false},
}
export type CaptureKey={pitch:number; low:number; high:number; velMin:number; velMax:number}
export type CaptureProgress={completed:number; total:number; pitch:number; velocity:number; encoding:boolean}
export type CaptureConfig={
  unit:Unit; patch:UnitPatch; bpm:number; name:string; settings:CaptureSettings
}
export type CapturedPatch={font:SoundFontPatch; waveforms:number[][]}

export function capturePlan(s:CaptureSettings) {
  if(![s.low,s.high,s.layers,s.interval].every(Number.isInteger)||s.low<0||s.high>127||s.low>s.high||
      s.interval<1||s.interval>24||s.layers<1||s.layers>4||
      !Number.isFinite(s.hold)||s.hold<.25||s.hold>8||!Number.isFinite(s.release)||s.release<.01||s.release>3)
    throw new Error('Check the capture range, layers and sample length.')
  const roots=[s.low]
  while(roots.at(-1)!<s.high)roots.push(Math.min(s.high,roots.at(-1)!+s.interval))
  const keys:CaptureKey[]=[]
  for(let i=0;i<roots.length;i++){
    const pitch=roots[i]!
    const low=i===0?(s.extend?0:s.low):Math.floor((pitch+roots[i-1]!)/2)+1
    const high=i===roots.length-1?(s.extend?127:s.high):Math.floor((pitch+roots[i+1]!)/2)
    for(let j=0;j<s.layers;j++)keys.push({
      pitch,low,high,velMin:1+Math.round(127*j/s.layers),velMax:Math.round(127*(j+1)/s.layers),
    })
  }
  const gate=Math.round(s.hold*unitRate)
  const frames=gate+(s.loop?0:Math.round(s.release*unitRate))
  const seconds=frames*keys.length/unitRate
  if(keys.length>128)throw new Error('Use a wider key interval or fewer layers for up to 128 samples.')
  if(seconds>240)throw new Error('Shorten the samples or reduce the range to capture up to four minutes in total.')
  const encoded=keys.length*(22+4*Math.ceil((44+frames*4)/3))
  return {keys,gate,frames,seconds,encoded}
}

// Correlate both channels at once so stereo phase is preserved. A short
// raised-cosine crossfade blends into the section just before the loop start.
// Skip percussive tails that have already decayed into silence.
export function sustainLoop(left:Float32Array,right:Float32Array,peak:number) {
  const end=left.length-Math.round(unitRate*.02)
  const width=Math.min(Math.round(unitRate*.06),Math.floor(end*.12))
  const center=Math.max(Math.floor(end*.55),end-unitRate)
  const radius=Math.round(unitRate*.022)
  if(end<unitRate*.36||width<16||peak<1e-5)return
  let energy=0
  for(let i=end-width;i<end;i++)energy+=left[i]!**2+right[i]!**2
  if(Math.sqrt(energy/(width*2))<peak*.008)return
  let best=-Infinity,start=center
  const scan=(from:number,to:number,step:number,stride:number)=>{
    for(let p=from;p<=to;p+=step) {
      let cross=0,sum=0
      for(let k=1;k<=width;k+=stride) {
        const a=left[p-k]!,b=right[p-k]!,x=left[end-k]!,y=right[end-k]!
        cross+=a*x+b*y
        sum+=a*a+b*b+x*x+y*y
      }
      const similarity=2*cross/Math.max(1e-12,sum)
      if(similarity>best){best=similarity;start=p}
    }
  }
  scan(center-radius,center+radius,4,7)
  const coarse=start
  best=-Infinity
  scan(coarse-5,coarse+5,1,1)
  for(let k=0;k<width;k++){
    const mix=(1-Math.cos(Math.PI*k/(width-1)))/2
    const a=end-width+k,b=start-width+k
    left[a]=left[a]!*(1-mix)+left[b]!*mix
    right[a]=right[a]!*(1-mix)+right[b]!*mix
  }
  return {loopStart:start/unitRate,loopEnd:end/unitRate}
}

function trim(raw:Int16Array) {
  let first=raw.length/2,last=0,peak=0
  for(let i=0;i<raw.length;i+=2){
    const v=Math.max(Math.abs(raw[i]!),Math.abs(raw[i+1]!))
    if(v>=2){first=Math.min(first,i/2);last=i/2+1}
    peak=Math.max(peak,v)
  }
  if(peak<5)return
  // Keep a little pre-roll. Cap the trim so slow attacks remain expressive.
  first=clamp(first-44,0,Math.round(unitRate*.15))
  last=Math.min(raw.length/2,last+Math.round(unitRate*.016))
  return {pcm:raw.subarray(first*2,last*2),peak:peak/32768}
}

function encode(raw:Int16Array,peak:number,gain:number,loop:boolean){
  const n=raw.length/2
  const left=new Float32Array(n),right=new Float32Array(n)
  for(let i=0;i<n;i++){
    left[i]=raw[i*2]!*gain/32768
    right[i]=raw[i*2+1]!*gain/32768
  }
  const points=loop?sustainLoop(left,right,peak*gain):undefined
  const fade=Math.min(Math.floor(n/2),Math.round(unitRate*.009))
  for(let i=0;i<fade;i++){
    const scale=(1-Math.cos(Math.PI*i/fade))/2
    left[n-1-i]=left[n-1-i]!*scale
    right[n-1-i]=right[n-1-i]!*scale
  }
  const peaks=Array.from({length:320},()=>0)
  for(let i=0;i<n;i++){
    const bin=Math.floor(i*peaks.length/n)
    peaks[bin]=Math.max(peaks[bin]!,Math.abs(left[i]!),Math.abs(right[i]!))
  }
  return {wav:pcm16(left,right,unitRate),duration:n/unitRate,peaks,...points}
}

export async function captureUnit(config:CaptureConfig,signal:AbortSignal,
  progress:(p:CaptureProgress)=>void,render=renderUnitKey):Promise<CapturedPatch>{
  const {settings,unit,name,patch,bpm}=config
  if(unit.kind!=='instrument')throw new Error('Choose an Audio Unit instrument.')
  const {keys,gate,frames}=capturePlan(settings)
  const recorded:{key:CaptureKey; pcm:Int16Array; peak:number}[]=[]
  const report=(completed:number,key:CaptureKey,encoding=false)=>progress({
    completed,total:encoding?recorded.length:keys.length,pitch:key.pitch,velocity:key.velMax,encoding,
  })
  let highest=0
  for(const [i,key] of keys.entries()){
    signal.throwIfAborted()
    report(i,key)
    const data=await render(patch,unit,bpm,key.pitch,key.velMax,gate,frames,signal)
    signal.throwIfAborted()
    if(data.length!==frames*2)throw new Error('Incomplete stereo sample from the Audio Unit.')
    const sample=trim(data)
    if(!sample)continue
    highest=Math.max(highest,sample.peak*127/key.velMax)
    recorded.push({key,...sample})
  }
  if(!recorded.length)throw new Error('The instrument was silent. Check its preset and key range.')
  const font:SoundFontPatch={preset:name.trim().slice(0,128)||'Audio Unit',bank:0,
    program:unit.gm?patch.program??0:0,samples:[],zones:[]}
  // SoundFont playback scales by key velocity. Remove the captured velocity
  // once, using a common peak reference to preserve relative dynamics.
  const gain=Math.min(6,.9/highest)
  const waveforms:number[][]=[]
  for(const [i,{key,pcm,peak}] of recorded.entries()){
    signal.throwIfAborted()
    report(i,key,true)
    const {wav,peaks,...sample}=encode(pcm,peak,gain*127/key.velMax,settings.loop)
    const url=await dataUrl(wav)
    signal.throwIfAborted()
    waveforms.push(peaks)
    font.samples.push({root:key.pitch,sample:url,tune:0,...sample})
    font.zones.push({source:i,low:key.low,high:key.high,velMin:key.velMin,velMax:key.velMax,
      volume:1,pan:0,attack:0,decay:0,sustain:1,release:settings.release,tune:0})
  }
  validateFont(font)
  return {font,waveforms}
}
