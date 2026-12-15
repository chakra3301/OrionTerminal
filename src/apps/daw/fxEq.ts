import type { EqBand } from './fx'

// One shared implementation for the response graph, automation and the
// processor. Each row is b0 b1 b2 a0 a1 a2, with a0 normalized to one.
export function eqSections(type:EqBand['type'],order:number,frequency:number,gain:number,width:number,rate:number){
  const n=Math.abs(order)+1
  const tilt=type==='highshelf'||type==='lowshelf'
  const peak=type==='peaking'
  const sections:number[][]=[]
  if((tilt||peak)&&Math.abs(gain)<1e-7)return sections
  const w=Math.PI*2*Math.min(frequency,rate*.49)/rate
  const c=Math.cos(w),s=Math.sin(w)
  const v=Math.min(1,Math.max(0,width))
  const bw=(.1+4.9*v)*Math.LN2*.5*Math.min(8,w/s)
  const row=(a:number,b:number,c:number,d:number,e:number,f:number)=>{
    sections.push([a/d,b/d,c/d,1,e/d,f/d])
  }
  const bell=(angle:number,db:number)=>{
    const a=10**(db/40)
    const alpha=s*Math.sinh(Math.min(8,angle))
    row(1+alpha*a,-2*c,1-alpha*a,1+alpha/a,-2*c,1-alpha/a)
  }
  // A steep bell is a low-pass shelving prototype mapped onto the band.
  // Factoring the quartic into two real sections keeps the narrowest
  // bandwidths stable and keeps +/- gain settings reciprocal.
  if(peak&&order<0){
    const half=Math.min(8,bw*(n===2?.69:n===3?.637:.63))
    const span=2*Math.sinh(half)
    const k=Math.tan(.5*w)
    const g=10**(gain/(40*n))
    if(n===3)bell(half*1.6,gain/n)
    for(let j=0;j<Math.floor(n/2);j++){
      const damping=n===2?1.723:n===3?1.315:j===0?1.075:1.763
      const spanJ=span*(n===2?1.028:n===3?.894:j===0?.87:1.448)
      const factor=(d:number)=>{
        const a=d*d+4
        const b=Math.sqrt(.5*(a+Math.sqrt(Math.max(0,a*a-4*(d*damping)**2))))
        return [.5*(b+Math.sqrt(Math.max(0,b*b-4))),d*damping/b] as const
      }
      const [high,hq]=factor(spanJ*g),[low,lq]=factor(spanJ/g)
      for(const sign of [1,-1]){
        const x=k*high**sign,y=k*low**sign
        row(1+x*x+x*hq,2*(x*x-1),1+x*x-x*hq,1+y*y+y*lq,2*(y*y-1),1+y*y-y*lq)
      }
    }
    return sections
  }
  const a=10**(gain/(40*n))
  // Cutoff response at the corner is 0.1 to 10 times the nominal
  // resonance, cubic in the inverse width. The steep family offsets each
  // pole pair independently, the gentle family repeats one section.
  const resonance=.1+9.9*(1-v)**3
  const poles=n===2?[.5298,1.4024]:n===3?[.4908,.7651,1.8684]:[.4635,.7346,.8117,2.5278]
  for(let i=0;i<n;i++){
    if(peak){bell(bw,gain/n);continue}
    if(type==='bandpass'||type==='notch'){
      const h=s*Math.sinh(Math.min(8,bw*Math.sqrt(type==='bandpass'?n/2:2/n)))
      if(type==='bandpass')row(h,0,-h,1+h,-2*c,1-h)
      else row(1,-2*c,1,1+h,-2*c,1-h)
      continue
    }
    const scale=order<0?poles[i]!:Math.SQRT1_2
    if(tilt){
      // Width 40124/65536 is the neutral shelf. Fit the control using
      // measured Q around that point, preserving the endpoints exactly.
      const curve=[1.1787,1.07708,.97968,.88512,.79148,.69746,.60033,.4971,.37816]
      const index=Math.min(7,Math.floor(v*8))
      const q=(curve[index]!+(curve[index+1]!-curve[index]!)*(v*8-index))/Math.SQRT1_2
      const root=Math.sqrt(a)*s/(scale*q**(1/n))
      const p=a+1,m=a-1
      if(type==='lowshelf')row(a*(p-m*c+root),2*a*(m-p*c),a*(p-m*c-root),p+m*c+root,-2*(m+p*c),p+m*c-root)
      else row(a*(p+m*c+root),-2*a*(m+p*c),a*(p+m*c-root),p-m*c+root,2*(m-p*c),p-m*c-root)
    }else{
      const alpha=s/(2*scale*resonance**(1/n))
      if(type==='lowpass')row((1-c)/2,1-c,(1-c)/2,1+alpha,-2*c,1-alpha)
      else row((1+c)/2,-1-c,(1+c)/2,1+alpha,-2*c,1-alpha)
    }
  }
  return sections
}
