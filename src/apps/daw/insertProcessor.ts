import { workletUrl } from './workletUrl'
import { eqSection, defaultBands, bandKeys, bandTarget, unpackBand, bandValue } from './insertEq'
import { scheduled, type SetValue } from './audioAutomation'
import { smooth } from './audioNodes'
import { mixerPan } from './levels'
import type { Insert, MixerParameter } from './model'

const id='orion-mixer-strip'
const loaded=new WeakSet<BaseAudioContext>()
const requests=new WeakMap<BaseAudioContext,Promise<void>>()

// Recompute filter coefficients at most once per render quantum. Width
// changes both shelf slopes, which a Web Audio shelving biquad cannot do.
function processorSource() {
  return `
const section=${eqSection.toString()}
class Tone extends AudioWorkletProcessor {
  static get parameterDescriptors(){
    const control=(name,defaultValue,minValue,maxValue,automationRate='k-rate')=>
      ({name,defaultValue,minValue,maxValue,automationRate})
    const list=[control('pan',0,-1,1,'a-rate'),control('separation',0,-1,1,'a-rate'),
      control('invert',0,0,1),control('swap',0,0,1)]
    for(let i=0;i<3;i++){
      const key='eq:'+i+':'
      list.push(control(key+'gain',0,-18,18),control(key+'frequency',1000,10,16000),control(key+'width',.267,0,1))
    }
    return list
  }
  constructor(){
    super()
    this.done=false
    this.port.onmessage=()=>{this.done=true}
    this.bands=[0,1,2].map(i=>({
      gainKey:'eq:'+i+':gain',frequencyKey:'eq:'+i+':frequency',widthKey:'eq:'+i+':width',
      coeff:new Float64Array(5),state:new Float64Array(4),db:0
    }))
  }
  process([input],[output],params){
    if(this.done||!output.length)return false
    const left=output[0],right=output[1]
    if(input.length){
      left.set(input[0])
      right.set(input[1]||input[0])
    }
    for(let j=0;j<3;j++){
      const b=this.bands[j],c=b.coeff,d=b.state
      const g=params[b.gainKey][0],f=params[b.frequencyKey][0],w=params[b.widthKey][0]
      if(!g){
        if(b.db){d.fill(0);b.db=0}
        continue
      }
      if(g!==b.db||f!==b.freq||w!==b.width){
        b.db=g;b.freq=f;b.width=w
        section(j,sampleRate,g,f,w,c)
      }
      for(let side=0;side<2;side++){
        const x=output[side]
        let a=d[side*2],z=d[side*2+1]
        for(let i=0;i<x.length;i++){
          const v=x[i],y=v*c[0]+a
          a=v*c[1]-c[3]*y+z
          z=v*c[2]-c[4]*y
          x[i]=y
        }
        d[side*2]=Math.abs(a)>1e-24&&Math.abs(a)<1e6?a:0
        d[side*2+1]=Math.abs(z)>1e-24&&Math.abs(z)<1e6?z:0
      }
    }
    const pan=params.pan,sep=params.separation
    const swap=params.swap[0]>=.5,sign=params.invert[0]>=.5?-1:1
    let a,b,c,d
    for(let i=0;i<left.length;i++){
      if(i===0||pan.length>1||sep.length>1){
        const p=pan.length===1?pan[0]:pan[i]
        const s=sep.length===1?sep[0]:sep[i]
        const angle=(p+1)*Math.PI/4
        const l=Math.SQRT2*Math.cos(angle),r=Math.SQRT2*Math.sin(angle)
        const width=s>0?(5**s-1)/4:s
        c=sign*l*.5*Math.min(1,Math.max(0,1-r)+width)
        d=sign*r*.5*Math.min(1,Math.max(0,1-l)+width)
        a=sign*l-c;b=sign*r-d
      }
      const l=left[i],r=right[i]
      left[i]=swap?d*l+b*r:a*l+c*r
      right[i]=swap?a*l+c*r:d*l+b*r
    }
    return true
  }
}
registerProcessor('${id}',Tone)
`
}
export function prepareStrip(ctx:BaseAudioContext) {
  if(!ctx.audioWorklet||typeof AudioWorkletNode!=='function')return
  let pending=requests.get(ctx)
  if(!pending) {
    const url=workletUrl(processorSource())
    pending=ctx.audioWorklet.addModule(url).then(()=>{loaded.add(ctx)}).catch(()=>{}).finally(()=>URL.revokeObjectURL(url))
    requests.set(ctx,pending)
  }
  return pending
}

export class StripProcessor {
  private kernel?:AudioWorkletNode
  private filters?:BiquadFilterNode[]
  private insert!:Insert
  private current?:string
  private initial=true
  private bypass?:AudioNode
  constructor(private ctx:BaseAudioContext,private input:AudioNode,private target:AudioNode,
    private splitter:ChannelSplitterNode,private matrix:AudioParam[]) {
    this.input.connect(splitter)
  }
  private kernelSettings(now:number,initial:boolean) {
    const {pan,separation,invert,swap,eq}=this.insert
    const set=(name:string,value:number)=>smooth(this.kernel!.parameters.get(name)!,value,initial,now)
    set('pan',pan)
    set('separation',separation??0)
    set('invert',Number(!!invert))
    set('swap',Number(!!swap))
    const bands=eq??defaultBands()
    for(let i=0;i<3;i++)for(const key of bandKeys)set(bandTarget(i,key),bands[i]![key])
  }
  private enable() {
    if(this.kernel||!loaded.has(this.ctx))return
    const node=new AudioWorkletNode(this.ctx,id,{channelCount:2,channelCountMode:'explicit',outputChannelCount:[2]})
    this.kernel=node
    this.kernelSettings(this.ctx.currentTime,true)
    this.input.disconnect()
    this.bypass?.disconnect()
    this.input.connect(node).connect(this.target)
  }
  update(insert:Insert) {
    this.insert=insert
    const now=this.ctx.currentTime
    const initial=this.initial
    this.initial=false
    const eq=insert.eq
    if(eq?.some(b=>b.gain)&&!this.kernel)this.enable()
    if(this.kernel){this.kernelSettings(now,initial);return}
    const frame=mixerPan(insert.pan,insert.separation,insert.invert,insert.swap)
    this.matrix.forEach((p,i)=>smooth(p,frame[i]!,initial,now))
    if(this.filters){this.fallbackSettings(initial);return}
    if(!eq&&!this.current)return
    const serial=JSON.stringify(eq)
    if(this.current===serial)return
    this.current=serial
    this.input.disconnect()
    this.bypass?.disconnect()
    let node=this.input
    eq?.forEach(({gain,frequency,width},i)=>{
      if(!gain)return
      const b=new Float64Array(5)
      eqSection(i,this.ctx.sampleRate,gain,frequency,width,b)
      node=node.connect(this.ctx.createIIRFilter([b[0]!,b[1]!,b[2]!],[1,b[3]!,b[4]!]))
    })
    node.connect(this.splitter)
    this.bypass=node===this.input?undefined:node
  }

  // Legacy webviews can still automate frequency, gain and peak Q. Their
  // native shelf nodes have a fixed slope for dynamic automation.
  private fallbackSettings(initial:boolean) {
    const eq=this.insert.eq??defaultBands()
    this.filters?.forEach((node,i)=>{
      const b=eq[i]!
      smooth(node.frequency,b.frequency,initial,this.ctx.currentTime)
      smooth(node.gain,b.gain,initial,this.ctx.currentTime)
      smooth(node.Q,.1*1000**b.width,initial,this.ctx.currentTime)
    })
  }
  bindings(key:Exclude<MixerParameter,'volume'>) {
    this.enable()
    const param=this.kernel?.parameters.get(key)
    if(!param)return []
    if(key==='pan'||key==='separation')return [{param,map:(v:number)=>v*2-1}]
    const {field}=unpackBand(key)
    return [{param,map:(v:number)=>bandValue(field,v)}]
  }
  control(key:Exclude<MixerParameter,'volume'>):SetValue {
    if(key!=='pan')this.enable()
    if(key==='pan'||key==='separation') {
      if(this.kernel) {
        const param=this.kernel.parameters.get(key)!
        return (v,t,jump)=>scheduled(param,v*2-1,t,jump)
      }
      return (v,t,jump)=>{
        if(this.kernel) {
          scheduled(this.kernel.parameters.get(key)!,v*2-1,t,jump)
          return
        }
        const {pan,separation,invert,swap}=this.insert
        const frame=mixerPan(key==='pan'?2*v-1:pan,key==='separation'?2*v-1:separation,invert,swap)
        this.matrix.forEach((param,i)=>scheduled(param,frame[i]!,t,jump))
      }
    }
    const {index,field}=unpackBand(key)
    if(this.kernel) {
      const param=this.kernel.parameters.get(key)!
      return (v,t,jump)=>scheduled(param,bandValue(field,v),t,jump)
    }
    if(!this.filters) {
      this.input.disconnect()
      this.bypass?.disconnect()
      let tail=this.input
      this.filters=(['lowshelf','peaking','highshelf'] as const).map(type=>{
        const node=this.ctx.createBiquadFilter()
        node.type=type
        tail=tail.connect(node)
        return node
      })
      tail.connect(this.splitter)
      this.fallbackSettings(true)
    }
    const filter=this.filters[index]!
    const param=filter[field==='width'?'Q':field]
    return (v,t,jump)=>scheduled(param,field==='width'?.1*1000**v:bandValue(field,v),t,jump)
  }
  destroy() {
    this.input.disconnect()
    this.kernel?.port.postMessage('stop')
    this.kernel?.disconnect()
    this.kernel?.port.close()
    this.bypass?.disconnect()
    this.filters?.forEach(node=>node.disconnect())
  }
}
