// @vitest-environment node
import {describe,it,expect,vi} from 'vitest'
import { change, newProject, startHistory, travel } from './project'
import { activeTarget, chTarget, type Target } from './automation'
import { stepNote } from './project'
import { parseProject } from './persistence'
import { midiReceiver } from './midiInput'
import { assign, bind, blankProfile, byAction, feedbackAllowed, mixerBank, readLayouts, relative, sameAddress, surfaceMotion,
  surfaceTarget, type SurfaceBinding, type SurfaceMessage } from './midiSurface'
import { liveLevels, padIndex } from './midiSurfaceGrid'
import { surfaceLights, type Indicators } from './midiSurfaceOutput'
import { automationBatch, commit, initPattern, pair, touch, type LearnQueue } from './midiSurfaceLinks'

const msg:SurfaceMessage={source:'keyboard',kind:'cc',channel:3,number:21,value:62}
const volume:Target={insert:1,target:'volume'},pan:Target={insert:2,target:'pan'}
const fader:SurfaceBinding={...msg,action:'volume0',behavior:'pickup'}
const blank=blankProfile(0)
function indicators():Indicators {
  const p=newProject()
  return {project:p,channel:p.channels[0]!,bank:1,index:2,playing:false,armed:true,loop:true,metronome:false,song:true,front:'playlist'}
}

describe('Global MIDI controller profiles',()=>{
  it('maps eight controls at once and rejects collisions with sustain, mode or invalid messages atomically',()=>{
    const first=byAction.get('volume0')!
    const row=bind(blank,first,msg,false,true)
    expect(typeof row).toBe('object')
    if(typeof row==='string')throw new Error(row)
    expect(row.links.map(b=>b.number)).toEqual([21,22,23,24,25,26,27,28])
    for(const number of [58,113,127,128,-1]){
      expect(typeof bind(row,first,{...msg,number},false,true)).toBe('string')
      expect(row.links).toHaveLength(8)
    }
    expect(typeof bind(row,first,{...msg,kind:'note'},false)).toBe('string')
    const moved=assign(row,{...fader,action:'pan',source:'other'})
    expect(moved.links).toHaveLength(9)
    expect(assign(moved,{...fader,source:''}).links).toHaveLength(8)
    expect(sameAddress(msg,{...msg,source:'other'})).toBe(false)
  })
  it('validates stored layouts and strips executable or invalid actions, feedback output identifiers and extra properties',()=>{
    const stored={...blank,device:'synth',links:[{...fader,port:'synth'},null,{...fader,action:'open'},{...fader,behavior:'invalid'}]}
    const restored=readLayouts(JSON.parse(JSON.stringify([stored])))[0]!
    expect(restored).not.toHaveProperty('device')
    expect(restored.links).toHaveLength(1)
    expect(restored.links[0]).not.toHaveProperty('port')
    expect(readLayouts(false)).toHaveLength(4)
  })
  it('follows mixer banks and selected instruments while validating last-touched targets',()=>{
    const view=indicators()
    expect([0,1,8,9,16,17].map(mixerBank)).toEqual([1,1,1,9,9,17])
    expect(surfaceTarget(byAction.get('volume0')!,view)).toEqual(volume)
    expect(surfaceTarget(byAction.get('pan')!,view)).toEqual(pan)
    const instrument=surfaceTarget(byAction.get('chVolume')!,view)!
    expect(instrument.target).toBe(chTarget(view.channel.id,'volume'))
    expect(activeTarget(view.project,instrument)).toBe(true)
    expect(surfaceTarget(byAction.get('last')!,{...view,last:{insert:400,target:'volume'}})).toBeUndefined()
  })
  it('waits for crossing and re-arms after moving to a different target or editing with the mouse',()=>{
    const p=newProject(),motion=surfaceMotion()
    p.inserts[1]!.volume=1
    const move=(value:number,t:number,b=volume)=>motion.move(p,b,'pickup',{...msg,value},t)
    expect(move(3,10).pickup).toBe(102)
    expect(move(75,30).pickup).toBe(102)
    const reached=move(110,40)
    expect(reached.value).toBeCloseTo(110/127*1.25)
    expect(move(90,100).group).toBe(reached.group)
    p.inserts[1]!.volume=.25
    expect(move(85,160).pickup).toBe(25)
    expect(move(8,180,pan).pickup).toBe(64)
    expect(move(80,200,pan).value).toBeCloseTo(80/127*2-1)
  })
  it('decodes common relative encoders, accumulating rapid movements before React commits',()=>{
    expect([relative(127,'twos'),relative(63,'offset'),relative(65,'sign')]).toEqual([-1,-1,-1])
    expect([relative(1,'twos'),relative(65,'offset'),relative(1,'sign')]).toEqual([1,1,1])
    const motion=surfaceMotion(),p=newProject()
    for(let i=1;i<=8;i++)
      expect(motion.move(p,pan,'twos',{...msg,value:1},10*i).value).toBeCloseTo(i*2/127)
  })
  it('fires buttons on press only, resets on disconnect and preserves already held keyboard releases',()=>{
    const motion=surfaceMotion()
    expect(motion.trigger(msg)).toBe(true)
    expect(motion.trigger(msg)).toBe(false)
    expect(motion.trigger({...msg,value:0})).toBe(false)
    expect(motion.trigger(msg)).toBe(true)
    const t={keyDown:vi.fn(),keyUp:vi.fn()}
    let enabled=false
    const accept=vi.fn(()=>enabled)
    const receiver=midiReceiver(()=>({focused:true,t,remote:{current:{accept,reset:motion.reset}}}))
    receiver.receive('a',0x90,55,127)
    enabled=true
    receiver.receive('a',0x80,55,0)
    receiver.receive('a',0x90,48,127)
    receiver.receive('a',0x80,48,0)
    expect(t.keyDown).toHaveBeenCalledOnce()
    expect(t.keyUp).toHaveBeenCalledOnce()
    receiver.release()
    expect(motion.trigger(msg)).toBe(true)
  })
  it('suppresses an echoed pad lamp while the physical key is held and still receives the real release',()=>{
    const t={keyDown:vi.fn(),keyUp:vi.fn()}
    const receiver=midiReceiver(()=>({focused:true,t,remote:{current:{
      accept:()=>false,echo:m=>m.value===64,reset:vi.fn(),
    }}}))
    receiver.receive('a',0x90,55,127)
    receiver.receive('a',0x90,55,64)
    expect(t.keyDown).toHaveBeenCalledOnce()
    expect(t.keyUp).not.toHaveBeenCalled()
    receiver.receive('a',0x90,55,0)
    expect(t.keyUp).toHaveBeenCalledOnce()
  })
  it('suspends feedback when a project link takes over an address, retaining in-flight echo protection',()=>{
    const send=vi.fn(),lights=surfaceLights({send,panic:vi.fn(),close:vi.fn()})
    const state=indicators()
    const links=[{...fader,feedback:true}]
    lights.update(links,state,0)
    const value=send.mock.calls[0]![0][0].bytes[2] as number
    state.project.links=[{...pan,channel:msg.channel,cc:msg.number}]
    lights.update(links,state,55)
    expect(lights.echo({...msg,value},80)).toBe(true)
    lights.update(links,state,190)
    expect(send).toHaveBeenCalledOnce()
    state.project.links=[]
    lights.update(links,state,220)
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('sends only opted-in changing feedback, suppresses immediate echo and excludes reserved controls',()=>{
    const send=vi.fn(),close=vi.fn()
    const leds=surfaceLights({send,panic:vi.fn(),close})
    const links:SurfaceBinding[]=[fader,{...fader,kind:'note',number:60,action:'arm',behavior:'press',feedback:true}]
    const state=indicators()
    leds.update(links,state,0)
    leds.update(links,state,10)
    expect(send).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledWith([{at:0,bytes:[0x93,60,127]}])
    expect(leds.echo({...msg,kind:'note',number:60,value:127},50)).toBe(true)
    expect(leds.echo({...msg,kind:'note',number:60,value:127},300)).toBe(false)
    for(const number of [0,6,32,38,64,97,101,123,127])expect(feedbackAllowed({...msg,number})).toBe(false)
    leds.close()
    leds.update(links,{...state,armed:false},350)
    expect(send).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  })
})

describe('Multilink controller workflows',()=>{
  it('assigns targets in touch order, ignores repeated input and remaps in a single undoable edit',()=>{
    const p=newProject()
    p.links=[{...volume,channel:4,cc:2},{...pan,channel:4,cc:1}]
    let queue:LearnQueue={targets:[],pairs:[]}
    queue=touch(queue,[pan,pan,volume])
    queue=pair(queue,4,2)
    queue=pair(queue,4,2)
    queue=pair(queue,4,1)
    const h=change(startHistory(p),d=>commit(d,queue.pairs))
    expect(h.current.links).toEqual([{...pan,channel:4,cc:2},{...volume,channel:4,cc:1}])
    expect(travel(h,false).current).toBe(p)
    expect(parseProject(h.current)).toBe(h.current)
  })
  it('places clips on separate tracks inside the selection and keeps existing envelopes intact',()=>{
    const p=newProject()
    const range={start:16,end:28}
    const result=automationBatch(p,[volume,pan],range)
    if(typeof result==='string')throw new Error(result)
    expect(result.count).toBe(2)
    expect(result.automation.map(a=>[a.clips![0]!.start,a.clips![0]!.length])).toEqual([[16,12],[16,12]])
    expect(new Set(result.automation.map(a=>a.clips![0]!.track)).size).toBe(2)
    expect(p.automation).toHaveLength(0)
    p.automation=result.automation
    expect(automationBatch(p,[pan],{start:0,end:10})).toEqual({...result,count:0})
    expect(parseProject(p)).toBe(p)
  })
  it('commits nothing if the last clip cannot be placed',()=>{
    const p=newProject()
    p.mutedTracks=Array.from({length:499},(_,i)=>i)
    expect(typeof automationBatch(p,[volume,pan])).toBe('string')
    expect(p.automation).toEqual([])
  })
  it('initializes pattern automation without erasing later curves or score notes',()=>{
    const p=newProject(),pattern=p.patterns[0]!
    pattern.notes=[stepNote(p.channels[0]!.id,3,55,4)]
    pattern.events=[{...volume,id:'volume',points:[{step:7,value:.1}]}]
    const next=initPattern(p,pattern,[volume,pan])
    if(typeof next==='string')throw new Error(next)
    expect(pattern.events[0]!.points).toHaveLength(1)
    expect(next.events![0]!.points).toEqual([{step:0,shape:'hold',value:.8},{step:7,value:.1}])
    expect(next.events![1]!.points[0]!.value).toBe(.5)
    pattern.events=next.events
    expect(parseProject(p)).toBe(p)
  })
})

describe('Performance grid mapping',()=>{
  it('maps the bottom row first and uses contiguous scene pads with strict bounds',()=>{
    const map={channel:5,first:12,flip:true,feedback:true}
    expect(padIndex(map,5,12)).toBe(56)
    expect(padIndex(map,5,68)).toBe(0)
    expect(padIndex(map,5,76)).toBe(64)
    expect(padIndex(map,5,83)).toBe(71)
    expect(padIndex(map,4,12)).toBe(-1)
    expect(padIndex(map,5,84)).toBe(-1)
    expect(readLayouts([{...blank,pads:map}])[0]!.pads).toEqual(map)
    expect(readLayouts([{...blank,pads:{...map,first:57}}])[0]!.pads).toBeUndefined()
  })
  it('lights loaded, queued and playing pads, leaves assigned controls untouched and clears when focus moves',()=>{
    const send=vi.fn()
    const lights=surfaceLights({send,panic:vi.fn(),close:vi.fn()})
    const map={channel:5,first:12,flip:true,feedback:true}
    const levels=liveLevels(2,4,8,[{active:{col:9}},{pending:{col:8},queue:[{col:10}]}],()=>true)
    expect([...levels.slice(0,4)]).toEqual([16,127,16,16])
    expect([...levels.slice(64,68)]).toEqual([64,127,64,16])
    const state={...indicators(),front:'live',live:{levels,playing:true,click:false,queued:true,run:vi.fn(),stop:vi.fn()}}
    const reserved:SurfaceBinding={...fader,kind:'note',behavior:'press',number:68,channel:5,action:'liveStop'}
    lights.update([reserved],state,0,map)
    const fired=send.mock.calls[0]![0] as {bytes:number[]}[]
    expect(fired.some(m=>m.bytes[1]===68)).toBe(false)
    expect(fired.map(m=>m.bytes)).toContainEqual([0x95,69,127])
    expect(fired.map(m=>m.bytes)).toContainEqual([0x95,60,64])
    lights.update([reserved],state,100,map)
    expect(send).toHaveBeenCalledOnce()
    lights.update([reserved],{...state,front:'mixer'},140,map)
    expect(send.mock.calls[1]![0].every((m:{bytes:number[]})=>m.bytes[2]===0)).toBe(true)
  })
})
