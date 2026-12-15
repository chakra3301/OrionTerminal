import { clamp, type Note } from './model'

// Index only notes in the current view for the duration of a scrub. Internal
// nodes hold the latest release in their subtree, so a held bass note doesn't
// force a scan over every short event above it on each pointer move.
export function scrubIndex(notes:readonly Note[],repeats:readonly Note[],periods:Map<string,number>,
  channel:string|undefined,from:number,to:number) {
  const audible=(n:Note)=>(!channel||channel===n.channel)&&!n.muted&&!n.slide&&n.velocity>0&&
    n.start<=to&&n.start+n.length>from
  const score=notes.filter(n=>audible(n)&&n.start<(periods.get(n.channel)??Infinity)-1e-8)
  for(const n of repeats)if(audible(n))score.push(n)
  score.sort((a,b)=>a.start-b.start)
  let size=1
  while(size<score.length)size*=2
  const ends=new Float64Array(size*2)
  score.forEach((n,i)=>{ends[i+size]=n.start+n.length})
  for(let i=size-1;i;i--)ends[i]=Math.max(ends[i*2]!,ends[i*2+1]!)
  return (time:number,limit=24)=>{
    const hits:Note[]=[]
    function visit(node:number,start:number,count:number) {
      if(hits.length>=limit||start>=score.length||ends[node]!<=time||score[start]!.start>time)return
      if(count===1)hits.push(score[start]!)
      else {
        visit(node*2+1,start+count/2,count/2)
        visit(node*2,start,count/2)
      }
    }
    visit(1,0,size)
    return hits
  }
}

export function scrubVoices(at:ReturnType<typeof scrubIndex>,clock:{time:(step:number)=>number},
  hear:(note:Note,seconds:number,signal:AbortSignal)=>void) {
  const voices=new Map<string,AbortController>()
  function play(step:number) {
    const notes=at(step)
    const next=new Set(notes.map(n=>n.id))
    for(const [id,voice] of voices)if(!next.has(id)){
      voice.abort()
      voices.delete(id)
    }
    for(const n of notes)if(!voices.has(n.id)){
      const voice=new AbortController()
      voices.set(n.id,voice)
      hear(n,clamp(clock.time(n.start+n.length)-clock.time(n.start),.065,2),voice.signal)
    }
  }
  function stop(){
    for(const voice of voices.values())voice.abort()
    voices.clear()
  }
  return {play,stop}
}
