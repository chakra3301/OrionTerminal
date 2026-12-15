import { scratchLeaf, scratchWav } from './formatsFlScratch'
import { percussion } from './audioVoices'
import { drumGenerators, drumLayerId, drumReferences, linkDrum, type DrumGenerator } from './drumKit'
import { Inflate, zipSync } from 'fflate'
import { relinkImpulses } from './fxRelink'
import { importFL } from './formatsFlReader'
import { resolveSlices, sliceCues, type SliceCues } from './formatsSlices'
import { waveReferences, linkWave } from './formatsDirectWave'
import { renderGenerators } from './formatsBounce'
import { writeFlp } from './formatsFlWriter'
import { audioExt, embedAudio, maxFile, parseProject } from './persistence'
import type { Project } from './model'

const MiB = 1024 * 1024
const maxAudio = 96 * MiB
const key = (name: string) => name.normalize('NFC').toLowerCase()

function stem(value: string) {
  const base = value.replace(/[^a-zA-Z0-9 _-]/g, '_').slice(0, 64).trim() || 'Orion'
  return /^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])$/i.test(base) ? '_'+base : base
}
function audioExtension(bytes: Uint8Array) {
  const tag = String.fromCharCode(...bytes.subarray(0, 4))
  if (tag === 'RIFF' || tag === 'RF64') return 'wav'
  if (tag === 'FORM') return 'aif'
  if (tag === 'fLaC') return 'flac'
  if (tag === 'OggS') return 'ogg'
  if (tag === 'wvpk') return 'wv'
  if (tag.startsWith('ID3')) return 'mp3'
  if (bytes[0] === 255 && (bytes[1]! & 224) === 224) return (bytes[1]! & 6) === 0 ? 'aac' : 'mp3'
  if (String.fromCharCode(...bytes.subarray(4,8)) === 'ftyp') return 'm4a'
  if (bytes[0] === 26 && bytes[1] === 69 && bytes[2] === 223 && bytes[3] === 163) return 'webm'
  throw new Error('Unrecognized sample format. Use WAV, AIFF, FLAC, OGG, AAC, M4A, WebM, WavPack or MP3.')
}

// Orion's generated one-shots can travel as original PCM alongside user
// samples. Store one mono file per generator, independent of how many pads use it.
function generatedDrum(voice:DrumGenerator) {
  const rate=44100
  const pcm=percussion(voice,rate)
  const bytes=new Uint8Array(44+pcm.length*2)
  const data=new DataView(bytes.buffer)
  bytes.set(new TextEncoder().encode('RIFF'))
  data.setUint32(4,bytes.length-8,true)
  bytes.set(new TextEncoder().encode('WAVEfmt '),8)
  data.setUint32(16,16,true)
  data.setUint16(20,1,true)
  data.setUint16(22,1,true)
  data.setUint32(24,rate,true)
  data.setUint32(28,rate*2,true)
  data.setUint16(32,2,true)
  data.setUint16(34,16,true)
  bytes.set(new TextEncoder().encode('data'),36)
  data.setUint32(40,pcm.length*2,true)
  pcm.forEach((x,i)=>data.setInt16(44+i*2,Math.max(-32768,Math.min(32767,Math.round(x*32767))),true))
  return bytes
}

export function exportFlZip(project: Project): Uint8Array {
  return pack(project,new Map())
}

export async function exportPlayableFlZip(project:Project, progress?:(text:string)=>void,signal?:AbortSignal) {
  const rendered=await renderGenerators(project,progress,signal)
  progress?.('Packing FL Studio project')
  signal?.throwIfAborted()
  return pack(rendered.project,rendered.files)
}

function pack(project:Project, rendered:ReadonlyMap<string,Uint8Array>) {
  const samples = new Map<string,string>()
  const files: Record<string,Uint8Array> = {}
  let size = 0, count=0
  const store=(name:string,audio:Uint8Array)=>{
    size+=audio.length
    if (++count>2047 || audio.length>maxAudio || size>192*MiB) throw new Error('Too much audio for the exchange ZIP.')
    files[name]=audio
  }
  const sampleFile=(id:string,label:string,url:string)=>{
    const mark = url.indexOf(';base64,')
    if (mark < 0 || url.length > maxAudio*4/3 + 256) throw new Error('Invalid or oversized embedded sample.')
    const raw = atob(url.slice(mark + 8))
    const audio = new Uint8Array(raw.length)
    for (let at=0; at<raw.length; at++) audio[at] = raw.charCodeAt(at)
    const name=label+'.'+audioExtension(audio)
    store(name,audio)
    samples.set(id,name)
  }
  const drumFile=(id:string,voice:DrumGenerator)=>{
    const name='Orion '+drumGenerators[voice]+'.wav'
    if(!files[name])store(name,generatedDrum(voice))
    samples.set(id,name)
  }
  for (const [i,channel] of project.channels.entries()) {
    const pcm=rendered.get(channel.id)
    if(pcm) {
      const name=(i+1)+' - '+stem(channel.name)+'.wav'
      store(name,pcm)
      samples.set(channel.id,name)
    } else if(channel.drum)channel.drum.pads.forEach((pad,p)=>pad.layers.forEach((layer,l)=>{
      const id=drumLayerId(channel.id,p,l)
      if(layer.sample)sampleFile(id,(i+1)+' - '+(p+1)+' - '+(l+1)+' - '+stem(pad.name),layer.sample)
      else if(layer.voice!=='sample'&&!layer.source)drumFile(id,layer.voice)
    }))
    else if(!channel.font&&!channel.flex&&!channel.directWave&&Object.hasOwn(drumGenerators,channel.voice))drumFile(channel.id,channel.voice as DrumGenerator)
    else if(channel.voice==='sample'&&channel.sample)sampleFile(channel.id,(i+1)+' - '+stem(channel.name),channel.sample)
  }
  const records=new Map<string,Uint8Array>()
  for(const strip of project.inserts)for(const fx of strip.effects){
    if(fx?.type!=='scratcher'||!fx.impulse)continue
    const name=scratchLeaf(fx)
    if(!name||!/^[a-zA-Z0-9_-]{1,80}\.wav$/.test(name))throw new Error('Invalid Scratcher sample name.')
    const wav=scratchWav(fx)
    const existing=records.get(key(name))
    if(existing){
      if(!existing.every((b,i)=>wav[i]===b)||wav.length!==existing.length)
        throw new Error('Two Scratcher samples share a filename. Rename one and retry.')
    }else{
      store(name,wav)
      records.set(key(name),wav)
    }
  }
  const flp=writeFlp(project,samples,new Set(rendered.keys()))
  if(flp.length>128*MiB || size+flp.length>255*MiB)throw new Error('Project too large for exchange ZIP.')
  files[stem(project.name)+'.flp'] = flp
  return zipSync(files, {level: 0})
}

interface Entry {
  name: string
  relative: string
  body: Uint8Array
  size: number
  checksum: number
  compressed: boolean
}

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Malformed, encrypted or unsupported ZIP archive.')
}

// Inspect the declared sizes before allocating. Read only the project and
// unambiguous audio references. Nothing in the ZIP is extracted to disk.
function directory(bytes: Uint8Array): Entry[] {
  if (bytes.length > maxFile) throw new Error('Choose a ZIP up to 256 MiB.')
  const d = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const u16 = (at: number) => d.getUint16(at,true)
  const u32 = (at: number) => d.getUint32(at,true)
  let end = bytes.length - 22
  while (end >= Math.max(0,bytes.length-65557) && (u32(end)!==0x06054b50 || end+22+u16(end+20)!==bytes.length)) end--
  check(end >= Math.max(0,bytes.length-65557) && u32(end+4)===0)
  const count = u16(end+10)
  const central = u32(end+16)
  check(count > 0 && count <= 2048 && u16(end+8)===count && central+u32(end+12)===end)
  const entries: Entry[] = []
  const decoder = new TextDecoder()
  const paths = new Set<string>()
  let at = central, expanded = 0
  for (let i=0; i<count; i++) {
    check(at+46<=end && u32(at)===0x02014b50)
    const flags = u16(at+8), method = u16(at+10), checksum = u32(at+16)
    const packed = u32(at+20), size = u32(at+24), nameLen = u16(at+28), local = u32(at+42)
    check((flags & 1)===0 && (method===0 || method===8) && (method!==0 || size===packed) &&
      nameLen>0 && nameLen<=4096 && local+30<=central && u32(local)===0x04034b50)
    check(flags===u16(local+6) && method===u16(local+8) && nameLen===u16(local+26))
    if (!(flags & 8)) check(checksum===u32(local+14) && packed===u32(local+18) && size===u32(local+22))
    const start = local + 30 + nameLen + u16(local+28)
    check(start+packed<=central && at+46+nameLen<=end)
    const encoded = bytes.subarray(at+46, at+46+nameLen)
    check(encoded.every((b,j) => bytes[local+30+j]===b))
    const path = decoder.decode(encoded).replaceAll('\\','/')
    check(!/^(?:\/|[a-z]:)|(?:^|\/)\.\.(?:\/|$)|[\u0000-\u001f]/i.test(path) && !paths.has(key(path)))
    paths.add(key(path))
    at += 46 + nameLen + u16(at+30) + u16(at+32)
    expanded += size
    if (expanded > maxFile) throw new Error('ZIP expands beyond 256 MiB.')
    const name = path.split('/').pop()
    if (!name || path.startsWith('__MACOSX/') || name.startsWith('._')) continue
    entries.push({name, relative:path, body: bytes.subarray(start,start+packed), size, checksum, compressed: method===8})
  }
  check(at === end)
  return entries
}

const crcTable = Uint32Array.from({length: 256}, (_,i) => {
  let x = i
  for (let j=0; j<8; j++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0)
  return x
})

function extract(entry: Entry): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(entry.size)
  if (!entry.compressed) out.set(entry.body)
  else {
    let written = 0
    const stream = new Inflate(chunk => {
      check(written + chunk.length <= entry.size)
      out.set(chunk, written)
      written += chunk.length
    })
    for (let i=0; i<entry.body.length; i+=8192) {
      stream.push(entry.body.subarray(i,i+8192), i+8192 >= entry.body.length)
    }
    check(written === entry.size)
  }
  let crc = 0xffffffff
  for (let i=0; i<out.length; i++) crc = (crc >>> 8) ^ crcTable[(crc ^ out[i]!) & 255]!
  if (((crc ^ 0xffffffff) >>> 0) !== entry.checksum) throw new Error('ZIP checksum mismatch.')
  return out
}

export async function importFlZip(bytes: Uint8Array, name: string) {
  const entries = directory(bytes)
  const projects = entries.filter(e => /\.flp$/i.test(e.name))
  if (projects.length !== 1) throw new Error('Choose a ZIP containing exactly one FLP project.')
  const file = projects[0]!
  if (file.size > 128*MiB) throw new Error('FLP project exceeds 128 MiB.')
  const refs = new Map<string,string>()
  const {project,warnings} = importFL(extract(file),file.name || name,refs)
  const audio = new Map<string, Entry | null>()
  for (const entry of entries) {
    if (!audioExt.test(entry.name) && !/\.wv$/i.test(entry.name)) continue
    const id = key(entry.name)
    audio.set(id, audio.has(id) ? null : entry)
  }
  let relinked = 0, failed = 0, encoded = project.channels.reduce((n,c)=>
    n+(c.sample?.length??0)+(c.font?.samples.reduce((s,a)=>s+a.sample.length,0)??0),0)
  const cues=new Map<string,SliceCues>()
  const waveFiles=new Set(project.channels.flatMap(c=>waveReferences(c).map(ref=>key(ref.source))))
  const cache = new Map<Entry, Awaited<ReturnType<typeof embedAudio>> | null>()
  const link=async(source:string)=>{
    const sample = audio.get(key(source))
    if (!sample || sample.size > maxAudio || encoded + sample.size * 4/3 + 64 >= maxFile) return
    if (!cache.has(sample)) {
      const type = /\.wv$/i.test(sample.name) ? 'audio/wavpack' : 'application/octet-stream'
      const raw=extract(sample)
      const regions=sliceCues(raw)
      if(regions)cues.set(key(source),regions)
      const blob = new File([raw],sample.name,{type})
      cache.set(sample, await embedAudio(blob,waveFiles.has(key(source))).catch(() => null))
    }
    const info = cache.get(sample)
    if (!info || encoded + info.sample.length>=maxFile) { failed++; return }
    encoded += info.sample.length
    relinked++
    return info
  }
  let total=0
  for (const channel of project.channels) {
    if(channel.directWave) {
      for(const ref of waveReferences(channel)) {
        total++
        const info=await link(ref.source)
        if(info&&!linkWave(channel,ref.index,info)){relinked--;failed++}
      }
    } else if(channel.drum) {
      for(const ref of drumReferences(channel)) {
        total++
        const info=await link(ref.source)
        if(info)linkDrum(ref.layer,info)
      }
    } else {
      const source = refs.get(channel.id)
      if (!source) continue
      total++
      const info=await link(source)
      if(info) {
        Object.assign(channel,info,{voice:'sample'})
        const markers=cues.get(key(source))
        if(channel.slices)resolveSlices(channel,markers)
        if(channel.granular&&markers)channel.granular.regions=markers.regions.map(r=>r.start/markers.rate)
      }
    }
  }
  // Keep the validated archive-relative path for same-name impulses from
  // different packs. Decompress only approved, matched members on demand.
  const effects=project.inserts.flatMap(strip=>strip.effects)
  const records=effects.some(fx=>fx?.type==='scratcher'&&fx.impulsePath)
  const ir=await relinkImpulses(effects,{
    name,truncated:false,entries:entries.filter(entry=>entry.size<=32*MiB).map(entry=>({
      name:entry.name,relative:entry.relative,
      file:async()=>new File([extract(entry)],entry.name,{type:/\.wv$/i.test(entry.name)?'audio/wavpack':'application/octet-stream'}),
    })),
  })
  if(ir.loaded||ir.missing.length)warnings.push('Relinked '+ir.loaded+' of '+(ir.loaded+ir.missing.length)+(records?' effect samples.':' impulse responses.'))
  if (total) warnings.unshift('Relinked ' + relinked + ' of ' + total + ' samples.')
  if (failed) warnings.push('Some audio could not be decoded.')
  warnings.push('Missing samples and plugins use built-in voices.')
  return {project:parseProject(project),warnings}
}
