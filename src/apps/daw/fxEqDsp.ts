import type { EqBand } from './fx'
import type { eqSections } from './fxEq'

export type EqLayout={double:boolean; bands:(Pick<EqBand,'type'|'order'>|null)[]}

// One stereo processor shares the two-rate converter across all seven bands.
// For ordinary EQs at the base rate no resampler is touched. Coefficients
// are only recalculated on changed control blocks, never per audio sample.
export function createEqProcessor(rate:number,sections:typeof eqSections,shapes?:EqBand['type'][]){
  const keys=Array.from({length:7},(_,i)=>['frequency'+i,'gain'+i,'width'+i,'filter'+i,'order'+i])
  const bands=keys.map(()=>({type:undefined as EqBand['type']|undefined,order:0,f:0,g:0,w:0,rows:[] as number[][]}))
  const history=[new Float64Array(112),new Float64Array(112)]
  const allpass=[new Float64Array(13),new Float64Array(13)]
  // Complementary half-band polyphase branches. This approximates the
  // measured high quality group delay, including its upper-octave rise.
  const poles=[.08672,.23588,.37840,.57892,.79854,.94890]
  let config:EqLayout|undefined
  let work=new Float64Array(256)
  function setup(layout:EqLayout){
    const changedRate=layout.double!==config?.double
    if(changedRate)for(const line of allpass)line.fill(0)
    config=layout
    for(let i=0;i<7;i++){
      const next=config.bands[i]
      const band=bands[i]!
      if(changedRate||next?.type!==band.type||(next?.order??0)!==band.order){
        band.type=next?.type
        band.order=next?.order??0
        band.rows=[]
        band.f=0
        for(const line of history)line.fill(0,i*16,i*16+16)
      }
    }
  }
  function run(input:Float32Array[],output:Float32Array[],params:Record<string,Float32Array>){
    if(!config||!output[0])return
    const count=output[0].length
    const size=config.double?count*2:count
    if(work.length<size)work=new Float64Array(size)
    for(let i=0;i<7;i++){
      const band=bands[i]!
      const key=keys[i]!
      const shape=config.bands[i]
      const mode=Math.round(params[key[3]!]?.[0]??0)
      const type=shapes?mode?shapes[mode]:undefined:shape?.type
      const order=Math.round(params[key[4]!]?.[0]??shape?.order??0)
      if(type!==band.type||order!==band.order){
        band.type=type
        band.order=order
        band.f=0
        band.rows=[]
        for(const line of history)line.fill(0,i*16,i*16+16)
      }
      if(!type)continue
      const f=params[key[0]!]![0]!,g=params[key[1]!]![0]!,width=params[key[2]!]![0]!
      if(band.f!==f||band.g!==g||band.w!==width){
        band.f=f;band.g=g;band.w=width
        band.rows=sections(type,order,f,g,width,rate*(config.double?2:1))
        if(!band.rows.length)for(const line of history)line.fill(0,i*16,i*16+16)
      }
    }
    for(let ch=0;ch<output.length;ch++){
      const src=input[ch]??input[0],dest=output[ch]!
      const h=history[ch]!,u=allpass[ch]!
      if(config.double){
        for(let j=0;j<count;j++){
          let a=src?.[j]??0,b=a
          for(let k=0;k<6;k+=2){
            const x=u[k]!+poles[k]!*a,y=u[k+1]!+poles[k+1]!*b
            u[k]=a-poles[k]!*x;u[k+1]=b-poles[k+1]!*y
            a=x;b=y
          }
          work[j*2]=a;work[j*2+1]=b
        }
      }else if(src)work.set(src)
      else work.fill(0)
      for(let i=0;i<7;i++){
        const rows=bands[i]!.rows
        for(let k=0;k<rows.length;k++){
          const c=rows[k]!,offset=i*16+k*4
          const b0=c[0]!,b1=c[1]!,b2=c[2]!,a1=c[4]!,a2=c[5]!
          let x1=h[offset]!,x2=h[offset+1]!,y1=h[offset+2]!,y2=h[offset+3]!
          for(let j=0;j<size;j++){
            const x=work[j]!
            const y=b0*x+b1*x1+b2*x2-a1*y1-a2*y2
            work[j]=y
            x2=x1;x1=x;y2=y1;y1=y
          }
          if(!Number.isFinite(y1+y2)||Math.abs(y1)>1e7){
            h.fill(0);u.fill(0);work.fill(0)
          }else{
            h[offset]=x1;h[offset+1]=x2;h[offset+2]=y1;h[offset+3]=y2
          }
        }
      }
      if(config.double){
        let previous=u[12]!
        for(let j=0;j<count;j++){
          let a=work[j*2]!,b=work[j*2+1]!
          for(let k=0;k<6;k+=2){
            const x=u[k+6]!+poles[k]!*a,y=u[k+7]!+poles[k+1]!*b
            u[k+6]=a-poles[k]!*x;u[k+7]=b-poles[k+1]!*y
            a=x;b=y
          }
          dest[j]=(a+previous)*.5
          previous=b
        }
        u[12]=previous
      }else for(let j=0;j<count;j++)dest[j]=work[j]!
    }
  }
  return {setup,run}
}
