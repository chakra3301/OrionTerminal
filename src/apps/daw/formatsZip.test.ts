import { unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { exportFlZip, exportFlp, exportPlayableFlZip, importFlZip, importSequence } from './formats'
import { renderPlan } from './formatsBounce'
import { emptyProject, makeChannel } from './model'

const decode = vi.hoisted(() => vi.fn())
vi.mock('./persistence', async importOriginal => ({
  ...await importOriginal<typeof import('./persistence')>(),
  embedAudio: decode,
}))

function sampleProject() {
  const p = emptyProject()
  p.name = 'Demo'
  const c = makeChannel('sample','Kick',1)
  c.sample = 'data:audio/wav;base64,' + btoa('RIFF' + 'test'.repeat(100))
  p.channels.push(c)
  return p
}
const filename = 'Demo.flp'
const sample = '1 - Kick.wav'
describe('FL Studio exchange ZIP', () => {
  it('writes samples without transcoding and references only files inside the ZIP', async () => {
    const project = sampleProject()
    const zip = exportFlZip(project)
    const files = unzipSync(zip)
    expect(Object.keys(files).sort()).toEqual([sample, filename])
    expect(new TextDecoder().decode(files[sample])).toBe('RIFF'+'test'.repeat(100))
    expect(importSequence(files[filename]!,filename).project.channels[0]?.source).toBe(sample)
    decode.mockResolvedValueOnce({sample:project.channels[0]!.sample, duration:.5, peaks:[0,1]})
    const result = await importFlZip(zip,'demo.zip')
    expect(result.project.channels[0]).toMatchObject({voice:'sample',sample:project.channels[0]!.sample})
    expect(result.warnings[0]).toMatch(/Relinked 1 of 1/)
  })
  it('relinks compressed nested audio ignoring case, but leaves ambiguous basenames unresolved', async () => {
    const project = sampleProject()
    const files = unzipSync(exportFlZip(project))
    const data = {'nested/DEMO.FLP':files[filename]!, 'samples/1 - KICK.WAV':files[sample]!}
    decode.mockResolvedValueOnce({sample:project.channels[0]!.sample, duration:.5, peaks:[0,1]})
    const one = await importFlZip(zipSync(data), 'demo.zip')
    expect(one.project.channels[0]?.voice).toBe('sample')
    const ambiguous = await importFlZip(zipSync({...data, [sample]:files[sample]!}), 'demo.zip')
    expect(ambiguous.project.channels[0]?.voice).toBe('kick')
    expect(ambiguous.warnings[0]).toMatch(/Relinked 0 of 1/)
  })
  it('does not include audio on channels switched to a built-in instrument', () => {
    const p = sampleProject()
    p.channels[0]!.voice = 'sine'
    expect(Object.keys(unzipSync(exportFlZip(p)))).toEqual([filename])
  })
  it('shares generated percussion across channels and supports cancellation before rendering',async()=>{
    const p=sampleProject()
    p.channels.push(makeChannel('kick','Generated',2),makeChannel('kick','Also',3))
    const files=unzipSync(await exportPlayableFlZip(p))
    expect(Object.keys(files).sort()).toEqual([sample,filename,'Orion Kick.wav'])
    const project=importSequence(files[filename]!,filename).project
    expect(project.channels.slice(1).map(c=>c.source)).toEqual(['Orion Kick.wav','Orion Kick.wav'])
    expect(files['Orion Kick.wav']!.length).toBeGreaterThan(10000)
    p.channels.push(makeChannel('fm','FM',4))
    const stop=new AbortController()
    stop.abort()
    await expect(exportPlayableFlZip(p,undefined,stop.signal)).rejects.toMatchObject({name:'AbortError'})
  })
  it('selects playable SoundFont layers and bounds sample duration without mutating the source',()=>{
    const c=makeChannel('sample','Split',1)
    c.font={bank:0,program:0,preset:'Split',
      samples:[{sample:'data:audio/wav;base64,UklGRg==',root:30,tune:0,duration:1}],
      zones:[{low:28,high:30,velMin:40,velMax:50,volume:1,pan:0,tune:0,attack:0,decay:.1,sustain:1,release:.2,source:0}]}
    const plan=renderPlan(c,[{id:'x',channel:c.id,start:0,length:200,pitch:28,velocity:.35}],120)
    expect(plan).toMatchObject({pitch:28,velocity:50/127,seconds:8,sample:{voice:'sample',sampler:{root:28}}})
    expect(plan.sample.font).toBeUndefined()
    expect(plan.instrument.font?.zones).toHaveLength(1)
    expect(c.font.zones).toHaveLength(1)
    expect(c.sampler).toBeUndefined()
  })
  it('explains the capture step when a native instrument cannot be sampled offline',async()=>{
    const p=sampleProject()
    p.channels.push(makeChannel('native','External',2))
    await expect(exportPlayableFlZip(p)).rejects.toThrow('Capture instrument')
  })
  it('writes native audio placements with trimmed offsets, time stretch, pitch, gain and fades',()=>{
    const p=sampleProject()
    p.bpm=120
    const c=p.channels[0]!
    Object.assign(c,{duration:2,sampleStart:.25,sampleEnd:.875,normalize:true,tune:2,sampler:{mode:'stretch',sourceBpm:120,time:2}})
    const a=p.patterns[0]!
    a.notes=[{id:'a',channel:c.id,start:0,pitch:60,length:16,velocity:1}]
    p.clips=[{id:'b',pattern:a.id,track:1,start:8,offset:2,length:8,fadeIn:.5,fadeOut:1,gain:.75}]
    const back=()=>importSequence(unzipSync(exportFlZip(p))[filename]!,filename).project
    const project=back()
    expect(project.patterns).toHaveLength(1)
    expect(project.channels[0]).toMatchObject({audioClip:true,sampleStart:.25,sampleEnd:.875,normalize:true,tune:2,sampler:{mode:'stretch',time:2}})
    expect(project.clips[0]).toMatchObject({start:8,track:1,offset:2,length:8,fadeIn:.5,fadeOut:1,gain:.75})
    a.notes.push({...a.notes[0]!,id:'other',pitch:62})
    expect(back().channels[0]?.audioClip).toBeFalsy()
    expect(back().patterns[0]?.notes.map(n=>n.pitch)).toEqual([60,62])
  })
  it('keeps Sampler attack and release controls in seconds',()=>{
    const p=sampleProject()
    Object.assign(p.channels[0]!,{attack:.07,release:.4,sampler:{decay:1.3,hold:.15,sustain:.75}})
    const {project}=importSequence(unzipSync(exportFlZip(p))[filename]!,filename)
    const c=project.channels[0]!
    expect(c.attack).toBeCloseTo(.07,4)
    expect(c.release).toBeCloseTo(.4,4)
    expect(c.sampler?.sustain).toBe(.75)
    expect(c.sampler?.decay).toBeCloseTo(1.3,3)
  })
  it('passes WavPack data to the decoder by basename and MIME type and preserves channel settings', async () => {
    const p = sampleProject()
    p.channels[0]!.sample = 'data:audio/wavpack;base64,' + btoa('wvpk'+ 'x'.repeat(100))
    p.channels[0]!.reverse = true
    decode.mockResolvedValueOnce({sample:p.channels[0]!.sample,duration:1,peaks:[0]})
    const {project} = await importFlZip(exportFlZip(p),'pack.zip')
    expect(decode.mock.lastCall?.[0]).toMatchObject({name:'1 - Kick.wv',type:'audio/wavpack'})
    expect(project.channels[0]).toMatchObject({voice:'sample',reverse:true})
  })
  it('refuses unsafe paths, multiple projects, absent projects and bad signatures', async () => {
    const flp = exportFlp(sampleProject())
    for (const entries of [
      {'../x.flp':flp}, {'x.flp':flp,'y.flp':flp}, {'x.txt':flp}, {'x.flp':new Uint8Array(100)},
    ] as Record<string,Uint8Array>[]) {
      await expect(importFlZip(zipSync(entries),'bad.zip')).rejects.toThrow()
    }
  })
  it('rejects tampering, invalid local headers, oversize entries and inconsistent sizes', async () => {
    const zip = zipSync({[filename]:exportFlp(sampleProject())},{level:0})
    const bad = zip.slice()
    bad[30+filename.length] = 0
    await expect(importFlZip(bad,'bad.zip')).rejects.toThrow(/checksum/)
    const central = new DataView(zip.buffer).getUint32(zip.length-6,true)
    for (const [offset, value] of [[0,0],[6,1],[22,0xffffffff],[central!+24,0xffffffff]] as const) {
      const copy = zip.slice()
      new DataView(copy.buffer).setUint32(offset,value,true)
      await expect(importFlZip(copy,'bad.zip')).rejects.toThrow()
    }
    await expect(importFlZip(zip.slice(0,-1),'bad.zip')).rejects.toThrow()
  })
})
