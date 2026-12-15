import { compileFormula, evaluateFormula, type Formula } from './formula'
import { controls } from './fx'
import { controllerDecay, controllerPeriod, controllerVolume, controlShape, lfoWave } from './controllerMath'
import type { Processor } from './fxAudio'
import { isPad, type PadKind } from './controllerPad'
import { padTables, padMotion } from './padMotion'
import { mixerOutputs } from './controllerPorts'
import { surfaceCode } from './surfaceAudio'
import { noteProcessor } from './noteControlDsp'
import type { ControllerOutput } from './model'

export const controllerReady=new WeakSet<BaseAudioContext>()
const prefix='orion-controller-'
const outputs:Record<ControllerOutput,number>={x:0,y:1,z:2,sum:0,formula:0,peak:1,lfo:2,note:0,velocity:1,art1:0,art2:1,art3:2,art4:3,art5:4,art6:5,art7:6,art8:7}
export type ControllerNode={
  node:AudioWorkletNode
  bank?:(output:ControllerOutput)=>AudioWorkletNode|undefined
  index:(output:ControllerOutput)=>number
  read:(output:ControllerOutput)=>number
  usable:()=>boolean
}

type ControllerKind='peak'|'formula'|PadKind

// The slot switch freezes each control signal independently. A never-active
// slot emits -1, preserving the destination setting via ControllerBus. Its
// clock and motion continue so re-enabling resumes at the current position.
export function holdController(outputs:Float32Array[][],active:Float32Array,last:Float32Array) {
  for(let index=0;index<outputs.length;index++){
    const out=outputs[index]![0]!
    if(active.length===1){
      if(active[0]!>=.5)last[index]=out[out.length-1]!
      else out.fill(last[index]!)
    }else{
      let value=last[index]!
      for(let i=0;i<out.length;i++){
        if(active[i]!>=.5)value=out[i]!
        else out[i]=value
      }
      last[index]=value
    }
  }
  return true
}

export function controllerCode(){
  const params=(type:ControllerKind)=>Object.entries(controls(type,.5)).map(([name,c])=>({
    name,defaultValue:c.initial,minValue:c.min,maxValue:c.max,automationRate:'k-rate',
  }))
  return `
{
const createNoteProcessor=${noteProcessor.toString()}
registerProcessor('orion-note-controller',class extends AudioWorkletProcessor{
  constructor(options){
    super()
    this.processor=createNoteProcessor(options.processorOptions.patch,sampleRate,options.processorOptions.ppq)
    for(const n of options.processorOptions.score||[])this.processor.push(n)
    this.port.onmessage=({data:d})=>{
      if(!d)this.done=true
      else if(d.strike)this.processor.push(d.strike)
      else if(d.patch)this.processor.update(d.patch)
      else this.processor.up(d.id,d.up)
    }
  }
  process(inputs,outputs){
    if(this.done)return false
    const n=outputs[0][0].length
    for(let i=0;i<n;i++){
      const data=this.processor.frame(currentFrame+i)
      for(let j=0;j<outputs.length;j++)outputs[j][0][i]=data[j]
    }
    return true
  }
})
const evalFormula=${evaluateFormula.toString()}
const curve=${controlShape.toString()}
const period=${controllerPeriod.toString()}
const volume=${controllerVolume.toString()}
const decay=${controllerDecay.toString()}
const wave=${lfoWave.toString()}
const clip=x=>Math.max(0,Math.min(1,x))
// FL's volume destinations interpolate successive tick values, with a
// maximum linear gain delta of 0.001 per frame at 44.1 kHz. This matters
// particularly for saw/square modulation and sharp sidechain attacks.
registerProcessor('${prefix}fader',class extends AudioWorkletProcessor{
  constructor(options){
    super()
    this.tick=options.processorOptions.tick
    this.phase=0
    this.remaining=0
    this.value=undefined
    this.port.onmessage=()=>this.done=true
  }
  process(inputs,outputs){
    if(this.done)return false
    const input=inputs[0][0],out=outputs[0][0],limit=44.1/sampleRate
    if(!input)return true
    let v=this.value??input[0]
    for(let i=0;i<out.length;i++){
      if(this.remaining<=0){
        this.target=input[i]
        this.phase+=this.tick
        this.remaining=Math.max(1,Math.round(this.phase))
        this.phase-=this.remaining
        this.delta=Math.max(-limit,Math.min(limit,(this.target-v)/this.remaining))
      }
      v+=this.delta
      this.remaining--
      out[i]=v
    }
    this.value=v
    return true
  }
})
const common=[
  {name:'clock',defaultValue:0,automationRate:'a-rate'},
  {name:'tempo',defaultValue:120,automationRate:'k-rate'},
  {name:'engaged',defaultValue:1,minValue:0,maxValue:1,automationRate:'a-rate'},
]
const holdController=${holdController.toString()}
${surfaceCode()}
const makePad=${padMotion.toString()}
const padParams=${JSON.stringify({xyctrl:params('xyctrl'),xyzctrl:params('xyzctrl')})}
for(const kind of ['xyctrl','xyzctrl']){
  registerProcessor('${prefix}'+kind,class extends AudioWorkletProcessor{
    static get parameterDescriptors(){return [...common,...padParams[kind]]}
    constructor(options) {
      super()
      this.held=new Float32Array(3).fill(-1)
      this.pad=makePad(kind,sampleRate,options.processorOptions.maps)
      this.port.onmessage=({data})=>{
        if(!data)this.done=true
        else if(data.maps)this.pad.setMaps(data.maps)
      }
    }
    process(inputs,outputs,p) {
      if(this.done)return false
      this.pad.update(p)
      const count=outputs[0][0].length
      for(let i=0;i<count;i++){
        const values=this.pad.frame()
        for(let j=0;j<outputs.length;j++)outputs[j][0][i]=values[j]
      }
      return holdController(outputs,p.engaged,this.held)
    }
  })
}
registerProcessor('${prefix}formula',class extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [...common,...${JSON.stringify(params('formula'))}]}
  constructor(options) {
    super()
    this.held=new Float32Array(1).fill(-1)
    this.ops=options.processorOptions.ops
    this.stack=new Float64Array(196)
    this.now=options.processorOptions.ms
    this.x=this.y=.5
    this.port.onmessage=e=>{
      if(!e.data){this.done=true;return}
      if(e.data.ops)this.ops=e.data.ops
      if(e.data.x!==undefined){this.x=e.data.x;this.y=e.data.y}
    }
  }
  process(inputs,outputs,p){
    if(this.done)return false
    const out=outputs[0][0],clk=p.clock
    for(let i=0;i<out.length;i+=4){
      const time=1000*(currentFrame+i)/sampleRate
      const v=evalFormula(this.ops,this.stack,0,p.a[0],p.b[0],p.c[0],(clk[i]??clk[0])+time*p.tempo[0]/60000,p.tempo[0],this.now+time,this.x,this.y)
      out.fill(v,i,i+4)
    }
    return holdController(outputs,p.engaged,this.held)
  }
})
registerProcessor('${prefix}peak',class extends AudioWorkletProcessor{
  static get parameterDescriptors(){return [...common,{name:'ppq',defaultValue:960,minValue:1,maxValue:65535,automationRate:'k-rate'},...${JSON.stringify(params('peak'))}]}
  constructor(){
    super()
    this.held=new Float32Array(3).fill(-1)
    this.envelope=0
    this.phase=0
    this.started=false
    this.port.onmessage=e=>{if(!e.data)this.done=true}
  }
  process(inputs,outputs,p){
    if(this.done)return false
    const ch=inputs[0],l=ch[0],r=ch[1]
    const sum=outputs[0][0],pk=outputs[1][0],lfo=outputs[2][0]
    const clk=p.clock,ppq=p.ppq[0],span=period(p.speed[0],ppq),offset=p.phase[0]
    const speed=decay(p.decay[0],p.tempo[0])/sampleRate,shape=Math.round(p.shape[0])
    const a=volume(p.peakAmount[0]*.5)*2,b=volume(p.lfoAmount[0])
    const t=p.peakTension[0],s=p.lfoTension[0],base=p.peakBase[0],bias=p.lfoBase[0]
    for(let i=0;i<sum.length;i++){
      const v=Math.max(Math.abs(l?.[i]??0),Math.abs(r?.[i]??0))
      this.envelope=Math.max(v,this.envelope-speed)
      const beat=(clk[i]??clk[0])+(currentFrame+i)*p.tempo[0]/(60*sampleRate)
      const u=Math.round(beat*ppq)/ppq
      if(!this.started||Math.abs(u-this.last)>Math.max(.05,1.01/ppq))this.phase=u/span
      else this.phase+=(u-this.last)/span
      this.last=u
      this.started=true
      const value=wave(this.phase+offset,shape)
      const peak=base+Math.sign(a)*curve(clip(Math.abs(a)*this.envelope),t)
      const osc=bias+b*curve(value,s)
      const combined=clip(peak+osc)
      if(p.ramp[0]>.5){
        const f=Math.min(1,500/sampleRate)
        this.prev=(this.prev??combined)+f*(combined-(this.prev??combined))
        this.pk=(this.pk??peak)+f*(peak-(this.pk??peak))
        this.lf=(this.lf??osc)+f*(osc-(this.lf??osc))
        sum[i]=this.prev;pk[i]=clip(this.pk);lfo[i]=clip(this.lf)
      }else{sum[i]=combined;pk[i]=clip(peak);lfo[i]=clip(osc)}
    }
    return holdController(outputs,p.engaged,this.held)
  }
})
}
`
}

// Keep the control tap separate from the pass-through. Muting the source
// should silence its audio while the envelope still reaches the destination.
export function controllerProcessor(ctx:BaseAudioContext,type:ControllerKind,input:AudioNode,output:AudioNode):Processor {
  const thru=ctx.createGain()
  input.connect(thru).connect(output)
  let node:AudioWorkletNode|undefined
  let sink:GainNode|undefined
  let enabled=false
  const count=mixerOutputs({type}).length
  let tempo=120
  let previous:string|undefined
  let mouse:((e:PointerEvent)=>void)|undefined
  const meters=new Map<number,AnalyserNode>()
  const data=new Float32Array(128)
  const offline='startRendering' in ctx
  const spec=Object.keys(controls(type,.5))
  const ret:Processor={
    update(fx,p,set,bpm) {
      if(type==='peak')set(thru.gain,p('mute')===1?0:1)
      const formula=fx.formula??'a+b+c'
      if(!controllerReady.has(ctx))return
      let ops:Formula|undefined
      if(type==='formula'&&formula!==previous){
        try{ops=compileFormula(formula||'0');enabled=true}
        catch{ops=compileFormula('0');enabled=false}
        if(mouse){window.removeEventListener('pointermove',mouse);mouse=undefined}
        if(!offline&&ops.some(op=>op.name==='mousex'||op.name==='mousey')){
          mouse=e=>node?.port.postMessage({x:e.clientX/Math.max(1,window.innerWidth),y:e.clientY/Math.max(1,window.innerHeight)})
          window.addEventListener('pointermove',mouse,{passive:true})
        }
        node?.port.postMessage({ops})
        previous=formula
      }
      if(isPad(type)){
        const state=fx.pad?.kind==='xyzctrl'?JSON.stringify(fx.pad.maps):''
        if(node&&previous!==state)node.port.postMessage({maps:padTables(fx.pad)})
        previous=state
        enabled=true
      }
      if(!node) {
        node=new AudioWorkletNode(ctx,prefix+type,{
          numberOfInputs:type==='peak'?1:0,numberOfOutputs:count,
          outputChannelCount:Array(count).fill(1),channelCountMode:'explicit',channelCount:2,
          processorOptions:{ops,maps:padTables(fx.pad),ms:Date.now()-ctx.currentTime*1000},
        })
        if(type==='peak'){input.connect(node);enabled=true}
        if(!offline){
          sink=ctx.createGain()
          sink.gain.value=0
          node.connect(sink,0).connect(ctx.destination)
        }
        ret.controller={
          node,usable:()=>enabled,index:key=>outputs[key]??0,
          read(output){
            const index=outputs[output]
            if(!node||index===undefined||index>=node.numberOfOutputs||!enabled)return 0
            let meter=meters.get(index)
            if(!meter){
              meter=ctx.createAnalyser()
              meter.fftSize=data.length
              node.connect(meter,index)
              if(sink)meter.connect(sink)
              meters.set(index,meter)
            }
            meter.getFloatTimeDomainData(data)
            return data[data.length-1]!
          },
        }
      }
      tempo=bpm
      set(node.parameters.get('engaged')!,Number(fx.enabled),'enabled',v=>Number(v>=.5))
      for(const key of spec)set(node.parameters.get(key)!,p(key),key)
      set(node.parameters.get('tempo')!,tempo)
    },
    timeline(step,at,map,to){
      if(!node)return
      const clock=node.parameters.get('clock')!,speed=node.parameters.get('tempo')!
      const base=map?.time(step)??0
      const seconds=(pos:number)=>at+(map?map.time(pos)-base:(pos-step)*15/tempo)
      speed.cancelScheduledValues(at)
      clock.cancelScheduledValues(at)
      const set=(pos:number,t:number)=>{
        const rate=map?.bpm(pos)??tempo
        speed.setValueAtTime(rate,t)
        clock.setValueAtTime(pos/4-t*rate/60,t)
      }
      set(step,at)
      if(to===undefined||to<=step)return
      if(map?.dynamic){
        const stride=Math.max(.125,(to-step)/65536)
        for(let pos=step+stride;pos<to;pos+=stride){
          const t=seconds(pos)
          set(pos,t)
        }
      }
      if(map?.dynamic)set(to,seconds(to))
    },
    dispose(){
      if(mouse)window.removeEventListener('pointermove',mouse)
      node?.port.postMessage(null)
      node?.disconnect()
      sink?.disconnect()
      for(const meter of meters.values())meter.disconnect()
      meters.clear()
      thru.disconnect()
    },
  }
  return ret
}
