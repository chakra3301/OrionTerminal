import { fmSpaceProcessor } from './fmFxDsp'
import { fmLfoProcessor } from './fmLfoDsp'

// One state variable stage. Each pass updates the low output, computes
// the residual, then integrates the band. The frequency control is
// quantized to 2048 increments before sample-rate compensation.
export function fmStep(position:number,rate:number) {
  const x=Math.min(1,Math.max(0,position))
  const f=.01+Math.round(2048*.99*(26**x-1)/25)/2048
  return Math.min(1,f*44100/rate)
}
export function fmDamping(position:number){
  return 1-.8*Math.max(0,Math.min(1,position))
}
export function fmCoeffs(f:number,q:number,[lp,bp,hp]:number[]){
  const band=(bp??0)*f
  const high=hp??0
  return {
    num:[high+band,(lp??0)*f*f-2*high-band,high],
    den:[1,f*f+q*f-2,1-q*f],
  }
}
export function fmProcess(stages:number,mix:number[],rate:number,step:typeof fmStep,damping:typeof fmDamping){
  const low=new Float64Array(stages*2),band=new Float64Array(stages*2)
  let prev=-1,f=0
  return (input:Float32Array[],output:Float32Array[],cutoff:Float32Array,resonance:Float32Array)=>{
    for(let i=0;i<output[0]!.length;i++){
      const x=cutoff.length===1?cutoff[0]!:cutoff[i]!
      if(x!==prev){prev=x;f=step(x,rate)}
      const q=damping(resonance.length===1?resonance[0]!:resonance[i]!)
      for(let c=0;c<2;c++){
        let sample=input[c]?.[i]??input[0]?.[i]??0
        for(let j=c*stages;j<(c+1)*stages;j++){
          const l=low[j]!+f*band[j]!
          const h=sample-l-q*band[j]!
          const b=band[j]!+f*h
          // Bound runaway feedback if an input contains a pathological
          // audio-rate jump in cutoff. The normal path is fully linear.
          low[j]=Math.min(64,Math.max(-64,l))
          band[j]=Math.min(64,Math.max(-64,b))
          sample=l*mix[0]!+b*mix[1]!+h*mix[2]!
        }
        output[c]![i]=sample
      }
    }
  }
}
export const fmFilterName='orion-fm-filter'
export function fmProcessor(){
  return `
const stateVariable=(${fmProcess.toString()})
const stepFrequency=(${fmStep.toString()})
const damping=(${fmDamping.toString()})
class SpectralFilter extends AudioWorkletProcessor{
  static get parameterDescriptors(){
    return [{name:'cutoff',defaultValue:.5},{name:'resonance',defaultValue:0}]
  }
  constructor(options){
    super()
    const {stages,mix,stop}=options.processorOptions
    this.render=stateVariable(stages,mix,sampleRate,stepFrequency,damping)
    this.stop=Math.ceil(stop*sampleRate)
    this.active=false
  }
  process([input],[output],params){
    if(currentFrame>=this.stop||!output.length)return false
    if(!input.length)return !this.active
    this.active=true
    this.render(input,output,params.cutoff,params.resonance)
    return true
  }
}
registerProcessor('${fmFilterName}',SpectralFilter)
${fmLfoProcessor()}
${fmSpaceProcessor()}
`
}
