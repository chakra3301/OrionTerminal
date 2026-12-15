import { curve } from './formatsCurve'
import { ogunUnits, type OgunPatch } from './ogun'

// A change of richness halves the pitch of every partial, with approximately
// twice as many active partials. The map scale is independent of richness.
// Native 440 Hz probes select knot 511/32767 in linear mode at richness 16.
export const ogunCount=(richness:number)=>2**(richness-1)-1
export const ogunRoot=(richness:number)=>2**(7-richness)
export const ogunX=(h:number,log:boolean)=>log?Math.log2(h)/15:(h-1)/32767
export const ogunTime=(v:number)=>Math.max(.012,.011*(751**v-1))

// Monotone sampling visits each knot once, even for a 32k-point resynthesis.
// FL's articulator shape is stored on the right endpoint of a segment.
export function ogunSample(m:number[],count:number,position:(h:number)=>number) {
  const out=new Float32Array(count)
  let j=0
  for(let i=0;i<count;i++) {
    const x=position(i+1)
    while(j<m.length&&m[j]!<=x)j+=4
    if(!j)out[i]=m[1]!
    else if(j>=m.length||m[j+3]===2)out[i]=m[j-3]!
    else {
      const left=m[j-4]!
      const s=(x-left)/(m[j]!-left)
      const weight=!m[j+3]&&!m[j+2]?s:curve(m[j+3]!,m[j+2]!,s)
      out[i]=m[j-3]!+(m[j+1]!-m[j-3]!)*weight
    }
  }
  return out
}

// Positive-frequency complex series. Keeping the real component after the
// inverse transform yields a cycle of all the requested cosine partials.
function cycle(re:Float32Array,im:Float32Array) {
  const n=re.length
  for(let i=1,j=0;i<n;i++) {
    let k=n>>1
    while(j&k){j^=k;k>>=1}
    j|=k
    if(i>=j)continue
    let v=re[i]!;re[i]=re[j]!;re[j]=v
    v=im[i]!;im[i]=im[j]!;im[j]=v
  }
  for(let size=2;size<=n;size*=2) {
    const half=size>>1,c=Math.cos(2*Math.PI/size),s=Math.sin(2*Math.PI/size)
    for(let a=0;a<n;a+=size) {
      let x=1,y=0
      for(let j=a;j<a+half;j++) {
        const k=j+half
        const ar=re[j]!,ai=im[j]!,br=x*re[k]!-y*im[k]!,bi=x*im[k]!+y*re[k]!
        re[j]=ar+br;im[j]=ai+bi;re[k]=ar-br;im[k]=ai-bi
        const next=c*x-s*y
        y=s*x+c*y
        x=next
      }
    }
  }
  return re
}

function weight(seed:number,h:number) {
  if(!seed)return 1
  let n=Math.imul(seed+109,0x7feb352d)^Math.imul(h,0x9e3779b1)
  n=Math.imul(n^(n>>>15),0x846ca68b)
  const r=((n^(n>>>16))>>>0)/4294967296
  return r*r
}

export function ogunCycles(p:OgunPatch,limit=32767) {
  const count=Math.max(0,Math.min(Math.floor(limit),ogunCount(p.richness)))
  const n=2**Math.max(9,Math.ceil(Math.log2(2*(count+1))))
  const maps=p.maps.map(m=>ogunSample(m,count,h=>ogunX(h,p.log)))
  const real=[new Float32Array(n),new Float32Array(n),new Float32Array(n)]
  const imag=real.map(()=>new Float32Array(n))
  const v=(index:number)=>p.values[index]!
  const a=ogunUnits(10,v(10)),b=ogunUnits(11,v(11))
  const tilt=.12+.6*v(3),decay=v(8)*2-1
  const ratio=ogunRoot(p.richness)
  for(let i=0;i<count;i++) {
    const h=i+1
    const mix=(1-v(9))*weight(a,h)+v(9)*weight(b,h)
    const amount=Math.max(maps[0]![i]!,v(5)+(1-v(5))*mix**(.6+v(4)*2))
    const strength=amount/Math.max(1,h*ratio)**tilt
    const phase=2*Math.PI*(weight(137+a+23*b,h)+v(15))
    const x=Math.cos(phase),y=Math.sin(phase)
    const impulse=maps[1]![i]!
    for(let stage=0;stage<3;stage++) {
      const factor=stage?impulse*(.9+.5*decay)*maps[stage+1]![i]!:impulse
      const amp=strength*factor
      real[stage]![h]=x*amp;imag[stage]![h]=y*amp
    }
  }
  let peak=.000001
  for(let i=0;i<real.length;i++) {
    const samples=cycle(real[i]!,imag[i]!)
    for(let t=0;t<n;t++)peak=Math.max(peak,Math.abs(samples[t]!))
  }
  const gain=.42/peak
  for(const row of real)for(let t=0;t<n;t++)row[t]=row[t]!*gain
  return real
}
