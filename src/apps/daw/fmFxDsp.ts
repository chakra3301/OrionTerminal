import type { FmFx } from './fmFx'
import { chorusGeometry, makeFlangus } from './fxStudioDsp'
import { makeChamber } from './fxSpaceDsp'

// Each channel owns one effects return, shared across all keys and unison
// voices. Allocate only the enabled delay lines and only their actual span.
export function makeFmSpace(rate:number,fx:FmFx,bpm:number,chorusFactory=makeFlangus,geometry=chorusGeometry,roomFactory=makeChamber) {
  const {chorus:c,reverb:r}=fx
  const nearest=(n:number)=>Math.floor(n+.5-1e-8)
  const gain=(n:number)=>Math.sign(n)*(11**(Math.abs(n)/128)-1)*.1
  const pair=(size:number)=>[new Float32Array(size),new Float32Array(size)] as const
  let frame=0,idle=0,hold=Math.ceil(rate*(r.on&&r.level?4:.2))
  function start(){
    const chorus=c.order&&c.wet?chorusFactory(rate,geometry,frame):undefined
    const chorusValue=(key:string)=>key==='wet'?128:key==='dry'?0:c[key as keyof typeof c]
    const chorusLevel=c.wet/128,dry=c.wetOnly?0:gain(c.dry)
    const room=r.on&&r.level?roomFactory(rate):undefined
    const roomValues:Record<string,number>={rSize:r.size,rDecay:r.decay,rBass:100,
      rCross:[170,300,500,760,1100][r.color]!,rWidth:0,rDiffusion:r.diffusion,rDamp:r.damping,
      rHigh:r.high,rLow:r.low,wetLevel:256,rPre:r.pre}
    const roomValue=(key:string)=>roomValues[key]??0
    const echoes=fx.delay.filter(d=>d.on&&d.level).map(d=>{
      const span=nearest(rate*d.time*60/(192*(d.sync?bpm:120)))
      const length=Math.min(480000,Math.max(1,span))
      const shift=nearest(.0005*rate*(1001**(Math.abs(d.offset)/512)-1))
      hold=Math.max(hold,length+shift+Math.ceil(rate*.2))
      return {samples:pair(length),offset:new Float32Array(shift),left:d.offset<0,index:0,head:0,mode:d.mode,
        mix:gain(d.level),feedback:d.feedback/128}
    })
    let buffer:Float32Array[]=[],reverbed:Float32Array[]=[]
    return (input:Float32Array[],output:Float32Array[])=>{
      const left=output[0]!,right=output[1]!,n=left.length
      if(buffer[0]?.length!==n){
        buffer=[...pair(n)]
        if(room)reverbed=[...pair(n)]
      }
      if(chorus)chorus(input,buffer,chorusValue,bpm,0)
      const l=input[0],r=input[1]??l
      const a=buffer[0]!,b=buffer[1]!
      for(let i=0;i<n;i++){
        const v=l?.[i]??0,w=r?.[i]??0
        const x=chorus?a[i]!*chorusLevel:0,y=chorus?b[i]!*chorusLevel:0
        left[i]=x+dry*(v+x)
        right[i]=y+dry*(w+y)
        a[i]=v+x
        b[i]=w+y
      }
      for(const echo of echoes){
        const {samples:[u,v],mode,mix,feedback,offset}=echo
        let k=echo.index,j=echo.head
        for(let i=0;i<n;i++){
          let x=u[k]!,y=v[k]!
          u[k]=Math.min(4,Math.max(-4,(mode?b[i]!:a[i]!)+(mode===2?y:x)*feedback))
          v[k]=Math.min(4,Math.max(-4,(mode?a[i]!:b[i]!)+(mode===2?x:y)*feedback))
          if(++k===u.length)k=0
          if(offset.length){
            const old=offset[j]!
            if(echo.left){offset[j]=x;x=old}
            else {offset[j]=y;y=old}
            if(++j===offset.length)j=0
          }
          left[i]=left[i]!+mix*x
          right[i]=right[i]!+mix*y
        }
        echo.index=k
        echo.head=j
      }
      if(room){
        room(buffer,reverbed,roomValue,bpm)
        const volume=fx.reverb.level/256
        for(let i=0;i<n;i++){
          left[i]=left[i]!+volume*reverbed[0]![i]!
          right[i]=right[i]!+volume*reverbed[1]![i]!
        }
      }
    }
  }

  // A preset showcase can contain hundreds of channels with auxiliary
  // sends but only a handful sounding at a time. Worklet inputs are
  // either empty or explicit stereo zeros until that first key arrives.
  let run:ReturnType<typeof start>|undefined
  function audible(signal:Float32Array[],floor:number){
    for(const channel of signal)for(let i=0;i<channel.length;i++)
      if(Math.abs(channel[i]!)>floor)return true
    return false
  }
  return (input:Float32Array[],output:Float32Array[])=>{
    const n=output[0]!.length
    const hit=audible(input,0)
    if(!run&&hit)run=start()
    if(run){
      run(input,output)
      // Wait longer than any single delayed return. In particular a
      // silent gap before the first echo must never cancel the echo.
      idle=hit||audible(output,1e-8)?0:idle+n
      if(idle>=hold){run=undefined;idle=0}
    }else{
      output[0]!.fill(0)
      output[1]!.fill(0)
    }
    frame+=n
  }
}

// A ring connection on the diagonal depends on the previous *sample*.
// A cycle of ordinary GainNodes would wait one full render quantum.
export function selfRing(depth:number){
  const bias=1-Math.abs(depth)
  let last=0
  return (input:Float32Array,out:Float32Array)=>{
    for(let i=0;i<out.length;i++){
      const v=input[i]!*(bias+depth*last)
      out[i]=v
      last=Math.max(-1,Math.min(1,v))
    }
  }
}
export const fmRingName='orion-fm-ring'
export const fmSpaceName='orion-fm-effects'
export function fmSpaceProcessor(){
  return `
class OperatorRing extends AudioWorkletProcessor{
  constructor(options){
    super()
    this.run=(${selfRing.toString()})(options.processorOptions.depth)
    this.stop=Math.ceil(options.processorOptions.stop*sampleRate)
    this.playing=false
  }
  process([input],[output]){
    if(currentFrame>=this.stop||!output.length)return false
    if(!input.length)return !this.playing
    this.playing=true
    this.run(input[0],output[0])
    return true
  }
}
registerProcessor('${fmRingName}',OperatorRing)
class OperatorSpace extends AudioWorkletProcessor{
  constructor(options){
    super()
    this.set(options.processorOptions)
    this.port.onmessage=e=>this.set(e.data)
  }
  set(settings){
    this.run=settings&&(${makeFmSpace.toString()})(sampleRate,settings.fx,settings.bpm,
      (${makeFlangus.toString()}),(${chorusGeometry.toString()}),(${makeChamber.toString()}))
  }
  process([input],[output]){
    if(!this.run||output.length<2)return false
    this.run(input,output)
    return true
  }
}
registerProcessor('${fmSpaceName}',OperatorSpace)
`
}
