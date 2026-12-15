import { renderWav } from './audio'
import { pcm16 } from './audioPlan'
import { clamp, emptyProject, uid, type Channel } from './model'
import { maxFrames, type Wave } from './waveData'

export type PadHit={index:number;name:string;velocity:number;steps:number}
export function drumHits(channel:Channel):PadHit[] {
  if(!channel.drum)return []
  const {pads,bank}=channel.drum
  const solo=pads.some(p=>p.solo)
  const hits:PadHit[]=[]
  for(let i=0;i<pads.length;i++) {
    const index=(i+bank*16)%pads.length
    const pad=pads[index]!
    if(!pad.volume||pad.muted||solo&&!pad.solo)continue
    const layers=pad.layers.filter(l=>l.volume&&(l.voice!=='sample'||l.sample))
    // Choose the loudest velocity for each distinct audible layer combination,
    // including partial overlaps and layers sharing the same upper boundary.
    const boundaries=new Set(layers.flatMap(l=>[l.min-1,l.max]))
    const combinations=new Map<string,number>()
    for(const v of [...boundaries].sort((a,b)=>a-b)) {
      const key=layers.flatMap((l,i)=>l.min<=v&&l.max>=v?[i]:[]).slice(0,8).join(',')
      if(key)combinations.set(key,v)
    }
    const velocities=[...combinations.values()].sort((a,b)=>a-b)
    for(const v of velocities) {
      const active=layers.filter(l=>l.min<=v&&l.max>=v).slice(0,8)
      const span=active.reduce((n,l)=>Math.max(n,(l.duration??.8)*(l.end-l.start)*
        2**(-(channel.tune+pad.tune+l.tune)/12)),1)
      const name=(index+1)+' · '+(pad.name||'Pad')+(velocities.length>1?' · v'+v:'')
      hits.push({index,name,velocity:v/127,steps:Math.ceil(span*8)})
    }
  }
  return hits
}

async function renderVoice(channel:Channel,hit?:PadHit) {
  if(channel.drum&&!hit)throw new Error('No playable drum pads. Check pad mute, solo and embedded samples.')
  if (channel.voice==='sample' && !channel.font&&!channel.drum) throw new Error('This channel has no embedded sample. Relink the audio in Channel settings.')
  const project=emptyProject()
  project.bpm=120
  const pad=channel.drum&&hit&&channel.drum.pads[hit.index]
  const drum=pad&&{bank:0,pads:[pad]}
  project.channels.push({...channel,drum,muted:false,solo:false,volume:1,pan:0,insert:0})
  project.inserts[0]!.volume=1
  const pattern=project.patterns[0]!
  const percussion = ['kick','snare','clap','hat','openhat','tom'].includes(channel.voice)
  const zones=channel.font?.zones.filter(z=>z.volume>0)
  const zone=zones?.find(z=>z.low<=60 && z.high>=60)??zones?.[0]
  if (channel.font && !zone)throw new Error('No playable zone in this SoundFont preset.')
  const pitch=zone?clamp(60,zone.low,zone.high):pad?.pitch??60
  const velocity=zone?zone.velMax/127:hit?.velocity??1
  const length=percussion||hit?1:Math.ceil(8*Math.max(1,(zone?.attack??channel.attack)+.5))
  pattern.length=hit?.steps??(percussion ? Math.max(8,Math.ceil(6*2**(-channel.tune/12))) : length+Math.ceil((zone?.release??channel.release)*8)+1)
  if(pattern.length*44100/8>maxFrames)throw new Error('This hit exceeds the 96 MiB stereo WAV limit. Choose a shorter pad.')
  pattern.notes.push({id:uid(),channel:channel.id,start:0,pitch,length,velocity})
  return (await renderWav(project,'pattern',pattern.id)).arrayBuffer()
}

export async function loadWave(channel:Channel,hit=drumHits(channel)[0]):Promise<Wave> {
  const rate=44100
  const sample=channel.drum?undefined:channel.sample
  if (sample && (channel.duration??0)*rate>maxFrames) throw new Error('This sample is too long for a 96 MiB stereo WAV. Choose a shorter clip.')
  let bytes:ArrayBuffer
  if (sample) {
    if (!/^data:[^,]*;base64,/i.test(sample)) throw new Error('Expected an embedded audio file. Relink the sample first.')
    const data=atob(sample.slice(sample.indexOf(',')+1))
    const view=new Uint8Array(data.length)
    for (let i=0;i<data.length;i++)view[i]=data.charCodeAt(i)
    bytes=view.buffer
  } else bytes=await renderVoice(channel,hit)
  return decodeWave(bytes,rate)
}

export async function decodeWave(bytes:ArrayBuffer,rate:number):Promise<Wave> {
  const context=new OfflineAudioContext(2,1,rate)
  const audio=await context.decodeAudioData(bytes).catch(()=>{throw new Error('The audio could not be decoded. Try a PCM WAV file.')})
  if (!audio.length || audio.length>maxFrames) throw new Error('Audio must fit in a 96 MiB stereo WAV.')
  if (audio.numberOfChannels>2) throw new Error('Select mono or stereo audio. This file contains more than two channels.')
  const left=audio.getChannelData(0)
  const right=audio.numberOfChannels>1 ? audio.getChannelData(1) : left
  return {left,right,rate:audio.sampleRate}
}

export const waveFile=(wave:Wave) => pcm16(wave.left,wave.right,wave.rate)
