// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { monoPaint, paintCells, ripple, rescaleClips, slices, spliceSelection } from './editorsGestures'
import { stepNote } from './project'

describe('Editor paint and slice gestures',()=>{
  it('cuts across all touched tracks with stable offsets and independently snapped diagonal cuts',()=>{
    const clips=[0,1,2].map(track=>({id:String(track),pattern:'part',track,start:0,length:16,offset:4}))
    const a={row:0,time:3.8},b={row:2,time:10.2}
    const cuts=(diagonal:boolean)=>slices(clips,a,b,1,diagonal,()=>12).filter(c=>c.start)
    expect(cuts(false).map(c=>c.start)).toEqual([4,4,4])
    expect(cuts(true).map(c=>c.start)).toEqual([4,7,10])
    expect(cuts(true)[2]).toMatchObject({track:2,length:6,offset:2})
    expect(slices(clips,b,b,1,false,()=>12)).toHaveLength(2)
  })
  it('interpolates skipped cells when a single pointer event crosses a brush stroke',()=>{
    expect(paintCells({row:3,time:.05},{row:6,time:6.2},0,2)).toEqual([
      {row:4,time:2,slot:1},{row:5,time:4,slot:2},{row:6,time:6,slot:3},
    ])
    expect(paintCells({row:7,time:6.2},{row:3,time:6.8},0,2)).toEqual([{row:3,time:6,slot:3}])
    expect(paintCells({row:7,time:6.2},{row:3,time:0},0,2).map(c=>c.time)).toEqual([4,2,0])
  })
  it('shortens the previous note and preserves the other channels and release boundary',()=>{
    const lead={...stepNote('a',2,65,8),fine:-10,release:.4}
    const rest=[stepNote('b',4),stepNote('a',8)]
    expect(monoPaint([lead,stepNote('a',5),...rest],'a',4,8)).toEqual([{...lead,length:2},...rest])
    expect(lead.length).toBe(8)
  })
})

it('cuts the selected time range without rippling later clips and trims automation in source time',()=>{
  const items=[
    {id:'pattern',pattern:'kick',track:1,start:0,length:16,offset:2},
    {id:'automation',source:'slot',track:2,start:0,length:16,offset:2},
    {id:'late',pattern:'snare',track:1,start:20,length:2},
  ]
  const range={start:4,end:10}
  const result=spliceSelection(items,range,'remove',()=>8)
  expect(result.clear).toEqual(new Set(['pattern','automation']))
  expect(result.next).toMatchObject([
    {start:0,length:4},{start:10,length:6,offset:4},
    {start:0,length:4},{start:10,length:6,offset:12},
  ])
  const segments=spliceSelection(items,range,'split',()=>8)
  expect(segments.selected.size).toBe(2)
  expect(segments.next.filter(i=>segments.selected.has(i.id))).toMatchObject([{start:4,length:6},{start:4,length:6}])
  const trimmed=spliceSelection(items,range,'isolate',()=>8)
  expect(trimmed.next).toMatchObject([{start:4,length:6,offset:6},{start:4,length:6,offset:6}])
})

describe('Momentary Playlist and piano tools',()=>{
  const clip={id:'a',track:0,pattern:'p',start:4,length:16,offset:3}
  it('deletes only the smaller slice and retains note expression, linked IDs and absolute offsets',()=>{
    const note={...stepNote('kit',4,63,16),color:3,modY:.86}
    const trim=(time:number)=>slices([clip,note],{row:0,time},{row:127,time},1,false,()=>0,undefined,true)
    expect(trim(8)).toMatchObject([{...clip,start:8,length:12,offset:7},{...note,start:8,length:12}])
    expect(trim(14)).toMatchObject([{...clip,length:10},{...note,length:10}])
    expect(trim(4)).toEqual([])
  })
  it('ripples only the opposite source boundary, wrapping only repeating sources',()=>{
    expect(ripple(clip,4,'left',0)).toMatchObject({start:8,length:12,offset:3})
    expect(ripple(clip,-4,'right',0)).toMatchObject({start:4,length:12,offset:7})
    expect(ripple(clip,6,'right',0)).toMatchObject({start:4,length:19,offset:0})
    expect(ripple(clip,6,'right',8)).toMatchObject({start:4,length:22,offset:5})
    expect(ripple({source:'lane',id:'s',track:2,start:8,length:16},-12,'right',8))
      .toMatchObject({start:8,length:4,offset:12})
  })
  it('rescales positions preserving source lengths, anchored to the first clip and quantized to quarters with Alt',()=>{
    const items=[clip,{...clip,start:8},{...clip,start:12}]
    expect(rescaleClips(items,4,12,15.7,true).map(i=>[i.start,i.length])).toEqual([[4,16],[10,16],[16,16]])
    expect(rescaleClips(items,4,12,9,false).map(i=>i.start)).toEqual([4,6.5,9])
  })
})
