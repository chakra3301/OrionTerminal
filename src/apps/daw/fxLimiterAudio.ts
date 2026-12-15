import { controls } from './fx'
import type { Processor } from './fxAudio'
import { limiterKeys } from './fxDynamics'
import { makeDynamicsSpans, makeKnee, makeLimiter } from './fxLimiter'
import { inspectSlot, watchSlot } from './fxStudioScope'
import type { Effect } from './model'

export const limiterReady=new WeakSet<BaseAudioContext>()
const keys=[...limiterKeys,'safety','sidechain']
export function limiterCode(){
  const spec=controls('limiter',.5)
  const descriptors=keys.map(name=>{
    const c=spec[name]!
    return {name,defaultValue:c.initial,minValue:c.min,maxValue:c.max,automationRate:'a-rate'}
  })
  return `
{
const create=${makeLimiter.toString()},curve=${makeKnee.toString()}
registerProcessor('orion-limit',class extends AudioWorkletProcessor {
  static get parameterDescriptors(){return ${JSON.stringify(descriptors)}}
  constructor({processorOptions}){
    super()
    if(processorOptions.live)this.scope=new Float32Array(1601)
    this.run=create(sampleRate,curve(),this.scope)
    this.spans=(${makeDynamicsSpans.toString()})(${JSON.stringify(keys)})
    this.p=name=>this.values[name][this.at]??this.values[name][0]
    this.port.onmessage=({data})=>{
      if(!data)this.done=true
      else if(data.inspect)this.port.postMessage(this.scope)
    }
  }
  process([input,key],[output,dry],values){
    if(this.done)return false
    this.values=values
    const count=output[0].length,marks=this.spans(values,count)
    let start=0
    do{
      this.at=start
      let end=marks?start+1:count
      while(end<count&&!marks[end])end++
      this.run(input,output,this.p,dry,key,start,end)
      start=end
    }while(start<count)
    return true
  }
})
}
`
}

export function limiterProcessor(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,dry:AudioNode):Processor{
  const live=!('startRendering' in ctx)
  const node=new AudioWorkletNode(ctx,'orion-limit',{
    numberOfInputs:2,numberOfOutputs:2,outputChannelCount:[2,2],
    channelCount:2,channelCountMode:'explicit',processorOptions:{live},
  })
  const sidechain=ctx.createGain()
  input.connect(node)
  sidechain.connect(node,0,1)
  node.connect(output,0)
  node.connect(dry,1)
  const register=live?watchSlot(()=>node.port):undefined
  let effect:Effect|undefined
  return {
    sidechain,
    watch(fx){effect=fx;register?.(fx)},
    update(_,p,set){
      for(const key of keys)set(node.parameters.get(key)!,p(key),key)
    },
    reduction(){
      const values=effect&&inspectSlot(effect)
      if(!values)return 0
      let gain=1
      for(let i=1;i<=4;i++){
        const base=1+4*((values[0]!+400-i)%400)
        if(values[base]!>1e-6)gain=Math.min(gain,values[base+2]!)
      }
      return -20*Math.log10(Math.max(.001,gain))
    },
    dispose(){register?.();node.port.postMessage(null);sidechain.disconnect();node.disconnect()},
  }
}
