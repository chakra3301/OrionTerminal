import { canRoute } from './audioRouting'
import { faderGain } from './levels'
import { clamp, makeInsert, type Insert, type Project } from './model'

export const layouts={
  Compact:'compact',
  'Compact alt':'compact alt',
  Wide:'wide',
  'Wide alt':'wide alt',
  'Wide 2':'wide two',
  'Wide 2 alt':'wide two alt',
  'Extra wide':'extra-wide',
  'Extra large':'extra-wide extra-large',
} as const
export type Layout=keyof typeof layouts
export const saturations={Off:0,Low:14,Medium:28,High:48}
type View={
  width:Layout; tint:keyof typeof saturations
  leftPanel:boolean; panel:boolean; meter:boolean; properties:boolean; history:boolean
  cables:boolean; names:boolean; lines:boolean; compact:boolean; scale:boolean; highlight:boolean
}
export const mixerDefaults:View={
  width:'Wide',tint:'Low',leftPanel:false,panel:true,meter:true,properties:true,history:false,
  cables:true,names:false,lines:true,compact:false,scale:true,highlight:false,
}
export const mixerKey='orion.daw.mixer.view.v1'
export function readMixerView(raw:unknown):View {
  const next={...mixerDefaults}
  if(!raw||typeof raw!=='object')return next
  const v=raw as Partial<View>
  if(typeof v.width==='string'&&Object.hasOwn(layouts,v.width))next.width=v.width
  if(typeof v.tint==='string'&&Object.hasOwn(saturations,v.tint))next.tint=v.tint
  for(const k of ['leftPanel','panel','meter','properties','history','cables','names','lines','compact','scale','highlight'] as const)
    if(typeof v[k]==='boolean')next[k]=v[k]
  return next
}

export function mixerOrder(rows:Insert[]) {
  const left:number[]=[],middle:number[]=[],right:number[]=[]
  for(let i=1;i<rows.length;i++){
    const dock=rows[i]!.dock
    if(dock==='left')left.push(i)
    else if(dock==='right')right.push(i)
    else middle.push(i)
  }
  return {left,middle,right,order:[0,...left,...middle,...right]}
}
export function mixerRange(order:number[],from:number,to:number) {
  const start=order.indexOf(from),end=order.indexOf(to)
  if(start<0||end<0)return []
  return order.slice(Math.min(start,end),Math.max(start,end)+1)
}
export function trackGroup(rows:Insert[],at:number) {
  const t=rows[at]
  if(!at||!t)return [at]
  if(t.group)return rows.flatMap((r,i)=>i&&r.group===t.group?[i]:[])
  // Older scores and FLP files may have separators without labels.
  const dock=mixerOrder(rows)[t.dock??'middle']
  let start=dock.indexOf(at),end=start+1
  while(start>0&&!rows[dock[start]!]!.separator&&!rows[dock[start-1]!]!.group)start--
  while(end<dock.length&&!rows[dock[end]!]!.separator&&!rows[dock[end]!]!.group)end++
  return dock.slice(start,end)
}
export function groupBuses(rows:Insert[],members:number[],name?:string,color?:string) {
  const selected=new Set(members.filter(i=>i>0&&i<rows.length))
  const {left,middle,right}=mixerOrder(rows)
  for(const dock of [left,middle,right]){
    let was=false
    for(const i of dock){
      const on=selected.has(i),t=rows[i]!
      if(on){
        if(name)t.group=name.slice(0,160)
        else delete t.group
        if(color)t.color=color
        t.separator=!!name&&!was
      } else if(was&&(name||!t.group))t.separator=!!name
      was=on
    }
  }
}

export type LinkMode='send'|'main'|'sidechain'|'disconnect'
export function busLinks(rows:Insert[],source:number[],target:number[],mode:LinkMode) {
  const unique=[...new Set(target)]
  const changes=new Map<number,Pick<Insert,'sends'|'route'|'noOutput'>>()
  const graph=rows.slice()
  for(const i of new Set(source)){
    const old=graph[i]
    if(!i||!old)continue
    let route=old.route
    let noOutput=old.noOutput
    let sends=old.sends?.slice()??[]
    for(const dest of unique) {
      if(dest===i)continue
      const main=!noOutput&&dest===(route??0)
      const present=sends.find(s=>s.insert===dest)
      if(mode==='disconnect'){
        if(!present)continue
      }else{
        if(main){
          if(mode==='sidechain')return
          continue
        }
        // Validate the evolving graph, including silent control sends.
        if(!canRoute(graph,i,dest))return
      }
      sends=sends.filter(s=>s.insert!==dest)
      if(mode==='main'){route=dest;noOutput=undefined}
      else if(mode!=='disconnect')sends.push({insert:dest,amount:mode==='sidechain'?0:1})
      graph[i]={...old,route,sends,noOutput}
      changes.set(i,{route,sends,noOutput})
    }
  }
  if(!changes.size)return
  return (draft:Insert[])=>{
    for(const [i,patch] of changes)Object.assign(draft[i]!,patch)
  }
}
export function addSubmix(rows:Insert[],selected:number[],name:string,color:string) {
  if(rows.length>=501)return
  const source=selected.filter(i=>i>0&&i<rows.length)
  if(!source.length)return
  const next=rows.length
  const outputs=new Set(source.map(i=>rows[i]!.noOutput?-1:rows[i]!.route??0))
  const bus={...makeInsert(next),name:name.slice(0,160),color,separator:true,
    route:outputs.size===1?rows[source[0]!]!.route:undefined,
    noOutput:outputs.size===1?rows[source[0]!]!.noOutput:undefined}
  const link=busLinks([...rows,bus],source,[next],'main')
  if(!link)return
  rows.push(bus)
  link(rows)
  groupBuses(rows,source,bus.name,color)
  return next
}

export function assignChannels(p:Project,ids:string[],to:number,sequential=false) {
  const selected=new Set(ids)
  const channels=p.channels.filter(c=>selected.has(c.id))
  const last=to+(sequential?channels.length-1:0)
  if(!channels.length||to<0||last>500)return false
  while(p.inserts.length<=last)p.inserts.push(makeInsert(p.inserts.length))
  for(const [n,c] of channels.entries())c.insert=to+(sequential?n:0)
  for(const c of channels){
    const t=p.inserts[c.insert]!
    if(c.insert&&t.name==='Insert '+c.insert&&!p.channels.some(other=>other!==c&&other.insert===c.insert))
      Object.assign(t,{name:c.name,color:c.color,icon:c.icon})
  }
  return true
}

export type LinkedField='volume'|'pan'|'separation'
const log11=Math.log(11)
export function faderPosition(db:number) {
  return clamp(Math.log1p(10*10**(db/20))/log11,0,1.25)
}
export function mixerGesture(rows:Insert[],selected:number[],primary:number,target:LinkedField,value:number) {
  const from=rows[primary]![target]??0
  const members=selected.includes(primary)?selected:[primary]
  return members.map(insert=>{
    const initial=rows[insert]![target]??0
    let next=initial+(value-from)
    // Match decibel changes between faders. Absolute deltas handle the
    // otherwise undefined ratio when starting a group drag from silence.
    if(insert===primary)next=value
    else if(target==='volume'&&from>0)
      next=Math.log1p(10*faderGain(initial)*(faderGain(value)/faderGain(from)))/log11
    return {target:{insert,target},value:target==='volume'?clamp(next,0,1.25):clamp(next,-1,1)}
  })
}
