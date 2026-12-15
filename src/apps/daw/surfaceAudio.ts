import { surfacePorts, surfaceWaiting } from './surface'
import type { Processor } from './fxAudio'
import type { ControllerOutput } from './model'

const name='orion-surface'
const size=16
// A slot can have widely separated output IDs. Allocate only banks that
// contain an active control, keeping the public port numbers stable.
export function surfaceCode(){
  return `
registerProcessor('${name}',class extends AudioWorkletProcessor{
  static get parameterDescriptors(){
    return [{name:'engaged',defaultValue:1,minValue:0,maxValue:1},
      ...Array.from({length:${size}},(_,i)=>({name:'v'+i,defaultValue:-1,minValue:-1,maxValue:1}))]
  }
  constructor(){
    super()
    this.held=new Float32Array(${size}).fill(-1)
    this.keys=Array.from({length:${size}},(_,i)=>'v'+i)
    this.port.onmessage=()=>{this.done=true}
  }
  process(_,out,p){
    if(this.done)return false
    for(let j=0;j<out.length;j++){
      const values=p[this.keys[j]],dest=out[j][0]
      if(values.length===1)dest.fill(values[0])
      else dest.set(values)
    }
    return holdController(out,p.engaged,this.held)
  }
})
`
}

export function surfaceProcessor(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,ready:WeakSet<BaseAudioContext>):Processor{
  const dry=ctx.createGain()
  input.connect(dry).connect(output)
  const nodes=new Map<number,AudioWorkletNode>()
  const meters=new Map<string,AnalyserNode>()
  const data=new Float32Array(128)
  const index=(key:ControllerOutput)=>Number(key.slice(1))%size
  const bank=(key:ControllerOutput)=>nodes.get(Math.floor(Number(key.slice(1))/size))
  const live=!('startRendering' in ctx)
  const sink=live?ctx.createGain():undefined
  if(sink){sink.gain.value=0;sink.connect(ctx.destination)}
  const release=(n:AudioWorkletNode)=>{n.port.postMessage(null);n.disconnect()}
  return {
    update(fx,p,set){
      if(!ready.has(ctx))return
      const active=new Set<number>()
      const keys=surfacePorts(fx)
      for(const key of keys){
        const group=Math.floor(Number(key.slice(1))/size)
        let node=nodes.get(group)
        if(!node){
          node=new AudioWorkletNode(ctx,name,{
            numberOfInputs:0,numberOfOutputs:size,outputChannelCount:Array(size).fill(1),
          })
          nodes.set(group,node)
          if(sink)node.connect(sink,0)
        }
        if(!active.has(group)){
          set(node.parameters.get('engaged')!,Number(fx.enabled),'enabled',v=>Number(v>=.5))
          active.add(group)
        }
        set(node.parameters.get('v'+index(key))!,surfaceWaiting(fx,key)?-1:p(key),key)
      }
      for(const [i,n] of nodes)if(!active.has(i)){release(n);nodes.delete(i)}
      for(const [key,meter] of meters)if(!keys.some(k=>k===key)){meter.disconnect();meters.delete(key)}
    },
    controller:{
      get node(){return nodes.values().next().value!},
      bank,index,
      usable:()=>nodes.size>0,
      read(key){
        const node=bank(key)
        if(!node||!sink)return -1
        let meter=meters.get(key)
        if(!meter){
          meter=ctx.createAnalyser()
          meter.fftSize=data.length
          node.connect(meter,index(key)).connect(sink)
          meters.set(key,meter)
        }
        meter.getFloatTimeDomainData(data)
        return data[data.length-1]!
      },
    },
    dispose(){
      for(const n of nodes.values())release(n)
      for(const m of meters.values())m.disconnect()
      nodes.clear()
      meters.clear()
      dry.disconnect()
      sink?.disconnect()
    },
  }
}
