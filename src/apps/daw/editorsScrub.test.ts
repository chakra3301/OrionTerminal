// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {scrubIndex,scrubVoices} from './editorsScrub'
import {stepNote} from './project'

describe('Piano roll audition',()=>{
  it('follows visible rack repetitions while excluding muted, slide and truncated source notes',()=>{
    const a=stepNote('keys',0,60,2),b=stepNote('keys',4,67,1),c=stepNote('bells',3,72,4)
    const notes=[a,b,c,{...b,muted:true},{...a,start:4,slide:true},{...c,velocity:0}]
    const copies=[{...a,id:'copy',start:4}]
    const loop=new Map([['keys',4]])
    const at=scrubIndex(notes,copies,loop,'keys',0,16)
    expect(at(1)).toEqual([a])
    expect(at(2)).toEqual([])
    expect(at(4)).toEqual(copies)
    expect(scrubIndex(notes,copies,loop,undefined,0,16)(4)).toEqual([...copies,c])
  })
  it('does not retrigger sustained notes and releases overlapping voices as they leave the cursor',()=>{
    const notes=[stepNote('keys',3,67,2),stepNote('keys',1,60,4),stepNote('keys',0,36,64)]
    const at=scrubIndex(notes,[],new Map(),undefined,2,16)
    const heard:{pitch:number;seconds:number;signal:AbortSignal}[]=[]
    const s=scrubVoices(at,{time:t=>t<=3?t/8:3/8+(t-3)/4},(n,seconds,signal)=>heard.push({pitch:n.pitch,seconds,signal}))
    for(const t of [2,2.1,3,4,5])s.play(t)
    expect(heard.map(n=>[n.pitch,n.seconds,n.signal.aborted])).toEqual([[60,.75,true],[36,2,false],[67,.5,true]])
    s.play(3.7)
    expect(heard.slice(3).map(n=>n.pitch)).toEqual([67,60])
    s.play(2)
    expect(heard.slice(3).map(n=>n.signal.aborted)).toEqual([true,false])
    s.stop()
    expect(heard.every(n=>n.signal.aborted)).toBe(true)
  })
  it('finds long tails and bounds polyphony in a dense score',()=>{
    const notes=Array.from({length:16385},(_,i)=>stepNote('keys',i,40+i%40,i===0?20000:i%13+1))
    const at=scrubIndex(notes,[],new Map(),undefined,0,20000)
    for(const t of [0,3,7940,16384.4,19000])
      expect(at(t)).toEqual(notes.filter(n=>n.start<=t&&n.start+n.length>t).reverse())
    expect(at(8720,3)).toHaveLength(3)
  })
})
