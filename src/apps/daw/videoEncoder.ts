import { movieRate, videoFile, type Packet } from './videoFile'

const reserve=2048
const aacBitrate=192000
const delay=2112
const step=1024
const next=()=>new Promise<void>(r=>setTimeout(r,0))
const stamp=(index:number,rate:number)=>Math.round(index*1e6/rate)
type Config={width:number;height:number;fps:number;bitrate:number;signal:AbortSignal}
type AudioSource={left:Float32Array;right:Float32Array}

export function movieSupported(){
  return typeof VideoEncoder!=='undefined'&&typeof AudioEncoder!=='undefined'&&
    typeof VideoFrame!=='undefined'&&typeof AudioData!=='undefined'
}
export async function encodeMovie(config:Config,mix:AudioSource,draw:(seconds:number)=>Promise<HTMLCanvasElement>,progress:(n:number)=>void){
  if(!movieSupported())throw Error('This browser has no H.264 and AAC encoders. Open the desktop app or a supported browser.')
  const {width,height,bitrate,signal}=config
  const fps=Math.min(60,config.fps)
  const vConfig:VideoEncoderConfig={
    codec:'avc1.42002a',width,height,bitrate,framerate:fps,latencyMode:'realtime',avc:{format:'avc'},
  }
  const aConfig:AudioEncoderConfig={codec:'mp4a.40.2',sampleRate:movieRate,numberOfChannels:2,bitrate:aacBitrate}
  if(!(await VideoEncoder.isConfigSupported(vConfig)).supported||!(await AudioEncoder.isConfigSupported(aConfig)).supported)
    throw Error('H.264 or AAC is unavailable at this resolution. Try a smaller video or another browser.')
  const frames=mix.left.length
  const count=Math.ceil(frames*fps/movieRate)
  const video:Packet[]=[],audio:Packet[]=[]
  let avc:Uint8Array<ArrayBuffer>|undefined,error:Error|undefined
  let size=0,priming=reserve+delay
  const fail=(e:Error)=>{error??=e}
  const check=()=>{signal.throwIfAborted();if(error)throw error}
  function capture(target:Packet[],chunk:EncodedVideoChunk|EncodedAudioChunk){
    if(error)return
    size+=chunk.byteLength
    if(size>255*1024*1024){fail(Error('Movie exceeds 256 MiB. Shorten the song or lower the bitrate.'));return}
    const data=new Uint8Array(chunk.byteLength)
    chunk.copyTo(data)
    target.push({timestamp:chunk.timestamp,key:chunk.type==='key',data})
  }
  const ve=new VideoEncoder({error:fail,output:(chunk,m)=>{
    if(m?.decoderConfig?.description){
      const data=m.decoderConfig.description
      const bytes=new Uint8Array(ArrayBuffer.isView(data)?new Uint8Array(data.buffer,data.byteOffset,data.byteLength):new Uint8Array(data))
      if(avc&&(bytes.length!==avc.length||bytes.some((v,i)=>v!==avc![i])))
        fail(Error('H.264 settings changed mid-export. Please try a lower resolution.'))
      avc=bytes
    }
    capture(video,chunk)
  }})
  const ae=new AudioEncoder({error:fail,output:chunk=>capture(audio,chunk)})
  try{
    check()
    ae.configure(aConfig)
    ve.configure(vConfig)
    // Core Audio AAC has 2112 priming samples. Put silence ahead of the
    // first attack as well, as the WebKit encoder may discard packet 0.
    // The edit list removes both and clips the last partial packet.
    const plane=new Float32Array(step*2)
    for(let i=0;i<frames+reserve;i+=step){
      check()
      plane.fill(0)
      if(i>=reserve){
        const start=i-reserve
        plane.set(mix.left.subarray(start,start+step))
        plane.set(mix.right.subarray(start,start+step),step)
      }
      const data=new AudioData({format:'f32-planar',numberOfFrames:step,numberOfChannels:2,
        data:plane,sampleRate:movieRate,timestamp:stamp(i,movieRate)})
      try{ae.encode(data)}finally{data.close()}
      if(i%(step*64)===0||ae.encodeQueueSize>64){
        progress(.06*i/(frames+reserve))
        do{await next();check()}while(ae.encodeQueueSize>32)
      }
    }
    await ae.flush()
    check()
    if(audio[0]!.timestamp<0)priming=reserve+Math.round(-audio[0]!.timestamp*movieRate/1e6)
    else if(audio.length*step-frames-reserve<delay)priming=reserve+Math.max(0,(audio.length-Math.ceil((frames+reserve)/step))*step)
    for(let i=0;i<count;i++){
      check()
      const canvas=await draw(i/fps)
      check()
      const timestamp=stamp(i,fps)
      const frame=new VideoFrame(canvas,{timestamp,duration:stamp(i+1,fps)-timestamp})
      try{ve.encode(frame,{keyFrame:!(i%(2*fps))})}finally{frame.close()}
      if(i%4===0||ve.encodeQueueSize>3){
        progress(.06+.94*i/count)
        do{await next();check()}while(ve.encodeQueueSize>2)
      }
    }
    await ve.flush()
    check()
    if(!avc||video.length!==count)throw Error('Video encoder dropped frames. Reduce the resolution or frame rate.')
    progress(1)
    return videoFile({width,height,bitrate:aacBitrate,frames,priming,video,audio,avc})
  }finally{
    if(ve.state!=='closed')ve.close()
    if(ae.state!=='closed')ae.close()
  }
}
