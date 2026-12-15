import { clamp, type Osc3Settings } from './model'
import type { Shape } from './synth'
import { defaultOsc3 } from './synth'

// Event 213, 3x Osc private-state revisions 10–14. The seven-control
// stride follows the published dial tags. The two mix dials precede
// oscillators two and three. Revision 12 adds phase randomness before
// the four switches. Revision 14 also carries sampler envelopes.
const lengths = new Map([[10,84],[11,88],[12,92],[13,93],[14,460]])
const shapes: Shape[] = ['Sine','Triangle','Square','Saw','Rounded saw','Noise','Draw']

export function readOsc3(data: DataView, version: number): Osc3Settings | undefined {
  if (data.byteLength < 4) return
  // The 2.5.4 preset predates the revision word. Its inferred order is
  // wave/coarse/fine for each oscillator, separated by the two mix dials.
  const legacy = version === 2_005_004 && data.byteLength === 44
  const revision = legacy ? 0 : data.getUint32(0,true)
  if (!legacy && lengths.get(revision) !== data.byteLength) return
  const slider = (tag: number) => {
    if (!legacy) return data.getInt32(4 + 4*tag, true)
    const control = tag % 7
    if (control === 0 || control === 4 || control === 5) return 0
    const index = Math.floor(tag/7) * 4 + (control === 6 ? 3 : control-1)
    return data.getInt32(4*index, true)
  }
  const flag = (i: number) => revision >= 11 && !!data.getUint8((revision >= 12 ? 88 : 84) + i)
  const mix2 = clamp(slider(6)/128,0,1)
  const mix3 = clamp(slider(13)/128,0,1)
  const am = flag(3)
  const remaining = am ? 1 : 1-mix3
  const levels = [(1-mix2)*remaining, mix2*remaining, mix3]
  return {
    ...(revision>=13?{highQuality:!!data.getUint8(92)}:{}),
    ...(remaining===0&&mix2?{hiddenMix:mix2}:{}),
    am, phaseRandom: revision>=12 ? clamp(slider(20)/64,0,1) : 0,
    oscillators: levels.map((level,i) => {
      const dial = (offset: number) => slider(7*i+offset)
      return {
        level, invert:flag(i), wave:shapes[dial(1)] ?? 'Sine',
        coarse:clamp(dial(2),-24,24), fine:clamp(dial(3),-100,100),
        pan:clamp(dial(0)/64,-1,1), phase:clamp(dial(4)/64,-1,1)*180,
        detune:clamp(dial(5),-50,50),
      }
    }),
  }
}

// Generate a revision 12 control block from scratch. FL uses two blend
// controls for three voices, so absolute oscillator levels become ratios.
export function writeOsc3(settings = defaultOsc3) {
  const data = new Uint8Array(settings.highQuality===undefined?92:93)
  const view = new DataView(data.buffer)
  view.setUint32(0,data.length===93?13:12,true)
  if(data.length===93)data[92]=Number(!!settings.highQuality)
  const slider = (tag:number,value:number) => view.setInt32(4+4*tag,Math.round(value),true)
  const osc = settings.oscillators
  for (let i=0; i<3; i++) {
    const channel = osc[i]!
    const at = i*7
    // A drawn waveform needs a separate sample. The exchange preset is
    // self-contained, so use a sine there and a square for pulse waves.
    const wave = channel.wave==='Draw' ? 'Sine' : channel.wave==='Pulse' ? 'Square' : channel.wave
    slider(at,channel.pan*64)
    slider(at+1,shapes.indexOf(wave))
    slider(at+2,channel.coarse)
    slider(at+3,channel.fine)
    slider(at+4,channel.phase*64/180)
    slider(at+5,clamp(channel.detune,-50,50))
    data[88+i] = channel.invert ? 1 : 0
  }
  const [a,b,c] = [osc[0]!.level,osc[1]!.level,osc[2]!.level] as const
  slider(6,a+b ? b*128/(a+b) : (settings.hiddenMix??0)*128)
  slider(13,settings.am ? c*128 : a+b+c ? c*128/(a+b+c) : 0)
  slider(20,settings.phaseRandom*64)
  data[91] = settings.am ? 1 : 0
  return data
}
