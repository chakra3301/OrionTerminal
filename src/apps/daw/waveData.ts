import { clamp } from './model'

export type Samples = Float32Array<ArrayBuffer>
export type Wave = {left:Samples; right:Samples; rate:number}
export type Span = [number,number] // half-open PCM frames
export type Region = {wave:Wave; selection:Span; cuts?:number[]}
export type Operation = 'cut'|'crop'|'trim'|'paste'|'silence'|'insertSilence'|'reverse'|'normalize'|'dc'|
  'fadeIn'|'fadeOut'|'gain'|'swap'|'mono'|'left'|'right'|'invert'|'width'|'declick'|'speed'

// The rack stores embedded 16-bit stereo WAV up to 96 MiB, including its header.
export const maxFrames = Math.floor((96 * 1024 * 1024 - 44)/4)

export const allFrames = (wave:Wave):Span => [0,wave.left.length]
export const regionOf = ({wave,selection}:Region) => selection[0]===selection[1] ? allFrames(wave) : selection
export function sliceWave({wave,selection}:Region):Wave {
  const [a,b]=regionOf({wave,selection})
  if (!a && b===wave.left.length) return wave
  return {left:wave.left.slice(a,b), right:wave.right.slice(a,b), rate:wave.rate}
}

export function peakOf(wave:Wave, [start,end]:Span=allFrames(wave)) {
  let peak=0
  for(let i=start;i<end;i++) peak=Math.max(peak,Math.abs(wave.left[i]!),Math.abs(wave.right[i]!))
  return peak
}

export function audibleSpan(wave:Wave, threshold=.001):Span {
  const active=(i:number)=>Math.abs(wave.left[i]!)>threshold || Math.abs(wave.right[i]!)>threshold
  let a=0, b=wave.left.length
  while(a<b && !active(a))a++
  if (a===b) throw new Error('No audio is above the trim threshold of −60 dB.')
  while(b>a && !active(b-1))b--
  return [a,b]
}

export function zeroCrossing(wave:Wave, frame:number) {
  if (frame<=0 || frame>=wave.left.length) return frame
  let chosen=frame,best=Infinity
  const radius=Math.ceil(wave.rate*.004)
  for (let i=Math.max(1,frame-radius);i<Math.min(frame+radius,wave.left.length);i++) {
    const prev=wave.left[i-1]!, curr=wave.left[i]!
    if (prev*curr>0) continue
    const score=Math.abs(curr)+Math.abs(wave.right[i]!)+Math.abs(frame-i)/radius*.2
    if (score<best) {best=score; chosen=i}
  }
  return chosen
}

function validSize(frames:number) {
  if (frames>maxFrames || frames<1 || !Number.isSafeInteger(frames)) {
    throw new Error('The edited sample exceeds the 96 MiB rack limit. Crop it or choose a shorter selection.')
  }
}

function splice(wave:Wave, [a,b]:Span, insert?:Wave):Region {
  const count=insert?.left.length ?? 0
  const length=Math.max(1,wave.left.length-(b-a)+count)
  validSize(length)
  const merge=(key:'left'|'right')=>{
    const samples=new Float32Array(length)
    samples.set(wave[key].subarray(0,a))
    if (insert) samples.set(insert[key],a)
    samples.set(wave[key].subarray(b),a+count)
    return samples
  }
  return {wave:{left:merge('left'),right:merge('right'),rate:wave.rate}, selection:[a,a+count]}
}

export function modify(region:Region, op:Operation, amount=0, clipboard?:Wave):Region {
  const {wave, selection}=region
  const {rate}=wave
  const [a,b]=regionOf(region)
  const count=b-a
  if (op==='trim' || op==='crop') {
    const bounds=op==='trim' ? audibleSpan(wave) : selection
    const next=sliceWave({wave, selection:bounds})
    return {wave:next,selection:[0,0]}
  }
  if (op==='cut') {
    if(selection[0]===selection[1]) throw new Error('Drag over the section to remove.')
    return splice(wave,selection)
  }
  if (op==='paste') {
    if (!clipboard) throw new Error('Copy or cut some audio first.')
    if (clipboard.rate!==rate) throw new Error('Clipboard and sample rates differ.')
    return splice(wave,selection,clipboard)
  }
  if (op==='insertSilence') {
    const n=Math.round(rate*amount)
    if (n<1) throw new Error('Insert at least one frame of silence.')
    validSize(wave.left.length+n)
    const silence=new Float32Array(n)
    return splice(wave,[selection[0],selection[0]],{left:silence,right:silence,rate})
  }
  if (op==='speed') {
    const factor=2**(amount/12)
    const n=Math.max(1,Math.round(count/factor))
    validSize(wave.left.length-count+n)
    const resample=(data:Samples)=>{
      const samples=new Float32Array(n)
      for(let i=0;i<n;i++) {
        const source=Math.min(a+i*factor,b-1)
        const index=Math.floor(source)
        const t=source-index
        samples[i]=data[index]!*(1-t)+data[Math.min(index+1,b-1)]!*t
      }
      return samples
    }
    return splice(wave,[a,b],{left:resample(wave.left),right:resample(wave.right),rate})
  }

  const left=wave.left.slice(), right=wave.right.slice()
  const result={wave:{left,right,rate},selection}
  if (op==='reverse') {
    left.subarray(a,b).reverse()
    right.subarray(a,b).reverse()
    return result
  }
  const peak=op==='normalize' ? peakOf(wave,[a,b]) : 1
  const gain=op==='gain' ? 10**(amount/20) : op==='normalize' && peak>0 ? .99/peak : 1
  let dcLeft=0,dcRight=0
  if (op==='dc') {
    for(let i=a;i<b;i++) {dcLeft+=left[i]!;dcRight+=right[i]!}
    dcLeft/=count
    dcRight/=count
  }
  const ramp=Math.max(1,Math.min(Math.round(rate*.003),Math.floor(count/2)))
  for(let i=a;i<b;i++) {
    const l=left[i]!, r=right[i]!, mid=(l+r)/2
    switch(op) {
      case 'silence': left[i]=right[i]=0; break
      case 'swap': left[i]=r; right[i]=l; break
      case 'mono': left[i]=right[i]=mid; break
      case 'left': right[i]=l; break
      case 'right': left[i]=r; break
      case 'invert': left[i]=-l; right[i]=-r; break
      case 'width': {
        const side=(l-r)*amount*.5
        left[i]=mid+side; right[i]=mid-side
        break
      }
      case 'dc': left[i]=l-dcLeft; right[i]=r-dcRight; break
      default: {
        const scale=op==='fadeIn' ? (i-a)/Math.max(1,count-1) :
          op==='fadeOut' ? (b-i-1)/Math.max(1,count-1) :
          op==='declick' ? Math.min(i-a,b-i-1,ramp)/ramp : gain
        left[i]=l*scale
        right[i]=r*scale
      }
    }
  }
  return result
}

export function fitView([start,end]:Span,total:number):Span {
  const length=clamp(Math.round(end-start),Math.min(16,total),total)
  const x=clamp(Math.round(start),0,total-length)
  return [x,x+length]
}

export function zoomView([start,end]:Span, factor:number, anchor:number, total:number):Span {
  return fitView([anchor+(start-anchor)/factor,anchor+(end-anchor)/factor],total)
}

export function saveHistory(stack:Region[],current:Region) {
  let bytes=0
  const frames=[current,...stack]
  const seen=new Set<Wave>()
  let n=0
  for (const {wave} of frames) {
    if (!seen.has(wave))bytes+=wave.left.byteLength+wave.right.byteLength
    seen.add(wave)
    if ((bytes>176*1024*1024 && n>0) || n===32) break
    n++
  }
  return frames.slice(0,n)
}
