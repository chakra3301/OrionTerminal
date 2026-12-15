import { addLane, clipRef, lane, loadLayout, patternRef, rowLimit, sceneLimit, sceneName, type Surface } from './liveGrid'
import type { Clip, Project } from './model'

export type PerformanceRequest={ids:string[];together:boolean}
export function performanceId(p:Project,projectId:string) {
  const id=p.arrangement?.id
  return id&&id!=='main'?projectId+'/'+id:projectId
}
export function performanceClips(p:Project,id:string) {
  const grid=loadLayout(p,performanceId(p,id))
  const used=new Set(grid.rows.flatMap(r=>r.cells))
  return p.clips.filter(c=>used.has(clipRef(c.id))||used.has(patternRef(c.pattern)))
}

// One active pad per Playlist row. An explicitly requested scene layers
// different starts. A sequence makes a column for each distinct onset,
// retaining sustained layers so each scene can also launch on its own.
export function performancePlan(p:Project,grid:Surface,request:PerformanceRequest){
  const selected=new Set(request.ids)
  const clips=p.clips.filter(c=>selected.has(c.id)&&!c.muted).sort((a,b)=>a.start-b.start||a.track-b.track)
  if(!clips.length)return 'Select unmuted pattern or audio clips in the Playlist.'
  const tracks=[...new Set(clips.map(c=>c.track))]
  if(tracks.length>rowLimit)return 'A performance grid has room for 64 tracks. Choose fewer tracks.'
  const source=new Map<number,Clip>()
  const columns:Map<number,string>[]=[]
  const names:string[]=[]
  const markers=new Map(p.markers?.filter(m=>!m.pattern).map(m=>[m.step,m.name]))
  const patterns=new Map(p.patterns.map(a=>[a.id,a.name]))
  for(let i=0;i<clips.length;){
    if(columns.length>=sceneLimit)return 'A performance grid has room for 32 scenes. Choose a shorter selection.'
    const time=clips[i]!.start
    const set=new Set<number>()
    while(i<clips.length&&(request.together||clips[i]!.start===time)){
      const clip=clips[i++]!
      if(set.has(clip.track))return request.together?'Select one clip per track, or send the clips as a sequence.':
        'Two clips start together on track '+(clip.track+1)+'. Move one to another track or select only one.'
      set.add(clip.track)
      source.set(clip.track,clip)
    }
    const column=new Map<number,string>()
    let title=markers.get(time)
    for(const [track,c] of source)if(request.together||c.start+c.length>time){
      column.set(track,clipRef(c.id))
      title??=patterns.get(c.pattern)
    }
    columns.push(column)
    names.push(title??'')
  }
  const firstRow=grid.rows.findIndex(r=>r.track===tracks[0])
  const rowBank=Math.floor((firstRow<0?grid.rows.length:firstRow)/8)*8
  // If the exact set is already present, reveal it without adding duplicates.
  const assigned=new Set(grid.rows.map(r=>r.track))
  if(tracks.every(t=>assigned.has(t)))for(let i=0;i+columns.length<=grid.scenes.length;i++){
    if(columns.every((col,j)=>grid.rows.every(r=>(r.cells[i+j]||'')===(col.get(r.track)??''))))
      return {grid,colBank:Math.floor(i/8)*8,rowBank,first:i,count:columns.length}
  }
  const extra=tracks.filter(t=>!assigned.has(t))
  if(grid.rows.length+extra.length>rowLimit)return 'No room for these tracks. Rebuild the grid from the Playlist or choose tracks already in the grid.'
  // Treat renamed empty scenes as occupied. Never split an imported sequence
  // across unrelated existing cells or silently erase a custom assignment.
  let first=0
  for(let i=0;i<grid.scenes.length;i++)if(grid.scenes[i]!==sceneName(i)||grid.rows.some(r=>r.cells[i]))first=i+1
  if(first+columns.length>sceneLimit)return 'No room for these scenes. Clear the last columns or choose fewer clips.'
  const next=structuredClone(grid)
  for(const t of extra)next.rows.push(lane(t))
  while(next.rows.length%8)next.rows.push(addLane(next.rows))
  while(next.scenes.length<first+columns.length||next.scenes.length%8)next.scenes.push(sceneName(next.scenes.length))
  columns.forEach((column,j)=>{
    const col=first+j
    next.scenes[col]=names[j]?.slice(0,160)||sceneName(col)
    for(const row of next.rows)if(column.has(row.track))row.cells[col]=column.get(row.track)!
  })
  return {grid:next,colBank:Math.floor(first/8)*8,rowBank,first,count:columns.length}
}
