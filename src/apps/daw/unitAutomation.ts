import { afterStep, valueAt, type Curve } from './curve'
import { nativeRaw, type NativeControl, type NativePatch } from './unitNative'

export type UnitValue=[frame:number,id:number,value:number]
type Row={control:NativeControl;raw:number}

// Keep curves in playlist time until each block is requested. This avoids
// queueing an entire song in a plugin and makes a seek a constant-time reset.
export class UnitAutomation {
  private last=new Map<number,number>()
  private lanes=new Map<number,Curve>()
  private rows:Row[]=[]
  update(patch:NativePatch,restart=false) {
    if(restart)this.last.clear()
    if(!patch.controls?.length){this.rows=[];this.lanes.clear();return}
    const values=new Map(patch.params)
    this.rows=patch.controls.map(control=>{
      const raw=values.get(control.id)??control.initial
      if(!this.last.has(control.id))this.last.set(control.id,raw)
      return {control,raw}
    })
  }
  clear(){this.lanes.clear()}
  lane(id:number,points:Curve) {
    if(points.length&&this.rows.some(r=>r.control.id===id))this.lanes.set(id,points)
  }
  changes(frames:number,stepAt?:(offset:number)=>number):UnitValue[]|undefined{
    if(!this.rows.length)return
    const active=stepAt&&this.lanes.size
    const stride=active?Math.max(128,Math.ceil(frames/Math.floor(3584/this.lanes.size))):frames
    const samples=new Set<number>([0])
    if(active) {
      // Track continuous controls at render-quantum resolution. Insert
      // discontinuities at their exact frame on either side of a quantum.
      let prev=stepAt(0),boundaryBudget=Math.floor(384/this.lanes.size)
      for(let offset=stride;offset<frames+stride;offset+=stride) {
        const end=Math.min(offset,frames-1)
        if(offset<frames)samples.add(offset)
        const step=stepAt(end)
        if(boundaryBudget>0&&step>prev)for(const points of this.lanes.values()){
          for(let i=afterStep(points,prev);boundaryBudget>0&&i<points.length&&points[i]!.step<=step;i++) {
            const target=points[i]!.step
            if(points[i-1]?.shape!=='hold'&&points[i+1]?.step!==target)continue
            let low=offset-stride,high=end
            while(high-low>1) {
              const mid=(low+high)>>1
              if(stepAt(mid)<target)low=mid
              else high=mid
            }
            samples.add(high)
            boundaryBudget--
          }
        }
        prev=step
      }
    }
    const values:UnitValue[]=[]
    for(const frame of [...samples].sort((a,b)=>a-b)){
      const step=active?stepAt(frame):0
      for(const {control,raw} of this.rows) {
        const points=active?this.lanes.get(control.id):undefined
        if(frame&&!points)continue
        const value=points?nativeRaw(control,valueAt(points,step)):raw
        if(this.last.get(control.id)===value)continue
        values.push([frame,control.id,value])
        this.last.set(control.id,value)
      }
    }
    if(values.length)return values
  }
}
