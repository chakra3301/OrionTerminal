export type ArticulatorOutput='art1'|'art2'|'art3'|'art4'|'art5'|'art6'|'art7'|'art8'
export type NoteOutput='note'|'velocity'|ArticulatorOutput
export const artOutputs:ArticulatorOutput[]=['art1','art2','art3','art4','art5','art6','art7','art8']
export const keyboardOutputs:NoteOutput[]=['note','velocity']
export type ControllerVoice='keyctrl'|'envctrl'
export function isNoteController(voice:string):voice is ControllerVoice {
  return voice==='keyctrl'||voice==='envctrl'
}
export function noteOutputs(voice:string):readonly NoteOutput[]{
  return voice==='keyctrl'?keyboardOutputs:voice==='envctrl'?artOutputs:[]
}
export const controllerNames={keyctrl:'Fruity Keyboard Controller',envctrl:'Fruity Envelope Controller'} as const

export type KeyController={
  kind:'keyctrl'
  version:number
  low:number
  high:number
  values:number[]
  attack:number
  release:number
  offValue:number
  off:boolean
}
export type CurvePoint={x:number;y:number;tension:number;flags:number}
export type ModCurve={points:CurvePoint[];options:number[];knobs:number[]}
export type Articulator={
  bipolar:boolean
  low:number
  high:number
  values:number[]
  levels:number[]
  curves:ModCurve[]
}
export type EnvelopeController={
  kind:'envctrl'
  version:number
  x:number
  y:number
  view:number[]
  parts:Articulator[]
}
export type NoteController=KeyController|EnvelopeController
export const modulationNames=['Envelope','LFO','Keyboard mapping','Velocity mapping','Modulation X mapping','Modulation Y mapping','Random']
export function whiteKey(index:number){return ![1,3,6,8,10].includes(index%12)}
export function autoMap(p:KeyController,mode:'all'|'white'|'black'|'reverse'|'flat') {
  const low=Math.min(p.low,p.high),high=Math.min(131,Math.max(p.low,p.high))
  const include=(i:number)=>mode==='white'?whiteKey(i):mode==='black'?!whiteKey(i):true
  let total=0
  for(let i=low;i<=high;i++)if(include(i))total++
  let step=-1
  for(let i=0;i<p.values.length;i++){
    if(i>=low&&i<=high&&include(i))step++
    const v=Math.max(0,step)/Math.max(1,total-1)
    p.values[i]=Math.fround(mode==='reverse'?1-v:mode==='flat'?.5:v)
  }
}
export function defaultKeyboard():KeyController {
  const p:KeyController={kind:'keyctrl',version:2,low:48,high:71,values:Array(132).fill(0),attack:0,release:0,off:false,offValue:0}
  autoMap(p,'white')
  return p
}
export const dot=(x:number,y:number,tension=0,flags=0x2000000):CurvePoint=>({x,y,tension,flags})
export function newCurve(index:number,bipolar:boolean):ModCurve {
  const level=bipolar||index<2?.5:1
  return {
    points:[dot(0,level,0,0),...(index<2?[]:[dot(1,level)])],
    options:[0,-1,-1,-1,-1],
    knobs:index===0?[128,128,0,128]:index===1?[40000,0,0,0,0]:[],
  }
}
export function newArticulator(bipolar:boolean,initial=false):Articulator {
  const curves=modulationNames.map((_,i)=>newCurve(i,bipolar))
  if(initial){
    const point=(x:number,y:number)=>dot(x,y,Math.fround(.2),0x1000000)
    curves[0]!.points=[dot(0,0,0,0),point(.75,1),point(2.25,.5),point(2.5,0)]
    curves[0]!.options=[0,-1,1,-1,2]
    curves[1]!.points=[dot(0,.5,0,0),dot(1,.5),dot(1.25,1),dot(2.25,.5)]
    curves[1]!.options=[0,0,-1,-1,2]
  }
  return {bipolar,low:0,high:256,values:[bipolar?128:0,256,128,128,128,0,128,40000,0,0,0],levels:[bipolar?.5:0,1,.5],curves}
}
export function defaultEnvelope():EnvelopeController {
  return {kind:'envctrl',version:6,x:.5,y:.5,view:[0,0,2,0],parts:artOutputs.map((_,i)=>newArticulator(true,i===0))}
}
export function cloneNoteController(c:NoteController):NoteController {
  return c.kind==='keyctrl'?{...c,values:c.values.slice()}:{...c,view:c.view.slice(),parts:c.parts.map(a=>({
    ...a,values:a.values.slice(),levels:a.levels.slice(),curves:a.curves.map(c=>({
      options:c.options.slice(),knobs:c.knobs.slice(),points:c.points.map(p=>({...p})),
    })),
  }))}
}

const range=(n:number,lo=0,hi=1)=>Number.isFinite(n)&&n>=lo&&n<=hi
const int=(n:number,lo=0,hi=256)=>Number.isInteger(n)&&range(n,lo,hi)
const word=(n:number)=>int(n,-2147483648,2147483647)
const list=<T>(a:T[],n:number,fn:(v:T)=>boolean)=>Array.isArray(a)&&a.length===n&&a.every(v=>fn(v))
function validCurve(c:ModCurve,index:number) {
  if(!c||!list(c.options,5,word)||!list(c.knobs,index===0?4:index===1?5:0,word)||
    !Array.isArray(c.points)||!int(c.points.length,1,4096))return false
  let x=0
  for(const p of c.points){
    if(!p||!range(p.x,x,1e6)||!range(p.y,-1,2)||!range(p.tension,-1,1)||!word(p.flags))return false
    x=p.x
  }
  return true
}
export function validNoteController(p:NoteController):boolean {
  if(!p)return false
  if(p.kind==='keyctrl')return int(p.version,0,2)&&int(p.low,0,131)&&(p.high===256||int(p.high,p.low,131))&&
    int(p.attack,0,65536)&&int(p.release,0,65536)&&range(p.offValue)&&typeof p.off==='boolean'&&list(p.values,132,x=>range(x))
  let count=0
  return p.kind==='envctrl'&&int(p.version,1,0x100000)&&range(p.x)&&range(p.y)&&list(p.view,4,word)&&list(p.parts,8,a=>
    !!a&&typeof a.bipolar==='boolean'&&int(a.low)&&int(a.high,a.low)&&list(a.values,11,word)&&list(a.levels,3,x=>range(x))&&
    Array.isArray(a.curves)&&a.curves.length===7&&a.curves.every((v,i)=>validCurve(v,i)&&(count+=v.points.length)<=16384))
}
