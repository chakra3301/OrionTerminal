import { clamp, songLength, stepsPerBar, stepsPerBeat, uid, type Clip, type Pattern, type Project } from './model'

export const rowLimit=64, sceneLimit=32
export const syncOptions:[number,string][]=[
  [0,'Instant'],[1,'¼ beat'],[2,'½ beat'],[4,'Beat'],[8,'2 beats'],[16,'Bar'],[32,'2 bars'],
]
type Meter=Pick<Project,'signature'>
// Layout files keep the original 4/4 option IDs. The audio deadline is
// calculated using the current meter, including after a signature change.
export const syncDuration=(p:Meter,id:number)=>id>=16?stepsPerBar(p)*id/16:stepsPerBeat(p)*id/4
export const styles={latch:'Latch',retrigger:'Retrigger',hold:'Hold & stop',motion:'Hold & motion'}
export const motions={loop:'Loop',once:'One shot',next:'March & wrap',stay:'March & stay',stop:'March & stop',random:'Random',exclusive:'Exclusive random'}
export type Lane={
  track:number
  press:keyof typeof styles
  motion:keyof typeof motions
  sync?:number
  position?:number
  queue?:boolean
  tolerant?:boolean
  cells:string[]
}
export type Surface={rows:Lane[];scenes:string[];sync:number}
export type Source={pattern:Pattern;clip?:Clip}
export type Catalog={patterns:Map<string,Pattern>;clips:Map<string,Clip>}

export const layoutKey=(id:string)=>'orion.daw.live.v1.'+id
export const lane=(track:number):Lane=>({track,cells:[],press:'latch',motion:'loop'})
export const sceneName=(i:number)=>'Scene '+(i+1)
export const patternRef=(id:string)=>'p:'+id
export const clipRef=(id:string)=>'c:'+id
export function atTime(step:number,p:Meter={}) {
  const beat=stepsPerBeat(p),bar=stepsPerBar(p)
  return [Math.floor(step/bar)+1,Math.floor(step%bar/beat)+1,Math.floor(step%beat*4/beat)+1].join('.')
}
export function catalog(p:Project):Catalog {
  return {patterns:new Map(p.patterns.map(a=>[a.id,a])),clips:new Map(p.clips.map(c=>[c.id,c]))}
}
export function lookup(catalog:Catalog,ref:string|undefined):Source|undefined {
  if(!ref)return
  const clip=ref.startsWith('c:')?catalog.clips.get(ref.slice(2)):undefined
  const pattern=catalog.patterns.get(clip?.pattern??(ref.startsWith('p:')?ref.slice(2):''))
  return pattern?{clip,pattern}:undefined
}
export function addLane(rows:Lane[]) {
  const used=new Set(rows.map(r=>r.track))
  let n=0
  while(used.has(n))n++
  return lane(n)
}

// Make a scene at each distinct combination of sounding Playlist clips.
// Repeated instances share a scene but different trims and fades do not.
export function fromPlaylist(p:Project):Surface {
  const clips=p.clips.filter(c=>!c.muted).sort((a,b)=>a.start-b.start)
  const tracks=[...new Set(clips.map(c=>c.track))].sort((a,b)=>a-b).slice(0,rowLimit)
  const rows=tracks.map(lane)
  const active=new Map<number,Clip>()
  const identities=new Map<string,number>()
  const versions=new Map<number,number>()
  const signatures=new Set<string>()
  const used=new Set<string>()
  const scenes:string[]=[]
  for(let i=0;i<clips.length&&scenes.length<sceneLimit;) {
    const start=clips[i]!.start
    while(i<clips.length&&clips[i]!.start===start) {
      const c=clips[i++]!
      const key=JSON.stringify([c.pattern,c.length,c.offset??0,c.gain??1,c.fadeIn??0,c.fadeOut??0,c.fadeInCurve??0,c.fadeOutCurve??0])
      if(!identities.has(key))identities.set(key,identities.size+1)
      versions.set(c.track,identities.get(key)!)
      active.set(c.track,c)
    }
    const parts=tracks.map(track=>{
      const c=active.get(track)
      return c&&c.start+c.length>start?c:undefined
    })
    const signature=parts.map(c=>c&&versions.get(c.track)).join(',')
    if(signatures.has(signature)||!parts.some(Boolean))continue
    signatures.add(signature)
    parts.forEach((clip,j)=>{
      if(!clip)return
      used.add(clip.pattern)
      rows[j]!.cells[scenes.length]=clipRef(clip.id)
    })
    const marker=p.markers?.find(m=>!m.pattern&&m.step===start)
    scenes.push(marker?.name??sceneName(scenes.length))
  }
  while(!rows.length||rows.length%8)rows.push(addLane(rows))
  let cursor=scenes.length*rows.length
  for(const pat of p.patterns) {
    if(used.has(pat.id))continue
    const col=Math.floor(cursor/rows.length)
    if(col>=sceneLimit)break
    if(!scenes[col])scenes.push(sceneName(col))
    rows[cursor++%rows.length]!.cells[col]=patternRef(pat.id)
  }
  while(!scenes.length||scenes.length%8)scenes.push(sceneName(scenes.length))
  return {scenes,rows,sync:16}
}

export function readLayout(raw:string):Surface|undefined {
  if(raw.length>2000000)return
  try {
    const {scenes,rows,sync}=JSON.parse(raw) as Surface
    if(!Array.isArray(scenes)||!scenes.length||scenes.length>sceneLimit||
      !scenes.every(s=>typeof s==='string'&&s.length>0&&s.length<=160)||
      !Array.isArray(rows)||!rows.length||rows.length>rowLimit)return
    const valid=(n:number)=>syncOptions.some(([v])=>v===n)
    const tracks=new Set<number>()
    for(const row of rows) {
      if(!Number.isInteger(row.track)||row.track<0||row.track>499||tracks.has(row.track)||
        !Object.hasOwn(styles,row.press)||!Object.hasOwn(motions,row.motion)||
        (row.queue!==undefined&&typeof row.queue!=='boolean')||(row.tolerant!==undefined&&typeof row.tolerant!=='boolean')||
        (row.sync!==undefined&&row.sync!==-1&&!valid(row.sync))||
        (row.position!==undefined&&row.position!==-1&&!valid(row.position))||!Array.isArray(row.cells)||row.cells.length>sceneLimit)return
      tracks.add(row.track)
      row.cells=row.cells.map(v=>typeof v==='string'&&v.length<=512&&/^[cp]:/.test(v)?v:'')
    }
    return {rows,scenes,sync:valid(sync)?sync:16}
  } catch { return }
}

export function loadLayout(p:Project,id:string) {
  try {
    const raw=localStorage.getItem(layoutKey(id))
    if(raw)return readLayout(raw)??fromPlaylist(p)
  } catch { /* Closing a private browser window can clear local layouts. */ }
  return fromPlaylist(p)
}

export const captureStart=(p:Project)=>p.clips.length||p.automation.some(a=>a.clips?.length)?songLength(p):0
export function capturedClips(p:Project,clips:readonly Clip[],until:number) {
  const offset=captureStart(p)
  const count=p.automation.reduce((n,a)=>n+(a.clips?.length??0),p.clips.length)
  const patterns=new Set(p.patterns.map(a=>a.id))
  const fresh:Clip[]=[]
  for(const c of clips) {
    const length=clamp(until-c.start,0,c.length)
    if(length<1e-7)continue
    if(!patterns.has(c.pattern))throw new Error('This take references a deleted pattern. Undo that deletion before capturing.')
    if(c.start+offset>1_000_000||fresh.length+count>=100_000)throw new Error('The take is too large to append to this Playlist.')
    fresh.push({...c,id:uid(),start:c.start+offset,length})
  }
  return fresh
}
