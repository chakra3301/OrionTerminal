// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { Note } from './model'
import { stepNote } from './project'
import { adjustProperty, colors, drawProperty, groupNumber, nextProperty, noteColor, noteDefaults, properties,
  propertyLevel, propertyText } from './editorsParameters'
import { processNotes } from './editorsTools'
import { moved, split } from './editorsTimeline'

const event=(start=0,extra:Partial<Note>={}):Note=>({...stepNote('synth',start,60,1,.8),...extra})

describe('Piano roll note controls',()=>{
  it('reads the default expression and cycles every editable lane',()=>{
    const n=event()
    expect(properties.map(k=>propertyLevel(n,k))).toEqual([.8,.5,.5,.5,.5,.5,0,0,0])
    expect(properties.map(nextProperty)).toEqual([...properties.slice(1),properties[0]])
    expect(noteColor(n)).toBe(colors[0])
    expect(groupNumber(n)).toBe(1)
  })
  it('maps signed controls, resets, quantizes colors and clamps deltas',()=>{
    const n=event()
    drawProperty(n,'pan',.2)
    drawProperty(n,'fine',.7125)
    drawProperty(n,'modY',1.5)
    drawProperty(n,'modX',-.5)
    drawProperty(n,'release',.15)
    drawProperty(n,'color',.49)
    drawProperty(n,'slide',.9)
    expect(n).toMatchObject({pan:-.6,fine:510,modX:0,modY:1,release:.15,color:7,slide:true})
    expect(propertyText('fine',propertyLevel(n,'fine'))).toBe('510 ct')
    expect(adjustProperty(n,'fine',1,true).fine).toBe(511)
    expect(adjustProperty(n,'fine',-1,false).fine).toBe(500)
    expect(adjustProperty({...n,fine:-1199},'fine',-1,false).fine).toBe(-1200)
    for(const key of properties)drawProperty(n,key,null)
    expect(n).toMatchObject({pan:0,fine:0,color:0,release:.5,modX:.5,modY:.5,velocity:.8,slide:false,portamento:false})
  })
  it('preserves articulation when copying, splitting and moving notes',()=>{
    const n=event(2,{...noteDefaults(15,'portamento'),modX:.7,modY:.8,release:.2,fine:-310})
    expect(groupNumber(n)).toBe(16)
    const halves=split(n,2.5,16)
    expect(halves).toHaveLength(2)
    for(const next of moved(halves,2,3,127))expect(next).toMatchObject({color:15,portamento:true,modX:.7,modY:.8,release:.2,fine:-310})
  })
  it('keeps legato and glue within color groups and ignores slide targets between notes',()=>{
    const source=[event(),event(1,{color:2}),event(2,{slide:true}),event(4,{pitch:62}),event(5,{color:2,pitch:59})]
    const legato=processNotes(source,'legato',1)!
    expect(legato.find(n=>n.start===0)?.length).toBe(4)
    expect(legato.find(n=>n.start===1)?.length).toBe(4)
    expect(legato.find(n=>n.start===2)?.length).toBe(1)
    expect(processNotes(source,'glue',1)).toHaveLength(5)
    expect(processNotes([event(),event(1,{fine:-10})],'glue',1)).toHaveLength(2)
  })
})
