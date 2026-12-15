// @vitest-environment node
import { describe,it,expect } from 'vitest'
import { emptyProject } from './model'
import { placeAudio } from './media'
import { slices, spliceSelection } from './editorsGestures'
import { crossingIndex, matchZero } from './editorsZero'
import { tempoMap } from './tempo'

function fixture(){
  const p=emptyProject()
  p.bpm=120
  const c=placeAudio(p,{duration:1,sample:'data:audio/wav;base64,AAAA',filename:'Loop.wav',peaks:[1]},{track:1,step:8})
  const clip=p.clips[0]!,a=p.patterns.at(-1)!
  const mono=new Float32Array(8000).fill(.25)
  mono.fill(-.25,2500)
  mono[2500]=0
  const index=crossingIndex({rate:8000,left:mono,right:mono})
  const snap=(step:number)=>matchZero(index,a,c,clip,tempoMap(p),p.bpm,step)
  return {p,c,a,clip,index,snap}
}
describe('Zero-crossing slice and trim edits',()=>{
  it('maps nearby stereo minima, keeping exact triggers, silence and distant grid lines untouched',()=>{
    const {snap,index}=fixture()
    expect(index.bytes).toBe(2000)
    expect(snap(10.49)).toBeCloseTo(10.5,8)
    expect(snap(8)).toBe(8)
    expect(snap(16)).toBe(16)
    expect(snap(10.3)).toBe(10.3)
    const mono=new Float32Array(100)
    expect(crossingIndex({left:mono,right:mono,rate:8000}).nearest(.31823)).toBe(.31823)
  })
  it('aligns against reversed, trimmed, repeated and offset sources at varying tempo',()=>{
    const {p,c,clip,snap}=fixture()
    clip.offset=.1
    clip.length=20
    expect(snap(18.41)).toBeCloseTo(18.4,7)
    c.reverse=true
    expect(snap(13.41)).toBeCloseTo(13.4,7)
    c.reverse=false
    c.sampleStart=.125
    expect(snap(9.395)).toBeCloseTo(9.4,7)
    clip.offset=0
    p.automation=[{id:'tempo',insert:0,target:'tempo',points:[{step:0,value:110/512},{step:28,value:50/512}]}]
    const clock=tempoMap(p)
    const at=clock.step(clock.time(8)+.1875)
    expect(snap(at+.01)).toBeCloseTo(at,7)
  })
  it('shares crossing points across direct and range cuts without creating invalid fragments',()=>{
    const {clip,snap}=fixture()
    const at={row:1,time:10.49}
    const snapItem=(_:unknown,t:number)=>snap(t)
    const result=slices([clip],at,at,1,false,()=>8,t=>t,false,snapItem)
    expect(result[0]!.length).toBeCloseTo(2.5)
    expect(result[1]!.start).toBeCloseTo(10.5)
    const trim=spliceSelection([clip],{start:10.49,end:11},'isolate',()=>8,snapItem)
    expect(trim.next[0]!.length).toBeCloseTo(.5)
    const short=spliceSelection([clip],{start:10.49,end:10.51},'isolate',()=>8,snapItem)
    expect(short.next[0]!.length).toBeCloseTo(.02)
  })
})
