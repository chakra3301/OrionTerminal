// Sweep a bipolar triangle. Skew shifts the peaks and pulse width
// lengthens the plateau of one polarity. The curve is exponential in
// both directions. Native sweeps place the bend at about 7.4 halfway.
export function fmLfoValue(t:number,shape:number,skew:number,pulse:number){
  if(Math.abs(pulse)>=1){skew=Math.sign(pulse);pulse=0}
  const width=1-Math.abs(pulse)
  const up=.25*(1+skew)*width
  const down=.25*(1-skew)*width
  const center=.5+.5*pulse
  let v=t<up?t/up:t>1-up?(t-1)/up:
    t<center-down?1:t>=center+down?-1:(center-t)/down
  if(shape&&v&&Math.abs(v)<1){
    const k=2.13*(20**Math.abs(shape)-1),x=Math.abs(v)
    const w=shape<0?Math.expm1(k*x):Math.expm1(k*(1-x))
    if(k>1e-8)v=Math.sign(v)*(shape<0?w/Math.expm1(k):1-w/Math.expm1(k))
  }
  return v
}
export const fmOscName='orion-fm-lfo'
export function fmLfoProcessor(){
  return `
const lfoValue=(${fmLfoValue.toString()})
class FmLfo extends AudioWorkletProcessor{
  static get parameterDescriptors(){
    return ['frequency','shape','skew','pulse'].map(name=>({name,defaultValue:0}))
  }
  constructor(options){
    super()
    const {start,phase,stop}=options.processorOptions
    this.start=Math.round(start*sampleRate)
    this.phase=phase
    this.stop=Math.ceil(stop*sampleRate)
    this.port.onmessage=()=>{this.stop=0}
  }
  process(_inputs,[output],{frequency,shape,skew,pulse}){
    if(currentFrame>=this.stop||!output.length)return false
    const channel=output[0]
    for(let i=Math.max(0,this.start-currentFrame);i<channel.length&&currentFrame+i<this.stop;i++){
      const s=shape[shape.length===1?0:i]
      const a=skew[skew.length===1?0:i]
      const w=pulse[pulse.length===1?0:i]
      channel[i]=lfoValue(this.phase,Math.min(1,Math.max(-1,s)),Math.min(1,Math.max(-1,a)),Math.min(1,Math.max(-1,w)))
      this.phase+=(frequency[frequency.length===1?0:i]||0)/sampleRate
      this.phase-=Math.floor(this.phase)
    }
    return true
  }
}
registerProcessor('${fmOscName}',FmLfo)
`
}
