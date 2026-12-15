import { splitInputs } from './captureRoutes'
import { refreshFades } from './editorsFades'
import { linkAudioTrack, recordingTrack } from './editorsLinks'
import { arrangeTakes } from './editorsTakes'
import { embeddedBytes, placeAudio, prepareAudio, type Sample } from './media'
import { uid, type Clip, type Project } from './model'
import { splitTake, takeCapacity, type CapturePlan, type CaptureRoute } from './takePlan'
import { tempoMap } from './tempo'

type Source={audio:Sample;complete:boolean;id:string;pattern:string}
type Group={route:CaptureRoute;passes:Source[]}
const recover=' Save the original input WAVs from File.'
export function routeTakes(p:Project,step:number,plan:CapturePlan,inputs:Group[]){
  const n=inputs[0]?.passes.length
  if(inputs.length<2||!n||inputs.some(g=>!p.inserts[g.route.bus]||g.passes.length!==n)||n>takeCapacity(p,inputs.length))
    throw new Error('The recording no longer fits the current project.'+recover)
  const occupied=new Set(p.mutedTracks)
  for(const c of p.clips)occupied.add(c.track)
  for(const a of p.automation)for(const c of a.clips??[])occupied.add(c.track)
  for(const key of Object.keys(p.tracks??{}))occupied.add(Number(key))
  const clock=tempoMap(p)
  const duration=Math.max(...inputs[0]!.passes.map(pass=>pass.audio.duration))
  const span=plan.region?plan.region.end-plan.region.start:clock.step(clock.time(step)+duration)-step
  const selected=Math.max(0,inputs[0]!.passes.map(s=>s.complete).lastIndexOf(true))
  const reserved=new Set<number>()
  const rows=inputs.map(({route})=>{
    const linked=recordingTrack(p,route.bus,step,span)
    if(linked!==undefined&&!reserved.has(linked)&&!p.tracks?.[linked]?.pattern){
      reserved.add(linked)
      return linked
    }
  })
  // Reserve the destination of every microphone before assigning lanes.
  // An earlier comp must not steal the next instrument's recording track.
  const missing=rows.filter(row=>row===undefined).length
  const vacant=Array.from({length:500},(_,i)=>i).filter(i=>!occupied.has(i)&&!reserved.has(i))
  if(vacant.length<missing)throw new Error('No free Playlist tracks for the selected inserts.'+recover)
  const stride=n>1&&vacant.length>=missing*(n+1)?n+1:1
  let next=0
  for(let i=0;i<rows.length;i++)if(rows[i]===undefined){
    rows[i]=vacant[next]!
    next+=stride
  }
  const group=uid()
  return {
    selected:inputs[0]!.passes[selected]!,tracks:rows,count:n,
    apply(d:Project) {
      const stacks=inputs.map(({route,passes},i)=>{
        const track=rows[i]!
        if(!d.tracks?.[track]&&!occupied.has(track))linkAudioTrack(d,track,route.bus)
        return passes.map(({audio,id,pattern,complete})=>{
          const c=placeAudio(d,audio,{step,track},id,pattern)
          c.insert=route.bus
          const clip=d.clips.at(-1)!
          const pat=d.patterns.at(-1)!
          c.color=pat.color=d.inserts[route.bus]?.color??c.color
          if(plan.region&&complete){
            const length=plan.region.end-plan.region.start
            pat.length=Math.ceil(length)
            pat.notes[0]!.length=clip.length=length
          }
          return clip
        })
      })
      const active:Clip[]=[]
      for(const clips of stacks){
        const live=n===1?clips[0]:arrangeTakes(d,clips,clips[selected])
        if(live){live.group=group;active.push(live)}
      }
      if(d.autoCrossfade)refreshFades(d,[],new Set(active.map(c=>c.id)),new Set())
    },
  }
}

export async function prepareMultitrack(p:Project,file:File,step:number,plan:CapturePlan,signal:AbortSignal,status:(s:string)=>void){
  const routes=plan.routes!
  status('Separating input channels…')
  const files=await splitInputs(file,routes,signal)
  const groups:Group[]=[]
  let size=embeddedBytes(p.channels)
  for(const [i,raw] of files.entries()){
    signal.throwIfAborted()
    const route=routes[i]!
    const takes=await splitTake(raw,plan)
    const passes:Source[]=[]
    for(const [j,take] of takes.entries()){
      status('Preparing input '+(i+1)+' of '+files.length+(takes.length>1?' · Take '+(j+1)+' of '+takes.length:''))
      signal.throwIfAborted()
      const audio=await prepareAudio(take.file)
      if((size+=audio.sample.length)>=235*1024*1024)throw new Error('The recording exceeds the portable project limit.'+recover)
      passes.push({audio,id:uid(),pattern:uid(),complete:take.complete})
    }
    groups.push({route,passes})
  }
  signal.throwIfAborted()
  return routeTakes(p,step,plan,groups)
}
