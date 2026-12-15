// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {collisions,parseView} from './editorsPlaylistView'

const clip=(id:string,start:number,length:number,track=0)=>({id,start,length,track,pattern:'a'})
describe('Playlist view',()=>{
  it('picks only the top copies and leaves end-to-start joins alone',()=>{
    const items=[clip('low',12,5),clip('before',5,7),clip('cover',2,15),clip('dup',12,5),clip('other',12,5,1)]
    expect([...collisions(items)]).toEqual(['cover','dup'])
    expect([...collisions(items,true)]).toEqual(['dup'])
  })
  it('matches exact intersections independently of draw order',()=>{
    const items=Array.from({length:595},(_,i)=>clip(String(i),(i*137.25)%98,1+(i%52)/8,i%17))
    const selected=items.filter((a,i)=>items.some((b,j)=>i>j&&a.track===b.track&&b.start<a.start+a.length&&b.start+b.length>a.start))
    expect(collisions(items)).toEqual(new Set(selected.map(c=>c.id)))
  })
  it('handles a dense 100,000-clip stack without a pairwise pass',()=>{
    const items=Array.from({length:100000},(_,i)=>clip(String(i),0,16))
    expect(collisions(items).size).toBe(99999)
  })
  it('allows only supported fields from local preferences',()=>{
    const options=parseView({labels:false,grid:'url(missing)',bands:-4,contrast:'Other',mini:'0',fill:'Aqua',shadow:true})
    expect(options).toMatchObject({labels:false,bands:0,contrast:'Medium',mini:true,fill:'Aqua',shadow:true})
    expect(options.grid).toMatch(/^#[\da-f]{6}$/)
  })
})
