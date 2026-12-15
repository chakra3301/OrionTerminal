// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { emptyProject, makeChannel, type Clip, type Note } from './model'
import { beatLabel, clipLevel, inRange, moved, noteName, orderedRange, sectionAt, pixelNudge, playlistZoom, quantize, railPage, resizeOverview, rowOf, scorePath, shortClipName, split, transform, updateItems, wavePath } from './editorsTimeline'
import { rhythmsFor } from './editorsCompose'
import { clipSpan } from './editorsPlacement'

const clip: Clip = {id:'clip', pattern:'p', track:2, start:11, length:32, offset:13}
const note: Note = {id:'n', pitch:60, channel:'s', velocity:.8, start:1.5, length:2}

describe('Playlist and Piano roll', () => {
  it('nudges at the displayed pixel resolution without losing sub-tick moves',()=>{
    expect(pixelNudge(12,240)).toBe(20/240)
    expect(pixelNudge(64,240)).toBe(4/240)
    expect(pixelNudge(64,24)).toBe(1/24)
  })
  it('scrolls a page at a time and stops at the overview cursor',()=>{
    expect(railPage(0,600,1530,100)).toBe(500)
    expect(railPage(500,600,1530,100)).toBe(930)
    expect(railPage(930,600,1530,100)).toBe(930)
    expect(railPage(930,600,60,3000)).toBe(480)
    expect(railPage(480,600,60,3000)).toBe(60)
    expect(railPage(60,600,300,3000)).toBe(60)
  })
  it('labels a seven-beat timeline and extends notes by complete odd-meter bars',()=>{
    const p=emptyProject()
    p.ppq=96
    p.signature={numerator:7,denominator:8}
    expect(beatLabel(p,16.5)).toBe('2:02:12')
    expect(clipSpan({id:'a',insert:0,target:'pan',points:[]},p)).toBe(14)
    const snaps=new Map(rhythmsFor(p,16))
    expect(snaps.get(14)).toBe('Bar')
    expect(snaps.get(2)).toBe('Beat')
    expect(snaps.get(16)).toBe('16 stp')
    const a=p.patterns[0]!
    a.length=14
    updateItems(p,a.id,[{...note,start:13}])
    expect(a.length).toBe(28)
    p.signature={numerator:3,denominator:32}
    expect(beatLabel(p,2.75)).toBe('2:03:06')
    expect(new Map(rhythmsFor(p)).get(1.5)).toBe('Bar')
  })
  it('resolves labels and pattern extension against the active meter and imported PPQ',()=>{
    const p=emptyProject()
    const a=p.patterns[0]!
    p.ppq=960
    p.markers=[
      {id:'song',name:'Bridge',color:'#acaaff',signature:{numerator:3,denominator:8},step:12},
      {id:'pattern',name:'Verse',color:'#acaaff',signature:{numerator:5,denominator:4},step:8,pattern:a.id},
    ]
    expect(beatLabel(p,16.5)).toBe('2:03:120')
    a.length=8
    updateItems(p,a.id,[{...note,start:10}])
    expect(a.length).toBe(28)
    updateItems(p,a.id,[{...note,start:46}])
    expect(a.length).toBe(48)
    updateItems(p,a.id,[{...note,start:46+1/240}])
    expect(a.length).toBe(68)
  })
  it('keeps a repeating pattern in phase across a split', () => {
    const [left,right] = split(clip,16,16)
    expect(left).toEqual({...clip,length:5})
    expect(right).toMatchObject({track:2, start:16, length:27, offset:2})
    expect(right?.id).not.toBe(clip.id)
    expect(split(clip,11,16)).toEqual([clip])
    expect(split(clip,43,16)).toEqual([clip])
  })

  it('trims and slips the source without changing its original clip', () => {
    expect(transform(clip,-30,'left',16,1)).toEqual({...clip,start:0,length:43,offset:2})
    expect(transform(clip,30,'slip',16,1)).toEqual({...clip,offset:15})
    expect(transform(clip,-50,'right',16,1)).toEqual({...clip,length:1})
    expect(clip.start).toBe(11)
    expect(clip.length).toBe(32)
  })

  it('preserves group timing and intervals at track and keyboard boundaries', () => {
    expect(moved([clip,{...clip,track:4}],-100,500,499)).toEqual([
      {...clip,start:0,track:497},{...clip,start:0,track:499}
    ])
    expect(moved([note,{...note,pitch:67}],1,-70,127)).toEqual([
      {...note,pitch:120,start:2.5},{...note,pitch:127,start:2.5}
    ])
    expect(noteName(note.pitch)).toBe('C5')
    expect(rowOf(note)).toBe(67)
    expect(quantize(1.37,.25)).toBe(1.25)
    expect(quantize(1.38,.25)).toBe(1.5)
  })

  it('adds notes beyond the pattern, extending only linked full-length clips', () => {
    const project = emptyProject()
    const pattern = project.patterns[0]!
    pattern.id = 'p'
    project.clips = [clip,{...clip,id:'full',offset:0,length:16}]
    updateItems(project,'p',[{...note,start:15}])
    expect(pattern.length).toBe(32)
    expect(project.clips[1]?.length).toBe(32)
    const [a,b] = split(pattern.notes[0]!,16,32)
    updateItems(project,'p',[a!,b!])
    expect(pattern.notes.map(n => [n.start,n.length,n.velocity])).toEqual([[15,1,.8],[16,1,.8]])
    updateItems(project,'p',[],new Set([a!.id]))
    expect(pattern.notes).toEqual([b])
    expect(project.clips[0]).toEqual(clip)
    updateItems(project,null,[],new Set([clip.id]))
    expect(project.clips.map(c => c.id)).toEqual(['full'])
  })

  it('draws cropped, reversed audio peaks, and falls back to score paths for chords', () => {
    const pattern = emptyProject().patterns[0]!
    const channel = makeChannel('sample','sample',1)
    channel.duration = 1
    channel.peaks = [0,.5,1,.25]
    pattern.notes = [{...note,start:0,length:8}]
    expect(wavePath(pattern,channel,120)).toContain('M0,50L2,25L4,1L6,38')
    channel.reverse = true
    channel.sampleStart = .5
    expect(wavePath(pattern,channel,120)).toContain('M0,38')
    pattern.notes.push({...note,id:'n2',pitch:72})
    expect(wavePath(pattern,channel,120)).toBeUndefined()
    expect(scorePath(pattern)).toContain('M1.5 9')
  })
})

describe('Time markers, selections and clip envelopes',()=>{
  it('takes the next strictly later marker, clamps reversed drags and excludes adjacent clips',()=>{
    const marks=[4,4,11,16].map((step,i)=>({id:String(i),name:'marker',step,color:'#aaaaaa'}))
    expect(sectionAt(marks,4,32)).toEqual({start:4,end:11})
    expect(sectionAt(marks,16,32)).toEqual({start:16,end:32})
    expect(orderedRange(24,4,16)).toEqual({start:4,end:16})
    expect(orderedRange(-5,0,16)).toBeUndefined()
    expect(orderedRange(7,7.03,16)).toBeUndefined()
    expect(inRange(clip,{start:9,end:11})).toBe(false)
    expect(inRange(clip,{start:43,end:44})).toBe(false)
    expect(inRange(clip,{start:15,end:16})).toBe(true)
  })
  it('retains external fades and gain across slices while stripping internal fades',()=>{
    const source={...clip,gain:.46,fadeIn:6,fadeOut:10}
    const [a,b]=split(source,16,16) as Clip[]
    expect(a).toMatchObject({gain:.46,length:5,fadeIn:5})
    expect(a?.fadeOut).toBeUndefined()
    expect(b).toMatchObject({gain:.46,length:27,fadeOut:10,offset:2})
    expect(b?.fadeIn).toBeUndefined()
    expect(transform(source,-24,'right',16,1)).toMatchObject({length:8,fadeIn:3,fadeOut:5})
    expect(clipLevel(source,'gain',100)).toBe(10**(36/20))
    expect(clipLevel(source,'fadeIn',30)).toBe(22)
    expect(clipLevel(source,'fadeOut',-12)).toBe(0)
  })
})

describe('Playlist default zoom',()=>{
  it('fits the 16-bar demo and adds visible phrases for longer wide timelines',()=>{
    for(const width of [360,550,800,1160,1580]) {
      for(const bar of [16,14,1.5,20])expect(playlistZoom(width,bar,16*bar)*16*bar).toBeCloseTo(width-6)
    }
    expect(playlistZoom(1180,16,4096)*20*16).toBeCloseTo(1174)
    expect(playlistZoom(1440,12,4096)*24*12).toBeCloseTo(1434)
  })
})

it('zooms the overview at either end of the viewport without moving the other anchor',()=>{
  const left=resizeOverview('left',64,128,384,512,800,.05,96)
  expect((left.x+800)/left.px).toBeCloseTo(384)
  expect(left.x/left.px).toBeCloseTo(192)
  const right=resizeOverview('right',-200,128,384,512,800,.05,96)
  expect((right.x+800)/right.px).toBeCloseTo(184)
  expect(right.x/right.px).toBeCloseTo(128)
  expect(resizeOverview('right',-400,128,384,512,800,.05,96).px).toBeCloseTo(96)
  expect(resizeOverview('left',-400,128,384,512,800,.05,96).x).toBe(0)
})

it('keeps adjacent Playlist variations distinct on narrow tracks',()=>{
  expect(shortClipName('Main drums',25)).toBe('MD')
  expect(shortClipName('Main drums',55)).toBe('M drums')
  expect(shortClipName('Pattern #156',34)).toBe('156')
  expect(shortClipName('Bass line 9',25)).toBe('B9')
  expect(shortClipName('Bass line 11',46)).toBe('BL11')
  expect(shortClipName('🎹 Synth',10)).toBe('🎹')
  expect(shortClipName('🎹 2',16)).toBe('🎹2')
})
