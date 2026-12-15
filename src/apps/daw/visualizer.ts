import { patternApps, patternLabels, patternDefaults } from './visualPatterns'
import { stageApps, stageLabels, stageDefaults } from './visualStage'
import { moreApps, moreLabels, moreDefaults } from './visualMore'
import { extraApps, extraDefaults, extraLabels, visualSteps } from './visualFields'
import type { Effect } from './model'
import type { Control } from './fx'

export type VisualLayer={
  id:number;app:string;name?:string
  enabled:boolean;input:number;buffer:boolean;image:number;collapsed?:boolean
  values:number[]
}
export type VisualMedia={name:string;data?:string;embedded?:string;factory?:string;loop?:boolean;start?:number;rate?:number}
export type VisualPatch={
  layers:VisualLayer[]
  text:string[]
  media:VisualMedia[]
  aspect:string
  fps:number
  width:number
  original?:string
}
export const vizParameter=(id:number,index:number)=>32+48*id+index
export const vizEnable=(id:number)=>20+id*48
export const vizKey=(tag:number)=>'v'+tag
export const vizLayer=(tag:number)=>Math.floor((tag-20)/48)
export const vizIndex=(tag:number)=>tag-32-vizLayer(tag)*48
export const vizId=(key:string)=>Number(key.slice(1))
export const vizLetter=(id:number)=>(id>=26?String.fromCharCode(64+Math.floor(id/26)):'')+String.fromCharCode(65+id%26)
export const vizName=(app:string)=>app.split('\\').pop()?.replace(/^\d{1,3}\.\s*/,'')||'(none)'
export const visualLimit=100
export const visualKnobs=36
export const visualAddressLimit=20+48*visualLimit
export const vizClamp=(v:number)=>Math.max(0,Math.min(1,v))
export const overlayTypes=['Image effects','Text','HUD']
export const visualSpecs:Record<string,Control>={}
const control=(tag:number,name:string,value:number,step?:number)=>{
  visualSpecs[vizKey(tag)]={name,min:0,max:1,initial:value,step,unit:'%'}
}
control(0,'Camera zoom',.5)
control(1,'Camera rotation',.5)
for(let id=0;id<visualLimit;id++){
  control(vizEnable(id),vizLetter(id)+' enabled',1,1)
  for(let i=0;i<visualKnobs;i++)control(vizParameter(id,i),vizLetter(id)+' control '+(i+1),0)
}
export const visualKeys=Array.from({length:visualAddressLimit},(_,i)=>Object.hasOwn(visualSpecs,vizKey(i))?vizKey(i):undefined)

const common=['Alpha','Hue','Saturation','Lightness','Size','Position X','Position Y']
const colors=(...more:string[])=>[...common,...more]
const palette=(...more:string[])=>[...common.slice(0,4),...more]
const air=['Speed','Rotation','Density','Influence']
const areas=['TL','TR','BL','BR']
const blend=['Mix mode','Blend alpha']
const gradient=[...blend,...areas.flatMap(area=>['hue','saturation','brightness'].map(s=>area+' '+s))]
const geom=colors('Yaw','Pitch','Distance','Object size','Hue A','Saturation A','Brightness A','Hue B','Saturation B','Brightness B','Sound influence')
const words=colors('Angle','Text line','Font','Letter size','Stretch','Rotation','Glitch','Tracking')
const labels:Record<string,string[]>={
  ...extraLabels,...moreLabels,...stageLabels,...patternLabels,
  SolidColor:palette(),FourCornerGradient:gradient,ItsFullOfStars:colors('Drift','Center','Hold','Audio'),
  FogMachine:colors('Spread X','Spread Y','Thickness','Color spread','Color speed'),
  ColorBlobs:colors('Point size','Audio','Speed'),
  Linear:colors('Bands','Rotation','Gradient','Gap','Power','Polarity','Floor','Draw','Taper'),
  Polar:palette('Radius','Position X','Position Y','Bands','Polarity','Threshold','Magnitude','Thickness','Softness','Rotation','Reverse'),
  JoyDividers:colors('Rows','Gain','Spacing','Line width','Speed'),
  'Reactive Sphere':colors('Point size','Detail','Spin','Audio','Roll'),
  ReflectedPeeks:colors('Line width','Bend'),
  WaveSimple:colors('Rotation','Width','Gain','Persistence'),
  FreqRing:colors('Width','Rotation','Audio'),
  Rings:colors('Twist','Spin','Zoom','Audio','Count','Y','X','Clip'),
  Electric:colors('Speed','Threshold'),
  'Digital Brain':colors('Shape','Detail','Sharpness','Contrast','Speed','Glow','Flicker','Audio','Threshold'),
  ShimeringCage:colors(...air),CubesAndSpheres:geom,GoopFlow:colors(...air),
  ReactiveFlow:colors('Hue range','Length','Width','Angle','Flow','Tilt','Turns','Layers'),
  ReactiveMob:colors(...air),Lantern:palette('Density','Radius','Distance','Gamma','Pan','Speed'),
  TextDraw:words,TextTrueType:colors('Single line','Text line','Invert','Rotation'),
  Image:colors('Width','Height','Angle','Blend','Fit','Solid','Corner radius'),
  BufferBlender:['Bottom','Top',...blend,'Offset','Clamp','Rotation','Position X','Position Y','Scale','Zoom','Flip'],
  Blooming:palette('Tint','Passes','Spread','Intensity','Flicker'),
  'Youlean Bloom':['Threshold','Radius','Intensity','Falloff','Color','Mix'],
  Ascii:['Grayscale','Cell size','Invert','Transparent'],
  'RGB Shift':['Distance','Angle','Transparent'],
  FrameBlur:['Alpha','Add','Subtract','Multiply','Blur'],
  ColorCyclePalette:['Operation','Gradient','Preset','Mapping','Blend','Alpha','Hue','Saturation','Cycle','Mode','Noise'],
  ScanLines:['Vertical','Horizontal','Edge X','Edge Y','Threshold'],
  AudioShake:['Amount','Alpha','Mode','X','Y','Speed','Transparent'],
  Automator:Array.from({length:4},(_,i)=>['Enabled','Layer','Dial','Wave','Base','Rate','Depth'].map(s=>(i+1)+' '+s)).flat(),
}
export const visualApps=[
  'Background\\SolidColor','Background\\FourCornerGradient','Background\\ItsFullOfStars','Background\\FogMachine',
  'Peak Effects\\Linear','Peak Effects\\Polar','Peak Effects\\WaveSimple','Peak Effects\\JoyDividers',
  'Peak Effects\\Reactive Sphere','Peak Effects\\ReflectedPeeks',
  'Particles\\ColorBlobs','Particles\\ReactiveFlow','Particles\\ReactiveMob',
  'Canvas effects\\Electric','Canvas effects\\Digital Brain','Canvas effects\\FreqRing','Canvas effects\\ShimeringCage',
  'Object Arrays\\Rings','Terrain\\CubesAndSpheres','Terrain\\GoopFlow','Scenes\\Lantern',
  'Text\\TextDraw','Text\\TextTrueType','Image effects\\Image','Blend\\BufferBlender','Misc\\Automator',
  'Postprocess\\Blooming','Postprocess\\Ascii','Postprocess\\RGB Shift','Postprocess\\AudioShake',
  'Postprocess\\FrameBlur','Postprocess\\ScanLines','Postprocess\\ColorCyclePalette',...extraApps,...moreApps,...stageApps,...patternApps,
]
const defaults:Record<string,number[]>={
  ...extraDefaults,...moreDefaults,...stageDefaults,...patternDefaults,
  SolidColor:[0,.61,.41,.08],
  FourCornerGradient:[0,0,.6,.63,.16,.67,.54,.23,.56,.76,.28,.94,.79,.19],
  ItsFullOfStars:[.36,.57,.26,.9,.28,.5,.5,.4,.62,.35,.75],
  Linear:[0,.45,.73,.69,.62,.5,.5,.55,0,.55,.12,.64,0,0,0,.35],
  Polar:[0,.48,.78,.7,.51,.5,.5,.66,0,0,.52,.42,.34,0,0],
  WaveSimple:[0,.11,.82,.74,.8,.5,.5,0,.28,.56,.2],
  Blooming:[.42,0,0,.5,0,.45,.42,.65,0],
  ColorBlobs:[.25,.04,.75,.66,.53,.5,.5,.4,.62,.27],
  TextDraw:[0,0,0,.95,.42,.5,.5,0,0,0,.5,.5,0,0,.12],
  TextTrueType:[0,0,0,.96,.5,.5,.5,0,0,0,0],
  Image:[0,0,0,.5,1,.5,.5,0,0,0,0,0,0,0],
  FrameBlur:[.68,0,0,0,.2],AudioShake:[.15,.06,0,.5,.5,.5,0],'RGB Shift':[.12,0,0],
  Ascii:[.18,.36,0,0],ScanLines:[0,.12,.1,.1,.3],BufferBlender:[0,1,0,0,0,0,0,.5,.5,.5,.5,0],
  Automator:Array.from({length:4},()=>[0,0,0,0,.5,.3,.5]).flat(),
}
export function visualLayer(id:number,app:string):VisualLayer{
  const name=vizName(app),base=defaults[name]??[0,.57,.68,.65,.57,.5,.5,.5,.5,.5,.45,.25,.68,.81,.59,.77,.63,.63]
  const n=Object.hasOwn(labels,name)?labels[name]!.length:7
  const values=Array.from({length:n},(_,i)=>base[i]??.5)
  // Scene defaults above use designer-facing HSL. Store the original
  // parameter convention so preset interchange and live edits agree.
  for(let i=0;i<n;i++)if(labels[name]?.[i]==='Saturation'||labels[name]?.[i]==='Saturation 2'){
    const l=values[i+1]!,value=l+values[i]!*Math.min(l,1-l)
    values[i]=value?2*(1-l/value):0
    values[i+1]=Math.round((1-value)*1e7)/1e7
  }
  return {id,app,input:0,enabled:true,image:0,buffer:false,values}
}
export function makeVisual(look=0):VisualPatch{
  if(look===6){
    const names=['SolidColor','HUD Grid','HUD Prefab','HUD Graph Polar','HUD Meter Radial','HUD Callout Line','HUD Text','Blooming']
    const layers=names.map((name,i)=>visualLayer(i,visualApps.find(s=>vizName(s)===name)!))
    layers[1]!.values[0]=.78
    layers[2]!.values[7]=.71
    layers[4]!.values[10]=.21
    layers[6]!.values[4]=.76
    layers[6]!.values[5]=.29
    layers[6]!.values[12]=.17
    return {...makeVisual(),layers}
  }
  const apps=(look===1?[1,12,5,9,26]:look===2?[0,2,8,16,28]:look===3?[1,14,21]:look===4?[0,6]:look===5?[23]:[1,2,4,6,26])
  return {layers:apps.map((n,i)=>visualLayer(i,visualApps[n]!)),aspect:'16:9',width:1280,fps:30,text:['ORION'],media:[]}
}
export const visualLooks=['Frequency skyline','Particle orbit','Ion sphere','Electric title','Oscilloscope','Picture or video','Signal dashboard']
export function visualDimensions(p:VisualPatch,limit=1920){
  const [w,h]=p.aspect.split(':').map(Number)
  const aspect=Math.min(4,Math.max(.25,w!/h!))
  const width=Math.min(p.width,limit,limit*aspect)
  return {width:Math.max(16,2*Math.floor(width/2)),height:Math.max(16,2*Math.floor(width/aspect/2))}
}
export const defaultVisual=makeVisual()
export function visualOf(fx:Effect){return fx.visual??defaultVisual}
export function cloneVisual(p:VisualPatch):VisualPatch{
  return {...p,layers:p.layers.map(l=>({...l,values:l.values.slice()})),text:p.text.slice(),media:p.media.map(m=>({...m}))}
}
export function vizLabel(l:VisualLayer,i:number){
  return labels[vizName(l.app)]?.[i]??'Control '+(i+1)
}
export function visualAvailable(fx:Effect,key:string){
  if(!Object.hasOwn(visualSpecs,key))return false
  const tag=vizId(key)
  if(tag<20)return true
  const layer=visualOf(fx).layers.find(l=>l.id===vizLayer(tag))
  return !!layer&&vizIndex(tag)<layer.values.length
}
export function visualValue(fx:Effect,key:string){
  const tag=vizId(key)
  if(tag<20)return visualSpecs[key]!.initial
  const layer=visualOf(fx).layers.find(l=>l.id===vizLayer(tag))
  const i=vizIndex(tag)
  if(!layer)return 0
  return i<0?Number(layer.enabled):vizClamp((layer.values[i]??0)/(visualSteps(vizName(layer.app),i)??1))
}
export function* visualControls(fx:Effect){
  yield [vizKey(0),'Camera zoom'] as const
  yield [vizKey(1),'Camera rotation'] as const
  for(const l of visualOf(fx).layers){
    const title=vizLetter(l.id)+' · '+(l.name||vizName(l.app))+' · '
    yield [vizKey(vizEnable(l.id)),title+'Enabled'] as const
    for(let i=0;i<l.values.length;i++)yield [vizKey(vizParameter(l.id,i)),title+vizLabel(l,i)] as const
  }
}

export const maxVisualMedia=96*1024*1024
export const mediaTypes=/^data:(?:image\/(?:png|jpeg|webp|gif|avif)|video\/(?:mp4|webm|quicktime));base64,/
export function validVisual(p:VisualPatch){
  const integer=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
  const str=(s:unknown,n:number)=>typeof s==='string'&&s.length<=n
  const label=(s:string)=>str(s,192)&&!/\p{Cc}/u.test(s)
  if(!p||!Array.isArray(p.layers)||p.layers.length>visualLimit||!str(p.aspect,16)||!/^([1-9]\d{0,3}):([1-9]\d{0,3})$/.test(p.aspect)||
    !integer(p.width,64,7680)||!integer(p.fps,1,120)||p.original!==undefined&&!str(p.original,2**20)||
    !Array.isArray(p.text)||p.text.length>512||p.text.some(t=>!str(t,8192))||
    !Array.isArray(p.media)||p.media.length>512)return false
  let total=0,templates=0,hexBytes=0
  for(const m of p.media){
    if(!m||!label(m.name)||m.factory!==undefined&&(
      !str(m.factory,1024)||m.data!==undefined||m.embedded!==undefined||!/^\[(?:plugpath|presetpath)\][^:\\\p{Cc}]+\.(?:png|jpe?g|svg)$/iu.test(m.factory)||
      m.factory.split('/').some(k=>!k||k.startsWith('.')))||m.embedded!==undefined&&(
      m.data!==undefined||!str(m.embedded,2**19)||m.embedded.length%2!==0||!/^([A-Fa-f0-9]+)$/.test(m.embedded)||
      ++templates>8||(hexBytes+=m.embedded.length)>2**20)||m.data!==undefined&&(!str(m.data,maxVisualMedia)||!mediaTypes.test(m.data)||(total+=m.data.length)>maxVisualMedia)||
      m.loop!==undefined&&typeof m.loop!=='boolean'||m.start!==undefined&&(!Number.isFinite(m.start)||m.start<0||m.start>86400)||
      m.rate!==undefined&&(!Number.isFinite(m.rate)||m.rate<.05||m.rate>16))return false
  }
  const seen=new Set<number>()
  for(const l of p.layers){
    if(!l||!integer(l.id,0,visualLimit-1)||seen.has(l.id)||!label(l.app)||l.name!==undefined&&!label(l.name)||
      typeof l.enabled!=='boolean'||typeof l.buffer!=='boolean'||l.collapsed!==undefined&&typeof l.collapsed!=='boolean'||
      !integer(l.input,-1,511)||!integer(l.image,-1,65535)||!Array.isArray(l.values)||l.values.length>visualKnobs||
      l.values.some(v=>!Number.isFinite(v)||Math.abs(v)>65536))return false
    seen.add(l.id)
  }
  return true
}
