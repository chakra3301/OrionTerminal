// @vitest-environment node
import { expect, it } from 'vitest'
import { defaultTheme, exportPalette, gridColors, importPalette, ink, parseTheme } from './editorsPalette'

it('round trips the 16 little-endian FL note color slots, numbered from zero',()=>{
  const tones=defaultTheme.notes.slice()
  tones[0]='#0123ab'
  tones[15]='#ff1099'
  const text=exportPalette(tones)
  expect(text).toHaveLength(278)
  expect(text.startsWith('Color0=00AB2301\r\n')).toBe(true)
  expect(text.endsWith('Color15=009910FF\r\n')).toBe(true)
  expect(importPalette(text)).toEqual(tones)
  expect(importPalette(text.trim().split('\r\n').reverse().join('\n'))).toEqual(tones)
  expect(()=>importPalette(text.replace('Color14','Color0'))).toThrow()
  expect(()=>importPalette(text.slice(17))).toThrow()
  expect(()=>exportPalette(['#bad'])).toThrow()
})
it('validates stored preferences, computes note text contrast and supports inverted shading',()=>{
  const next={...defaultTheme,grid:'#ffffff',contrast:50,inverted:true,rounded:true}
  expect(parseTheme(JSON.stringify(next))).toEqual(next)
  expect(parseTheme(JSON.stringify({...next,contrast:100}))).toEqual(defaultTheme)
  expect(parseTheme('null')).toEqual(defaultTheme)
  expect(gridColors(next)).toEqual(['#808080','#ffffff'])
  expect(ink('#101010')).not.toBe(ink('#ffffff'))
})

it('keeps stored note colors when upgrading older view preferences',()=>{
  const old={...defaultTheme,contrast:55,mini:undefined,lengths:undefined,incremental:'yes',indicator:false}
  expect(parseTheme(JSON.stringify(old))).toEqual({...defaultTheme,contrast:55,indicator:false})
})
