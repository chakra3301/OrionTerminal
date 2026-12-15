import { describe,expect,it } from 'vitest'
import { unzipSync } from 'fflate'
import { normalizedCurve, rawCurve } from './curve'
import { clipGainAt, clipRamps, fadeGain } from './audioPlan'
import { emptyProject, makeChannel, type Clip } from './model'
import { bendFade, fadePartners } from './editorsFades'
import { exportFlEdits, exportFlZip, importSequence, openFlSource } from './formats'
import { parseProject } from './persistence'

const clip:Clip={id:'test',pattern:'a',track:0,start:1,length:8,fadeIn:2,fadeOut:4}
describe('Playlist clip fade shapes',()=>{
  it('matches the measured native 500 ms stereo fade placement curves',()=>{
    // Amplitudes vs. the same synthetic sample without a fade at 10%, 50% and 90%.
    const measured=[
      [-1,.01711,.41420,.96635],[-.75,.01839,.43049,.96825],
      [-.5,.01994,.44948,.97037],[-.25,.02190,.47213,.97276],
      [0,.02447,.49999,.97552],[.25,.02723,.52785,.97809],
      [.5,.02962,.55050,.98005],[.75,.03174,.56949,.98161],[1,.03364,.58577,.98289],
    ] as const
    for(const [coefficient,a,b,c] of measured) {
      const curve=normalizedCurve(coefficient)
      expect(rawCurve(curve)).toBeCloseTo(coefficient,10)
      expect(fadeGain(.1,curve)).toBeCloseTo(a,4)
      expect(fadeGain(.5,curve)).toBeCloseTo(b,4)
      expect(fadeGain(.9,curve)).toBeCloseTo(c,4)
    }
  })
  it('bounds ramp interpolation error on steep fades and keeps overlap times sorted',()=>{
    const c={...clip,fadeInCurve:.94,fadeOutCurve:-1,gain:.7}
    const times=[c.start,...clipRamps(c),c.start+c.length]
    let error=0
    for(let i=1;i<times.length;i++) {
      const a=times[i-1]!,b=times[i]!
      expect(b).toBeGreaterThan(a)
      error=Math.max(error,Math.abs(clipGainAt(c,(a+b)/2)-(clipGainAt(c,a)+clipGainAt(c,b))/2))
    }
    expect(error).toBeLessThan(.0005)
    const overlap=clipRamps({...c,length:3})
    expect(overlap).toEqual([...new Set(overlap)].sort((a,b)=>a-b))
  })
  it('matches the linked side of a crossfade without changing its duration',()=>{
    const a={...clip,autoOut:true},b={...clip,id:'b',start:5,fadeIn:4,autoIn:true}
    const pair=fadePartners([a,b])
    bendFade([a,b],b.id,'fadeInCurve',.19,pair.get(b.id)?.incoming?.id)
    expect(pair.get(a.id)?.outgoing).toBe(b)
    for(let n=5;n<9;n+=.125)expect(clipGainAt(a,n)+clipGainAt(b,n)).toBeCloseTo(1,9)
  })
  it('round trips both native coefficients and patches only the changed field',()=>{
    const p=emptyProject(),c=makeChannel('sample','Tone',1)
    c.sample='data:audio/wav;base64,'+btoa('RIFF'+'test'.repeat(70))
    c.duration=2
    p.name='Tone'
    p.bpm=120
    p.channels.push(c)
    const a=p.patterns[0]!
    a.notes=[{id:'hit',channel:c.id,start:0,pitch:60,length:16,velocity:1}]
    p.clips=[{...clip,pattern:a.id,gain:10**(36/20),fadeInCurve:-.145,fadeOutCurve:.76}]
    const bytes=unzipSync(exportFlZip(p))['Tone.flp']!
    const {source,project}=openFlSource(bytes,'Tone.flp')
    expect(project.clips[0]!.gain).toBeCloseTo(10**(36/20),5)
    expect(project.clips[0]!.fadeInCurve).toBeCloseTo(-.145,6)
    expect(project.clips[0]!.fadeOutCurve).toBeCloseTo(.76,6)
    project.clips[0]!.fadeOutCurve=1.25
    expect(()=>parseProject(project)).toThrow()
    project.clips[0]!.fadeOutCurve=-.57
    const after=exportFlEdits(source,project)
    expect(after.length).toBe(bytes.length)
    expect(after.filter((v,i)=>v!==bytes[i]).length).toBeLessThanOrEqual(4)
    expect(importSequence(after,'Tone.flp').project.clips[0]!.fadeOutCurve).toBeCloseTo(-.57,6)
  })
})
