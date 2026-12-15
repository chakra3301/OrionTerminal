import type { CSSProperties } from 'react'
import { useState } from 'react'
import type { MenuItem } from './controls'
import type { Item } from './editorsTimeline'

const fills=['Nothing','Plain','Cel','Glass','Aqua','Solid'] as const
const contrast=['Low','Medium','High'] as const
const colors={Slate:'#3b4854',Navy:'#2e405b',Olive:'#424b43',Warm:'#53464e',Charcoal:'#303138',Graphite:'#414851'}
const defaults={
  fill:'Cel' as typeof fills[number],contrast:'Medium' as typeof contrast[number],grid:colors.Slate,bands:0,
  separators:true,invert:false,labels:true,sticky:true,shadow:false,mini:true,double:false,markers:true,indicator:true,incremental:false,
}
const key='orion.daw.playlist.view.v1'
type View=typeof defaults
export function parseView(value:unknown):View {
  if(!value||typeof value!=='object')return defaults
  const v=value as View
  const out={...defaults}
  for(const k of ['separators','invert','labels','sticky','shadow','mini','double','markers','indicator','incremental'] as const)
    if(typeof v[k]==='boolean')out[k]=v[k]
  if([0,1,2,4,8,16].includes(v.bands))out.bands=v.bands
  if(contrast.includes(v.contrast))out.contrast=v.contrast
  if(fills.includes(v.fill))out.fill=v.fill
  if(typeof v.grid==='string'&&/^#[\da-f]{6}$/i.test(v.grid))out.grid=v.grid
  return out
}
function load() {
  try{return parseView(JSON.parse(localStorage.getItem(key)??'null'))}
  catch{return defaults}
}
export function usePlaylistView(){
  const [v,store]=useState(load)
  function set(patch:Partial<View>){
    const next={...v,...patch}
    store(next)
    try{localStorage.setItem(key,JSON.stringify(next))}catch{/* Keep the active view. */}
  }
  const flag=(text:string,k:keyof View)=>({text,checked:!!v[k],run:()=>set({[k]:!v[k]})})
  const classes=' fill-'+v.fill.toLowerCase()+(v.sticky?' pin-labels':'')+(v.shadow?' clip-shadow':'')+
    (v.separators?'':' no-separators')+(v.labels?'':' no-labels')+(v.indicator?'':' no-indicator')
  const light=v.contrast==='High'?1:v.contrast==='Low'?.38:.76
  const ink=v.invert?'220 236 249':'10 20 30'
  const style={
    '--pl-grid':v.grid,'--pl-bar':'rgb('+ink+' / '+light+')',
    '--pl-beat':'rgb('+ink+' / '+light*.62+')','--pl-step':'rgb('+ink+' / '+light*.27+')',
  } as CSSProperties
  function menu(row:number,size:(n:number)=>void):MenuItem[]{
    return [
      {text:'Grid color',color:v.grid,children:Object.entries(colors).map(([text,color])=>({
        text,checked:color===v.grid,color,run:()=>set({grid:color}),
      }))},
      {text:'Grid contrast',hint:v.contrast,children:contrast.map(text=>({text,checked:v.contrast===text,run:()=>set({contrast:text})}))},
      flag('Invert grid','invert'),flag('Track separators','separators'),
      {text:'Time segments',children:[0,1,2,4,8,16].map(n=>({
        text:n?n===1?'Each bar':n+' bars':'None',checked:v.bands===n,run:()=>set({bands:n}),
      }))},null,
      flag('Show clip labels','labels'),flag('Keep labels on screen','sticky'),
      {text:'Behind clips',hint:v.fill,children:fills.map(text=>({text,checked:v.fill===text,run:()=>set({fill:text})}))},
      flag('Clip shadows','shadow'),
      {text:'Resize tracks',hint:row+' px',children:[16,23,32,44,53,66,81,100,140].map(height=>({
        text:height+' px',checked:row===height,run:()=>size(height),
      }))},
      flag('Incremental scrolling','incremental'),flag('Precise time indicator','indicator'),
      {text:'Mini Playlist preview',children:[
        flag('Show clip preview','mini'),flag('Double height','double'),flag('Show time markers','markers'),
      ]},null,
      {text:'Reset view settings',run:()=>set(defaults)},
    ]
  }
  return {v,classes,style,menu}
}

// Select only the upper placements in draw order. A prefix-max tree answers
// whether any earlier interval intersects this one, even on fully stacked rows.
export function collisions(items:Item[],stacked=false) {
  const result=new Set<string>()
  const rows=new Map<number,Item[]>()
  for(const c of items){
    if(!('track' in c))continue
    const row=rows.get(c.track)
    if(row)row.push(c)
    else rows.set(c.track,[c])
  }
  for(const row of rows.values()){
    if(row.length<2)continue
    if(stacked){
      const seen=new Set<string>()
      for(const c of row){
        const key=c.start+':'+c.length
        if(seen.has(key))result.add(c.id)
        else seen.add(key)
      }
      continue
    }
    const positions=row.map(c=>c.start).sort((a,b)=>a-b)
    const max=new Float64Array(positions.length+1)
    const index=(t:number)=>{
      let left=0,right=positions.length
      while(left<right){
        const mid=(left+right)>>>1
        if(positions[mid]!<t)left=mid+1
        else right=mid
      }
      return left
    }
    for(const c of row){
      const end=c.start+c.length
      for(let i=index(end-1e-8);i>0;i-=i&-i)if(max[i]!>c.start+1e-8){result.add(c.id);break}
      for(let i=index(c.start)+1;i<max.length;i+=i&-i)max[i]=Math.max(max[i]!,end)
    }
  }
  return result
}
