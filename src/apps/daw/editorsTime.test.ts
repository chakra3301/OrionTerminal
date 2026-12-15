// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { valueAt } from './audioPlan'
import { emptyProject, type AutomationPoint, type Clip } from './model'
import { change, startHistory, stepNote, travel } from './project'
import { planTime, spliceCurve, spliceTime } from './editorsTime'

const area={start:4,end:8}
const clip:Clip={pattern:'p',track:20,start:2,length:10,id:'x',offset:3,fadeIn:1,fadeOut:2}
const curve:AutomationPoint[]=[{step:0,value:.1,shape:'curve',tension:.24},{step:12,value:.8}]

describe('Time selection edits',()=>{
  it('supports both insert modes and preserves source offset around a playlist cut',()=>{
    const intact=spliceTime([clip],area,'insert',()=>8)
    expect(intact).toEqual([clip])
    const spaced=spliceTime([clip],area,'slice',()=>8)
    expect(spaced[0]).toMatchObject({start:2,length:2,offset:3,fadeIn:1})
    expect(spaced[1]).toMatchObject({start:8,length:8,offset:5,fadeOut:2})
    const joined=spliceTime([clip],area,'delete',()=>8)
    expect(joined[1]).toMatchObject({start:4,length:4,offset:1,fadeOut:2})
    expect(joined[1]!.id).not.toBe(clip.id)
  })
  it('splices exponential ramps with a level hold or a jump, retaining both outside segments',()=>{
    const spaced=spliceCurve(curve,area,false)
    const joined=spliceCurve(curve,area,true)
    for(let t=0;t<=16;t+=.1) {
      expect(valueAt(spaced,t)).toBeCloseTo(valueAt(curve,t<4?t:t<8?4:t-4),7)
      expect(valueAt(joined,t)).toBeCloseTo(valueAt(curve,t<4?t:t+4),7)
    }
    expect(valueAt(joined,4)).toBeCloseTo(valueAt(curve,8))
  })
  it('does not retrigger held notes on deletion or alter other channels or project markers',()=>{
    const p=emptyProject()
    const a=p.patterns[0]!
    a.notes=[stepNote('a',0,60,12),stepNote('b',5),stepNote('a',5),stepNote('a',8)]
    const apply=planTime(p,area,'delete',{pattern:a.id,channel:'a'})
    if(typeof apply==='string')throw Error(apply)
    const h=change(startHistory(p),apply)
    const notes=h.current.patterns[0]!.notes
    expect(notes.filter(n=>n.channel==='a').map(n=>[n.start,n.length])).toEqual([[0,8],[4,1]])
    expect(notes.find(n=>n.channel==='b')).toEqual(a.notes[1])
    expect(travel(h,false).current.patterns[0]!.notes).toHaveLength(4)
  })
  it('shifts Playlist markers and curves in the same undo step while leaving pattern markers in place',()=>{
    const p=emptyProject()
    const pattern=p.patterns[0]!.id
    p.clips=[{...clip,pattern}]
    p.markers=[5,9,10].map((step,i)=>({id:String(i),name:'Flag',step,color:'#123456',pattern:i===2?pattern:undefined}))
    p.automation=[{id:'vol',insert:0,target:'volume',points:curve}]
    const apply=planTime(p,area,'delete')
    if(typeof apply==='string')throw Error(apply)
    const h=change(startHistory(p),apply)
    expect(h.current.markers?.map(m=>m.step)).toEqual([5,10])
    expect(h.current.automation[0]!.points.at(-1)!.step).toBe(8)
    expect(h.current.clips).toHaveLength(2)
    expect(travel(h,false).current).toEqual(p)
    expect(p.clips).toHaveLength(1)
    expect(p.markers).toHaveLength(3)
  })
  it('avoids invalid partial edits when the splice exceeds project limits',()=>{
    const p=emptyProject()
    p.clips=[{...clip,pattern:p.patterns[0]!.id,start:999999}]
    expect(typeof planTime(p,area,'insert')).toBe('string')
    expect(p.clips[0]!.start).toBe(999999)
  })
})
