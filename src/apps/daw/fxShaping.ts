import { workletUrl } from './workletUrl'
import { eqCode, eqReady } from './fxEqAudio'
import { spaceCode,spaceReady } from './fxSpaceAudio'
import { limiterCode,limiterReady } from './fxLimiterAudio'
import type { Processor } from './fxAudio'
import type { Effect } from './model'
import { distortionLevel, enhancerProfiles, fastDist, transferTable, waveMix, wavePre } from './fxShapeMath'
import { makeEnhancer, makeWaveShaper } from './fxShapeDsp'
import { controllerCode, controllerReady } from './controllerAudio'
import { studioCode, studioReady } from './fxStudioAudio'

const id='orion-shaped-audio'
const readyId='orion-render-ready'
const ready=new WeakSet<BaseAudioContext>()
const loading=new WeakMap<BaseAudioContext,Promise<void>>()
export function prepareShaping(ctx:BaseAudioContext) {
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')return Promise.resolve()
  let task=loading.get(ctx)
  if(!task) {
    const url=workletUrl(processorCode(),studioCode(),controllerCode(),eqCode(),spaceCode(),limiterCode())
    task=ctx.audioWorklet.addModule(url).then(()=>{
      for(const set of [ready,studioReady,controllerReady,eqReady,spaceReady,limiterReady])set.add(ctx)
    }).catch(()=>{}).finally(()=>URL.revokeObjectURL(url))
    loading.set(ctx,task)
  }
  return task
}

// WebKit can start the whole offline graph a quantum late if a processor is
// still being constructed, shifting even a parallel dry route. Queue an
// unconnected marker after building the graph. Older WebViews that defer
// construction until rendering starts must remain able to make progress.
export function waitForProcessors(ctx:OfflineAudioContext):Promise<void> {
  if (!ready.has(ctx)) return Promise.resolve()
  return new Promise(resolve=>{
    let marker:AudioWorkletNode|undefined
    const finish=()=>{
      clearTimeout(timer)
      if(marker){
        marker.onprocessorerror=null
        marker.port.onmessage=null
        marker.port.close()
        marker=undefined
      }
      resolve()
    }
    const timer=setTimeout(finish,250)
    try {
      marker=new AudioWorkletNode(ctx,readyId,{numberOfInputs:0,numberOfOutputs:1})
      marker.onprocessorerror=finish
      marker.port.onmessage=finish
    } catch { finish() }
  })
}

function processorCode(){
  return `
const enhance=${makeEnhancer.toString()},shape=${makeWaveShaper.toString()}
const fastShape=${fastDist.toString()}
const fastProcess=(input,output,dry,p)=>{
  for(let i=0;i<output[0].length;i++){
    const drive=p.pre[i]??p.pre[0],mix=p.blend[i]??p.blend[0],gain=p.post[i]??p.post[0]
    const threshold=Math.round(p.threshold[i]??p.threshold[0]),mode=Math.round(p.mode[i]??p.mode[0])
    for(let c=0;c<2;c++){
      const x=(input[c]??input[0])?.[i]??0
      dry[c][i]=x
      output[c][i]=gain*(x+mix*(fastShape(x*drive,threshold,mode)-x))
    }
  }
}
class Shaping extends AudioWorkletProcessor {
  static get parameterDescriptors(){
    return ['pre','blend','post','amount'].map(name=>({
      name,defaultValue:1,minValue:0,maxValue:name==='pre'?4:1,automationRate:'a-rate'
    })).concat([{name:'threshold',defaultValue:5,minValue:1,maxValue:10,automationRate:'a-rate'},
                {name:'mode',defaultValue:0,minValue:0,maxValue:1,automationRate:'a-rate'}])
  }
  constructor({processorOptions}){
    super()
    this.configure(processorOptions)
    this.port.onmessage=({data})=>{
      if(!data){this.done=true;return}
      if(data.profile||data.oversample!==this.spec.oversample)this.configure(data)
      else Object.assign(this.spec,data)
    }
  }
  configure(data){
    this.spec=data
    this.run=data.fast?fastProcess:data.profile?enhance(sampleRate,data.profile,dynamicsKernel):shape(sampleRate,data)
  }
  process([input],[output,dry],params){
    if(this.done)return false
    this.run(input,output,dry,params)
    return true
  }
}
registerProcessor('${id}',Shaping)
registerProcessor('${readyId}',class extends AudioWorkletProcessor {
  constructor(){super();this.port.postMessage(1)}
  process(){return false}
})
`
}

function curveKey(fx:Effect,p:(key:string)=>number){
  return fx.type==='fastdist'?p('threshold')+'/'+p('mode'):JSON.stringify([fx.curve,p('bipolar')])
}

function distortion(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,dry:AudioNode):Processor {
  const pre=ctx.createGain(),blend=ctx.createGain(),neutral=ctx.createGain(),post=ctx.createGain()
  const shape=ctx.createWaveShaper(),dc=ctx.createBiquadFilter()
  dc.type='highpass'
  dc.frequency.value=4
  input.connect(dry)
  input.connect(pre).connect(shape)
  dc.connect(blend)
  blend.connect(post)
  input.connect(neutral).connect(post)
  post.connect(output)
  let key='',filtered:boolean|undefined
  return {update(fx,p,set){
    const fast=fx.type==='fastdist'
    const drive=fast?distortionLevel:wavePre
    const mix=fast?distortionLevel:waveMix
    const clean=(v:number)=>1-mix(v)
    set(pre.gain,drive(p('pre')),'pre',drive)
    set(blend.gain,mix(p('blend')),'blend',mix)
    set(neutral.gain,clean(p('blend')),'blend',clean)
    set(post.gain,distortionLevel(p('post')),'post',distortionLevel)
    const next=curveKey(fx,p)
    if(next!==key){
      shape.curve=transferTable(fx)
      key=next
    }
    const filter=!fast&&!!p('dc')
    if(filter!==filtered){
      if(filtered!==undefined)shape.disconnect()
      shape.connect(filter?dc:blend)
      filtered=filter
    }
    if(!fast)shape.oversample=p('oversample')>1?'4x':p('oversample')?'2x':'none'
  }}
}

// For older WebViews lacking worklets, retain a playable parallel
// compressor with the Web Audio compressor's six milliseconds of lookahead.
function parallel(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,dry:AudioNode):Processor{
  const compressor=ctx.createDynamicsCompressor()
  const delay=ctx.createDelay(.1),wet=ctx.createGain(),direct=ctx.createGain()
  delay.delayTime.value=.006
  input.connect(delay).connect(dry)
  delay.connect(direct).connect(output)
  input.connect(compressor).connect(wet).connect(output)
  return {update(_,p,set){
    const mode=p('mode'),level=[1.35,1.07,1.5,1.23][mode]!
    const mix=(v:number)=>v*level/1000,clean=(v:number)=>1-v/1000
    set(compressor.threshold,[-18,-11,-22,-17][mode]!)
    set(compressor.ratio,[4,6,8,15][mode]!)
    set(compressor.attack,.004)
    set(compressor.release,.12)
    set(wet.gain,mix(p('amount')),'amount',mix)
    set(direct.gain,clean(p('amount')),'amount',clean)
  }}
}

export function shapingProcessor(ctx:BaseAudioContext,type:Effect['type'],input:AudioNode,output:AudioNode,dry:AudioNode):Processor{
  const enhance=type==='soundgoodizer',fast=type==='fastdist'
  if(!ready.has(ctx))return (enhance?parallel:distortion)(ctx,input,output,dry)
  let node:AudioWorkletNode|undefined
  let previous='',curve='',table:Float32Array|undefined
  return {
    update(fx,p,set){
      const spec=fast?{fast}:enhance?{profile:enhancerProfiles[p('mode')]}:
        {oversample:p('oversample'),dc:!!p('dc'),smooth:!!p('smooth'),hq:!!p('hq')}
      const next=enhance||fast?'':curveKey(fx,p)
      const key=enhance?String(p('mode')):JSON.stringify(spec)
      if(!node||previous!==key||curve!==next){
        if(!enhance&&!fast&&curve!==next)table=transferTable(fx)
        const options={...spec,table}
        if(node)node.port.postMessage(options)
        else{
          node=new AudioWorkletNode(ctx,id,{numberOfInputs:1,numberOfOutputs:2,outputChannelCount:[2,2],
            channelCount:2,channelCountMode:'explicit',processorOptions:options})
          input.connect(node)
          node.connect(output,0)
          node.connect(dry,1)
        }
        curve=next
        previous=key
      }
      const bind=(name:string,map:(v:number)=>number)=>set(node!.parameters.get(name)!,map(p(name)),name,map)
      if(enhance)bind('amount',v=>v/1000)
      else{
        if(fast){bind('threshold',v=>v);bind('mode',v=>v)}
        bind('pre',fast?distortionLevel:wavePre)
        bind('blend',fast?distortionLevel:waveMix)
        bind('post',distortionLevel)
      }
    },
    dispose(){
      node?.port.postMessage(null)
      node?.disconnect()
    },
  }
}
