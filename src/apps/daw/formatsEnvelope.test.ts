// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {exportFlp,exportFlEdits,openFlSource,importSequence} from './formats'
import {importAutomationPreset,exportAutomationPreset,prepareAutomationPreset} from './formatsAutomationPreset'
import {envelopeRows} from './formatsEnvelope'
import {flEvents} from './formatsFlReader'
import {curveKinds} from './formatsCurve'
import {Reader} from './formatsBinary'
import {clipLfo,clipLfoOscillator,clipLfoRate,clipLfoSpeed,projectClipLfo} from './automationLfo'
import {projectAutomation} from './automationClips'
import {writeCurve} from './audioAutomation'
import {projectedPoints} from './automation'
import {change,startHistory,travel} from './project'
import {parseProject} from './persistence'
import {valueAt} from './curve'
import {emptyProject,makeChannel,type AutomationPoint} from './model'

function scene(){
  const p=emptyProject(),c=makeChannel('osc3','Tone',1)
  p.channels.push(c)
  p.patterns[0]!.notes.push({id:'n',channel:c.id,pitch:60,start:2,length:4,velocity:.5})
  p.clips.push({id:'c',track:0,pattern:p.patterns[0]!.id,start:0,length:16})
  const points:AutomationPoint[]=[{step:0,value:.25},{step:8,value:.75,shape:'double',tension:.25},{step:16,value:1}]
  p.automation=[{id:'a',target:'pan',insert:1,points,clips:[{id:'clip',track:1,start:0,length:16}]}]
  return p
}

function raw(data:Uint8Array) {
  const f=new Reader(data)
  f.take(14)
  return [...flEvents(f)].find(row=>row.id===234)!
}
function fixture(version:number){
  const bytes=exportFlp(scene())
  const {view:v}=raw(bytes)
  const width=version===1?4:8,stride=width*2+8
  const main=envelopeRows(v)!
  v.setUint32(13,version,true)
  for(let i=0;i<main.count;i++){
    const at=21+i*24,next=21+i*stride
    if(version===1) {
      v.setFloat32(next,v.getFloat64(at,true),true)
      v.setFloat32(next+4,v.getFloat64(at+8,true),true)
      v.setFloat32(next+8,v.getFloat32(at+16,true),true)
      v.setInt32(next+12,v.getInt32(at+20,true),true)
    }
    // Upper bytes on a surviving point have no known public meaning.
    v.setUint8(next+stride-1,165+i)
  }
  const tail=21+stride*main.count
  const data=new Uint8Array(v.buffer,v.byteOffset,v.byteLength)
  data.copyWithin(tail,main.tail)
  data.fill(91,data.length-(main.tail-tail))
  return bytes
}

describe('native automation envelopes',()=>{
  it('keeps E227 links to speed and bipolar amount through FL exchange, undo and disabled LFOs',()=>{
    const p=scene(),a=p.automation[0]!
    a.lfo={...clipLfo(),enabled:false,speedLink:[{step:0,value:.5},{step:8,value:1}],
      amountLink:[{step:0,value:.25,shape:'hold'},{step:12,value:.75}]}
    a.clips!.push({id:'repeat',track:3,start:16,offset:2,length:12})
    const bytes=exportFlp(p)
    const {source,project}=openFlSource(bytes,'linked.flp')
    const row=parseProject(project).automation[0]!
    expect(project.automation).toHaveLength(1)
    expect(row.lfo).toEqual(a.lfo)
    expect(row.clips).toHaveLength(2)
    expect(exportFlEdits(source,project)).toEqual(bytes)
    const undo=change(startHistory(project),draft=>{
      const lfo=draft.automation[0]!.lfo!
      lfo.enabled=true
      lfo.speedLink![1]!.value=.625
      lfo.amountLink!.push({step:16,value:1})
    })
    expect(travel(undo,false).current.automation[0]!.lfo).toEqual(a.lfo)
    const copy=importSequence(exportFlEdits(source,undo.current),'linked-copy.flp').project
    expect(copy.automation[0]!.lfo).toEqual(undo.current.automation[0]!.lfo)
    expect(()=>exportAutomationPreset(p,a,a.points,'link',a.lfo)).toThrow(/linked LFO/)
    const next=importSequence(exportFlp(undo.current),'linked-edits.flp')
    expect(next.project.automation[0]!.lfo).toEqual(undo.current.automation[0]!.lfo)
    expect(next.project.automation[0]!.lfo?.amountLink).toHaveLength(3)
    const unchanged=exportFlEdits(source,project)
    const updates=change(startHistory(project),d=>{delete d.automation[0]!.lfo!.amountLink})
    expect(()=>exportFlEdits(source,updates.current)).toThrow(/linked LFO/)
    expect(unchanged).toEqual(bytes)
    row.clips![0]!.length=4
    expect(()=>exportFlEdits(source,project)).toThrow(/aligned/)
  })

  it('integrates linked LFO speed by tick and applies bipolar amount before clipping or trimming',()=>{
    const l={...clipLfo(),additive:true,speed:0,amount:0,
      speedLink:[{step:0,value:.5,shape:'hold' as const},{step:2,value:.75}],
      amountLink:[{step:0,value:0},{step:4,value:1}]}
    const points=[{step:0,value:.5},{step:8,value:.5}]
    const osc=clipLfoOscillator(l,4,24)
    const slow=clipLfoRate(33024)/4,fast=clipLfoRate(49280)/4
    expect(osc.phase(1)).toBeCloseTo(slow,10)
    expect(osc.phase(3)).toBeCloseTo(2*slow+fast,10)
    expect(osc.value(points,1)).toBeCloseTo(.5-.25*osc.wave(1),9)
    expect(osc.value(points,2)).toBeCloseTo(.5,9)
    expect(osc.value(points,3)).toBeCloseTo(.5+.25*osc.wave(3),9)
    const out=projectClipLfo(points,l,4,1.25,7,200000,24)
    for(let i=0;i<50;i++){
      const step=1.25+i*.113
      expect(osc.at(osc.phase(step))).toBeCloseTo(step,9)
      expect(valueAt(out,step)).toBeCloseTo(osc.value(points,step),3)
    }
  })

  it.each([1,2,3])('honors v%i field width and preserves the hidden row flags and trailer on aligned edits',version=>{
    const bytes=fixture(version),ref=bytes.slice()
    const before=raw(bytes).payload
    const {source,project:p}=openFlSource(bytes,'test.flp')
    expect(exportFlEdits(source,p)).toEqual(bytes)
    const lane=p.automation[0]!
    expect(lane.points.map(q=>q.value)).toEqual([.25,.75,1])
    lane.points.splice(1,0,{step:4,value:.625,shape:'halfSine',tension:-.25})
    lane.points[0]!.shape='pulse'
    lane.points[0]!.tension=.75
    const data=exportFlEdits(source,p)
    const {view,payload}=raw(data),stride=version===1?16:24
    expect(payload.length).toBe(before.length+stride)
    expect(payload.slice(21+4*stride)).toEqual(before.slice(21+3*stride))
    expect([1,2,3,4].map(i=>view.getUint8(21+i*stride-1))).toEqual([165,0,166,167])
    const {project:q,source:edited}=openFlSource(data,'test.flp')
    expect(q.automation[0]!.points).toEqual(lane.points)
    q.automation[0]!.points.splice(1,1)
    q.automation[0]!.points[0]!.value=.875
    const changed=exportFlEdits(edited,q)
    expect(importSequence(changed,'test.flp').project.automation[0]!.points).toEqual(q.automation[0]!.points)
    const second=openFlSource(changed,'test.flp')
    second.project.automation[0]!.points[1]!.step=6.25
    const moved=exportFlEdits(second.source,second.project)
    expect(importSequence(moved,'test.flp').project.automation[0]!.points[1]!.step).toBe(6.25)
    expect(bytes).toEqual(ref)
    q.automation[0]!.points.splice(1,1)
    expect(()=>exportFlEdits(edited,q)).toThrow(/unambiguous/)
  })

  it('preserves all curve families through FLP, FST and project validation',()=>{
    const p=scene(),a=p.automation[0]!
    a.points=curveKinds.map((shape,i)=>({shape,step:i,value:i%2,tension:shape==='hold'?undefined:.5}))
    a.points.push({step:13,value:1})
    const back=importSequence(exportFlp(p),'test.flp').project
    const q=parseProject(back).automation[0]!
    expect(q.points).toEqual(a.points)
    const preset=importAutomationPreset(exportAutomationPreset(p,a,a.points,'curve'),'curve.fst')!
    expect(preset.points.map(n=>n.shape)).toEqual(q.points.map(n=>n.shape))
    expect(preset.warnings).toEqual([])
  })

  it('schedules every transition even when a cropped pulse starts and ends on equal values',()=>{
    const p=scene(),a=p.automation[0]!
    a.points=[{step:0,value:0,shape:'pulse',tension:.7},{step:8,value:1}]
    const changes:number[]=[]
    writeCurve({points:a.points,set:(v,_t,initial)=>{if(initial&&v!==changes.at(-1))changes.push(v)}},0,4.5,0,.125)
    expect(changes).toEqual([0,1,0,1,0])
    a.clips![0]!.offset=.5
    a.clips![0]!.length=4.5
    const clipped=projectAutomation(p,a,0)
    for(const t of [.45,.55,1.49,1.51,2.75,3.9])
      expect(valueAt(clipped,t)).toBe(valueAt(a.points,t+.5))
  })

  it('matches isolated 120 BPM native LFO shape and range probes and projects a trimmed clip in source time',()=>{
    const points=[{step:0,value:.5},{step:8,value:.5}]
    const l=clipLfo()
    const at=(t:number)=>clipLfoOscillator(l,4).value(points,t)
    expect(clipLfoSpeed(1)).toBe(45819)
    expect(clipLfoRate(40898)).toBeCloseTo(.5,4)
    expect(at(.5)).toBeCloseTo(.625,3)
    expect(at(3)).toBeCloseTo(.25,3)
    l.amount=128
    l.curve=32
    expect(at(.5)).toBeCloseTo(.88266,3)
    l.curve=0;l.skew=96
    expect(at(.5)).toBeCloseTo(.64289,3)
    l.skew=0;l.pulse=-96
    expect(at(2)).toBeCloseTo(0,3)
    l.pulse=0;l.additive=true;l.points[0]!.value=.25
    points[0]!.value=points[1]!.value=.35
    expect(at(1)).toBeCloseTo(.1,3)
    const p=scene(),a=p.automation[0]!
    a.points=points;a.lfo=l
    a.clips![0]!.offset=.875
    const curve=projectAutomation(p,a,0)
    expect(valueAt(curve,.125)).toBeCloseTo(.1,3)
    expect(valueAt(curve,2.125)).toBeCloseTo(.6,3)
    expect(()=>projectClipLfo(points,l,4,0,1e6)).toThrow(/speed/)
  })

  it('edits and inverts independent LFO depth curves, keeps undo isolated and exports an FL source copy',()=>{
    const p=scene(),a=p.automation[0]!
    a.lfo={...clipLfo(),curve:32,additive:true,points:[{step:0,value:1,shape:'halfSine',tension:.25},{step:8,value:.5}]}
    const original=exportFlp(p)
    const {source,project}=openFlSource(original,'test.flp')
    expect(project.automation[0]!.lfo).toEqual(a.lfo)
    const h=change(startHistory(project),draft=>{
      const row=draft.automation[0]!
      row.lfo!.points.splice(1,0,{step:3,value:.75})
      row.lfo!.skew=-75
      row.points[0]!.value=.5
    })
    expect(project.automation[0]!.lfo!.points).toHaveLength(2)
    expect(travel(h,false).current.automation[0]!.lfo).toEqual(a.lfo)
    const next=exportFlEdits(source,h.current)
    const q=parseProject(importSequence(next,'new.flp').project)
    expect(q.automation[0]!.lfo).toEqual(h.current.automation[0]!.lfo)
    const preset=importAutomationPreset(exportAutomationPreset(p,a,a.points,'test',a.lfo),'test.fst')!
    a.clips!.push({id:'repeat',track:1,start:16,length:16},{id:'repeat2',track:1,start:32,length:16})
    const plan=prepareAutomationPreset(p,preset,a,{kind:'clip',id:'clip'},32,true)
    plan.apply(p)
    const unique=parseProject(p).automation[0]!.clips![0]!
    expect(unique.lfo?.points[1]?.step).toBe(16)
    expect(unique.lfo?.speed).toBe(40898)
    expect(unique.lfo).toMatchObject({min:1,max:0})
    expect(a.lfo.points[1]!.step).toBe(8)
    const back=importSequence(exportFlp(p),'test.flp').project.automation[0]!
    expect(back.clips![0]?.lfo).toEqual(unique.lfo)
  })

  it('applies depth swings to continuous lanes and retains sharp saw resets and pulse boundaries',()=>{
    const p=scene(),a=p.automation[0]!
    delete a.clips
    a.lfo={...clipLfo(),skew:-128,amount:128,speed:40898}
    a.points=[{step:0,value:.5},{step:16,value:.5}]
    const curve=projectedPoints(p,a)
    const reset=4/clipLfoRate(a.lfo.speed)
    expect(valueAt(curve,reset-.001)).toBeLessThan(.001)
    expect(valueAt(curve,reset+.001)).toBeGreaterThan(.999)
    a.lfo={...clipLfo(),points:[{step:0,value:.5,shape:'pulse',tension:.7},{step:16,value:1}]}
    const active=projectedPoints(p,a)
    const direct=clipLfoOscillator(a.lfo,4)
    for(const step of [1,1.75,2.25,3,5.25,7,8.9,10.75,15])
      expect(valueAt(active,step)).toBeCloseTo(direct.value(a.points,step),3)
  })

  it('preserves unexplained bytes, refuses malformed replacements and rejects invalid settings on load',()=>{
    const bytes=exportFlp(scene()),v=raw(bytes).view
    const sub=envelopeRows(v,envelopeRows(v)!.tail+36)!
    v.setUint8(sub.start+23,213)
    v.setUint32(sub.tail+36,0x0a0b0c0d,true)
    const {project:p,source}=openFlSource(bytes,'test.flp')
    const a=p.automation[0]!
    a.lfo=clipLfo()
    const edited=raw(exportFlEdits(source,p)).view
    expect(edited.getUint8(sub.start+23)).toBe(213)
    expect(edited.getUint32(sub.tail+36,true)).toBe(0x0a0b0c0d)
    a.lfo.speed=65537
    expect(()=>parseProject(p)).toThrow(/LFO/)
    expect(()=>exportFlEdits(source,p)).toThrow(/automation/)
    expect(()=>exportFlp(p)).toThrow(/LFO/)
    a.lfo.speed=45819
    a.lfo.points[0]!.value=NaN
    expect(()=>exportFlEdits(source,p)).toThrow(/automation/)
  })
})
