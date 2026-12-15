import { maxClipGain } from './clipGain'
import { validRange, type TimeRange } from './audioPlan'
import { refreshFades } from './editorsFades'
import { sampleRates } from './samplerSettings'
import { updatePlaylist, type PlaylistItem } from './editorsPlacement'
import { resizePattern } from './project'
import { meterMap } from './editorsMeter'
import { clamp, type Channel, type Clip, type Note, type Pattern, type Project, type TimeMarker, uid } from './model'

export type Item = Note | PlaylistItem
export const rowOf = (item: Item) => 'pitch' in item ? 127 - item.pitch : item.track
export const endOf = (item: Item) => item.start + item.length
export const quantize = (n: number, snap: number) => Math.round(n / (snap || 1 / 24)) * (snap || 1 / 24)
// Keep the default sixteen-bar arrangement visible. Wider timelines can
// reveal another one or two phrases without reducing bar labels below 54px.
export function playlistZoom(width:number,bar:number,length:number) {
  const usable=Math.max(1,width-6)
  const bars=length<=16*bar?16:usable>=1296?24:usable>=1080?20:16
  return usable/(bar*bars)
}

export function beatLabel(p:Pick<Project,'signature'|'ppq'|'markers'>,step:number) {
  return meterMap(p).label(step)
}
export const noteName = (pitch: number) => ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][pitch % 12]! + Math.floor(pitch / 12)
const mod = (x: number, size: number) => (x % size + size) % size

// Subpixel notes can overlap thousands of times at "show all" zoom on
// long imported scores. Collapse only the drawing layer, never the edits.
export function compactItems<T extends Item>(items:T[],px:number,selected:Set<string>,lane=false) {
  if(items.length<1200)return items
  const pixels=new Map<number,number>()
  const out:T[]=[]
  for(const item of items) {
    if(!lane&&item.length*px>=2) {out.push(item);continue}
    const key=Math.floor(item.start*px)*(lane?1:512)+(lane?0:rowOf(item))
    const at=pixels.get(key)
    if(at===undefined) {
      pixels.set(key,out.length)
      out.push(item)
    } else if(selected.has(item.id)||!selected.has(out[at]!.id))out[at]=item
  }
  return out
}

export function orderedRange(start:number,end:number,total:number) {
  return validRange({start:Math.min(start,end),end:Math.max(start,end)},total)
}

export function sectionAt(markers:TimeMarker[],step:number,total:number) {
  return orderedRange(step,markers.find(m=>m.step>step+1e-7)?.step??total,total)
}

export function inRange(item:Item,range:TimeRange) {
  return endOf(item)>range.start && item.start<range.end
}

export function moved(items: Item[], dx: number, dy: number, maxRow: number) {
  for (const item of items) {
    dx = Math.max(-item.start, dx)
    dy = clamp(dy, -rowOf(item), maxRow - rowOf(item))
  }
  return items.map(item => 'pitch' in item
    ? { ...item, start: item.start + dx, pitch: item.pitch - dy }
    : { ...item, start: item.start + dx, track: item.track + dy })
}

export type ClipParameter='gain'|'fadeIn'|'fadeOut'
export function fadeLimit(c:Clip,key:'fadeIn'|'fadeOut') {
  return Math.max(0,c.length-(c[key==='fadeIn'?'fadeOut':'fadeIn']??0))
}
export function clipLevel(c:Clip,key:ClipParameter,value:number) {
  return clamp(value,0,key==='gain'?maxClipGain:fadeLimit(c,key))
}
function resizeFades(item:Item):Item {
  if (!('pattern' in item))return item
  const total=(item.fadeIn??0)+(item.fadeOut??0)
  if (total<=item.length)return item
  const factor=item.length/total
  return {...item,fadeIn:item.fadeIn && item.fadeIn*factor,fadeOut:item.fadeOut && item.fadeOut*factor}
}

export function transform(item: Item, dx: number, action: 'left' | 'right' | 'slip', patternLength: number, min: number): Item {
  if (action === 'right') return resizeFades({ ...item, length: Math.max(min, item.length + dx) })
  if (action === 'slip') {
    if('pitch' in item)return item
    const offset=(item.offset??0)-dx
    return {...item,offset:!patternLength||'source' in item?clamp(offset,0,1_000_000):mod(offset,patternLength)}
  }
  const left = !patternLength && 'pattern' in item ? Math.min(item.start,item.offset??0) : item.start
  const trim = clamp(dx, -left, item.length - Math.min(min, item.length))
  const result = { ...item, start: item.start + trim, length: item.length - trim }
  if ('track' in result) {
    const offset=(result.offset??0)+trim
    result.offset='pattern' in result&&patternLength?mod(offset,patternLength):clamp(offset,0,1_000_000)
  }
  return resizeFades(result)
}

export function split(item: Item, at: number, patternLength: number) {
  const dx = at - item.start
  if (dx <= 0 || dx >= item.length) return [item]
  const left={...item,length:dx}
  const right={...item,id:uid()}
  if ('pattern' in left){delete left.fadeOut;delete left.fadeOutCurve;delete left.autoOut}
  if ('pattern' in right){delete right.fadeIn;delete right.fadeInCurve;delete right.autoIn}
  return [resizeFades(left),transform(right,dx,'left',patternLength,0)]
}

export function updateItems(draft: Project, patternId: string | null, next: Item[], remove: Set<string> = new Set(),audio?:Map<string,unknown>) {
  if (next.some(i => i.start > 1_000_000 || i.length > 1_000_000 || i.length < 1e-7)) return
  const changed = new Set(next.map(i => i.id))
  const keep = (i: {id:string}) => !remove.has(i.id) && !changed.has(i.id)
  if (!patternId) {
    const previous=draft.clips
    updatePlaylist(draft,next.filter((i):i is PlaylistItem=>'track' in i),keep)
    if(previous!==draft.clips)refreshFades(draft,previous,changed,remove,audio)
    return
  }
  const pattern = draft.patterns.find(p => p.id === patternId)
  if (!pattern) return
  const notes = next.filter((i): i is Note => 'pitch' in i)
  const all = pattern.notes.filter(keep).concat(notes)
  const delta = all.length - pattern.notes.length
  if (delta > 0 && draft.patterns.reduce((count,p) => count + p.notes.length,delta) > 250_000) return
  pattern.notes = all
  const end = notes.reduce((to,n) => Math.max(to, endOf(n)), 0)
  if (end > pattern.length + 1e-8)
    resizePattern(draft,patternId,meterMap(draft,patternId).at(end-1e-7).next)
}

export function wavePath(pattern: Pattern, channel: Channel, bpm: number) {
  const {peaks, duration} = channel
  const note = pattern.notes[0]
  if (!peaks?.length || !duration || channel.slices || channel.voice !== 'sample' || !note || pattern.notes.length !== 1) return
  const first = channel.sampleStart ?? 0, last = channel.sampleEnd ?? 1
  const {stretch,rate}=sampleRates(channel,note.pitch,bpm)
  const span = duration * bpm / 15 * (last-first) * stretch / clamp(rate,1/1024,1024)
  if (span<=0)return
  const length = channel.loopSample ? note.length : Math.min(span, note.length <= 1 ? span : note.length)
  const count = Math.min(1024, peaks.length)
  const points = Array.from({length:count}, (_,i) => {
    const elapsed = length * i/count
    const t = elapsed % span / span
    const sample = first + (last-first) * (channel.reverse ? 1-t : t)
    const peak = peaks[clamp(Math.floor(sample * peaks.length),0,peaks.length-1)]!
    return {x: +(note.start+elapsed).toFixed(5), y: Math.round(peak*49)}
  })
  const up = points.map(p => p.x+','+(50-p.y))
  const down = points.reverse().map(p => p.x+','+(50+p.y))
  return 'M'+up.concat(down).join('L')+'Z'
}

// A single path per pattern. Index it by onset so a left trim in a
// single-pass clip can hide untriggered notes without scanning every
// note on every pointer move. All slices share the same pitch scale.
export function scoreOnsets(pattern: Pattern) {
  const notes=pattern.notes.filter(n=>!n.muted&&n.start<pattern.length).sort((a,b)=>a.start-b.start)
  let low = Infinity, high = -Infinity
  for (const note of notes) {
    low = Math.min(low, note.pitch)
    high = Math.max(high, note.pitch)
  }
  const range = Math.max(7, high - low)
  const mid = (high + low) / 2
  const index=new Uint32Array(notes.length+1)
  const path=notes.map((note,i) => {
    const y = Math.round(50 + (mid - note.pitch) * 82 / range)
    const line = 'M' + note.start + ' ' + y + 'h' + (note.length * .93)
    index[i+1]=index[i]!+line.length
    return line
  }).join('')
  return (start=0)=>{
    if(!start)return path
    let a=0,b=notes.length
    while(a<b) {
      const mid=(a+b)>>>1
      if(notes[mid]!.start<start-1e-9)a=mid+1
      else b=mid
    }
    return path.slice(index[a])
  }
}
export const scorePath=(pattern:Pattern)=>scoreOnsets(pattern)()

// Convert one screen pixel to whole ticks. At close zoom the smallest
// useful keyboard increment is still a single tick.
export function pixelNudge(px:number,ticksPerStep:number){
  return Math.max(1,Math.round(ticksPerStep/px))/ticksPerStep
}

// A held overview rail advances towards the pointer one page at a time.
// Leave a beat of context where it fits and stop once the cursor is inside.
export function railPage(x:number,width:number,cursor:number,beat:number){
  const target=cursor<x?cursor:cursor>x+width?cursor-width:x
  const page=width-clamp(beat,0,width*.25)
  return Math.max(0,x+clamp(target-x,-page,page))
}

// A timeline thumb is expressed in source steps so one endpoint stays fixed
// even if the DOM scroller changes width or clamps after reaching its limits.
export function resizeOverview(edge:'left'|'right',delta:number,start:number,end:number,span:number,
  width:number,min:number,max:number) {
  const at=edge==='left'?clamp(start+delta,0,end-width/max):clamp(end+delta,start+width/max,span)
  const length=edge==='left'?end-at:at-start
  const px=clamp(width/Math.max(1e-7,length),Math.max(min,width/span),max)
  return {px,x:clamp(edge==='left'?end*px-width:start*px,0,Math.max(0,span*px-width))}
}

// Reserve the menu hit area and prioritize variation numbers over a shared
// title. Character budgets avoid doing DOM measurements for every clip.
export function shortClipName(name:string,width:number) {
  const limit=width<13||width>=20&&width<23?1:width<30?2:Math.max(3,Math.floor((width-14)/5.8))
  const text=name.trim()
  if(!text)return '▾'
  const channel=text.match(/^(?:pattern|audio|clip)\s*#?\s*(\d+)$/i)?.[1]
  if(channel)return channel.slice(-limit)
  const characters=Array.from(text)
  if(characters.length<=limit)return text
  const ending=text.match(/\d+$/)?.[0]??''
  const parts=text.slice(0,text.length-ending.length).split(/[\s_#-]+/).filter(Boolean)
  const initial=(word:string)=>Array.from(word)[0]?.toUpperCase()??''
  if(parts.length>1&&!ending){
    const shorter=parts.slice(0,-1).map(initial).join('')+' '+parts.at(-1)
    if(Array.from(shorter).length<=limit)return shorter
  }
  const label=parts.length>1?parts.map(initial):characters
  return label.slice(0,Math.max(0,limit-ending.length)).join('')+ending.slice(-limit)
}
