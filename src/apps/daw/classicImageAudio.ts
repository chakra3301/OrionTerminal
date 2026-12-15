import type { ClassicNote } from './classicAudio'
import { beepPixels } from './classicImage'
import { imageEngine, sineTable, beepFrames, beepFrequency } from './classicImageDsp'
import { bend } from './expression'
import { granularLoaded, imageName, register } from './granularAudio'

const table=sineTable()
export function playImage(note:ClassicNote):AudioScheduledSourceNode[]{
  const {ctx,patch,start,stop,hz,elapsed,out,motion}=note
  const image=patch.image!
  const trigger={hz,values:patch.values,elapsed}
  if(granularLoaded(ctx)){
    const entry=register(ctx,image)
    let node:AudioWorkletNode
    try{
      node=new AudioWorkletNode(ctx,imageName,{outputChannelCount:[2],channelCount:1,channelCountMode:'explicit',
        processorOptions:{id:entry.id,start,stop,trigger}})
    }catch(e){entry.release();throw e}
    const source=ctx.createConstantSource()
    source.offset.value=0
    if(motion)for(const p of motion){
      if(p===motion[0])source.offset.setValueAtTime(p.cents,start)
      else source.offset.linearRampToValueAtTime(p.cents,start+p.time-motion[0]!.time)
    }
    source.connect(node).connect(out)
    source.addEventListener('ended',()=>{
      entry.release()
      source.disconnect()
      node.disconnect()
      node.port.close()
    },{once:true})
    source.start(start)
    source.stop(stop)
    return [source]
  }
  // Only for browsers with no worklet support. Cap the frame and row work.
  const frames=Math.max(1,Math.min(262144,Math.floor(8000000/image.height),Math.ceil((stop-start)*ctx.sampleRate)))
  const audio=ctx.createBuffer(2,frames,ctx.sampleRate)
  const data={width:image.width,height:image.height,pixels:beepPixels(image)}
  const run=imageEngine(ctx.sampleRate,data,trigger,table,beepFrames,beepFrequency)
  const more=run(audio.getChannelData(0),audio.getChannelData(1),0,frames)
  const source=ctx.createBufferSource()
  source.buffer=audio
  source.loop=more&&patch.values[5]!>=.5&&audio.duration<stop-start
  if(motion)bend(source,motion,start)
  source.connect(out)
  source.start(start);source.stop(stop)
  return [source]
}
