import { bandsOf,eqWidth,eqShape,eqShapes,type EqBand } from './fx'
import { eqSections } from './fxEq'
import { createEqProcessor,type EqLayout } from './fxEqDsp'
import type { Processor } from './fxAudio'
import type { Effect } from './model'

export const eqReady=new WeakSet<BaseAudioContext>()
const processorId='orion-parametric-eq'

export function eqCode(){
  return `
{
const compute=${eqSections.toString()}
const buildEq=${createEqProcessor.toString()}
class Equalizer extends AudioWorkletProcessor {
  static get parameterDescriptors(){
    return Array.from({length:7},(_,i)=>[
      {name:'frequency'+i,defaultValue:1000,minValue:20,maxValue:20000,automationRate:'k-rate'},
      {name:'gain'+i,defaultValue:0,minValue:-18,maxValue:18,automationRate:'k-rate'},
      {name:'width'+i,defaultValue:.5,minValue:0,maxValue:1,automationRate:'k-rate'},
      {name:'filter'+i,defaultValue:0,minValue:0,maxValue:7,automationRate:'k-rate'},
      {name:'order'+i,defaultValue:0,minValue:-3,maxValue:3,automationRate:'k-rate'}
    ]).flat()
  }
  constructor({processorOptions}){
    super()
    this.eq=buildEq(sampleRate,compute,${JSON.stringify(eqShapes)})
    this.eq.setup(processorOptions)
    this.port.onmessage=({data})=>{
      if(!data)this.done=true
      else this.eq.setup(data)
    }
  }
  process([input],[output],params){
    if(this.done)return false
    this.eq.run(input,output,params)
    return true
  }
}
registerProcessor('${processorId}',Equalizer)
}
`
}

export function parametric(ctx:BaseAudioContext,input:AudioNode,output:AudioNode):Processor {
  let node:AudioWorkletNode|undefined,key=''
  return {
    update(fx,_,set){
      const bands=bandsOf(fx)
      const options:EqLayout={double:!!((fx.eqQuality??0)&1),bands:bands.map(b=>b.enabled?{type:b.type,order:b.order}:null)}
      const signature=JSON.stringify(options)
      if(!node){
        node=new AudioWorkletNode(ctx,processorId,{
          numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:options,
        })
        input.connect(node).connect(output)
      }else if(signature!==key)node.port.postMessage(options)
      key=signature
      for(const [i,band] of bands.entries()){
        const param=(name:string,value:number)=>set(node!.parameters.get(name+i)!,value,name+i)
        param('frequency',band.frequency)
        param('gain',band.gain)
        param('width',eqWidth(band.type).fromQ(band.q)/65536)
        param('filter',eqShape(band))
        param('order',band.order??0)
      }
    },
    dispose(){node?.disconnect();node?.port.postMessage(null);node?.port.close()},
  }
}

type Meter={input:AudioNode; output:AudioNode}
const sources=new WeakMap<Effect,Meter>()
export const eqMeter=(fx:Effect)=>sources.get(fx)

// Lazily attach the selected analyzer only while the editor is visible.
// The input and actual post-slot output may be different from the strip.
export function meterEq(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,processor:Processor){
  if('startRendering' in ctx)return processor
  const source={input,output}
  let current:Effect|undefined
  const release=()=>{
    if(current&&sources.get(current)===source)sources.delete(current)
    current=undefined
  }
  return {...processor,
    watch(fx:Effect){
      if(fx!==current){
        release()
        current=fx
        sources.set(fx,source)
      }
    },
    dispose(){
      release()
      processor.dispose?.()
    },
  }
}

export function compareEq(fx:Effect,mode:'swap'|'copy'):Partial<Effect>{
  const clone=(bands:EqBand[])=>bands.map(b=>({...b}))
  const compare=fx.eqCompare
  const active=compare?.active??'a'
  const bands=clone(bandsOf(fx)),trim=fx.params?.trim??0
  if(mode==='copy')return {eqCompare:{bands,trim,active}}
  return {
    bands:compare?clone(compare.bands):clone(bands),
    params:{...fx.params,trim:compare?.trim??trim},
    eqCompare:{bands,trim,active:active==='a'?'b':'a'},
  }
}
