// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { renderWav } from './audio'
import { balance, compileScore, pcm16, swingOffset, valueAt, visitWindow, type Score } from './audioPlan'
import { percussion, sampleRegion } from './audioVoices'
import { canRoute, isValidRouting, routingPlan } from './audioRouting'
import { emptyProject, makeChannel } from './model'

function fixture() {
  const project = emptyProject()
  project.bpm = 120
  const channel = makeChannel('keys', 'Keys', 1)
  const pattern = project.patterns[0]!
  pattern.length = 8
  project.channels = [channel]
  pattern.notes = [0,1,4,7].map(start => ({
    channel: channel.id, id: 'n' + start, start, length: 2, pitch: 60, velocity: 1,
  }))
  project.clips.push({id:'clip',pattern:pattern.id,track:2,start:2,length:12,offset:1})
  return {project, channel, pattern}
}

function events(score: Score, from: number, to: number, chase: boolean) {
  const result: (string | number)[][] = []
  visitWindow(score, from, to, chase, (_, note, at, elapsed, duration) => {
    result.push([note.id, at, elapsed, duration])
  })
  return result
}

describe('audio transport', () => {
  it('preserves sliced note offsets, repeating clip phases and gates at the clip end', () => {
    const {project,pattern} = fixture()
    const score = compileScore(project,'song',pattern.id)
    expect(score.seconds).toBe(.125)
    expect(score.length).toBe(16)
    expect(events(score,0,16,true)).toEqual([
      ['n0',2,.125,.125],['n1',2,0,.25],['n4',5,0,.25],['n7',8,0,.25],
      ['n0',9,0,.25],['n1',10,0,.25],['n4',13,0,.125],
    ])
  })

  it('produces the same notes for one render pass and successive scheduling windows', () => {
    const {project,pattern} = fixture()
    const score = compileScore(project,'song',pattern.id)
    const incremental = Array.from({length:16}, (_,i) => events(score,i,i+1,i===0)).flat()
    expect(incremental).toEqual(events(score,0,16,true))
  })

  it('seeks into sustained notes only on a transport jump', () => {
    const {project,pattern} = fixture()
    const score = compileScore(project,'song',pattern.id)
    expect(events(score,5.5,6,true)).toEqual([['n4',5.5,.0625,.1875]])
    expect(events(score,5.5,6,false)).toEqual([])
    expect(events(score,9,10,true)).toEqual([['n7',9,.125,.125], ['n0',9,0,.25]])
    expect(events(score,9,10,false)).toEqual([['n0',9,0,.25]])
  })

  it('ignores muted notes on initial playback, seeks and subsequent repeats', () => {
    const {project, pattern} = fixture()
    pattern.notes[0]!.muted = true
    expect(events(compileScore(project,'song',pattern.id),0,16,true).map(e=>e[0])).not.toContain('n0')
    expect(events(compileScore(project,'pattern',pattern.id),0,8,true)).toHaveLength(3)
  })

  it('mutes individual clips and whole tracks without affecting pattern playback', () => {
    const {project,pattern} = fixture()
    project.mutedTracks = [2]
    expect(events(compileScore(project,'song',pattern.id),0,16,true)).toEqual([])
    project.mutedTracks = []
    project.clips[0]!.muted = true
    expect(events(compileScore(project,'song',pattern.id),0,16,true)).toEqual([])
    const score = compileScore(project,'pattern',pattern.id)
    expect(score.length).toBe(8)
    expect(events(score,0,8,true)).toHaveLength(4)
  })

  it('swings odd sixteenths while pinning the outer half of each pair', () => {
    const {project,pattern} = fixture()
    pattern.notes[3]!.start = 6.5
    project.swing = 1
    const score = compileScore(project,'pattern',pattern.id)
    expect(events(score,0,8,true).map(e=>e[1])).toEqual([0,1.5,4,6.5])
  })

  it('quantizes swing delays to imported ticks and scales with beat length',()=>{
    expect([.5,.75,1,1.25,1.5].map(s=>swingOffset(s,1))).toEqual([0,.25,.5,.25,0])
    expect(swingOffset(1,.703125)).toBe(84/240)
    expect(swingOffset(1,.703125,4,96)).toBe(8/24)
    expect(swingOffset(1,1,8)).toBe(0)
    expect(swingOffset(2,1,8)).toBe(1)
    expect(swingOffset(1.5,.5,2)).toBe(.125)
  })

  it('uses the same meter-relative swing for dynamic and static scheduling',()=>{
    const {project,pattern}=fixture()
    project.signature={numerator:3,denominator:2}
    project.swing=1
    pattern.notes[1]!.start=2
    const starts=()=>events(compileScore(project,'song',pattern.id),0,16,true).map(e=>e[1])
    const original=starts()
    project.automation=[{target:'swing',id:'s',insert:0,points:[{step:0,value:1}]}]
    expect(starts()).toEqual(original)
    const score=compileScore(project,'song',pattern.id)
    expect(events(score,4,4.2,false)).toEqual([['n1',4,0,.25]])
  })

  it('rejects long exports before allocating an audio context', async () => {
    const {project,pattern} = fixture()
    project.clips[0]!.length = 1_000_000
    await expect(renderWav(project,'song',pattern.id)).rejects.toThrow(/20 minutes/)
  })
})

describe('mixer routing', () => {
  it('guards against direct, indirect and latent zero-level feedback', () => {
    const {inserts} = emptyProject()
    inserts[2]!.route = 3
    inserts[3]!.sends = [{insert:4, amount:0}]
    expect(isValidRouting(inserts)).toBe(true)
    expect(canRoute(inserts,4,1)).toBe(true)
    expect(canRoute(inserts,4,0)).toBe(true)
    expect(canRoute(inserts,0,4)).toBe(false)
    expect(canRoute(inserts,4,4)).toBe(false)
    expect(canRoute(inserts,4,2)).toBe(false)
    inserts[4]!.route = 2
    expect(isValidRouting(inserts)).toBe(false)
    expect(() => routingPlan(inserts,[1])).toThrow(/feedback/)
  })

  it('validates indices, levels and unique output targets', () => {
    const {inserts} = emptyProject()
    for (const insert of [0,1,2.5,-1,100]) {
      inserts[1]!.sends = [{insert, amount:1}]
      expect(isValidRouting(inserts)).toBe(false)
    }
    for (const amount of [NaN,-.001,1.251,Infinity]) {
      inserts[1]!.sends = [{insert:2, amount}]
      expect(isValidRouting(inserts)).toBe(false)
    }
    inserts[1]!.sends = [{insert:2,amount:.3}, {insert:2,amount:.6}]
    expect(isValidRouting(inserts)).toBe(false)
    inserts[1]!.sends = [{insert:2,amount:1.25}, {insert:3,amount:.6}]
    expect(isValidRouting(inserts)).toBe(true)
    inserts[0]!.route = 0
    expect(isValidRouting(inserts)).toBe(false)
  })

  it('keeps downstream effect returns but mutes unrelated inputs on source solo', () => {
    const {inserts} = emptyProject()
    inserts[1]!.route=2
    inserts[2]!.sends=[{insert:3,amount:.25}]
    inserts[1]!.solo=true
    const plan = routingPlan(inserts,[1,3,4])
    expect(plan.used).toEqual(new Set([0,1,2,3,4]))
    expect(plan.inputs).toEqual(new Set([1]))
    expect(plan.audible).toEqual(new Set([0,1,2,3]))
    expect(plan.edges[2]).toEqual([{insert:0,amount:1},{insert:3,amount:.25}])
  })

  it('solos the return without leaking dry signals', () => {
    const {inserts} = emptyProject()
    inserts[1]!.sends=[{insert:2,amount:.4}]
    inserts[2]!.route=3
    inserts[2]!.solo=true
    const plan = routingPlan(inserts,[0,1,3,4])
    expect(plan.inputs).toEqual(new Set([1,2]))
    expect(plan.audible).toEqual(new Set([0,1,2,3]))
    expect(plan.edges[1]).toEqual([{insert:0,amount:0},{insert:2,amount:.4}])
  })
})

describe('audio rendering', () => {
  it('matches the prior FL Balance model at unity within single-precision rounding', () => {
    expect(balance(0)).toEqual([1,1,0,0])
    for (const [pan, reference] of [
      [-65, [.84110582,.34236625,.49873957,0]],
      [64, [.34985438,.84462321,0,.49476883]],
      [128, [0,.70710677,0,.70710677]],
    ] as const) {
      balance(pan / 128).forEach((v,i)=>expect(v).toBeCloseTo(reference[i]!, 6))
    }
  })

  it('holds the outer points and linearly interpolates automation', () => {
    const line = [{step:1,value:.2}, {step:4,value:.8}]
    expect(valueAt(line,0)).toBe(.2)
    expect(valueAt(line,2.5)).toBeCloseTo(.5)
    expect(valueAt(line,9)).toBe(.8)
  })

  it('trims in forward sample space before reversing and keeps a nonempty region', () => {
    const {channel} = fixture()
    channel.sampleStart = .15
    channel.sampleEnd = .4
    expect(sampleRegion(channel,100)).toEqual({first:15,last:40})
    channel.reverse = true
    expect(sampleRegion(channel,100)).toEqual({first:60,last:85})
    channel.sampleStart = 1
    expect(sampleRegion(channel,100)).toEqual({first:0,last:1})
  })

  it('generates repeatable drum transients at both common playback rates', () => {
    for (const kind of ['kick','tom','snare','clap','hat','openhat','click'] as const) {
      for (const rate of [44100,48000]) {
        const hit = percussion(kind,rate)
        expect(hit.some(x => Math.abs(x) > .05)).toBe(true)
        expect(hit.every(Number.isFinite)).toBe(true)
        const again = percussion(kind, rate)
        expect(hit.every((v,i) => v === again[i])).toBe(true)
      }
    }
  })

  it('interleaves, clips and labels signed little-endian stereo PCM', async () => {
    const blob = pcm16(new Float32Array([-2,.5,1]), new Float32Array([2,-.5,0]), 44100)
    expect(blob.type).toBe('audio/wav')
    const bytes = await blob.arrayBuffer()
    const view = new DataView(bytes)
    expect(new TextDecoder().decode(bytes.slice(0,4))).toBe('RIFF')
    expect(new TextDecoder().decode(bytes.slice(8,16))).toBe('WAVEfmt ')
    expect(view.getUint16(22,true)).toBe(2)
    expect(view.getUint32(24,true)).toBe(44100)
    expect(view.getUint32(40,true)).toBe(12)
    expect([...new Int16Array(bytes,44)]).toEqual([-32768,32767,16384,-16384,32767,0])
  })
})
