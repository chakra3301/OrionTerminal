import type { Control } from './fx'
import type { Effect } from './model'

export const widgetTypes=['knob','xy','slider','button','check','panel','label','number'] as const
export type WidgetType=typeof widgetTypes[number]
export type SurfaceKey=`s${number}`
export type Widget={
  kind:WidgetType;name:string;caption:string;hint:string;ports:number[]
  x:number;y:number;w:number;h:number;color:string;text:string;rail:string
  min:number;max:number;initial:number;speed:number;font:number
  latch:boolean;vertical:boolean;showName?:boolean
}
export type Surface={
  width:number;height:number;grid:number;items:Widget[]
  // A controller recalled from an FL file initially leaves the original
  // destination untouched, until the first event or manual movement.
  waiting?:number[]
}
export const surfaceLabels:Record<WidgetType,string>={
  knob:'Knob',xy:'X-Y pad',slider:'Slider',button:'Button',check:'Checkbox',panel:'Panel',label:'Label',number:'Digits',
}
export const surfaceKey=(id:number):SurfaceKey=>'s'+id as SurfaceKey
export const surfaceKeys=Array.from({length:256},(_,id)=>surfaceKey(id))
export const surfaceSpecs:Record<string,Control>=Object.fromEntries(surfaceKeys.map((key,i)=>[key,
  {name:'Control '+(i+1),initial:0,min:0,max:1,unit:'%'}]))
export const isSurfaceKey=(s:string):s is SurfaceKey=>Object.hasOwn(surfaceSpecs,s)
const dimensions:Record<WidgetType,[number,number]>={
  knob:[68,72],slider:[42,150],xy:[170,132],number:[80,38],button:[82,32],check:[90,25],panel:[176,100],label:[120,24],
}
export const newSurface=():Surface=>({width:520,height:266,grid:8,items:[]})
export const surfacePalette=['#ffc261','#86d6bc','#80bdea','#da9ecc','#c4cf80','#e58f77','#b1a7e8','#e8cc8d']
export const sockets=(kind:WidgetType)=>kind==='xy'?2:kind==='label'||kind==='panel'?0:1

export function insertWidget(s:Surface,kind:WidgetType,x:number,y:number,name?:string) {
  if(s.items.length>=1024)throw new Error('A surface supports up to 1,024 objects.')
  const used=new Set(s.items.flatMap(i=>i.ports))
  const ports:number[]=[]
  for(let i=0;i<256&&ports.length<sockets(kind);i++)if(!used.has(i))ports.push(i)
  if(ports.length<sockets(kind))throw new Error('A surface supports up to 256 parameters.')
  const [w,h]=dimensions[kind]
  const label=name??surfaceLabels[kind]+' '+(s.items.filter(i=>i.kind===kind).length+1)
  const item:Widget={
    kind,name:label,caption:label,hint:'',ports,x,y,w,h,
    min:0,max:kind==='number'?127:kind==='button'||kind==='check'?1:65536,
    initial:kind==='knob'||kind==='xy'?.5:0,speed:kind==='number'?2:1024,
    font:kind==='label'?15:11,latch:true,vertical:true,showName:kind==='knob'||kind==='slider'||kind==='xy',
    color:kind==='panel'?'#252f38':surfacePalette[(ports[0]??0)%surfacePalette.length]!,
    text:'#d6e2e9',rail:'#202931',
  }
  if(kind==='panel')s.items.unshift(item)
  else s.items.push(item)
  return item
}

export function copySurface(s:Surface):Surface {
  return {...s,items:s.items.map(w=>({...w,ports:w.ports.slice()})),waiting:s.waiting?.slice()}
}
export function surfaceWidget(fx:Pick<Effect,'surface'>,key:string) {
  if(!isSurfaceKey(key))return
  const port=Number(key.slice(1))
  return (fx.surface??starterSurface).items.find(w=>w.ports.includes(port))
}
export function surfaceLabel(fx:Pick<Effect,'surface'>,key:string) {
  const item=surfaceWidget(fx,key)
  const port=Number(key.slice(1))
  if(!item)return 'Control '+(port+1)
  const label=item.name.trim()||item.caption.trim()||surfaceLabels[item.kind]+' '+(port+1)
  return item.ports.length>1?label+(item.ports[0]===port?' X':' Y'):label
}
export function surfacePorts(fx:Pick<Effect,'surface'>){
  return (fx.surface??starterSurface).items.flatMap(w=>w.ports.map(surfaceKey))
}
export function surfaceWaiting(fx:Effect|undefined,key:string) {
  return fx?.type==='surface'&&isSurfaceKey(key)&&!!fx.surface?.waiting?.includes(Number(key.slice(1)))
}
export function touchSurface(fx:Effect,key:string){
  if(!fx.surface?.waiting||!isSurfaceKey(key))return
  const next=fx.surface.waiting.filter(n=>surfaceKey(n)!==key)
  fx.surface.waiting=next.length?next:undefined
}
export function removeWidget(s:Surface,index:number) {
  const w=s.items.splice(index,1)[0]
  if(w&&s.waiting)s.waiting=s.waiting.filter(id=>!w.ports.includes(id))
  return w?.ports??[]
}

const int=(v:number,lo:number,hi:number)=>Number.isInteger(v)&&v>=lo&&v<=hi
const bounded=(n:number,max:number)=>Number.isFinite(n)&&Math.abs(n)<=max
const color=(s:string)=>typeof s==='string'&&/^#[\da-f]{6}$/i.test(s)
export function validSurface(s:Surface) {
  if(!s||!int(s.width,1,16384)||!int(s.height,1,16384)||!int(s.grid,0,1024)||
    !Array.isArray(s.items)||s.items.length>1024)return false
  const used=new Set<number>()
  let total=0
  for(const w of s.items) {
    // Some Patcher versions assigned a dormant socket to a background panel.
    if(!w||!widgetTypes.includes(w.kind)||!Array.isArray(w.ports)||
      w.ports.length!==sockets(w.kind)&&!(w.kind==='panel'&&w.ports.length===1))return false
    for(const port of w.ports){
      if(!int(port,0,255)||used.has(port))return false
      used.add(port)
    }
    for(const str of [w.name,w.caption,w.hint]){
      if(typeof str!=='string'||str.length>4096||(total+=str.length)>262144)return false
    }
    if(!color(w.color)||!color(w.text)||!color(w.rail)||!bounded(w.x,65536)||!bounded(w.y,65536)||
      !bounded(w.w,32768)||!bounded(w.h,32768)||w.w<=0||w.h<=0||
      !int(w.min,-2147483648,2147483647)||!int(w.max,-2147483648,2147483647)||
      !bounded(w.initial,1)||w.initial<0||!int(w.font,1,256)||!int(w.speed,0,2147483647)||
      typeof w.vertical!=='boolean'||typeof w.latch!=='boolean'||w.showName!==undefined&&typeof w.showName!=='boolean')return false
  }
  return !s.waiting||Array.isArray(s.waiting)&&s.waiting.length<=256&&s.waiting.every(n=>used.has(n))
}

function createDesk(style:'rack'|'mix'|'xy'|'switches') {
  const s=newSurface()
  if(style==='mix'){
    s.height=232
    for(let i=0;i<8;i++){
      const w=insertWidget(s,'slider',16+i*62,16,'Bus '+(i+1))
      w.h=156
      w.w=54
      w.initial=.8
    }
    for(let i=0;i<8;i++){
      const w=insertWidget(s,'button',22+i*62,186,'M '+(i+1))
      w.h=26;w.w=42
    }
  }else if(style==='xy'){
    s.height=234
    for(let i=0;i<2;i++){
      const w=insertWidget(s,'xy',14+i*252,14,i?'Filter':'Motion')
      w.w=238;w.h=206
    }
  }else if(style==='switches'){
    s.height=224
    for(let i=0;i<24;i++){
      const w=insertWidget(s,'button',12+(i%6)*84,12+Math.floor(i/6)*51,'Pad '+(i+1))
      w.w=76;w.h=44;w.latch=false;w.color=surfacePalette[Math.floor(i/6)]!
    }
  }else{
    const panel=insertWidget(s,'panel',10,10)
    panel.w=500;panel.h=246;panel.color='#26323c'
    const pad=insertWidget(s,'xy',26,30,'Motion')
    pad.w=202;pad.h=206
    for(const [i,key]of ['Tone','Width','Drive','Depth','Time','Mix'].entries()){
      const w=insertWidget(s,'knob',250+(i%3)*83,26+Math.floor(i/3)*83,key)
      w.color=surfacePalette[i<3?0:1]!
    }
    for(let i=0;i<3;i++){
      const w=insertWidget(s,'button',250+i*83,205,['A','B','C'][i])
      w.w=68;w.h=28;w.color=surfacePalette[2]!
    }
  }
  return s
}
export const starterSurface=createDesk('rack')
export function surfacePresets(){
  const row=(name:string,surface:Surface)=>({name,surface,params:Object.fromEntries(surface.items.flatMap(w=>w.ports.map(id=>[surfaceKey(id),w.initial]))),mix:1})
  return [row('Performance',copySurface(starterSurface)),row('Mixer',createDesk('mix')),row('Dual X-Y',createDesk('xy')),
    row('Trigger bank',createDesk('switches')),row('Empty surface',newSurface())]
}
