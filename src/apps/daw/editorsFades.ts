import type { Clip, Project } from './model'
import { audioSources } from './editorsSources'

type Overlap={left:Clip;right:Clip;length:number}
const end=(c:Clip)=>c.start+c.length
const epsilon=1e-7
// Only staggered pairs are candidates. Contained clips, coincident starts,
// triple overlaps and muted take lanes must not accidentally dip the mix.
export function overlapPairs(clips:Clip[]) {
  const candidates=clips.slice().sort((a,b)=>a.track-b.track||a.start-b.start||a.length-b.length)
  let twoBack=0
  const pairs:Overlap[]=[]
  for(let i=1;i<candidates.length;i++) {
    const left=candidates[i-1]!,right=candidates[i]!,after=candidates[i+1]
    if(left.track!==right.track){twoBack=0;continue}
    const length=end(left)-right.start
    if(length>epsilon&&right.start-left.start>epsilon&&end(right)-end(left)>epsilon&&
      twoBack<=right.start+epsilon&&(!after||after.track!==right.track||after.start>=end(left)-epsilon))
      pairs.push({left,right,length})
    twoBack=Math.max(twoBack,end(left))
  }
  return pairs
}
type Updates=Map<string,Partial<Clip>>
function set(changes:Updates,c:Clip,fields:Partial<Clip>) {
  changes.set(c.id,{...changes.get(c.id),...fields})
}
export function applyFades(d:Project,changes:Updates) {
  if(!changes.size)return
  d.clips=d.clips.map(c=>changes.has(c.id)?{...c,...changes.get(c.id)}:c)
}
export function removeFades(clips:Clip[],selection?:Set<string>) {
  const changes:Updates=new Map()
  for(const c of clips)if(!c.take&&(!selection?.size||selection.has(c.id))) {
    if(c.autoIn)set(changes,c,{autoIn:undefined,fadeIn:undefined})
    if(c.autoOut)set(changes,c,{autoOut:undefined,fadeOut:undefined})
  }
  if(selection?.size&&changes.size) {
    const pairs=overlapPairs(clips.filter(c=>!c.take&&!c.muted&&(c.autoIn||c.autoOut)))
    for(const {left,right} of pairs)if(left.autoOut&&right.autoIn&&(selection.has(left.id)||selection.has(right.id))) {
      set(changes,left,{autoOut:undefined,fadeOut:undefined})
      set(changes,right,{autoIn:undefined,fadeIn:undefined})
    }
  }
  return changes
}
function fades(pairs:Overlap[],changes:Updates,force:boolean,selection?:Set<string>) {
  let count=0
  for(const {left,right,length} of pairs) {
    if(selection?.size&&!selection.has(left.id)&&!selection.has(right.id))continue
    const a={...left,...changes.get(left.id)},b={...right,...changes.get(right.id)}
    if(!force&&(a.fadeOut!==undefined&&!a.autoOut||b.fadeIn!==undefined&&!b.autoIn))continue
    if(length+(a.fadeIn??0)>a.length+epsilon||length+(b.fadeOut??0)>b.length+epsilon)continue
    set(changes,a,{autoOut:true,fadeOut:length})
    set(changes,b,{autoIn:true,fadeIn:length})
    count++
  }
  return count
}
export function overlapPlan(clips:Clip[],audio:Map<string,unknown>,selection?:Set<string>) {
  const pairs=overlapPairs(clips.filter(c=>!c.take&&!c.muted&&audio.has(c.pattern)))
  const changes:Updates=new Map()
  const count=fades(pairs,changes,true,selection)
  return {count,apply:(d:Project)=>applyFades(d,changes)}
}
export function refreshFades(p:Project,previous:Clip[],changed:Set<string>,removed:Set<string>,sources?:Map<string,unknown>) {
  if(!p.autoCrossfade)return
  const affected=new Set<number>()
  for(const c of previous)if(!c.take&&(changed.has(c.id)||removed.has(c.id)))affected.add(c.track)
  for(const c of p.clips)if(!c.take&&changed.has(c.id))affected.add(c.track)
  if(!affected.size)return
  const candidates=p.clips.filter(c=>!c.take&&affected.has(c.track))
  if(candidates.length<2&&!candidates.some(c=>c.autoIn||c.autoOut))return
  const audio=sources??audioSources(p)
  const rows=candidates.filter(c=>audio.has(c.pattern))
  const changes=removeFades(rows)
  fades(overlapPairs(rows.filter(c=>!c.muted)),changes,false)
  applyFades(p,changes)
}

export type FadeCurve='fadeInCurve'|'fadeOutCurve'
export type Partners={incoming?:Clip;outgoing?:Clip}
export function fadePartners(clips:Clip[]) {
  const partners=new Map<string,Partners>()
  const candidates=clips.filter(c=>!c.muted&&(c.autoIn||c.autoOut))
  for(const {left,right,length} of overlapPairs(candidates)) {
    if(!left.autoOut||!right.autoIn||Math.abs((left.fadeOut??0)-length)>epsilon||
      Math.abs((right.fadeIn??0)-length)>epsilon)continue
    partners.set(left.id,{...partners.get(left.id),outgoing:right})
    partners.set(right.id,{...partners.get(right.id),incoming:left})
  }
  return partners
}
export function bendFade(clips:Clip[],id:string,side:FadeCurve,tension:number,pair?:string) {
  for(const item of clips) {
    if(item.id===id)item[side]=tension||undefined
    if(item.id===pair)item[side==='fadeInCurve'?'fadeOutCurve':'fadeInCurve']=-tension||undefined
  }
}
