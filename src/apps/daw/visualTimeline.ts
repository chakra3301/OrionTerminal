import type { VisualSignal } from './visualSound'
import { visualRaw, visualSteps } from './visualFields'
import { projectedPoints, fxTarget } from './automation'
import { valueAt } from './curve'
import { transfer } from './controllerBus'
import { tempoMap } from './tempo'
import { performanceProject, usesAutomation } from './patternEvents'
import { visualOf, vizEnable, vizParameter, vizId, vizName, vizClamp, visualAddressLimit,
  type VisualLayer, type VisualPatch } from './visualizer'
import { songLength } from './model'
import type { Mode, Project, InternalLink, Effect } from './model'

export type VisualFrame={patch:VisualPatch;time:number;step:number;params:Float64Array;mix:number;duration?:number}
export const visualInputs=(p:VisualPatch)=>new Set([0,...p.layers.map(l=>l.input).filter(n=>n>0)])
export type VisualRead=(link:InternalLink,seconds:number)=>number|undefined

function modulate(frame:VisualFrame,l:VisualLayer) {
  // Four optional LFOs can drive a layer property without changing the
  // base preset. Modulation is derived from song time for stable seeks.
  for(let slot=0;slot<4;slot++){
    const tag=vizParameter(l.id,slot*7),p=frame.params
    const v=(i:number)=>p[tag+i]??0
    if(v(0)<.5)continue
    const id=Math.round(v(1)),index=Math.round(v(2)),shape=Math.round(v(3))
    if(id===l.id||id<0||id>=100||index<0||index>=36)continue
    const t=frame.time*2**(v(5)*8-4)
    const f=t-Math.floor(t)
    const n=shape===0?Math.sin(t*2*Math.PI):shape===1?1-4*Math.abs(f-.5):shape===2?2*f-1:shape===3?1-2*f:
      shape===4?(f<.5?1:-1):shape===5?2*Math.abs(Math.sin(t*Math.PI))-1:Math.sin(8*Math.sin(Math.floor(t)*31))
    const dest=frame.patch.layers.find(d=>d.id===id)
    if(dest&&index<dest.values.length)p[vizParameter(id,index)]=visualRaw(vizName(dest.app),index,vizClamp(v(4)+n*v(6)))
  }
}
function controlLayer(frame:VisualFrame,l:VisualLayer,signal?:VisualSignal){
  const kind=vizName(l.app)
  if(kind==='Automator'){modulate(frame,l);return}
  if(kind!=='ParamLink'&&kind!=='ParameterShake'&&kind!=='ParamMorphTarget')return
  const p=frame.params
  const v=(i:number)=>p[vizParameter(l.id,i)]??0
  const set=(id:number,j:number,value:number)=>{
    const dest=frame.patch.layers.find(x=>x.id===id)
    if(dest&&dest.id!==l.id&&j>=0&&j<dest.values.length&&Number.isFinite(value))
      p[vizParameter(id,j)]=visualRaw(vizName(dest.app),j,vizClamp(value))
  }
  if(kind==='ParamMorphTarget'){
    if(!v(1))return
    const layers=frame.patch.layers,index=layers.indexOf(l)
    const before=layers[index-1],after=layers[index+1],dest=layers[index+2]
    if(before&&after&&dest&&vizName(before.app)==='ParamLinkCache'&&vizName(after.app)==='ParamLinkCache')
      for(let i=0;i<Math.min(before.values.length,after.values.length,dest.values.length);i++){
        const a=p[vizParameter(before.id,i)]!,b=p[vizParameter(after.id,i)]!
        set(dest.id,i,a+(b-a)*v(0))
      }
    return
  }
  if(kind==='ParamLink'){
    if(!v(0))return
    const source=frame.patch.layers.find(x=>x.id===v(1))
    if(!source||v(2)>=source.values.length||v(2)<0)return
    const r=p[vizParameter(source.id,v(2))]!/(visualSteps(vizName(source.app),v(2))??1)
    const n=v(3)===1?1-r:v(3)===2?Math.abs(r*2-1):v(3)===3?1-Math.abs(r*2-1):r
    set(v(4),v(5),v(8)-.5+(n-.5)*v(7)*2+v(6))
    return
  }
  for(let i=0;i<2;i++){
    const k=4*i
    if(v(10+i)||!v(k))continue
    const t=frame.step*2**(v(12+i)-6)
    const j=Math.floor(t)
    const u=signal?.peak??0,bass=signal?.bass??0,h=signal?.high??0
    const x=[u,bass,h,signal?.level??0,(Math.sin(t*Math.PI)+1)*.5,t-j,1-t+j,Math.abs(Math.sin(t*Math.PI)),Math.abs(Math.sin(j*41.635))][v(8+i)]??0
    const value=v(k+1)+v(k)*x
    set(v(k+2),v(k+3),v(14+i)?value-Math.floor(value):value)
  }
}
export function visualTimeline(fx:Effect,insert:number,slot:number,source?:Project,mode:Mode='song',pattern?:string){
  const patch=visualOf(fx)
  const p=source&&performanceProject(source,mode,pattern)
  const clock=p&&tempoMap(p,mode,pattern)
  const duration=p&&clock?clock.time(mode==='song'?songLength(p):p.patterns.find(a=>a.id===pattern)?.length??16):undefined
  const prefix=fxTarget(slot,'visualizer','')
  const binds=p?.controllers?.filter(l=>l.insert===insert&&l.target.startsWith(prefix)).map(l=>({
    link:l,convert:transfer(l),key:l.target.slice(prefix.length),
  }))??[]
  const lanes=p&&usesAutomation(p,mode)?p.automation.filter(l=>l.insert===insert&&l.target.startsWith(prefix)).map(l=>({
    key:l.target.slice(prefix.length),points:projectedPoints(p,l),
  })).filter(l=>l.points.length):[]
  const base=new Float64Array(visualAddressLimit)
  const steps=new Map<number,number>()
  base[0]=base[1]=.5
  for(const l of patch.layers){
    base[vizEnable(l.id)]=Number(l.enabled)
    for(let i=0;i<l.values.length;i++){
      const tag=vizParameter(l.id,i),n=visualSteps(vizName(l.app),i)
      if(n)steps.set(tag,n)
      base[tag]=l.values[i]!
    }
  }
  const unit=(tag:number,v:number)=>steps.has(tag)?Math.round(steps.get(tag)!*v):v
  for(const [key,v] of Object.entries(fx.params??{}))base[vizId(key)]=unit(vizId(key),v)
  const params=new Float64Array(base.length)
  function sample(time:number,read?:VisualRead,signals?:Map<number,VisualSignal>,parent?:VisualFrame){
    const step=parent?.step??clock?.step(time)??time*8
    params.set(base)
    let enabled=fx.enabled,mix=fx.mix
    function set(key:string,n:number){
      if(!Number.isFinite(n))return
      if(key==='enabled')enabled=n>=.5
      else if(key==='mix')mix=vizClamp(n)
      else params[vizId(key)]=unit(vizId(key),vizClamp(n))
    }
    for(const {key,points} of lanes)set(key,valueAt(points,step))
    if(read)for(const b of binds){
      const n=read(b.link,time)
      if(n!==undefined)set(b.key,b.convert(n))
    }
    const frame={patch,time,step,params,duration:parent?.duration??duration,mix:enabled?mix:0}
    for(const layer of patch.layers)if(params[vizEnable(layer.id)]!>=.5)controlLayer(frame,layer,signals?.get(Math.max(0,layer.input)))
    return frame
  }
  return {sample,time:(step:number)=>clock?.time(step)??step/8,inputs:visualInputs(patch),links:binds.map(b=>b.link)}
}
