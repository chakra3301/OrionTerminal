// Pure kernels. Keep each factory self-contained so its source also works
// inside an AudioWorkletGlobalScope, without importing the UI bundle.
import type { enhancerProfiles } from './fxEnhance'
import { makeMaximus } from './fxStudioMax'

export type ShapeConfig={
  table: Float32Array
  oversample: number
  dc: boolean
  hq: boolean
  smooth: boolean
}

export function makeWaveShaper(rate:number,config:ShapeConfig){
  const factor=1<<config.oversample
  // Polyphase half-band interpolation and decimation. The first pair of
  // alternating all-pass branches uses a narrow transition (0.0475),
  // subsequent stages can widen it to 0.18 above the original Nyquist.
  // Coefficients from the elliptic half-band equations. The two paths
  // have identical phase at every setting, including the dry slot blend.
  const base=[.04708879768,.17258268828,.33995010205,.51326716249,.67133602107,.80960153786,.93608508447]
  const upper=[.05337903696,.20558897613,.44371079776,.77747763545]
  function stage(index:number){
    const coefficients=index?upper:base
    function branch(offset:number){
      const z=new Float64Array(coefficients.length)
      return (x:number)=>{
        for(let i=offset;i<coefficients.length;i+=2){
          const a=coefficients[i]!,y=z[i]!+a*x
          z[i]=x-a*y
          x=y
        }
        return x
      }
    }
    const even=branch(0),odd=branch(1)
    function decimator(){
      const even=branch(0),odd=branch(1)
      let carry=0
      return (buffer:Float64Array)=>{
        for(let i=0;i<1<<index;i++){
          buffer[i]=.5*(even(buffer[2*i]!)+carry)
          carry=odd(buffer[2*i+1]!)
        }
      }
    }
    const direct=decimator(),processed=decimator()
    return {
      up(buffer:Float64Array){
        const n=1<<index
        for(let i=n-1;i>=0;i--)buffer[i+n]=buffer[i]!
        for(let i=0;i<n;i++){
          const x=buffer[i+n]!
          buffer[2*i]=even(x)
          buffer[2*i+1]=odd(x)
        }
      },
      down(clean:Float64Array,driven:Float64Array){
        direct(clean)
        processed(driven)
      }
    }
  }
  const smooth=1-Math.exp(-1/(rate*.008))
  const follow=1-Math.pow(1-.03944,44100/rate)
  const reject=1-Math.exp(-.000579091*44100/rate)
  function shape(x:number){
    if(!config.hq&&Math.abs(x)<.000056)x=0
    const f=Math.max(0,Math.min(65536,(x+1)*32768))
    const i=Math.min(65535,Math.floor(f)),a=config.table[i]!
    return a+(config.table[i+1]!-a)*(f-i)
  }
  function channel(){
    const stages=Array.from({length:config.oversample},(_,i)=>stage(i))
    const clean=new Float64Array(factor),driven=new Float64Array(factor),ring=new Float64Array(4)
    let pos=0,dc=0,avg=0
    let pre=0,blend=0,post=0,fresh=true
    return (input:Float32Array|undefined,output:Float32Array,dry:Float32Array,params:Record<string,Float32Array>)=>{
      const P=params.pre!,B=params.blend!,G=params.post!
      for(let j=0;j<output.length;j++){
        const x=input?.[j]??0
        const a=fresh||!config.smooth?1:smooth
        fresh=false
        pre+=a*((P[j]??P[0]!)-pre)
        blend+=a*((B[j]??B[0]!)-blend)
        post+=a*((G[j]??G[0]!)-post)
        let shaped=0
        if(factor===1){
          dry[j]=x
          shaped=shape(x*pre)
        }else{
          clean[0]=x
          for(let s=0;s<stages.length;s++)stages[s]!.up(clean)
          for(let i=0;i<factor;i++)driven[i]=shape(clean[i]!*pre)
          for(let s=stages.length-1;s>=0;s--)stages[s]!.down(clean,driven)
          dry[j]=ring[pos]!
          shaped=ring[pos+1]!
          ring[pos]=clean[0]!
          ring[pos+1]=driven[0]!
          pos^=2
        }
        if(config.dc){
          avg+=(shaped-avg)*follow
          dc+=(avg-dc)*reject
          shaped-=dc
        }
        output[j]=post*(dry[j]!+blend*(shaped-dry[j]!))
      }
    }
  }
  const left=channel(),right=channel()
  return (input:Float32Array[],output:Float32Array[],dry:Float32Array[],params:Record<string,Float32Array>)=>{
    left(input[0],output[0]!,dry[0]!,params)
    right(input[1]??input[0],output[1]!,dry[1]!,params)
  }
}

// Shared dynamics, with the older splitter and per-sample LMH blend.
export function makeEnhancer(rate:number,profile:typeof enhancerProfiles[number],create=makeMaximus){
  const config={values:profile.values,tables:profile.tables,enhancer:true,amount:undefined as Float32Array|undefined}
  const process=create(rate,config)
  const read=(key:string)=>profile.values[key]??0
  return (input:Float32Array[],output:Float32Array[],dry:Float32Array[],params:Record<string,Float32Array>)=>{
    config.amount=params.amount
    process(input,output,read,0,0,dry)
  }
}
