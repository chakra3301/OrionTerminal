import { clamp } from './model'
import { stereoFrame } from './waveFft'
import { onsetCuts } from './waveSlices'
import { warpAt, type Marker } from './waveWarp'
import type { Wave } from './waveData'
import type { AudioJob } from './wavePitch'

// Broad bands follow syllables across differences in pitch and microphone
// level. A packed FFT keeps a hard-panned or antiphase guide audible.
const edges=[180,380,760,1500,3200,7000,Infinity]
const stride=edges.length+2
function* features(wave:Wave,count:number):AudioJob<Float32Array> {
  const fft=stereoFrame(1024)
  const track=new Float32Array((count+1)*stride)
  const levels=new Float32Array(count+1)
  let peak=0
  for(let i=0;i<=count;i++) {
    const powers=fft.analyze(wave,Math.round(i*wave.left.length/count))
    let sum=0,k=0
    for(let band=0;band<edges.length;band++) {
      let energy=0
      const end=edges[band]!*1024/wave.rate
      while(k<end&&k<powers.length)energy+=powers[k++]!
      sum+=energy
      track[i*stride+band+2]=Math.sqrt(energy)
    }
    levels[i]=Math.sqrt(sum)
    peak=Math.max(peak,levels[i]!)
    if(i%8===0)yield i/count
  }
  if(peak<1e-5)throw Error('The source and guide both need audible material.')
  const norm=Math.max(peak*.08,levels.slice().sort()[Math.round(count*.96)]!)
  for(let i=0;i<=count;i++) {
    const level=levels[i]!,offset=i*stride
    const value=clamp(1+Math.log10(level/norm+.00001)*.48,0,1)
    track[offset]=value
    track[offset+1]=value-track[Math.max(0,i-2)*stride]!
    for(let j=2;j<stride;j++)track[offset+j]=track[offset+j]!*value/(level+1e-8)
  }
  return track
}

function distance(x:Float32Array,i:number,y:Float32Array,j:number) {
  i*=stride
  j*=stride
  let cost=3*(x[i]!-y[j]!)**2+1.6*(x[i+1]!-y[j+1]!)**2
  for(let k=2;k<stride;k++)cost+=.52*(x[i+k]!-y[j+k]!)**2
  return cost
}

// Banded dynamic time warping with a linear memory frontier. Each transition
// consumes at least one frame per side, with local stretch bounded to 2:1.
function* match(a:Float32Array,b:Float32Array,n:number,radius:number):AudioJob<[number,number][]> {
  const width=2*radius+1
  const moves=new Uint8Array((n+1)*width)
  let older=new Float64Array(width).fill(Infinity)
  let prev=older.slice(),current=older.slice()
  prev[radius]=0
  for(let i=1;i<=n;i++) {
    current.fill(Infinity)
    for(let j=Math.max(1,i-radius);j<=Math.min(n,i+radius);j++) {
      const k=j-i+radius
      let best=prev[k]!,move=1
      if(k>0&&j>1) {
        const cost=prev[k-1]!+.073+distance(a,i,b,j-1)*.5
        if(cost<best){best=cost;move=2}
      }
      if(k+1<width&&i>1) {
        const cost=older[k+1]!+.073+distance(a,i-1,b,j)*.5
        if(cost<best){best=cost;move=3}
      }
      current[k]=best+distance(a,i,b,j)+.009*((j-i)/radius)**2
      moves[i*width+k]=move
    }
    const reuse=older
    older=prev
    prev=current
    current=reuse
    if(i%8===0)yield i/n
  }
  const route:[number,number][]=[]
  let i=n,j=n
  while(i&&j) {
    route.push([i,j])
    const move=moves[i*width+j-i+radius]!
    i-=move===3?2:1
    j-=move===2?2:1
  }
  route.push([0,0])
  return route.reverse()
}

function simplify(route:Marker[],tolerance:number) {
  const kept=new Set([0,route.length-1])
  const pending:[number,number][]=[[0,route.length-1]]
  while(pending.length) {
    const [first,last]=pending.pop()!
    const a=route[first]!,b=route[last]!
    const rate=(b.out-a.out)/(b.source-a.source)
    let error=tolerance,mid=-1
    for(let k=first+1;k<last;k++) {
      const point=route[k]!
      const delta=Math.abs(point.out-a.out-(point.source-a.source)*rate)
      if(delta>error){error=delta;mid=k}
    }
    if(mid===-1)continue
    kept.add(mid)
    pending.push([first,mid],[mid,last])
  }
  return route.filter((_,i)=>kept.has(i))
}

function refineAttack(wave:Wave,frame:number) {
  // In a legato guide a zero crossing may belong to the preceding vowel.
  // Refine ambiguous markers at the steepest local short-term energy rise.
  const span=Math.round(wave.rate*.002)
  const power=(i:number)=>wave.left[i]!**2+wave.right[i]!**2
  const sum=(i:number)=>{
    let total=0
    for(let j=0;j<span;j++)total+=power(i+j)
    return total
  }
  if(sum(frame-span)<sum(frame)*.01)return frame
  const first=frame-4*span
  let pre=sum(first-span),post=sum(first),peak=0,best=frame
  for(let i=first;i<=frame+4*span;i++) {
    const rise=post-pre
    if(rise>peak){peak=rise;best=i}
    pre+=power(i)-power(i-span)
    post+=power(i+span)-power(i)
  }
  return best
}

function pinAttacks(source:Wave,dest:Wave,path:Marker[],windowMs:number) {
  const attacks=onsetCuts(source,.54,8192),guide=onsetCuts(dest,.54,8192).map(a=>refineAttack(dest,a))
  const x=source.left.length,y=dest.left.length
  const direct=attacks.length===guide.length&&attacks.every((frame,i)=>{
    const gap=frame-(attacks[i-1]??0),other=guide[i]!-(guide[i-1]??0)
    return Math.abs(frame*y/x-guide[i]!)<=windowMs*source.rate*.001&&gap<3*other&&other<3*gap
  })
  const hits:Marker[]=[{source:0,out:0}]
  let j=0
  for(const frame of attacks) {
    const out=warpAt(path,frame)
    while(!direct&&j+1<guide.length&&Math.abs(guide[j+1]!-out)<Math.abs(guide[j]!-out))j++
    const target=guide[j]
    if(target===undefined||!direct&&Math.abs(target-out)>source.rate*.022)continue
    hits.push({source:frame,out:target})
    j++
  }
  hits.push({source:x,out:y})
  if(hits.length===2)return simplify(path,source.rate*.009)
  // A rapidly delivered pair of syllables can exceed the slope bound on
  // the DP frontier. Map it to the two actual attacks, retaining the local
  // path where it agrees, without folding or crossing surrounding markers.
  const groups=hits.map(h=>({...h,mapped:warpAt(path,h.source)}))
  const pinned:Marker[]=[hits[0]!]
  let i=1
  for(let k=1;k<groups.length;k++) {
    const a=groups[k-1]!,b=groups[k]!
    const stretch=(b.out-a.out)/(b.mapped-a.mapped)
    const segment:Marker[]=[a]
    for(;i<path.length&&path[i]!.source<b.source;i++) {
      const m=path[i]!
      if(m.source-a.source<source.rate*.02||b.source-m.source<source.rate*.02||stretch<.6||stretch>1.6)continue
      const out=Math.round(a.out+(m.out-a.mapped)*stretch)
      if(out-a.out>source.rate*.02&&b.out-out>source.rate*.02)segment.push({source:m.source,out})
    }
    segment.push(hits[k]!)
    pinned.push(...simplify(segment,source.rate*.009).slice(1))
  }
  return pinned
}

export function* alignGuide(source:Wave,guide:Wave,windowMs=350):AudioJob<Marker[]> {
  if(source.rate!==guide.rate)throw Error('The guide sample rate must match the source.')
  const rate=source.rate,x=source.left.length,y=guide.left.length
  if(Math.min(x,y)<.12*rate)throw Error('Choose a phrase of at least 120 ms.')
  if(x>2*y||y>2*x)throw Error('Choose a guide between half and twice the source duration.')
  const count=clamp(Math.ceil(Math.max(x,y)/(rate*.01)),16,16000)
  const radius=clamp(Math.round(windowMs*rate*.001*count/y),2,160)
  function* section<T>(job:AudioJob<T>,start:number,amount:number) {
    for(;;) {
      const r=job.next()
      if(r.done)return r.value
      yield start+r.value*amount
    }
  }
  const a=yield* section(features(source,count),0,.3)
  const b=yield* section(features(guide,count),.3,.3)
  const route=yield* section(match(a,b,count,radius),.6,.37)
  const path=route.map(([i,j])=>({source:Math.round(x*i/count),out:Math.round(y*j/count)}))
  yield .98
  return pinAttacks(source,guide,path,windowMs)
}

// Strength interpolates between tempo-only fit and the complete phrase map.
// Both paths are monotonic, so no markers can cross when the knob changes.
export function blendGuide(markers:Marker[],percent:number) {
  const last=markers.at(-1)!
  const weight=clamp(percent/100,0,1)
  return markers.map(({source,out})=>({source,out:Math.round(out*weight+source*last.out/last.source*(1-weight))}))
}
