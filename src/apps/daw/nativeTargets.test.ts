// @vitest-environment node
import {describe,expect,it} from 'vitest'
import {activeTarget, changeMixer, chTarget, decodeTarget, fxTarget, level, link, normalized, swapTargets, targets, targetValue, type Target} from './automation'
import {emptyProject, type Parameter} from './model'
import {addChannel, change, startHistory, travel} from './project'
import {parseProject} from './persistence'
import {nativeEnabled,type NativePatch} from './unitNative'

const native=():NativePatch=>({
  id:'v3:'+'aa'.repeat(32),name:'Keys',params:[[0,2],[4294967295,48]],
  controls:[
    {id:0,name:'Rank',min:0,max:10,initial:7,integer:true,log:false},
    {id:0xffffffff,name:'Speed',min:1,max:256,initial:16,integer:false,log:true},
  ],
})
function score() {
  const p=emptyProject(),c=addChannel(p,'native','Keys')
  c.native=native()
  p.inserts[1]!.effects[4]={type:'native',amount:.5,enabled:true,mix:.9,native:{...native(),instance:'control-1',name:'Echo'}}
  const voice:Target={insert:1,target:chTarget(c.id,'native0')}
  const fx:Target={insert:1,target:fxTarget(4,'native','native4294967295')}
  return {p,c,voice,fx}
}

describe('Native generator and effect automation',()=>{
  it('displays normalized parameter values with their original names and defaults',()=>{
    const {p,voice,fx}=score()
    const available=targets(p,1)
    expect(available.find(a=>a.target===voice.target)).toMatchObject({name:'Keys · Rank',initial:.2})
    expect(available.find(a=>a.target===fx.target)).toMatchObject({name:'5 · Echo · Speed'})
    expect(targetValue(p,voice,true)).toBe(.7)
    expect(targetValue(p,fx,true)).toBe(.5)
    expect(normalized(fx.target,level(fx.target,.71))).toBe(.71)
    expect(targetValue(p,fx)).toBeCloseTo(Math.log(48)/Math.log(256))
  })
  it('records movements without opening the plugin and preserves them through undo and reroutes',()=>{
    const {p,c,voice,fx}=score()
    const h=change(startHistory(p),d=>{
      changeMixer(d,voice,.87,1)
      changeMixer(d,fx,.75,4)
      link(d,{channel:7,cc:71,...voice})
      link(d,{channel:1,cc:1,...fx})
    })
    const next=parseProject(h.current)
    expect(next.channels[0]!.native!.params[0]).toEqual([0,9])
    expect(nativeEnabled(next.channels[0]!.native!)).toBe(false)
    expect(c.native!.params[0]).toEqual([0,2])
    expect(next.inserts[1]!.effects[4]!.native!.params[1]).toEqual([4294967295,64])
    expect(next.automation[1]!.points.at(-1)).toEqual({step:4,value:.75})
    const moved=change(h,d=>{
      d.channels[0]!.insert=2
      const fx=d.inserts[1]!.effects
      fx[6]=fx[4]!
      fx[4]=null
      swapTargets(d,1,4,6)
    })
    expect(moved.current.automation[0]!.insert).toBe(2)
    expect(moved.current.links![1]!.target).toBe('fx:6:native:native4294967295')
    const hidden=change(moved,d=>{
      delete d.channels[0]!.native!.controls
      delete d.inserts[1]!.effects[6]!.native!.controls
    })
    expect(hidden.current.automation).toEqual([])
    expect(hidden.current.links).toEqual([])
    expect(travel(hidden,false).current).toBe(moved.current)
  })
  it('rejects undeclared and malformed addresses',()=>{
    const {p,c}=score()
    for(const key of ['native-1','native00','native4294967296','native1.1','native1e4']){
      expect(decodeTarget(('ch:'+c.id+':'+key) as Parameter)).toBeUndefined()
      expect(decodeTarget(fxTarget(4,'native',key))).toBeUndefined()
    }
    const unknown={insert:1,target:chTarget(c.id,'native2')}
    expect(activeTarget(p,unknown)).toBe(false)
    p.automation=[{id:'a',points:[],...unknown}]
    expect(()=>parseProject(p)).toThrow(/automation/)
  })
})
