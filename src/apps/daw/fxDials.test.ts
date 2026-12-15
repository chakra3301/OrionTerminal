// @vitest-environment node
import { describe,expect,it } from 'vitest'
import { writeCurve } from './audioAutomation'
import { projectedPoints } from './automation'
import { segment,valueAt,type Curve } from './curve'
import { curveTension,ramp } from './editorsCurves'
import { controlDials,fromWire,toWire,type ControlDial } from './flControlScale'
import { exportFlEdits,exportFlp,importSequence,openFlSource } from './formats'
import { emptyProject,makeChannel } from './model'
import { parseProject } from './persistence'

function example(){
  const p=emptyProject()
  const c=makeChannel('osc3','Test',1)
  p.channels.push(c)
  const pat=p.patterns[0]!
  pat.notes.push({id:'note',channel:c.id,start:0,length:8,pitch:60,velocity:.8})
  p.clips.push({id:'clip',start:0,length:16,track:1,pattern:pat.id})
  p.inserts[1]!.effects[0]={type:'limiter',amount:.5,mix:1,enabled:true,params:{native:1}}
  const gain=controlDials.input
  p.automation=[{id:'dial',target:'fx:0:limiter:limitGain',insert:1,points:[
    {step:0,value:fromWire(.12,gain),shape:'curve',tension:.25},{step:16,value:fromWire(.89,gain)},
  ]}]
  return exportFlp(p)
}

describe('nonlinear plugin automation',()=>{
  it('retains native knob movement after database reload, trims and point insertion',()=>{
    const file=example(),{source,project}=openFlSource(file,'example.flp')
    expect(exportFlEdits(source,project)).toEqual(file)
    const p=parseProject(JSON.parse(JSON.stringify(project)))
    const lane=p.automation[0]!,points=lane.points
    expect(lane.dialSteps).toBe(2000)
    expect(points.map(x=>x.dial)).toEqual(['input','input'])
    const clip=lane.clips![0]!
    clip.start=5;clip.length=7;clip.offset=2
    const cropped=projectedPoints(p,lane)
    const value=valueAt(points,6),point={step:6,value}
    const split=lane.points=ramp(points,0,point,point)
    expect(split).toHaveLength(3)
    expect(curveTension(points[0]!,points[1]!,valueAt(points,8))).toBeCloseTo(.25,4)
    const edited=exportFlEdits(source,p)
    for(const bytes of [edited,exportFlp(p)]){
      const out=importSequence(bytes,'edited.flp').project.automation[0]!.points
      for(let i=0;i<=128;i++){
        const step=i/8
        const expected=.12+.77*segment(points[0]!,step/16)
        for(const curve of [points,split,out])expect(toWire(valueAt(curve,step),controlDials.input)).toBeCloseTo(expected,6)
        if(step>=2&&step<=9)expect(valueAt(cropped,step+3)).toBeCloseTo(valueAt(points,step),6)
      }
    }
  })
  it('reads the upcoming tick at native precision, including seeks and half-frame ties',()=>{
    const points:Curve=[{step:0,value:0,dial:'input'},{step:16,value:fromWire(1,controlDials.input)}]
    const rate=44100,grid={step:1/24,units:2000,rate,budget:50000}
    const play=(start:number,budget=grid.budget)=>{
      const values=new Map<number,number>()
      writeCurve({points,grid:{...grid,budget},set:(v,t)=>values.set(Math.ceil(t*rate),toWire(v,controlDials.input))},
        start,16,start*.125,.125)
      return values
    }
    const all=play(0)
    expect(all.size).toBe(384)
    expect([...all.keys()].slice(0,5)).toEqual([0,230,459,689,919])
    expect(all.get(0)).toBeCloseTo(5/2000,6)
    expect(all.get(230)).toBeCloseTo(10/2000,6)
    expect(all.get(5512)).toBeCloseTo(130/2000,6)
    expect(all.get(31238)).toBeCloseTo(714/2000,6)
    const seek=play(1.01)
    expect(seek.get(Math.ceil(1.01*5512.5))).toBeCloseTo(all.get(5512)!,6)
    expect(seek.get(31238)).toBe(all.get(31238))
    const light=play(0,64)
    expect(light.size).toBeLessThan(all.size)
    expect(light.get(88200)).toBeCloseTo(1,6)
  })
  it('schedules straight and bent ramps in knob space with extra precision near silence',()=>{
    for(const dial of Object.keys(controlDials) as ControlDial[]){
      for(const shape of ['linear','curve','smooth'] as const){
        const c=controlDials[dial]
        const points:Curve=[{step:0,value:0,dial,shape,tension:-.45},{step:16,value:fromWire(1,c)}]
        const line:Curve=[]
        const count=writeCurve({points,set:(value,step)=>line.push({step,value})},0,16,0,1)
        expect(count).toBeLessThan(400)
        let error=0
        for(let i=0;i<=8192;i++){
          const step=i/512
          error=Math.max(error,Math.abs(valueAt(points,step)-valueAt(line,step)))
        }
        expect(error).toBeLessThan(.00025)
      }
    }
  })
  it('leaves existing project curves linear and rejects unknown dial scales',()=>{
    const a={step:0,value:.3},b={step:1,value:.7}
    expect(valueAt([a,b],.5)).toBe(.5)
    const p=openFlSource(example(),'bad.flp').project
    Object.assign(p.automation[0]!.points[0]!,{dial:'constructor'})
    expect(()=>parseProject(p)).toThrow(/automation knob/)
  })
})
