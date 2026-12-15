import { clipLfoOscillator, projectClipLfo } from './automationLfo'
import { eventPeriod } from './patternEvents'
import { afterStep, valueAt, periodicShape, visitCycles } from './curve'
import { uid, stepsPerBar, stepsPerBeat, type Automation, type AutomationPlacement, type AutomationPoint, type Project } from './model'

export function activePlacement(p:Project,lane:Automation,step:number) {
  let winner:AutomationPlacement|undefined
  const muted=new Set(p.mutedTracks)
  for(const clip of lane.clips??[]) {
    if(clip.muted||muted.has(clip.track)||clip.start>step||step>=clip.start+clip.length)continue
    if(!winner||(!eventPeriod(clip)&&eventPeriod(winner))||
      (!!eventPeriod(clip)===!!eventPeriod(winner)&&clip.start>=winner.start))winner=clip
  }
  return winner
}

type Span={from:number;to:number;clip:AutomationPlacement}

// Sweep each edge once. The most recently started unmuted clip wins, then
// the clip under it resumes at the original source position.
export function spans(p:Project,lane:Automation):Span[] {
  if(!lane.clips)return []
  const muted=new Set(p.mutedTracks)
  const sorted=lane.clips!.filter(c=>!c.muted&&!muted.has(c.track)&&(c.points??lane.points).length)
    .sort((a,b)=>a.start-b.start)
  const edges=new Set<number>()
  for(const c of sorted){edges.add(c.start);edges.add(c.start+c.length)}
  const times=Array.from(edges).sort((a,b)=>a-b)
  const stack:AutomationPlacement[]=[]
  const events:AutomationPlacement[]=[]
  function topAt(items:AutomationPlacement[],from:number) {
    let top=items.at(-1)
    while(top&&top.start+top.length<=from){items.pop();top=items.at(-1)}
    return top
  }
  const result:Span[]=[]
  let j=0
  for(let i=0;i+1<times.length;i++) {
    const from=times[i]!,to=times[i+1]!
    while(j<sorted.length&&sorted[j]!.start<=from){
      const c=sorted[j++]!
      const items=eventPeriod(c)?events:stack
      items.push(c)
    }
    const top=topAt(stack,from)??topAt(events,from)
    if(!top)continue
    const previous=result.at(-1)
    if(previous?.clip===top&&previous.to===from)previous.to=to
    else result.push({from,to,clip:top})
  }
  return result
}

export function projectAutomation(p:Project,lane:Automation,initial:number) {
  if(!lane.clips)return lane.lfo?.enabled?projectClipLfo(lane.points,lane.lfo,stepsPerBeat(p),0,lane.points.at(-1)?.step??0,200000,p.ppq):lane.points
  const windows=spans(p,lane)
  const result:AutomationPoint[]=[]
  function push(point:AutomationPoint) {
    if(result.length>=200000)throw new Error('Reduce repeated or very dense automation clips on this control.')
    result.push(point)
  }
  if(windows[0]&&windows[0].from>0)push({step:0,value:initial,shape:'hold'})
  function append(points:AutomationPoint[],from:number,to:number,shift:number) {
    let left=from-shift
    const end=to-shift
    const first=afterStep(points,left)
    push({step:from,value:valueAt(points,left)})
    for(let i=first;left<end;i++) {
      const a=points[i-1],b=points[i]
      const last=result.at(-1)!
      const right=b?Math.min(end,b.step):end
      if(a?.dial)last.dial=a.dial
      if(!a||!b)last.shape='hold'
      else if(a.step<left||b.step>right) {
        // An exponential segment under a time crop is still exponential, with
        // scaled tension. A cropped smoothstep needs its original derivatives.
        if(periodicShape(a)&&a.value!==b.value&&right>left){
          visitCycles(a,b,left,right,(step,value,jump)=>{
            if(step===left){last.value=value;if(jump)last.shape='hold'}
            else if(step<right)push({step:step+shift,value,shape:jump?'hold':undefined,dial:a.dial})
          })
        }else if(a.shape&&a.shape!=='linear'&&a.shape!=='curve'&&a.shape!=='hold'&&a.value!==b.value) {
          const count=Math.ceil(64*(right-left)/(b.step-a.step))
          for(let n=1;n<count;n++) {
            const local=left+(right-left)*n/count
            push({step:local+shift,value:valueAt(points,local),dial:a.dial})
          }
        } else {
          last.shape=a.shape
          if(a.shape==='curve')last.tension=(a.tension??0)*(right-left)/(b.step-a.step)
        }
      } else {
        last.shape=a.shape
        last.tension=a.tension
      }
      // Coincident knots on either side of a jump are intentional.
      const value=b&&right===b.step?b.value:valueAt(points,right)
      push({step:right===end?to:right+shift,value})
      left=right
    }
    result.at(-1)!.shape='hold'
  }
  const clocks=new Map<NonNullable<Automation['lfo']>,ReturnType<typeof clipLfoOscillator>>()
  let work=0
  for(const {from,to,clip} of windows) {
    const points=clip.points??lane.points
    const shift=clip.start-(clip.offset??0)
    const period=eventPeriod(clip)
    if(period===undefined){
      const lfo=clip.points?clip.lfo:lane.lfo
      if(lfo?.enabled){
        const beat=stepsPerBeat(p),ppq=p.ppq??960
        let clock=clocks.get(lfo)
        if(!clock)work+=Math.min(65536,Math.ceil((lfo.speedLink?.at(-1)?.step??0)*ppq/beat))
        if(lfo.amountLink){
          const last=(lfo.amountLink.at(-1)?.step??0)+shift
          work+=Math.max(0,Math.ceil((Math.min(to,last)-from)*ppq/beat))
        }
        if(work>1_000_000)throw new Error('Simplify repeated LFO modulation before playing.')
        if(!clock){
          clock=clipLfoOscillator(lfo,beat,ppq)
          clocks.set(lfo,clock)
        }
        const visible=projectClipLfo(points,lfo,beat,from-shift,to-shift,200000-result.length,ppq,clock)
        for(const point of visible)push({...point,step:point.step+shift})
        result.at(-1)!.shape='hold'
      }else append(points,from,to,shift)
      continue
    }
    // Keep repeats virtual until after resolving overlap and clipping. A long
    // repeated pattern under a Playlist envelope costs a single span.
    const first=points[0]!.step
    let start=from
    const cycle=Math.floor((from-shift)/period)
    const count=Math.ceil((to-shift)/period)-cycle
    if(count>100000)throw new Error('Shorten this pattern repeat before playing the event data.')
    for(let n=0;n<count;n++) {
      const base=shift+(cycle+n)*period
      const stop=Math.min(to,base+period)
      const begin=Math.max(start,base+first)
      if(begin>start&&!result.length)push({step:0,value:initial,shape:'hold'})
      if(stop>begin+1e-10)append(points,begin,stop,base)
      start=stop
    }
  }
  return result
}

// Punch into the local source of the active clip. A gesture begun in a gap
// gets its own clip, so it cannot rewrite all repetitions of another source.
export function recordingSource(p:Project,lane:Automation,step:number) {
  if(!lane.clips)return {points:lane.points,step}
  let clip=activePlacement(p,lane,step)
  if(!clip) {
    const muted=new Set(p.mutedTracks)
    const next=lane.clips.reduce((n,c)=>c.start>step?Math.min(n,c.start):n,step+stepsPerBar(p))
    const track=lane.clips.find(c=>!muted.has(c.track))?.track??
      Array.from({length:500},(_,i)=>i).find(i=>!muted.has(i))
    if(track===undefined||next-step<1e-7)return
    clip={id:uid(),start:step,length:next-step,track,points:[]}
    lane.clips.push(clip)
  }
  const local=step-clip.start+(clip.offset??0)
  if(local>1_000_000)return
  return {points:clip.points??lane.points,step:local}
}
