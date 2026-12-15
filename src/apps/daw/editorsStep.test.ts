import { describe,expect,it } from 'vitest'
import { stepCell,stepDefaults } from './editorsStep'
import { change,newProject,startHistory,stepNote,travel } from './project'
import { extendStep,writeStep } from './scoreLog'
import { midiReceiver } from './midiInput'

describe('Step entry timing',()=>{
  it('follows zoomed visible lines, fixed cells, alternate meters, and the active piano only',()=>{
    const p=newProject()
    const pattern=p.patterns[0]!.id,channel=p.channels[0]!.id
    const focus={local:'Line' as const,px:48,pattern,channel}
    const cell=(pos:number)=>stepCell(p,pattern,channel,pos,1,stepDefaults,focus)
    expect(cell(.18)).toMatchObject({start:.25,end:.5,back:0})
    expect(stepCell(p,pattern,channel,.18,1,stepDefaults,{...focus,local:'Cell'}).start).toBe(0)
    expect(stepCell(p,pattern,channel,.18,2,stepDefaults,{...focus,channel:'other'}).end).toBe(2)
    expect(stepCell(p,pattern,channel,1,4,{...stepDefaults,timing:'rack'},focus).end).toBe(2)
    p.markers=[{step:14,name:'New meter',pattern,id:'m',color:'#123456',signature:{numerator:3,denominator:8}}]
    const main=(pos:number)=>stepCell(p,pattern,channel,pos,4,stepDefaults)
    expect(main(12)).toMatchObject({start:12,end:14,back:8})
    expect(main(14)).toMatchObject({start:14,end:16,back:12})
    expect(main(16)).toMatchObject({start:16,end:18,back:14})
  })
  it('keeps unrelated pitches while overdubbing a gated chord as one undo',()=>{
    const p=newProject(),a=p.patterns[0]!,ch=p.channels[0]!.id
    a.notes=[stepNote(ch,0,46),stepNote(ch,0,60)]
    let h=startHistory(p)
    const edit=(fn:(d:typeof p)=>void,key?:string)=>{h=change(h,fn,key)}
    const options={...stepDefaults,overdub:true,gate:.75}
    const slot=(at:number)=>stepCell(p,a.id,ch,at,.5,options)
    let group=writeStep(edit,a.id,ch,[60],.9,0,.5,undefined,undefined,slot(0))
    group=writeStep(edit,a.id,ch,[66,69],.75,.5,.5,group,undefined,slot(.5))
    expect(h.current.patterns[0]!.notes.map(n=>[n.pitch,n.length])).toEqual([[46,1],[60,.375],[66,.375],[69,.375]])
    group=extendStep(edit,group,1)
    expect(h.current.patterns[0]!.notes.map(n=>n.length)).toEqual([1,.875,.875,.875])
    expect(group.end).toBe(1)
    expect(travel(h,false).current).toBe(p)
  })
  it('does not advance repeatedly on a continuous sustain pedal CC stream',()=>{
    let count=0
    const midi=midiReceiver(()=>({focused:true,t:{keyDown(){},keyUp(){},stepAdvance:()=>{count++;return true}}}))
    for(const value of [80,95,120,127,100])midi.receive('test',176,64,value)
    expect(count).toBe(1)
    for(const value of [0,78,119])midi.receive('test',176,64,value)
    expect(count).toBe(2)
    midi.release()
    midi.receive('test',176,64,90)
    expect(count).toBe(3)
  })
})
