import { clamp, type Channel } from './model'

export interface SoundFontSample {
  sample: string
  root: number
  tune: number
  duration: number
  loopStart?: number
  loopEnd?: number
}
export interface SoundFontZone {
  source: number
  low: number
  high: number
  velMin: number
  velMax: number
  volume: number
  pan: number
  attack: number
  decay: number
  sustain: number
  release: number
  tune: number
  scale?: number
}
export interface SoundFontPatch {
  preset: string
  bank: number
  program: number
  samples: SoundFontSample[]
  zones: SoundFontZone[]
}
export interface FontPreset { id:number; name:string; bank:number; program:number }
export interface SoundFont {
  name:string
  presets:FontPreset[]
  patch:(id:number)=>SoundFontPatch
}

const MiB = 1024*1024
export const maxFontSize = 256*MiB
const maxEncoded = 96*MiB
const maxSamples = 128
const maxZones = 512
const prefix = 'data:audio/wav;base64,'
function check(ok:unknown, field:string):asserts ok {
  if (!ok) throw new Error('Invalid SoundFont '+field+'.')
}
const number = (v:number,lo:number,hi:number) => Number.isFinite(v) && v>=lo && v<=hi
const index = (v:number,max:number) => Number.isInteger(v) && number(v,0,max)

export function validateFont(value: unknown):number {
  const p = value as SoundFontPatch
  check(p && typeof p.preset==='string' && p.preset.length<=128 && index(p.bank,16383)
    && index(p.program,127), 'preset')
  check(Array.isArray(p.samples) && p.samples.length && p.samples.length<=maxSamples
    && Array.isArray(p.zones) && p.zones.length && p.zones.length<=maxZones,'instrument')
  let encoded = 0
  for (const s of p.samples) {
    check(s && typeof s.sample==='string' && s.sample.startsWith(prefix) && s.sample.length>prefix.length
      && index(s.root,127) && number(s.tune,-120,120) && number(s.duration,1/192000,3600),'sample')
    encoded += s.sample.length
    check(encoded<=maxEncoded,'size')
    check(/^data:audio\/wav;base64,[A-Za-z0-9+/]+={0,2}$/.test(s.sample),'audio')
    check((s.loopStart===undefined && s.loopEnd===undefined) ||
      (s.loopStart!==undefined && s.loopEnd!==undefined && number(s.loopStart,0,s.duration)
        && number(s.loopEnd,0,s.duration) && s.loopStart<s.loopEnd),'loop')
  }
  for (const z of p.zones) {
    check(z && index(z.source,p.samples.length-1) && index(z.low,127) && index(z.high,127) && z.low<=z.high
      && index(z.velMin,127) && index(z.velMax,127) && z.velMin<=z.velMax && number(z.volume,0,1)
      && number(z.pan,-1,1) && number(z.attack,0,30) && number(z.decay,0,30) && number(z.release,0,30)
      && number(z.sustain,0,1) && number(z.tune,-120,120)
      && (z.scale===undefined || number(z.scale,0,1.2)), 'zone')
  }
  return encoded
}

function tag(data: DataView, at:number) {
  return String.fromCharCode(data.getUint8(at),data.getUint8(at+1),data.getUint8(at+2),data.getUint8(at+3))
}
function sub(data: DataView, at:number, length:number) {
  return new DataView(data.buffer,data.byteOffset+at,length)
}
function label(data: DataView, at=0, length=20) {
  const b = new Uint8Array(data.buffer,data.byteOffset+at,Math.min(length,data.byteLength-at))
  return new TextDecoder('windows-1252').decode(b).split('\0',1)[0]!.replace(/[\x00-\x1f]/g,' ').trim()
}

// SoundFont 2.04 RIFF layout, sections 6–8. A final header and bag
// terminate each index range. The sentinel itself never becomes a voice.
function tables(bytes:Uint8Array) {
  if (bytes.length>maxFontSize) throw new Error('Choose a SoundFont up to 256 MiB.')
  const data = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  check(bytes.length>=12 && tag(data,0)==='RIFF' && tag(data,8)==='sfbk','signature')
  const stop = data.getUint32(4,true)+8
  check(stop>=12 && stop<=bytes.length,'length')
  const result = new Map<string,DataView>()
  let visited=0
  function walk(from:number, end:number, group:string) {
    for (let at=from; at<end;) {
      check(++visited<=4096 && at+8<=end,'chunk header')
      const id = tag(data,at)
      const length = data.getUint32(at+4,true)
      at += 8
      check(at+length<=end,'chunk size')
      if (!group && id==='LIST') {
        check(length>=4,'list')
        walk(at+4,at+length,tag(data,at))
      } else if ((group==='INFO' && ['INAM','ifil'].includes(id)) ||
        (group==='sdta' && ['smpl','sm24'].includes(id)) ||
        (group==='pdta' && ['phdr','pbag','pmod','pgen','inst','ibag','imod','igen','shdr'].includes(id))) {
        check(!result.has(id),'duplicate '+id)
        result.set(id,sub(data,at,length))
      }
      at += length+(length&1)
      check(at<=end,'padding')
    }
  }
  walk(12,stop,'')
  const version = result.get('ifil')
  if (version && (version.byteLength<4 || version.getUint16(0,true)!==2)) {
    throw new Error('Choose an uncompressed SoundFont 2 bank.')
  }
  const pcm = result.get('smpl')
  check(pcm && pcm.byteLength>=4 && !(pcm.byteLength%2),'sample data')
  if (tag(pcm,0)==='OggS') throw new Error('Compressed SoundFont samples are unsupported.')
  const low = result.get('sm24')
  check(!low || low.byteLength>=pcm.byteLength/2,'24-bit sample data')
  function table(id:string,width:number,minimum=2) {
    const data = result.get(id)
    check(data && data.byteLength%width===0 && data.byteLength>=width*minimum &&
      data.byteLength/width<=65536,id+' records')
    return data
  }
  return {
    name:result.has('INAM') ? label(result.get('INAM')!,0,128) : '', pcm, low,
    phdr:table('phdr',38), pbag:table('pbag',4), pgen:table('pgen',4,1),
    inst:table('inst',22), ibag:table('ibag',4), igen:table('igen',4,1), shdr:table('shdr',46),
  }
}
type Tables = ReturnType<typeof tables>
type Generators = Map<number,number>

function checkIndices(headers:DataView,stride:number,offset:number,bags:DataView,gens:DataView) {
  const verify = (data:DataView,width:number,field:number,limit:number) => {
    let prev=0
    for (let at=field; at<data.byteLength; at+=width) {
      const n=data.getUint16(at,true)
      check(n>=prev && n<=limit,'zone index')
      prev=n
    }
  }
  verify(headers,stride,offset,bags.byteLength/4-1)
  verify(bags,4,0,gens.byteLength/4)
}

function zones(data:Tables, id:number, preset:boolean, budget:{left:number}) {
  const {phdr,pbag,pgen,inst,ibag,igen} = data
  const headers = preset ? phdr : inst, stride = preset ? 38 : 22
  const bags = preset ? pbag : ibag, gens = preset ? pgen : igen
  const endGen = preset ? 41 : 53
  const at = id*stride + (preset ? 24 : 20)
  check(at+stride+2<=headers.byteLength,'instrument index')
  const begin = headers.getUint16(at,true), end = headers.getUint16(at+stride,true)
  let global:Generators|undefined
  const results:Generators[] = []
  for (let i=begin; i<end; i++) {
    const start=bags.getUint16(i*4,true), stop=bags.getUint16(i*4+4,true)
    budget.left -= 1+stop-start
    check(budget.left>=0 && results.length<4096,'zone count')
    const vals:Generators=new Map(global)
    for (let j=start; j<stop; j++) {
      const op=gens.getUint16(j*4,true)
      if (op>60) continue
      const val = op===endGen ? gens.getUint16(j*4+2,true) : gens.getInt16(j*4+2,true)
      vals.set(op,val)
    }
    if (vals.has(endGen)) results.push(vals)
    else if (i===begin) global=vals
  }
  return results
}

function wave(data:Tables, start:number,end:number,rate:number) {
  const width = data.low ? 3 : 2
  const length = (end-start)*width
  const wav = new Uint8Array(44+length+(length&1))
  const view = new DataView(wav.buffer)
  wav.set([82,73,70,70,0,0,0,0,87,65,86,69,102,109,116,32,16,0,0,0,1,0,1,0])
  view.setUint32(4,wav.length-8,true)
  view.setUint32(24,rate,true)
  view.setUint32(28,rate*width,true)
  view.setUint16(32,width,true)
  view.setUint16(34,width*8,true)
  wav.set([100,97,116,97],36)
  view.setUint32(40,length,true)
  const pcm = new Uint8Array(data.pcm.buffer,data.pcm.byteOffset+start*2,(end-start)*2)
  if (data.low) {
    for (let i=0; i<end-start; i++) {
      wav[44+i*3] = data.low.getUint8(i+start)
      wav[45+i*3] = pcm[2*i]!
      wav[46+i*3] = pcm[2*i+1]!
    }
  } else wav.set(pcm,44)
  const parts=[prefix]
  const chunk=3*8192
  for (let i=0; i<wav.length; i+=chunk) {
    parts.push(btoa(String.fromCharCode(...wav.subarray(i,i+chunk))))
  }
  return parts.join('')
}

function instrument(data:Tables, preset:FontPreset):SoundFontPatch {
  const patch:SoundFontPatch={preset:preset.name,program:preset.program,bank:preset.bank,samples:[],zones:[]}
  const budget={left:250000}
  const sourceIDs=new Map<string,number>()
  let bytes=0
  for (const p of zones(data,preset.id,true,budget)) {
    for (const z of zones(data,p.get(41)!,false,budget)) {
      const range = (op:number) => {
        const a = z.get(op) ?? 0x7f00, b = p.get(op) ?? 0x7f00
        return [Math.max(a&255,b&255),Math.min(a>>>8,b>>>8,127)] as const
      }
      const [low,high]=range(43), [velMin,velMax]=range(44)
      if (low>high || velMin>velMax) continue
      if (patch.zones.length>=maxZones) throw new Error('More than 512 playable zones in this preset.')
      const at=z.get(53)!*46
      const header=data.shdr
      check(at+92<=header.byteLength,'sample index')
      const type=header.getUint16(at+44,true)
      if (![1,2,4,8].includes(type)) throw new Error('This preset requires ROM or compressed samples.')
      const pos = (field:number,fine:number,coarse:number) =>
        header.getUint32(at+field,true)+(z.get(fine) ?? 0)+(z.get(coarse) ?? 0)*32768
      const start=pos(20,0,4), end=pos(24,1,12)
      const rate=header.getUint32(at+36,true)
      check(start>=0 && end>start && end<=data.pcm.byteLength/2 && number(rate,400,192000),'sample range')
      const duration=(end-start)/rate
      check(duration<=3600,'sample duration')
      const key=z.get(58) ?? -1
      const pitch=header.getUint8(at+40)
      const root=index(key,127) ? key : pitch<=127 ? pitch : 60
      const correction=header.getInt8(at+41)/100
      const looping=!!((z.get(54) ?? 0)&1)
      const loopFrom=looping ? pos(28,2,45) : 0
      const loopTo=looping ? pos(32,3,50) : 0
      const sampleKey=[start,end,rate,root,correction,loopFrom,loopTo].join('/')
      let source=sourceIDs.get(sampleKey)
      if (source===undefined) {
        source=patch.samples.length
        if (source>=maxSamples) throw new Error('More than 128 samples in this preset.')
        bytes+=Math.ceil(((end-start)*(data.low ? 3 : 2)+45)/3)*4+prefix.length
        if (bytes>maxEncoded) throw new Error('Preset audio exceeds 96 MiB when embedded.')
        const sample:SoundFontSample={root,tune:correction,duration,sample:wave(data,start,end,rate)}
        if (looping && loopFrom>=start && loopFrom<loopTo && loopTo<=end) {
          sample.loopStart=(loopFrom-start)/rate
          sample.loopEnd=(loopTo-start)/rate
        }
        patch.samples.push(sample)
        sourceIDs.set(sampleKey,source)
      }
      const mix=(op:number,fallback=0) => (z.get(op) ?? fallback)+(p.get(op) ?? 0)
      const time=(op:number) => z.get(op)===-32768 ? 0 : Math.min(30,2**(mix(op,-12000)/1200))
      const gain=(op:number) => 10**(-clamp(mix(op),0,1440)/200)
      patch.zones.push({
        source,low,high,velMin,velMax,volume:gain(48),pan:clamp(mix(17,type===2 ? 500 : type===4 ? -500 : 0)/500,-1,1),
        attack:time(34),decay:time(36),sustain:gain(37),release:time(38),
        tune:clamp(mix(51)+mix(52)/100,-120,120),scale:clamp(mix(56,100)/100,0,1.2),
      })
    }
  }
  if (!patch.zones.length) throw new Error('This preset has no playable zones.')
  validateFont(patch)
  return patch
}

export function parseFont(bytes:Uint8Array):SoundFont {
  const data=tables(bytes)
  checkIndices(data.phdr,38,24,data.pbag,data.pgen)
  checkIndices(data.inst,22,20,data.ibag,data.igen)
  const presets:FontPreset[]=[]
  const count=data.phdr.byteLength/38-1
  if (count>8192) throw new Error('SoundFont has more than 8,192 presets.')
  for (let id=0; id<count; id++) {
    const at=id*38
    const name=label(data.phdr,at) || 'Preset '+(id+1)
    const program=data.phdr.getUint16(at+20,true), bank=data.phdr.getUint16(at+22,true)
    check(index(program,127) && index(bank,16383),'bank or preset number')
    presets.push({id,name,program,bank})
  }
  return {name:data.name,presets,patch:(id:number) => {
    check(index(id,count-1),'preset index')
    return instrument(data,presets[id]!)
  }}
}

export function fontChannel(font:SoundFontPatch, filename:string):Partial<Channel> {
  return {
    voice:'sample', font, name:font.preset, source:filename, midiProgram:font.program, midiBank:font.bank,
    sample:undefined, sampler:undefined, peaks:undefined, duration:undefined, osc3:undefined, drum:undefined, fm:undefined, additive:undefined, native:undefined, flex:undefined, directWave:undefined,piano:undefined,ogun:undefined,gms:undefined,percussion:undefined,classic:undefined,controller:undefined,transistor:undefined,traveller:undefined,granular:undefined,midiOut:undefined,mini:undefined,slices:undefined,
    tune:0, reverse:false, normalize:false, loopSample:false, sampleStart:0, sampleEnd:1, attack:0, release:0,
  }
}

export function fontMatches(font:SoundFont, channels:Channel[]) {
  const bank = new Map<number,FontPreset>()
  for (const p of font.presets) bank.set(p.bank*128+p.program,p)
  const result = new Map<string,FontPreset>()
  for (const c of channels) {
    if (c.midiProgram===undefined) continue
    const match=bank.get((c.midiBank ?? 0)*128+c.midiProgram)
    if (match) result.set(c.id,match)
  }
  return result
}
