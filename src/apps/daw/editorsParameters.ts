import { clamp, type Note } from './model'

export const colors=[
  '#99edb0','#acee94','#d0ed8d','#e9e989',
  '#ffda91','#ffbf8b','#ffa999','#fa97b2',
  '#f796df','#db9bff','#bca6ff','#9bbcff',
  '#8ed6ff','#89edfa','#8cebd8','#8de7bc',
]
export const expression={
  velocity:{label:'Velocity',min:0,max:1,default:.8},
  pan:{label:'Pan',min:-1,max:1,default:0},
  release:{label:'Release',min:0,max:1,default:.5},
  fine:{label:'Fine pitch',min:-1200,max:1200,default:0},
  modX:{label:'Mod X',min:0,max:1,default:.5},
  modY:{label:'Mod Y',min:0,max:1,default:.5},
}
export type Parameter=keyof typeof expression
export type Flag='slide'|'portamento'
export type Property=Parameter|Flag|'color'
export const propertyLabels:Record<Property,string>={
  velocity:'Velocity',pan:'Pan',release:'Release',fine:'Fine pitch',modX:'Mod X',modY:'Mod Y',
  color:'Color',slide:'Slide',portamento:'Porta',
}
export const properties=Object.keys(propertyLabels) as Property[]
export const nextProperty=(key:Property)=>properties[(properties.indexOf(key)+1)%properties.length]!
export const noteColor=(n:Note,palette=colors)=>palette[n.color??0]!
export const groupNumber=(n:Note)=>(n.color??0)+1
export function noteDefaults(color:number,flag?:Flag) {
  const out:Pick<Note,'color'|'slide'|'portamento'>={}
  if(color)out.color=color
  if(flag)out[flag]=true
  return out
}

export function propertyLevel(n:Note,key:Property) {
  if(key==='slide'||key==='portamento')return Number(!!n[key])
  if(key==='color')return (n.color??0)/15
  const spec=expression[key]
  return ((n[key]??spec.default)-spec.min)/(spec.max-spec.min)
}
export function drawProperty(n:Note,key:Property,level:number|null) {
  if(key==='slide'||key==='portamento') {
    n[key]=(level??0)>=.5
    return
  }
  if(key==='color') {
    n.color=clamp(Math.round((level??0)*15),0,15)
    return
  }
  const {min,max,default:initial}=expression[key]
  const value=level===null?initial:min+clamp(level,0,1)*(max-min)
  n[key]=key==='fine'?Math.round(value):value
}
export function adjustProperty(n:Note,key:Property,direction:number,precise:boolean) {
  const unit=key==='fine'?(precise?1:10)/2400:key==='color'?1/15:
    key==='slide'||key==='portamento'?1:precise ? .005 : .04
  const next={...n}
  drawProperty(next,key,propertyLevel(n,key)+direction*unit)
  return next
}
export function propertyText(key:Property,value:number) {
  if(key==='slide'||key==='portamento')return value>=.5?'On':'Off'
  if(key==='color')return 'Group '+(Math.round(value*15)+1)
  if(key==='fine')return Math.round((value-.5)*2400)+' ct'
  if(key==='pan') {
    const n=Math.round(value*200-100)
    return n?Math.abs(n)+'% '+(n<0?'L':'R'):'Center'
  }
  return Math.round(value*100)+'%'
}
