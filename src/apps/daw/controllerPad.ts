import type { Control } from './fx'
import { dot, type CurvePoint } from './noteController'

export const xyKeys=['x','xMin','xMax','xTension','y','yMin','yMax','yTension','speed','acc']
export const xyzKeys=['x','y','z','xSpeed','ySpeed','zSpeed','xAcc','yAcc','zAcc','speed','externalSpeed']
export const padAxes=['x','y','z'] as const
export type PadAxis=typeof padAxes[number]
export type PadKind='xyctrl'|'xyzctrl'
export const isPad=(type:string):type is PadKind=>type==='xyctrl'||type==='xyzctrl'
export const padNames={xyctrl:'Fruity X-Y Controller',xyzctrl:'Fruity X-Y-Z Controller'}
export const padPorts=(type:PadKind)=>type==='xyctrl'?padAxes.slice(0,2):padAxes
export const padKeys=(type:PadKind)=>type==='xyctrl'?xyKeys:xyzKeys
export type PadMapping={points:CurvePoint[];options:number[]}
export type PadState={
  kind:'xyctrl';version:1|2;selected:number;background:string;device:number;axes:number[]
}|{
  kind:'xyzctrl';mode:number;size:number;offsets:number[];maps:PadMapping[]
}
export type XY=Extract<PadState,{kind:'xyctrl'}>
export type XYZ=Extract<PadState,{kind:'xyzctrl'}>

export const padSpecs:Record<PadKind,Record<string,Control>>={xyctrl:{},xyzctrl:{}}
const dial=(name:string,initial=.5,min=0):Control=>({name,initial,min,max:1,unit:'%'})
for(const axis of padAxes){
  const label=axis.toUpperCase()
  if(axis!=='z')Object.assign(padSpecs.xyctrl,{
    [axis]:dial(label+' position'),[axis+'Min']:dial(label+' minimum',0),
    [axis+'Max']:dial(label+' maximum',1),[axis+'Tension']:dial(label+' tension',0,-1),
  })
  Object.assign(padSpecs.xyzctrl,{
    [axis]:dial(label+' position'),[axis+'Speed']:dial(label+' speed'),[axis+'Acc']:dial(label+' acceleration',.75),
  })
}
padSpecs.xyctrl.speed=dial('Speed',.75)
padSpecs.xyzctrl.speed=dial('Global speed')
padSpecs.xyctrl.acc=dial('Acceleration',1)
padSpecs.xyzctrl.externalSpeed=dial('External controller speed',.25)
export function padUnits(type:PadKind,key:string){
  return key==='acc'?1024:key.endsWith('Tension')?128:key.length===1||key.endsWith('Min')||key.endsWith('Max')?65536:type==='xyctrl'?2048:4096
}

// Convert the external controller's travel setting to a normalized delta.
// Keep the end of a gesture exact, even on devices with a slow poll rate.
export function approachPad(value:number,target:number,elapsedMs:number,speed:number) {
  const seconds=Math.min(120,Math.max(0,elapsedMs))/1000
  const delta=seconds*(.1+30*(Math.max(0,Math.min(1,speed)))**3)
  return speed>=1?target:value+Math.min(delta,Math.max(-delta,target-value))
}

export const straightMap=():PadMapping=>({points:[dot(0,0,0,0),dot(1,1)],options:[0,-1,-1,-1,-1]})
export const newXY=():XY=>({kind:'xyctrl',version:2,selected:0,background:'Default',device:-1,axes:[0,0,1,0,70]})
export const newXYZ=():XYZ=>({kind:'xyzctrl',mode:6,size:144,offsets:Array(6).fill(0),maps:Array.from({length:6},straightMap)})
export function clonePad(p:PadState):PadState{
  return p.kind==='xyctrl'?{...p,axes:p.axes.slice()}:{...p,offsets:p.offsets.slice(),maps:p.maps.map(m=>({
    options:m.options.slice(),points:m.points.map(point=>({...point})),
  }))}
}
const integer=(v:number,min=-2147483648,max=2147483647)=>Number.isInteger(v)&&v>=min&&v<=max
const words=(v:number[],n:number)=>Array.isArray(v)&&v.length===n&&v.every(x=>integer(x))
export function validPad(p:PadState) {
  if(!p)return false
  if(p.kind==='xyctrl')return integer(p.version,1,2)&&integer(p.selected,0,1)&&integer(p.device,-1,255)
    &&typeof p.background==='string'&&p.background.length<=255&&Array.from(p.background).every(c=>c.codePointAt(0)!<=255)
    &&words(p.axes,5)
  let budget=8192
  return p.kind==='xyzctrl'&&integer(p.mode)&&integer(p.size)&&words(p.offsets,6)&&
    Array.isArray(p.maps)&&p.maps.length===6&&p.maps.every(m=>{
      if(!m||!words(m.options,5)||!Array.isArray(m.points)||!integer(m.points.length,2,2048)||(budget-=m.points.length)<0)return false
      let x=0
      for(const pt of m.points){
        if(!pt||!Number.isFinite(pt.x)||pt.x<x||pt.x>1.0001||!Number.isFinite(pt.y)||pt.y<0||pt.y>1||
          !Number.isFinite(pt.tension)||Math.abs(pt.tension)>1||!integer(pt.flags))return false
        x=pt.x
      }
      return true
    })
}

export function padPresets(type:PadKind) {
  const preset=(name:string,params:Record<string,number>,pad?:PadState)=>({name,params,pad,mix:1})
  if(type==='xyctrl')return [
    preset('Default',{}),preset('Immediate',{speed:1},{...newXY(),background:'Flat'}),
    preset('Orbit',{speed:.88}),preset('Reverse axes',{xMin:1,xMax:0,yMin:1,yMax:0}),
    preset('Wide center',{xTension:.25,yTension:.25}),preset('Fine adjust',{xMin:.4,xMax:.6,yMin:.4,yMax:.6}),
    preset('Slow drift',{speed:.56}),preset('Joystick axes',{speed:1},{...newXY(),background:'Simpler grid'}),
  ]
  function curve(name:string,lo:number,hi:number,tension=0,shape=0,speed=.5){
    const p=newXYZ()
    for(const i of [1,3,5])p.maps[i]!.points=[dot(0,lo,0,0),dot(1,hi,tension,shape?((tension<0?-1:1)<<24)|shape:0x2000000)]
    return preset(name,{speed},p)
  }
  return [
    preset('Default',{}),preset('Instant',{speed:0}),preset('Slow',{speed:1}),
    curve('First half',0,.5),curve('Last half',.5,1),curve('Inverted',1,0),
    curve('Tension up',0,1,.28),curve('Tension down',0,1,-.28),
    curve('Steppy',0,1,.65,3,0),curve('Wobbler',0,1,-.725,6,0),
  ]
}
