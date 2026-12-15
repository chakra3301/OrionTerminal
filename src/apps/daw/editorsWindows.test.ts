// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { pianoPanels, tilePanels } from './Windows'
import { pianoFocus } from './editorsSelectNotes'

describe('Tiled piano editors',()=>{
  it('uses the entire workspace at odd sizes and a full width last row',()=>{
    const source=pianoPanels.slice(0,3)
    const boxes=tilePanels({w:1165,h:705},source)!
    expect(boxes.piano!.x).toBe(0)
    expect(boxes.piano!.w).toBe(boxes.piano2!.x)
    expect(boxes.piano2!.x+boxes.piano2!.w).toBe(1165)
    expect(boxes.piano3!.y).toBe(boxes.piano!.h)
    expect(boxes.piano3!.w).toBe(1165)
    expect(boxes.piano3!.y+boxes.piano3!.h).toBe(705)
  })
  it('permits stacking and rejects impossible dimensions before touching layout',()=>{
    const ids=pianoPanels.slice()
    expect(tilePanels({w:350,h:305},ids)).toBeUndefined()
    expect(tilePanels({w:1200,h:800},ids,true)?.piano3).toMatchObject({x:0,y:400,w:1200,h:200})
  })
  it('centers the busiest region rather than the gap between two octaves',()=>{
    const pitches=new Uint32Array(128)
    expect(pianoFocus(pitches,8)).toBe(60)
    pitches[48]=3
    pitches[49]=5
    pitches[72]=1
    expect(pianoFocus(pitches,8)).toBe(48.5)
    expect(pianoFocus(pitches,36)).toBe(60)
  })
})
