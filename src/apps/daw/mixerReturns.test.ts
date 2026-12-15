// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, type Effect } from './model'
import { effectReturns } from './mixerReturns'
import { addChannel, stepNote } from './project'
import { mixerTracks } from './stems'

const fx=(type:Effect['type'],params:Record<string,number>):Effect=>({type,enabled:true,amount:.5,mix:1,params})
function setup(){
  const p=emptyProject(),a=p.patterns[0]!
  const c=addChannel(p,'sine','Tone')
  a.notes=[stepNote(c.id,0)]
  p.clips=[{id:'clip',track:0,pattern:a.id,start:0,length:16}]
  const row=p.inserts[1]!
  row.sends=[{insert:4,amount:0},{insert:3,amount:.5},{insert:2,amount:0},{insert:5,amount:0}]
  p.inserts[4]!.route=7
  const tracks=()=>mixerTracks(p,'pattern',a.id)
  return {p,a,row,tracks}
}

describe('Mixer returns in playback and split exports',()=>{
  it('routes Stereo Shaper differences through connected outputs ordered by track number',()=>{
    const {p,row,tracks}=setup()
    const shaper=fx('stereoshaper',{diff:1})
    row.effects[0]=shaper
    const destination=(diff:number)=>{
      shaper.params!.diff=diff
      return effectReturns(row,shaper,1)[0]?.insert
    }
    expect([0,1,2,3,4,5,12].map(destination)).toEqual([undefined,0,2,3,4,5,5])
    expect(tracks()).toEqual([0,1,3,5])
    expect(effectReturns(p.inserts[0]!,shaper,0)).toEqual([])
    row.noOutput=true
    expect(destination(3)).toBe(4)
    expect(tracks()).toEqual([0,1,3,4,7])
    row.sends=[]
    expect(destination(1)).toBeUndefined()
    row.noOutput=false
    row.route=6
    expect(destination(1)).toBe(6)
  })
  it('includes zero-level receivers only for addressed FX outputs, following nested sends',()=>{
    const {row,tracks}=setup()
    expect(tracks()).toEqual([0,1,3])
    for(const effect of [fx('flsend',{sendBus:1}),fx('equo',{sendBus:1}),fx('transporter',{sendOut:2})]){
      row.effects[0]=effect
      expect(effectReturns(row,effect)).toEqual([{bus:1,insert:4}])
      expect(tracks()).toEqual([0,1,3,4,7])
      effect.enabled=false
      expect(tracks()).toEqual([0,1,3])
    }
  })
  it('routes splitter bands independently and ignores unavailable, bypassed or muted returns',()=>{
    const {p,row,tracks}=setup()
    const fx1=fx('splitter',{lowOut:2,midOut:3,highOut:4})
    row.effects[0]=fx1
    expect(effectReturns(row,fx1)).toEqual([{bus:1,insert:4},{bus:2,insert:5}])
    expect(tracks()).toEqual([0,1,3,4,5,7])
    p.inserts[4]!.muted=true
    expect(tracks()).toEqual([0,1,3,5])
    row.bypass=true
    expect(tracks()).toEqual([0,1,3])
    row.bypass=false
    p.inserts[5]!.solo=true
    expect(tracks()).toEqual([0,1,5])
  })
  it('honors automated slot switches in pattern and song playback',()=>{
    const {a,row,tracks,p}=setup()
    row.effects[0]={...fx('flsend',{sendBus:0}),enabled:false}
    a.events=[{id:'event',insert:1,target:'fx:0:flsend:enabled',points:[{step:0,value:1}]}]
    expect(tracks()).toEqual([0,1,2,3])
    expect(mixerTracks(p,'song',a.id)).toEqual([0,1,2,3])
    expect(row.effects[0].enabled).toBe(false)
  })
  it('uses absolute native bus numbers and leaves unapproved plug-ins silent',()=>{
    const {row,tracks}=setup()
    const native={id:'v3:'+'ab'.repeat(32),instance:'fixture-1',name:'FX',params:[],
      outputs:[{bus:1,insert:2},{bus:2,insert:3},{bus:3,insert:6}]}
    const fx1={...fx('native',{}),native}
    row.effects[0]=fx1
    expect(effectReturns(row,fx1)).toEqual([{bus:1,insert:2}])
    expect(tracks()).toEqual([0,1,3])
  })
})
