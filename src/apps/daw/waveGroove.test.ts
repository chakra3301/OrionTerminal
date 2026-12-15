import { describe, expect, it } from 'vitest'
import { beatMarkers, captureGroove, decodeGroove, encodeGroove, grooveMarkers, pulseGroove, slideMarkers, snapFrame, warpTicks } from './waveGroove'
import { alignMarkers, stretchTo, straight, type Marker } from './waveWarp'

const positions=(markers:Marker[])=>markers.map(m=>m.out)

describe('Audio groove exchange',()=>{
  it('round trips multi-bar shift flags and accepts templates without flags',()=>{
    const groove={bars:2,points:[{position:0},{position:.57,shift:true},{position:1.25}]}
    expect(decodeGroove(encodeGroove(groove))).toEqual(groove)
    const simple=pulseGroove(3,0,false,3.5)
    expect(simple.points).toHaveLength(11)
    expect(encodeGroove(simple)).not.toContain('IsShiftMarker')
    expect(decodeGroove(encodeGroove(simple))).toEqual(simple)
  })
  it('rejects unsupported, unordered or over-budget files',()=>{
    const text=encodeGroove(pulseGroove(1))
    for(const invalid of [
      '<!DOCTYPE nope>'+text,text.replace('NumOfMarkers="4"','NumOfMarkers="2"'),
      text.replace('0.5','0.2'),text.replace('0.75','1.1'),text.repeat(5000),
      text.replace('GroovePoint_2','GroovePoint_0'),text.replace('0.25','1e500'),
    ])expect(()=>decodeGroove(invalid)).toThrow()
  })
  it('extracts the groove after the first downbeat and drops the endpoint',()=>{
    const markers:Marker[]=straight(1200,[50,200,450,700])
    markers[2]!.role='downbeat'
    markers[3]!.role='shift'
    expect(captureGroove(markers,500)).toEqual({bars:2,points:[{position:0},{position:.5,shift:true},{position:1}]})
  })
})

describe('Warp marker timing',()=>{
  it('interpolates swing and resets the phase at downbeat markers',()=>{
    const markers:Marker[]=straight(780,[100,200,300,380,480,580,680])
    markers[4]!.role='downbeat'
    const result=grooveMarkers(markers,400,pulseGroove(1,20),50,0,4)
    expect(positions(result)).toEqual([0,110,200,310,380,490,580,690,780])
    expect(result[1]!.role).toBe('groove')
    expect(result[4]!.role).toBe('downbeat')
    expect(alignMarkers(result,100,5)).toEqual(result.map((m,i)=>({...m,out:markers[i]!.out})))
    expect(stretchTo(result,390)[4]).toEqual({source:380,out:190,role:'downbeat'})
    expect(positions(markers)).toEqual([0,100,200,300,380,480,580,680,780])
  })
  it('aligns the nearest attack once and moves shift markers as a group',()=>{
    const markers:Marker[]=straight(400,[92,104,190,290])
    const result=grooveMarkers(markers,400,pulseGroove(1,0,true),100,0,3)
    expect(positions(result)).toEqual([0,92,100,200,300,400])
    expect(result.map(m=>m.role)).toEqual([undefined,undefined,'shift','groove','shift',undefined])
    expect(positions(grooveMarkers(result,400,pulseGroove(1),100,-50,3))).toEqual([0,92,95,200,295,400])
    expect(positions(slideMarkers(result,new Set([2,3]),200,3))).toEqual([0,92,197,297,300,400])
    expect(slideMarkers(result,new Set([4,5]),-90,3)).toBe(result)
  })
  it('anchors snapping and beat labels to partial bars in asymmetric meters',()=>{
    const markers:Marker[]=straight(1000,[100,240,320,590])
    markers[2]!.role='downbeat'
    expect(snapFrame(markers,301,100)).toBe(340)
    expect(snapFrame(markers,301,100,markers[2])).toBe(300)
    const labels=warpTicks(markers,0,1000,100,7,4).filter(t=>t.label)
    expect(labels.map(t=>t.label)).toEqual(['1.1','1.2','1.3','2.1','2.2','2.3','2.4','2.5','2.6','2.7','3.1'])
    expect(labels[3]).toEqual({out:240,bar:true,downbeat:true,label:'2.1'})
    expect(warpTicks(markers,0,1e8,100,7,4).length).toBeLessThan(28)
  })
  it('inserts beats through inverse time mapping with a bounded marker count',()=>{
    const markers:Marker[]=[{source:0,out:0},{source:300,out:600,role:'downbeat'},{source:600,out:1200}]
    const result=beatMarkers(markers,250,15)
    expect(positions(result)).toEqual([0,250,500,600,850,1100,1200])
    expect(result.every(m=>m.source*2===m.out)).toBe(true)
    expect(beatMarkers(result,250,15)).toEqual(result)
    expect(()=>beatMarkers(markers,-1,15)).toThrow()
    expect(()=>beatMarkers(straight(100000),1,1)).toThrow()
  })
})
