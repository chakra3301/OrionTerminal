import { localPictureKey, resolvePicture } from './visualArt'
import { readVisualTemplate } from './formatsVisualizer'
import { maxVisualMedia, mediaTypes, type VisualMedia, type VisualPatch } from './visualizer'

const formats:Record<string,string>={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',
  gif:'image/gif',avif:'image/avif',mp4:'video/mp4',m4v:'video/mp4',mov:'video/quicktime',webm:'video/webm'}
export async function readVisualMedia(file:File){
  const mime=formats[file.name.split('.').pop()?.toLowerCase()??'']
  if(!mime||!file.size)throw Error('Choose a local picture or video file.')
  if(file.size*4/3+100>maxVisualMedia)throw Error('Choose media smaller than 72 MiB.')
  const data=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onerror=()=>reject(Error('Could not read this media.'))
    reader.readAsDataURL(new Blob([file],{type:mime}))
  })
  return {name:file.name.replace(/[\\/\p{Cc}]/gu,'_').slice(-192),data}
}
type MediaItem={data:string;node:HTMLImageElement|HTMLVideoElement;loaded:Promise<void>;ready:boolean;released?:boolean}
function wait(node:HTMLVideoElement,name:string,begin:()=>void){
  return new Promise<void>((resolve,reject)=>{
    const clean=()=>{
      node.removeEventListener(name,ok)
      node.removeEventListener('error',fail)
      clearTimeout(timer)
    }
    const ok=()=>{clean();resolve()}
    const fail=()=>{clean();reject(Error('This video could not be decoded.'))}
    const timer=window.setTimeout(fail,12000)
    node.addEventListener(name,ok)
    node.addEventListener('error',fail)
    begin()
  })
}
function create(data:string,local=false):MediaItem{
  const node=data.startsWith('data:video/')?document.createElement('video'):new Image()
  const item:MediaItem={node,data,loaded:Promise.resolve(),ready:false}
  // Local data URLs only. Video audio must never double the project mix.
  item.loaded=(async()=>{
    if(node instanceof HTMLVideoElement){
      node.muted=true
      node.playsInline=true
      node.preload='auto'
      await wait(node,'loadeddata',()=>{node.src=data})
      if(!Number.isFinite(node.duration)||!node.duration)throw Error('This video has no finite timeline.')
    }else{
      const source=local?await resolvePicture(data):data
      if(item.released)return
      node.src=source
      await node.decode()
      if(!node.naturalWidth||node.naturalWidth*node.naturalHeight>40e6)throw Error('Image exceeds 40 megapixels.')
    }
    item.ready=true
  })()
  item.loaded.catch(()=>{})
  return item
}
export type MediaSources=Map<number,HTMLImageElement|HTMLVideoElement>&{children?:Map<number,MediaSources>}
export class VisualFiles{
  private items=new Map<number,MediaItem>()
  private templates=new Map<number,{key:string;files:VisualFiles;patch:VisualPatch}>()
  private remove(i:number){
    const item=this.items.get(i)
    if(!item)return
    item.released=true
    item.node.removeAttribute('src')
    if(item.node instanceof HTMLVideoElement){item.node.pause();item.node.load()}
    this.items.delete(i)
  }
  async sync(p:VisualPatch){
    for(const [i,item] of this.items){
      const m=p.media[i]
      if(!m||item.data!==localPictureKey(m))this.remove(i)
    }
    for(const [i,child] of this.templates)if(child.key!==p.media[i]?.embedded){
      child.files.destroy();this.templates.delete(i)
    }
    const pending:Promise<void>[]=[]
    for(let i=0;i<p.media.length;i++){
      const m=p.media[i]!,data=localPictureKey(m)
      if(data&&!this.items.has(i)){
        if(m.data&&mediaTypes.test(data))this.items.set(i,create(data))
        else if(m.factory&&this.items.size<48)this.items.set(i,create(data,true))
      }
      if(m.embedded){
        let child=this.templates.get(i)
        if(!child){
          const sub=readVisualTemplate(m,p.text)
          if(!sub)continue
          child={key:m.embedded,files:new VisualFiles(),patch:sub}
          this.templates.set(i,child)
        }
        pending.push(child.files.sync(child.patch))
      }
    }
    for(const item of this.items.values())pending.push(item.loaded)
    await Promise.all(pending)
  }
  private position(item:VisualMedia,t:number,node:HTMLVideoElement){
    const at=Math.max(0,t-(item.start??0))*(item.rate??1)
    return item.loop!==false?at%node.duration:Math.min(at,Math.max(0,node.duration-.001))
  }
  // Offline frames wait for exact seeks. The live panel never blocks
  // the audio thread and simply displays the most recent decoded frame.
  async frame(p:VisualPatch,time:number):Promise<MediaSources>{
    const result:MediaSources=new Map()
    if(this.templates.size){
      result.children=new Map()
      for(const [i,c] of this.templates)result.children.set(i,await c.files.frame(c.patch,time))
    }
    await Promise.all(Array.from(this.items,async([i,item])=>{
      const m=p.media[i]!
      if(time<(m.start??0))return
      await item.loaded
      const node=item.node
      if(node instanceof HTMLVideoElement){
        const n=this.position(m,time,node)
        if(Math.abs(node.currentTime-n)>.0001)await wait(node,'seeked',()=>{node.currentTime=n})
      }
      result.set(i,node)
    }))
    return result
  }
  preview(p:VisualPatch,time:number,playing:boolean):MediaSources{
    const result:MediaSources=new Map()
    if(this.templates.size){
      result.children=new Map()
      for(const [i,c] of this.templates)result.children.set(i,c.files.preview(c.patch,time,playing))
    }
    for(const [i,{node,ready}] of this.items){
      if(!ready)continue
      const m=p.media[i]
      if(!m||time<(m.start??0)){
        if(node instanceof HTMLVideoElement&&!node.paused)node.pause()
        continue
      }
      if(node instanceof HTMLVideoElement){
        const n=this.position(m,time,node)
        if(!node.seeking&&Math.abs(node.currentTime-n)>(playing?.09:.001))node.currentTime=n
        if(playing&&node.paused&&!node.ended){
          node.loop=m.loop!==false
          node.playbackRate=Math.max(.25,Math.min(4,m.rate??1))
          void node.play().catch(()=>{})
        }
        if(!playing&&!node.paused)node.pause()
        if(node.readyState<2)continue
      }
      result.set(i,node)
    }
    return result
  }
  destroy(){
    for(const i of this.items.keys())this.remove(i)
    for(const child of this.templates.values())child.files.destroy()
    this.templates.clear()
  }
}
