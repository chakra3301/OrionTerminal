import type { Effect } from './model'
import type { StudioConfig, StudioRun } from './fxStudioDsp'

export type GraphicPoints=NonNullable<Effect['curve']>
export const graphicModes=['Level','Pan','Send']
export const graphicKey=(bank:number,param:number)=>['gain','pan','send'][param]+String(bank)
export const bandHz=(index:number)=>20*2**(index/3)
export function graphicMap(value:(i:number)=>number):GraphicPoints{
  return Array.from({length:31},(_,i)=>({x:i/30,y:Math.max(0,Math.min(1,value(i)*.5)),tension:0,shape:0}))
}
export function graphicTables(maps:Effect['maps']){
  const values=new Float32Array(31*3*9).fill(1)
  const states=new Float32Array(93)
  for(let k=0;k<3;k++){
    const flags=maps?.['state'+k]
    for(let j=0;j<31;j++)states[31*k+j]=2*(flags?.[j]?.y??0)
    for(let bank=0;bank<9;bank++){
      const map=maps?.[graphicKey(bank,k)]
      if(map)for(let j=0;j<31;j++)values[(bank*3+k)*31+j]=2*(map[j]?.y??.5)
    }
  }
  return {values,states}
}

// A one-third-octave bank of parallel, constant-peak-gain biquads.
// Slew edit gains inside the block so painting while playing is click-free.
export function makeEquo(rate:number,config:StudioConfig):StudioRun {
  const lo=new Float64Array(31),li=new Float64Array(31)
  const ro=new Float64Array(31),ri=new Float64Array(31)
  const gl=new Float64Array(31),gr=new Float64Array(31),gs=new Float64Array(31)
  let started=false
  const fader=(x:number)=>(11**(x/128)-1)/10
  const level=(v:number)=>(3**Math.min(2,Math.max(0,v))-1)*.5
  const norm=(v:number)=>Math.min(1,Math.max(0,v))
  // Above one quarter of the sample rate, soften the high-frequency
  // peak and preserve a nonzero Nyquist response. Calibrated with
  // isolated top-band impulses at 44.1 kHz.
  const upper=(u:number,a:number,b:number,c:number,d:number)=>{
    if(u<=.25)return a
    if(u<=.29255)return a+(b-a)*(u-.25)/.04255
    if(u<=.36859)return b+(c-b)*(u-.29255)/.07604
    return c+(d-c)*norm((u-.36859)/.09581)
  }
  return (input,output,p,_tempo,_beat,_dry,_mod,_car,send)=>{
    const values=config.tables.values!,states=config.tables.states!
    const morph=p('morph')/1000
    const base=Math.floor(morph),next=Math.min(7,base+1),fraction=morph-base
    const shift=p('shift')/400,amount=p('blend')/128
    const width=p('width')/100,master=fader(p('volume'))
    const add=p('add'),oversample=p('oversample')
    const sendOnly=p('sendOnly')&&p('sendBus')>=0
    const n=output[0]!.length
    const L=input[0],R=input[1]??L,A=output[0]!,B=output[1]!
    const C=send?.[0],D=send?.[1]
    A.fill(0);B.fill(0);C?.fill(0);D?.fill(0)
    const smooth=started&&p('smooth')?1-Math.exp(-1000/(rate*.18*p('smooth'))):1
    const get=(k:number,j:number)=>{
      const index=k*31+j,mode=states[index]!
      if(mode===1)return k===1?1:0
      const x=Math.max(0,Math.min(30,j-shift)),a=Math.floor(x),b=Math.min(30,a+1)
      const pos=k*31
      const sample=(i:number)=>values[(base+1)*93+pos+i]!*(1-fraction)+values[(next+1)*93+pos+i]!*fraction
      const value=mode===2?values[93+index]!:sample(a)*(1-x+a)+sample(b)*(x-a)
      const main=values[index]!
      return k===1?Math.max(0,Math.min(2,main+amount*(value-1))):level(main)*level(1+amount*(value-1))
    }
    for(let j=0;j<31;j++){
      const volume=get(0,j)*master,pan=get(1,j),aux=get(2,j)
      const left=volume*norm(2-pan),right=volume*norm(pan)
      let gainL=started?gl[j]!:left,gainR=started?gr[j]!:right,gainS=started?gs[j]!:aux
      const fs=rate*(oversample?2:1)
      const normalized=Math.min(.465,20*2**(j/3)/fs)
      const w=2*Math.PI*(normalized<=.25?normalized:upper(normalized,.25,.28736,.35486,.41296))
      const sin=Math.sin(w)
      const alpha=normalized<=.25?sin*Math.sinh(.11552453009*width*w/sin):upper(normalized,.274,.31263,.38862,.47959)*width/1.5
      const k=2*Math.cos(w)/(1+alpha),q=(alpha-1)/(1+alpha)
      const f=alpha/(1+alpha)*Math.SQRT1_2/width*upper(normalized,1,.8835,.8017,.6835)
      const cut=upper(normalized,0,.1815,.2523,.3741)
      let u=lo[j]!,v=li[j]!,r=ro[j]!,s=ri[j]!
      for(let i=0;i<n;i++){
        gainL+=smooth*(left-gainL)
        gainR+=smooth*(right-gainR)
        gainS+=smooth*(aux-gainS)
        const x=(L?.[i]??0)*f,y=(R?.[i]??0)*f
        let l=x+u,h=y+r
        u=v+k*l-cut*x;v=q*l-x*(1-cut)
        r=s+k*h-cut*y;s=q*h-y*(1-cut)
        if(oversample){
          const l2=x+u,h2=y+r
          u=v+k*l2-cut*x;v=q*l2-x*(1-cut)
          r=s+k*h2-cut*y;s=q*h2-y*(1-cut)
          l=(l+l2)*.5;h=(h+h2)*.5
        }
        if(C&&D){
          C[i]=C[i]!+l*gainL*gainS
          D[i]=D[i]!+h*gainR*gainS
        }
        A[i]=A[i]!+l*(gainL-add*master)
        B[i]=B[i]!+h*(gainR-add*master)
      }
      gl[j]=gainL;gr[j]=gainR;gs[j]=gainS
      lo[j]=u;li[j]=v;ro[j]=r;ri[j]=s
    }
    if(add||sendOnly)for(let i=0;i<n;i++){
      A[i]=(sendOnly?0:A[i]!)+(L?.[i]??0)*(sendOnly?1:master)
      B[i]=(sendOnly?0:B[i]!)+(R?.[i]??0)*(sendOnly?1:master)
    }
    started=true
  }
}
