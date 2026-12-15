import type { Processor, SetParam } from './fxAudio'
import { impulseLength } from './fxImpulse'
import { irWidth, prepareResponse, prepareResponseSteps } from './fxImpulseDsp'
import { faderGain } from './levels'

export { irEqLevel, irWidth } from './fxImpulseDsp'
export const irWet=(x:number)=>(1001**x-1)/1000
function separate(ctx:BaseAudioContext,from:AudioNode,to:AudioNode){
  const split=ctx.createChannelSplitter(2),join=ctx.createChannelMerger(2)
  from.connect(split)
  join.connect(to)
  const matrix=Array.from({length:4},(_,i)=>{
    const node=ctx.createGain()
    split.connect(node,i%2)
    node.connect(join,0,i>>1)
    return node.gain
  })
  const direct=(v:number)=>1-.5*irWidth(v),cross=(v:number)=>.5*irWidth(v)
  return (set:SetParam,key:string,x:number)=>{
    for(const [i,param] of matrix.entries()){
      const f=i===0||i===3?direct:cross
      set(param,f(x),key,f)
    }
  }
}

// A failed or unresolved IR is a true bypass until the user relinks it.
export function convolution(ctx:BaseAudioContext,input:AudioNode,output:AudioNode,bypass?:AudioNode):Processor{
  let latency= -1,compensation:DelayNode|undefined
  function align(frames:number){
    if(!bypass||latency===frames)return
    if(compensation){
      input.disconnect(compensation)
      compensation.disconnect()
      compensation=undefined
    }else if(latency===0)input.disconnect(bypass)
    latency=frames
    if(!frames){input.connect(bypass);return}
    const seconds=frames/ctx.sampleRate
    compensation=ctx.createDelay(seconds+.001)
    compensation.delayTime.value=seconds
    input.connect(compensation).connect(bypass)
  }
  const dry=ctx.createGain(),wet=ctx.createGain(),pre=ctx.createDelay(.51)
  const sum=ctx.createGain(),staging=ctx.createGain()
  const direct=ctx.createGain(),filtered=ctx.createGain()
  const high=ctx.createBiquadFilter(),low=ctx.createBiquadFilter()
  high.type='highpass'
  low.type='lowpass'
  high.Q.value=low.Q.value=-3.0103
  input.connect(dry).connect(output)
  wet.connect(output)
  pre.connect(direct).connect(staging)
  pre.connect(high).connect(low).connect(filtered).connect(staging)
  const before=separate(ctx,input,pre),after=separate(ctx,sum,wet)
  let signature='',pcm:string|undefined,pending:number|undefined
  const nodes:AudioNode[]=[]
  const reset=()=>{
    staging.disconnect()
    for(const node of nodes)node.disconnect()
    nodes.length=0
  }
  return {
    update(fx,p,set){
      const missing=!!fx.impulsePath
      align(missing?0:Math.round(p('irPdc')*ctx.sampleRate/44100))
      set(dry.gain,missing?1:faderGain(p('irDry')),missing?undefined:'irDry',faderGain)
      set(wet.gain,missing?0:irWet(p('irWet')),missing?undefined:'irWet',irWet)
      if(missing){
        window.clearTimeout(pending)
        reset()
        signature=''
        return
      }
      const delay=(v:number)=>Math.round((ctx.sampleRate+1)*v/1000)/ctx.sampleRate
      set(pre.delayTime,delay(p('pre')),'pre',delay)
      before(set,'irIn',p('irIn'))
      after(set,'irOut',p('irOut'))
      set(high.frequency,p('lowCut'),'lowCut')
      const limit=(v:number)=>Math.min(ctx.sampleRate*.49,v)
      set(low.frequency,limit(p('highCut')),'highCut',limit)
      set(direct.gain,p('irFlat'))
      set(filtered.gain,1-p('irFlat'))
      const duration=impulseLength(fx.impulse,p('space'),p('time'))
      const key=JSON.stringify([duration,p('time'),p('space'),p('reverse'),p('irNorm'),p('irPeak'),p('irSelf'),p('irEq'),fx.maps])
      if(signature===key&&pcm===fx.impulse?.pcm)return
      signature=key
      pcm=fx.impulse?.pcm
      const apply=(buffer:AudioBuffer)=>{
        reset()
        const first=ctx.createConvolver()
        first.normalize=false
        first.buffer=buffer
        nodes.push(first)
        staging.connect(first).connect(sum)
      }
      window.clearTimeout(pending)
      const allocate=()=>ctx.createBuffer(2,Math.max(1,Math.round(duration*ctx.sampleRate)),ctx.sampleRate)
      // Keep the previous response audible during a live edit. New edits
      // cancel both the debounce timer and any in-flight transform slices.
      if(nodes.length&&'close' in ctx)pending=window.setTimeout(()=>{
        const buffer=allocate()
        const job=prepareResponseSteps(fx,p,buffer.getChannelData(0),buffer.getChannelData(1),ctx.sampleRate)
        const advance=()=>{
          const end=performance.now()+7
          do{
            if(job.next().done){apply(buffer);return}
          }while(performance.now()<end)
          pending=window.setTimeout(advance,0)
        }
        advance()
      },95)
      else{
        const buffer=allocate()
        prepareResponse(fx,p,buffer.getChannelData(0),buffer.getChannelData(1),ctx.sampleRate)
        apply(buffer)
      }
    },
    dispose(){window.clearTimeout(pending);reset()},
  }
}
