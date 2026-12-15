import { expect, it } from 'vitest'
import { filterGhost, ghostVisible } from './editorsGhosts'

it('isolates a ghost channel while keeping the prior visibility mask intact',()=>{
  const all={hidden:new Set<string>()}
  const hidden=filterGhost(all,'lead',false)
  expect(ghostVisible(all,'lead')).toBe(true)
  expect(ghostVisible(hidden,'lead')).toBe(false)
  const solo=filterGhost(hidden,'lead',true)
  expect(ghostVisible(solo,'lead')).toBe(true)
  expect(ghostVisible(solo,'bass')).toBe(false)
  const other=filterGhost(solo,'bass',true)
  expect(ghostVisible(other,'lead')).toBe(false)
  expect(ghostVisible(other,'drums')).toBe(false)
  const restored=filterGhost(other,'bass',true)
  expect(ghostVisible(restored,'drums')).toBe(true)
  expect(restored).toEqual(hidden)
})
