// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { corners,pinch } from './editorsTouch'

describe('Draw-mode touch gestures',()=>{
  const a={x:100,y:100},b={x:200,y:100},below={x:100,y:200}
  it('distinguishes the direction of the held corners',()=>{
    expect(corners(below,b)).toEqual({zoom:false,area:{x:100,y:100,width:100,height:100}})
    expect(corners(b,below)?.zoom).toBe(true)
    expect(corners(a,b)).toBeUndefined()
    expect(corners(a,{x:180,y:180})).toBeUndefined()
  })
  it('separates two-finger pan, pinch and vertical rotation',()=>{
    const pan=pinch(a,b,{x:50,y:60},{x:150,y:60})
    expect(pan).toMatchObject({start:{x:150,y:100},center:{x:100,y:60},zoom:1,rows:1})
    const stretch=pinch(a,b,{x:50,y:100},{x:250,y:100})
    expect(stretch.zoom).toBe(2)
    expect(stretch.rows).toBe(1)
    expect(pinch(a,b,a,below).rows).toBeGreaterThan(1)
    expect(pinch(b,a,b,{x:100,y:101}).rows).toBe(1)
  })
})
