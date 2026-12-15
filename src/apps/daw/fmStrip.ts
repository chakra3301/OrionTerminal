import { granularLoaded } from './granularAudio'
import { fmSpaceName } from './fmFxDsp'
import { defaultFmFx } from './fmFx'
import { scheduled, type SetValue } from './audioAutomation'
import { smooth } from './audioNodes'
import { fmIndex, fmKnobs, fmLive, fmPosition, setFmPosition, type FmParameter } from './fmControl'
import { cloneFm, defaultFm, type FmSettings } from './fm'

type Knot={time:number;value:number;jump:boolean}
type Dynamic={source:ConstantSourceNode;map:(v:number)=>number}

// One shared signal per automated control, even for nine unison voices.
// Changes in graph topology and envelope landmarks apply on the next key.
export class FmStrip {
  private signals=new Map<number,Dynamic>()
  private events=new Map<number,Knot[]>()
  private patch:FmSettings
  private space?:AudioWorkletNode
  private fallback?:GainNode
  private setup=''
  get send(){return this.space??this.fallback}
  constructor(private ctx:BaseAudioContext,s=defaultFm,private output?:AudioNode,bpm=120){
    this.patch=s
    this.setupEffects(s,bpm)
  }
  private stopEffects(){
    if(this.space){
      this.space.port.postMessage(null)
      this.space.disconnect()
      this.space=undefined
    }
    this.fallback?.disconnect()
    this.fallback=undefined
    this.setup=''
  }
  private setupEffects(s:FmSettings,bpm:number){
    if(!this.output)return
    if(!(s.routing?.aux?.some(Boolean)||s.routing?.filters.some(f=>f.aux))){
      if(this.send)this.stopEffects()
      return
    }
    const settings={fx:s.fx??defaultFmFx(),bpm}
    const key=JSON.stringify(settings)
    if(key===this.setup)return
    this.setup=key
    if(this.space)this.space.port.postMessage(settings)
    else if(granularLoaded(this.ctx)){
      this.space=new AudioWorkletNode(this.ctx,fmSpaceName,{outputChannelCount:[2],channelCount:2,
        channelCountMode:'explicit',processorOptions:settings})
      this.space.connect(this.output)
    }else{
      if(!this.fallback){
        this.fallback=this.ctx.createGain()
        this.fallback.connect(this.output)
      }
      const {chorus,delay,reverb}=settings.fx
      this.fallback.gain.value=!chorus.wetOnly?((11**(chorus.dry/128)-1)*.1):
        chorus.wet&&chorus.order||reverb.on&&reverb.level||delay.some(d=>d.on&&d.level)?.65:0
    }
  }
  update(s=defaultFm,bpm=120){
    this.patch=s
    this.setupEffects(s,bpm)
    this.events.clear()
    for(const [id,{source,map}] of this.signals)
      smooth(source.offset,map(fmPosition(s,id)),false,this.ctx.currentTime)
  }
  private signal(id:number) {
    const existing=this.signals.get(id)
    if(existing)return existing
    const map=fmLive(fmKnobs.get(id)!.kind)
    if(!map)return
    const source=this.ctx.createConstantSource()
    source.offset.value=map(fmPosition(this.patch,id))
    source.start()
    const item={source,map}
    this.signals.set(id,item)
    return item
  }
  active(id:number){return this.signals.has(id)}
  connect(id:number,to:AudioParam,scale=1) {
    const src=this.signals.get(id)?.source
    if(!src)return
    if(scale===1){
      src.connect(to)
      return ()=>{if(this.signals.get(id)?.source===src)src.disconnect(to)}
    }
    const gain=this.ctx.createGain()
    gain.gain.value=scale
    src.connect(gain).connect(to)
    return ()=>{if(this.signals.get(id)?.source===src)src.disconnect(gain);gain.disconnect()}
  }
  bindings(key:FmParameter){
    const link=this.signal(fmIndex(key))
    return link?{params:[{param:link.source.offset,map:link.map}]}:{strike:this.control(key)}
  }
  control(key:FmParameter):SetValue {
    const id=fmIndex(key),link=this.signal(id)
    if(link)return (v,t,jump)=>scheduled(link.source.offset,link.map(v),t,jump)
    return (value,time,jump)=>{
      const list=this.events.get(id)??[]
      if(list.length&&list.at(-1)!.time>time)list.length=0
      if(list.length>=65536)throw new Error('Reduce the FM envelope automation density.')
      list.push({value,time,jump})
      this.events.set(id,list)
    }
  }
  snapshot(patch:FmSettings,time:number) {
    let s: FmSettings|undefined
    for(const [id,list] of this.events){
      let lo=0,hi=list.length
      while(lo<hi){
        const mid=(lo+hi)>>>1
        if(list[mid]!.time>time)hi=mid
        else lo=mid+1
      }
      const a=list[lo-1],b=list[lo]
      if(!a)continue
      const value=!b||b.jump?a.value:a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time)
      setFmPosition(s??=cloneFm(patch),id,value)
    }
    return s??patch
  }
  destroy(){
    this.stopEffects()
    for(const {source} of this.signals.values()){source.stop();source.disconnect()}
    this.signals.clear()
    this.events.clear()
  }
}
