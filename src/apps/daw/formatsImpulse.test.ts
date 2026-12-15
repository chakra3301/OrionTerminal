// @vitest-environment node
import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { exportFlEdits, exportFlp, importFlZip, openFlSource } from './formats'
import { writeEffect } from './formatsFlStudioFx'
import { storeImpulse } from './fxImpulse'
import { relinkImpulses } from './fxRelink'
import { emptyProject, makeChannel, type Effect } from './model'

function fixture(){
  const p=emptyProject()
  p.channels.push(makeChannel('osc3','Synth',1))
  const effect:Effect={type:'convolver',enabled:true,amount:.5,mix:1,
    params:{irDuration:.5,irNorm:1},impulsePath:'Impulses/Room/test.wav'}
  p.inserts[1]!.effects[0]=effect
  const impulse=storeImpulse('test.wav',Float32Array.of(.5,.1,0),Float32Array.of(0,.5,0))
  const state=writeEffect({...effect,impulsePath:undefined,impulse},120,true)!.state
  const start=26+state[21]!
  return {file:exportFlp(p),sample:state.slice(start,start+44+8*impulse.frames)}
}

describe('Referenced FL impulse responses',()=>{
  it('matches an exact approved ZIP suffix and leaves ambiguous basenames unresolved',async()=>{
    const {file,sample}=fixture()
    const files={'x.flp':file,'A/test.wav':sample,'B/test.wav':sample}
    const ambiguous=await importFlZip(zipSync(files),'x.zip')
    expect(ambiguous.project.inserts[1]!.effects[0]!.impulse).toBeUndefined()
    expect(ambiguous.warnings.join(' ')).toMatch(/Relinked 0 of 1 impulse/)
    const linked=await importFlZip(zipSync({...files,'data/Impulses/Room/TEST.wav':sample}),'x.zip')
    expect(linked.project.inserts[1]!.effects[0]!.impulse).toMatchObject({name:'TEST.wav',frames:3})
    expect(linked.warnings.join(' ')).toMatch(/Relinked 1 of 1 impulse/)
  })
  it('leaves source plugin state intact when resolving a missing impulse for playback only',async()=>{
    const {file,sample}=fixture()
    const {source,project}=openFlSource(file,'ir.flp')
    const effects=project.inserts[1]!.effects
    await relinkImpulses(effects,{name:'Local',truncated:false,
      entries:[{name:'test.wav',relative:'test.wav',file:async()=>new File([sample],'test.wav')}]})
    expect(effects[0]!.impulse).toBeTruthy()
    expect(exportFlEdits(source,project)).toEqual(file)
    effects[0]!.impulse!.name='different.wav'
    expect(()=>exportFlEdits(source,project)).toThrow(/Effect slots/)
  })
})
