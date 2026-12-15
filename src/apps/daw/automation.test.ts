// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { activePlacement, addLane, activeTarget, changeMixer, chTarget, decodeTarget, fxTarget, level, link,
  normalized, projectedPoints, swapTargets, targets, type Target } from './automation'
import { valueAt } from './audioPlan'
import { writeCurve } from './audioAutomation'
import { addSidechain, isValidRouting, sidechainSources } from './audioRouting'
import { change, demoProject, newProject, startHistory, travel } from './project'
import { type Automation, type AutomationPoint, type AutomationPlacement, songLength } from './model'
import { parseProject } from './persistence'

const volume={insert:1,target:'volume'} as const
const row=(clips?:AutomationPlacement[],points:AutomationPoint[]=[{step:0,value:0},{step:8,value:1}]):Automation=>
  ({id:'a',...volume,points,clips})
const clip=(id:string,start:number,length=8,track=1):AutomationPlacement=>({id,start,length,track})

describe('mixer automation',()=>{
  it('lists dormant lanes and pattern events in sparse, named effect racks separately',()=>{
    const p=newProject(),pattern=p.patterns[0]!
    p.inserts[1]!.effects=[{type:'balance',name:'Chorus send',enabled:true,amount:.5,mix:1}]
    p.automation=[{...row(),target:'slot:24:mix'}]
    pattern.events=[{...row(),target:'slot:16:enabled'}]
    const song=targets(p,1),events=targets(p,1,pattern)
    expect(song.find(r=>r.target==='fx:0:balance:mix')?.name).toBe('1 · Chorus send · Mix')
    expect(song.filter(r=>r.target.startsWith('slot:')).map(r=>r.target)).toEqual(['slot:24:mix'])
    expect(events.filter(r=>r.target.startsWith('slot:')).map(r=>r.target)).toEqual(['slot:16:enabled'])
  })
  it('round trips knob tapers and filters invalid targets',()=>{
    const p=demoProject()
    for(const i of [0,1,6,7])for(const {target} of targets(p,i)) {
      expect(activeTarget(p,{insert:i,target})).toBe(true)
      for(const position of [0,.25,.6,1])expect(normalized(target,level(target,position))).toBeCloseTo(position,5)
    }
    expect(decodeTarget('fx:11:eq:mix')).toMatchObject({slot:11,effect:'eq'})
    expect(decodeTarget('fx:25:eq:mix')).toBeUndefined()
    expect(decodeTarget('fx:0:eq:constructor')).toBeUndefined()
    expect(decodeTarget(chTarget('midi:2:3','cutoff'))).toEqual({kind:'channel',id:'midi:2:3',key:'cutoff'})
    expect(level(chTarget('id','cutoff'),1)).toBeCloseTo(20000)
    expect(normalized('volume',1)).toBe(.8)
    expect(normalized('pan',-1)).toBe(0)
  })
  it('keeps exclusive bindings and moves both automation and MIDI links with a control',()=>{
    const p=demoProject()
    const target:Target={insert:6,target:fxTarget(0,'reverb','mix')}
    addLane(p,target)
    link(p,{...volume,channel:3,cc:11})
    link(p,{...target,channel:3,cc:11})
    link(p,{...target,channel:4,cc:8})
    expect(p.links).toHaveLength(1)
    const moved=change(startHistory(p),d=>{
      const effects=d.inserts[6]!.effects
      effects[7]=effects[0]!
      effects[0]=null
      swapTargets(d,6,0,7)
    })
    const next=moved.current
    expect(next.links![0]!.target).toBe('fx:7:reverb:mix')
    expect(next.automation[0]!.target).toBe(next.links![0]!.target)
    expect(parseProject(next)).toBe(next)
    const removed=change(moved,d=>d.inserts[6]!.effects[7]=null)
    expect(removed.current.automation).toHaveLength(0)
    expect(removed.current.links).toHaveLength(0)
    expect(travel(removed,false).current).toBe(next)
  })
  it('follows channel reroutes without rewriting other targets',()=>{
    const p=newProject()
    const target={insert:1,target:chTarget(p.channels[0]!.id,'pan')}
    addLane(p,target)
    link(p,{...target,channel:1,cc:8})
    const h=change(startHistory(p),d=>d.channels[0]!.insert=4)
    expect(h.current.links![0]!.insert).toBe(4)
    expect(h.current.automation[0]!.insert).toBe(4)
    expect(change(h,d=>d.channels.shift()).current.links).toEqual([])
    expect(p.links![0]!.insert).toBe(1)
  })
  it('records one point per tick in time order, retaining curve shape',()=>{
    const p=newProject()
    changeMixer(p,volume,.625,5.001)
    changeMixer(p,volume,.125,2)
    const lane=p.automation[0]!
    lane.points[2]!.shape='hold'
    changeMixer(p,volume,1.25,5.002)
    expect(lane.points).toEqual([{step:0,value:.8},{step:2,value:.1},{step:5,value:1,shape:'hold'}])
    expect(p.inserts[1]!.volume).toBe(1.25)
  })
  it('schedules a discontinuity with a jump and evaluates a cropped curved window',()=>{
    const points:AutomationPoint[]=[{step:1,value:1,shape:'hold'},{step:4,value:.4},{step:4,value:.1,shape:'curve',tension:.5},{step:8,value:1}]
    const events:[number,number,boolean][]=[]
    const n=writeCurve({points,set:(...data)=>events.push(data)},2,7,10,.25)
    expect(events).toHaveLength(n)
    expect(events.slice(0,3)).toEqual([[1,10,true],[.4,10.5,true],[.1,10.5,true]])
    expect(events.at(-1)).toEqual([valueAt(points,7),11.25,false])
    expect(events.slice(1).every((e,i)=>e[1]>=events[i]![1])).toBe(true)
  })
})

describe('Playlist automation clips',()=>{
  it('distinguishes unplaced sources, muted clips and continuous lanes',()=>{
    const p=newProject()
    const lane=row()
    expect(projectedPoints(p,lane)).toBe(lane.points)
    lane.clips=[]
    expect(projectedPoints(p,lane)).toEqual([])
    lane.clips=[{...clip('muted',1),muted:true},clip('hidden',2,7,3)]
    p.mutedTracks=[3]
    expect(projectedPoints(p,lane)).toEqual([])
  })
  it('resumes the bottom clip in source time after a gap or overlap',()=>{
    const p=newProject()
    const a=clip('a',4)
    const b={...clip('b',6,2,2),points:[{step:0,value:.9}]}
    const c={...clip('c',16,4,2),offset:2}
    const lane=row([a,b,c]);p.automation=[lane]
    expect(songLength(p)).toBe(32)
    expect(parseProject(p)).toBe(p)
    expect(activePlacement(p,lane,6)).toBe(b)
    expect(activePlacement(p,lane,8)).toBe(a)
    const values=projectedPoints(p,lane)
    expect([0,3,4,5,6,7,8,12,15,16,18,21].map(t=>valueAt(values,t))).toEqual([.8,.8,0,.125,.9,.9,.5,1,1,.25,.5,.75])
  })
  it.each(['smooth','curve','hold'] as const)('retains partial %s shapes through offsets',shape=>{
    const p=newProject()
    const points:AutomationPoint[]=[{step:0,value:.9,shape,tension:-.67},{step:9,value:.03}]
    const values=projectedPoints(p,row([{...clip('a',8,4),offset:3}],points))
    for(let i=0;i<40;i++)expect(Math.abs(valueAt(values,8+i/10)-valueAt(points,3+i/10))).toBeLessThan(.0003)
  })
  it('keeps unique clips isolated and punches a new clip into a gap',()=>{
    const p=newProject()
    p.automation=[row([clip('a',0),{...clip('b',10),points:[{step:0,value:1}]}])]
    const h=change(startHistory(p),d=>{
      changeMixer(d,volume,.625,12)
      changeMixer(d,volume,1,8.5)
    })
    const a=h.current.automation[0]!
    expect(a.points).toEqual(p.automation[0]!.points)
    expect(a.clips).toHaveLength(3)
    expect(a.clips![1]!.points).toEqual([{step:0,value:1},{step:2,value:.5}])
    expect(a.clips![2]).toMatchObject({start:8.5,length:1.5,points:[{step:0,value:.8}]})
    expect(p.automation[0]!.clips![1]!.points).toHaveLength(1)
    expect(parseProject(h.current)).toBe(h.current)
  })
  it('rejects colliding ids, invalid points and invalid tracks',()=>{
    const p=demoProject()
    p.automation=[row([clip(p.clips[0]!.id,0)])]
    expect(()=>parseProject(p)).toThrow(/identifier/)
    p.automation=[row([{...clip('b',2),points:[{step:4,value:2}]}])]
    expect(()=>parseProject(p)).toThrow(/point/)
    p.automation=[row([clip('z',2,4,500)])]
    expect(()=>parseProject(p)).toThrow(/clip/)
  })
})

describe('detector routing',()=>{
  it('builds a silent sidechain without changing the main mix',()=>{
    const p=newProject()
    expect(addSidechain(p.inserts,3,4)).toBe(1)
    expect(addSidechain(p.inserts,1,4,2)).toBe(1)
    expect(sidechainSources(p.inserts)[4]).toEqual([1,3])
    expect(p.inserts[1]!.sends).toEqual([{insert:4,amount:0}])
    expect(p.inserts[1]!.route).toBeUndefined()
    expect(p.inserts[4]!.effects[2]?.params?.sidechain).toBe(1)
    expect(addSidechain(p.inserts,4,1)).toBeUndefined()
    expect(isValidRouting(p.inserts)).toBe(true)
    expect(parseProject(p)).toBe(p)
  })
})
