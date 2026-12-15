import { spaceKeys,spaceSpecs,type Space } from './fxSpace'
import { makeChamber,makeStereoEcho } from './fxSpaceDsp'
import { makeSoftClipper,makeCompressor,makeChorus,chorusShape,classicReduction } from './fxClassic'
import type { Processor } from './fxAudio'

export const spaceReady=new WeakSet<BaseAudioContext>()
export function spaceCode(){
  const descriptors=(type:Space)=>spaceKeys[type].map(name=>{
    const spec=spaceSpecs[type][name]
    return {name,defaultValue:spec?.initial??(name==='wetLevel'?128:0),minValue:spec?.min??0,maxValue:spec?.max??160,automationRate:'k-rate'}
  })
  return `
{
function registerSpace(type,factory,descriptors){
  registerProcessor('orion-space-'+type,class extends AudioWorkletProcessor {
    static get parameterDescriptors(){
      return descriptors.concat([{name:'tempo',defaultValue:120,minValue:10,maxValue:522,automationRate:'k-rate'}])
    }
    constructor(){
      super()
      if(type==='compressor')this.meter=new Float32Array(1)
      this.run=factory(sampleRate,this.meter)
      this.port.onmessage=({data})=>{
        if(!data)this.done=true
        else if(this.meter)this.port.postMessage(this.meter[0])
      }
      this.read=key=>this.parameters[key][0]
    }
    process([input],[output],parameters){
      if(this.done)return false
      this.parameters=parameters
      this.run(input,output,this.read,parameters.tempo[0])
      return true
    }
  })
}
registerSpace('delay',${makeStereoEcho.toString()},${JSON.stringify(descriptors('delay'))})
registerSpace('reverb',${makeChamber.toString()},${JSON.stringify(descriptors('reverb'))})
registerSpace('chorus',r=>(${makeChorus.toString()})(r,${chorusShape.toString()}),${JSON.stringify(descriptors('chorus'))})
registerSpace('compressor',(r,m)=>(${makeCompressor.toString()})(r,${classicReduction.toString()},m),${JSON.stringify(descriptors('compressor'))})
registerSpace('clipper',${makeSoftClipper.toString()},${JSON.stringify(descriptors('clipper'))})
}
`
}
export function spaceProcessor(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,type:Space):Processor{
  const node=new AudioWorkletNode(ctx,'orion-space-'+type,{
    numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],
  })
  input.connect(node).connect(output)
  const tempo=node.parameters.get('tempo')!
  let last=0,pending=false,meter=0
  if(type==='compressor')node.port.onmessage=({data})=>{meter=data;pending=false}
  return {
    reduction:type==='compressor'?()=>{
      if(!pending){pending=true;node.port.postMessage(1)}
      return meter
    }:undefined,
    update(_,p,set,bpm){
      for(const key of spaceKeys[type])set(node.parameters.get(key)!,p(key),key)
      if(last!==bpm){set(tempo,bpm);last=bpm}
    },
    timeline(step,at,clock,to){
      if(type!=='delay'&&type!=='reverb')return
      tempo.cancelScheduledValues(at)
      tempo.setValueAtTime(clock?.bpm(step)??last,at)
      if(clock?.dynamic&&to&&to>step){
        const start=clock.time(step),stride=Math.max(.125,(to-step)/65536)
        for(let s=step+stride;s<to;s+=stride)tempo.setValueAtTime(clock.bpm(s),at+clock.time(s)-start)
      }
    },
    dispose(){node.port.onmessage=null;node.port.postMessage(null);node.disconnect()},
  }
}
