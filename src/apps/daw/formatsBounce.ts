import { pcm16 } from './audioPlan'
import { SampleBank, sound } from './audioVoices'
import { drumGenerators } from './drumKit'
import { wavePlans } from './formatsWaveWriter'
import { flattenLayers } from './formatsFlChannel'
import { faderGain, velocityGain } from './levels'
import { clamp, type Channel, type Note, type Project } from './model'

// Render one dry representative key per synth, keeping the original notes,
// mixer and pitch controls editable. A SoundFont zone has to actually cover
// that key and velocity, and decoding the other zones is unnecessary.
function voiceAt(c:Channel, pitch:number) {
  const font=c.font
  const unity=100/128
  if (!font) return {pitch,velocity:unity}
  let distance=Infinity
  let key=pitch,midi=99
  for (const z of font.zones) {
    if(z.volume===0 || z.velMax<1) continue
    const k=clamp(pitch,z.low,z.high)
    const v=clamp(99,z.velMin,z.velMax)
    const cost=128*Math.abs(k-pitch)+Math.abs(v-99)
    if(cost<distance){distance=cost;key=k;midi=v}
  }
  const matches=font.zones.filter(z=>z.volume && z.low<=key && z.high>=key && z.velMin<=midi && z.velMax>=midi).slice(0,8)
  if(!matches.length)throw new Error('No playable SoundFont zone for '+c.name+'.')
  const samples=matches.map(z=>font.samples[z.source]!)
  const zones=matches.map((z,source)=>({...z,source}))
  return {pitch:key,velocity:midi===99?unity:midi/127,font:{...font,samples,zones}}
}

export function renderPlan(c:Channel,notes:Note[],bpm:number) {
  const pitches=notes.filter(n=>!n.slide&&!n.muted).map(n=>n.pitch).sort((a,b)=>a-b)
  const center=pitches[Math.floor(pitches.length/2)]??60
  const {pitch,velocity,font}=voiceAt(c,clamp(center,24,96))
  const release=font?Math.max(...font.zones.map(z=>z.release)):c.release
  const fine=c.tune+(c.sampler?.fine??0)/100
  let seconds=Math.max(1.5,c.attack+release)
  for (const n of notes) {
    const rate=2**((n.pitch-pitch+fine)/12)
    seconds=Math.max(seconds,(n.length*15/bpm+release+.02)*rate)
  }
  const sample:Channel={
    ...c,voice:'sample',sample:undefined,font:undefined,fm:undefined,additive:undefined,flex:undefined,piano:undefined,ogun:undefined,gms:undefined,percussion:undefined,classic:undefined,transistor:undefined,controller:undefined,traveller:undefined,granular:undefined,midiOut:undefined,mini:undefined,native:undefined,directWave:undefined,slices:undefined,reverse:false,
    sampleStart:0,sampleEnd:1,normalize:false,loopSample:false,
    sampler:{root:pitch,cut:c.sampler?.cut,cutBy:c.sampler?.cutBy},
    tune:clamp(fine,-120,120),attack:0,release,
  }
  const instrument:Channel={
    ...c,font,tune:font?0:60-(c.sampler?.root??60),bend:0,multiplier:1,
    sampler:c.sampler&&{...c.sampler,root:60,fine:0},sample:undefined,
  }
  return {sample,instrument,pitch,velocity,seconds:Math.min(8,seconds+.02)}
}

const rate=44100
async function render(plan:ReturnType<typeof renderPlan>, bpm:number) {
  const {instrument,pitch,velocity,seconds}=plan
  const ctx=new OfflineAudioContext(2,Math.ceil(rate*seconds),rate)
  const bank=new SampleBank(ctx)
  await bank.prepare([instrument],false,bpm)
  // Native signal passes through the Sampler's -3 dB gain and note curve.
  const gain=ctx.createGain()
  gain.gain.value=Math.SQRT2/velocityGain(velocity)
  gain.gain.setValueAtTime(gain.gain.value,seconds-.01)
  gain.gain.linearRampToValueAtTime(0,seconds)
  gain.connect(ctx.destination)
  if(!sound(bank,gain,instrument,pitch,velocity,0,0,seconds,0,false,instrument.id,bpm))
    throw new Error('Unable to render “'+instrument.name+'” for FL Studio.')
  const audio=await ctx.startRendering()
  const left=audio.getChannelData(0),right=audio.getChannelData(1)
  let peak=0
  for(let i=0;i<left.length;i++)peak=Math.max(peak,Math.abs(left[i]!),Math.abs(right[i]!))
  if(peak>1) {
    for(let i=0;i<left.length;i++){
      left[i]=left[i]!/peak
      right[i]=right[i]!/peak
    }
    // Move excess gain onto the new FL Sampler fader before PCM conversion.
    plan.sample.volume=Math.min(1,Math.log1p(10*peak*faderGain(plan.sample.volume))/Math.log(11))
  }
  const wav=pcm16(left,right,rate)
  return new Uint8Array(await wav.arrayBuffer())
}

export async function renderGenerators(p:Project, progress?:(text:string)=>void,signal?:AbortSignal) {
  signal?.throwIfAborted()
  p=flattenLayers(p,undefined,true)
  const waves=wavePlans(p.channels)
  const index=new Map<string,Note[]>()
  for(const c of p.channels) {
    if(c.voice==='native')throw new Error('Use Capture instrument in Native plugins for “'+c.name+'” before exporting a playable ZIP.')
    if(waves.get(c.id)?.sources) {
      progress?.(c.name+' · DirectWave zones with approximate envelopes, loops and velocity')
      continue
    }
    if(c.controller || c.drum || c.transistor || c.voice==='transistor' || c.classic || c.percussion || c.midiOut || c.flex || !c.font&&!c.directWave && (c.voice==='osc3'||c.voice==='mini'||c.voice==='ogun'||c.voice==='gms'||c.voice==='flkeys'||c.voice==='sample'||Object.hasOwn(drumGenerators,c.voice)))continue
    index.set(c.id,[])
  }
  for (const pat of p.patterns)for(const n of pat.notes)index.get(n.channel)?.push(n)
  const channels:Channel[]=[]
  const files=new Map<string,Uint8Array>()
  let bytes=0
  signal?.throwIfAborted()
  for(const c of p.channels) {
    const notes=index.get(c.id)
    if(!notes){channels.push(c);continue}
    progress?.('Sampling '+(files.size+1)+' of '+index.size+' · '+c.name)
    signal?.throwIfAborted()
    const plan=renderPlan(c,notes,p.bpm)
    bytes+=Math.ceil(plan.seconds*rate)*4+44
    if(bytes>192*1024*1024)throw new Error('Too much generated audio for the exchange ZIP.')
    const pcm=await render(plan,p.bpm)
    signal?.throwIfAborted()
    files.set(c.id,pcm)
    channels.push(plan.sample)
  }
  return {project:{...p,channels},files}
}
