// Waveform-similarity overlap-add. Both stereo channels use the same
// splice, chosen by joint correlation over the overlap. The search
// follows absolute output time so individual offsets never accumulate drift.
export function* stretchFrames(input:Float32Array[],output:Float32Array[],rate:number) {
  const length=input[0]!.length
  const size=output[0]!.length
  if(!length || !size)return
  if(length===size) {
    output.forEach((out,i)=>out.set(input[i]!))
    return
  }
  const hop=Math.max(1,Math.min(Math.floor(length/3),Math.round(rate*.026)))
  const overlap=Math.max(1,Math.min(hop,Math.round(rate*.012)))
  const radius=Math.min(Math.floor(length/4),Math.round(rate*.009))
  const stride=Math.max(1,Math.round(rate/11025))
  const blend=new Float32Array(overlap)
  for(let i=0;i<overlap;i++)blend[i]=.5-.5*Math.cos(Math.PI*(i+.5)/overlap)

  function locate(pos:number,preferred:number) {
    const center=Math.min(Math.max(0,preferred),Math.max(0,length-hop-overlap))
    if(radius===0)return center
    let energy=0
    for(let ch=0;ch<output.length;ch++){
      const target=output[ch]!
      let sum=0
      for(let k=0;k<overlap;k+=stride)sum+=target[pos+k]!**2
      energy+=sum
    }
    if(energy<1e-12)return center
    let best=center,similarity=-Infinity
    const low=Math.max(0,center-radius)
    const high=Math.min(length-hop-overlap,center+radius)
    function search(from:number,to:number,step:number) {
      for(let x=from;x<=to;x+=step) {
        let cross=0,other=0
        // Sum inner products, never the audio itself. A mono sum cancels
        // anti-phase material, while selecting a single loud channel can
        // repeatedly splice a quieter stereo tone at unrelated phases.
        for(let ch=0;ch<output.length;ch++) {
          const source=input[ch]!,target=output[ch]!
          for(let k=0;k<overlap;k+=stride) {
            const s=source[x+k]!
            cross+=s*target[pos+k]!
            other+=s*s
          }
        }
        // Prefer near-equal levels, with a small penalty for displacing
        // transients from the tempo grid when the matching scores are close.
        const score=2*cross/(energy+other)-.07*((x-center)/radius)**2
        if(score>similarity){best=x;similarity=score}
      }
    }
    search(low,high,stride)
    if(stride>1)search(Math.max(low,best-stride),Math.min(high,best+stride),1)
    return best
  }

  if(length<8) {
    output.forEach((out,ch)=>{
      for(let i=0;i<size;i++)out[i]=input[ch]![i%length]!
    })
    return
  }
  for(let pos=0;pos<size;pos+=hop) {
    if(pos>0 && size-pos<=overlap)break
    const sourceIndex=pos?locate(pos,Math.round(pos*length/size)):0
    const end=Math.min(hop+overlap,size-pos)
    for(let ch=0;ch<output.length;ch++) {
      const out=output[ch]!,source=input[ch]!
      const n=pos===0?0:Math.min(overlap,end)
      for(let i=0;i<n;i++)out[pos+i]=out[pos+i]!*(1-blend[i]!)+source[sourceIndex+i]!*blend[i]!
      out.set(source.subarray(sourceIndex+n,sourceIndex+end),pos+n)
    }
    yield
  }
}

type Task = {
  source:AudioBuffer; key:string; result?:AudioBuffer; promise?:Promise<boolean>; bytes:number
}

export class StretchCache {
  private entries=new Map<string,Task>()
  constructor(private ctx:BaseAudioContext) {}

  prune(ids:Set<string>) {
    for(const id of this.entries.keys())if(!ids.has(id))this.entries.delete(id)
  }

  current(id:string) {return this.entries.get(id)?.result}

  async prepare(id:string,source:AudioBuffer,first:number,last:number,ratio:number) {
    const frames=Math.max(1,Math.round(ratio*(last-first)))
    const old=this.entries.get(id)
    if(frames===last-first)return this.entries.delete(id)
    const key=first+':'+last+':'+frames
    if(old && old.source===source && old.key===key) {
      if(old.promise)await old.promise
      return false
    }
    const bytes=frames*source.numberOfChannels*Float32Array.BYTES_PER_ELEMENT
    let total=bytes
    for(const item of this.entries.values())if(item!==old)total+=item.bytes
    if(total>256*1024*1024)throw new Error('Stretched audio exceeds 256 MiB. Trim samples, reduce pitch or use Resample.')
    const task:Task={source,key,bytes}
    this.entries.set(id,task)
    const render=async()=>{
      // Let fast knob movements coalesce before reserving large PCM buffers.
      if(old)await new Promise<void>(resolve=>setTimeout(resolve,35))
      if(this.entries.get(id)!==task)return false
      const audio=this.ctx.createBuffer(source.numberOfChannels,frames,source.sampleRate)
      const inputs=Array.from({length:source.numberOfChannels},(_,i)=>source.getChannelData(i).subarray(first,last))
      const outputs=inputs.map((_,i)=>audio.getChannelData(i))
      let deadline=performance.now()+8
      for(const _ of stretchFrames(inputs,outputs,source.sampleRate)){
        if(performance.now()<deadline)continue
        // Yield between chunks so longer clips do not block the UI or clock.
        await new Promise<void>(resolve=>setTimeout(resolve,0))
        if(this.entries.get(id)!==task)return false
        deadline=performance.now()+8
      }
      task.result=audio
      return true
    }
    task.promise=render()
    try {return await task.promise}
    catch(error) {
      if(this.entries.get(id)===task)this.entries.delete(id)
      throw error
    } finally {task.promise=undefined}
  }
}
