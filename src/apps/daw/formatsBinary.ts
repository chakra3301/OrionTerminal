import { clamp, makeInsert, type Project, type Voice } from './model'

export class Reader {
  private at = 0
  private readonly view: DataView
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  get remaining() { return this.bytes.length - this.at }
  private advance(count: number) {
    if (count > this.remaining || count < 0) throw new Error('Truncated sequence or invalid block length.')
    this.at += count
    return this.at - count
  }
  byte() { return this.view.getUint8(this.advance(1)) }
  word(le = false) { return this.view.getUint16(this.advance(2), le) }
  dword(le = false) { return this.view.getUint32(this.advance(4), le) }
  take(size: number) {
    return this.bytes.subarray(this.advance(size), this.at)
  }
  tag() { return String.fromCharCode(...this.take(4)) }
  // FL stores the least significant group first. A MIDI VLQ is big endian.
  variable(le = false) {
    let value = 0
    for (let i = 0; i < (le ? 5 : 4); i++) {
      const b = this.byte()
      value = le ? value + (b & 127) * 128 ** i : value * 128 + (b & 127)
      if (value > 0xffffffff) break
      if (b < 128) return value
    }
    throw new Error('Invalid variable-length number in sequence.')
  }
}

export function safeName(text: string, limit = 100) {
  return text.split('\0', 1)[0]!.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, limit)
}

export function inferVoice(name: string): Voice {
  if (/3x\s*osc|three oscillator/i.test(name)) return 'osc3'
  if (/kick|bassdrum|\bbd\b/i.test(name)) return 'kick'
  if (/clap|snap/i.test(name)) return 'clap'
  if (/snare|rim|\bsd\b/i.test(name)) return 'snare'
  if (/open.*hat|hat.*open|\boh\b|cymbal|crash|ride/i.test(name)) return 'openhat'
  if (/hat|shaker|tamb|\bhh\b|\bch\b/i.test(name)) return 'hat'
  if (/tom|perc|bongo|conga/i.test(name)) return 'tom'
  if (/bass|808|sub/i.test(name)) return 'bass'
  if (/pluck|bell|guitar|arp/i.test(name)) return 'pluck'
  if (/pad|string|choir|vocal|vox|atmos/i.test(name)) return 'pad'
  if (/saw|lead|brass/i.test(name)) return 'saw'
  if (/harm(or|less)|gms|poizone|toxic biohazard/i.test(name)) return 'saw'
  if (/sakura|ogun|autogun/i.test(name)) return 'pluck'
  if (/morphine|\bflex\b/i.test(name)) return 'pad'
  if (/drumpad|fruity drumsynth live|drumaxx|\bfpc\b/i.test(name)) return 'tom'
  return 'keys'
}

export function percussionVoice(pitch:number):Voice {
  switch (pitch) {
    case 35: case 36: return 'kick'
    case 37: case 38: case 40: return 'snare'
    case 39: return 'clap'
    case 42: case 44: return 'hat'
    case 46: case 49: case 51: case 52: case 53: case 55: case 57: case 59: return 'openhat'
    default: return 'tom'
  }
}

export function finishImport(project: Project, filename: string, warnings: Set<string>) {
  if (project.name === 'Untitled') project.name = safeName(filename.replace(/\.[^.]+$/, '')) || 'Untitled'
  if (project.bpm < 10 || project.bpm > 522) {
    warnings.add('Tempo limited to 10–522 BPM.')
    project.bpm = clamp(project.bpm, 10, 522)
  }
  const lastInsert = Math.max(0, ...project.channels.map(c => c.insert))
  while (project.inserts.length <= lastInsert) project.inserts.push(makeInsert(project.inserts.length))
  if (project.patterns.some(p => p.length > 1_000_000) ||
      [project,...project.alternates??[]].some(row=>row.clips.some(c => c.start + c.length > 1_000_000 || (c.offset ?? 0) > 1_000_000))) {
    throw new Error('The sequence exceeds one million steps.')
  }
  return {project, warnings: [...warnings]}
}
