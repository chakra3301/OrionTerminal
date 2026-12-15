import { zlibSync } from 'fflate'
import { importMixerPreset } from './formatsFlReader'
import { writeVisual } from './formatsVisualizer'
import { validVisual, visualLayer, visualApps, vizName, type VisualPatch, type VisualMedia } from './visualizer'
import type { Library, LibraryEntry } from './library'
import type { Effect } from './model'

export type ScenePart='Presets'|'Background'|'Foreground'|'Identification'
export type SceneSource={label:string;part:ScenePart;effect:Effect}
export type SceneChoices={base:SceneSource;front?:SceneSource;caption?:SceneSource}
export const sceneParts:ScenePart[]=['Presets','Background','Foreground','Identification']
export function wizardEntries(library?:Library){
  const list:{label:string;part:ScenePart;entry:LibraryEntry}[]=[]
  for(const entry of library?.entries??[]){
    if(!/\.fst$/i.test(entry.name))continue
    const parts=entry.relative.split(/[\\/]/)
    if(!parts.some(p=>/^ZGameEditor Visualizer$|^ComboWizard$/i.test(p)))continue
    const part=sceneParts.find(p=>parts.includes(p))??'Presets'
    list.push({label:entry.name.slice(0,-4),part,entry})
  }
  return list.sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}))
}
export async function sceneFromFile(file:File,part:ScenePart):Promise<SceneSource>{
  if(file.size>4*1024*1024)throw Error('Choose a visualizer preset smaller than 4 MiB.')
  const decoded=importMixerPreset(new Uint8Array(await file.arrayBuffer()))
  if(decoded?.effect.type!=='visualizer'||!decoded.effect.visual)throw Error('Choose a visualizer preset (.fst).')
  return {label:file.name.replace(/\.fst$/i,''),part,effect:decoded.effect}
}
const templateCache=new WeakMap<SceneSource,VisualMedia>()
function toTemplate(scene:SceneSource):VisualMedia{
  const cached=templateCache.get(scene)
  if(cached)return cached
  const p=scene.effect.visual!
  if(p.media.some(m=>m.embedded||m.data))throw Error('Choose a single scene for this overlay.')
  const bytes=writeVisual(scene.effect).subarray(4)
  if(bytes.length>256*1024)throw Error('This overlay is too large to embed.')
  const embedded=Array.from(zlibSync(bytes),n=>n.toString(16).padStart(2,'0')).join('').toUpperCase()
  const m={name:scene.label.replace(/[\\/"\p{Cc}]/gu,'_').slice(0,180)+'.fst',embedded}
  templateCache.set(scene,m)
  return m
}
export function composeScene({base,front,caption}:SceneChoices,text:string[],input:number,format:VisualPatch,print:boolean){
  const src=base.effect.visual!
  const media=src.media.slice()
  if(front)media.push(toTemplate(front))
  if(caption)media.push(toTemplate(caption))
  const layers=src.layers.map(l=>({...l,input:input<0?l.input:input,
    image:l.image<src.media.length?l.image:l.image+media.length-src.media.length}))
  const title=text.map(x=>x.slice(0,160))
  const nextId=()=>{
    let id=0
    while(layers.some(l=>l.id===id))id++
    return id
  }
  let image=src.media.length
  for(const name of [front,caption])if(name){
    const l=visualLayer(nextId(),'Image effects\\Image')
    layers.push({...l,input:Math.max(0,input),name:name.label.slice(0,192),image:image++})
  }
  const hasText=layers.some(l=>l.enabled&&['TextTrueType','TextDraw','HUD Text','MeshText'].includes(vizName(l.app)))
  if(!hasText&&!src.media.some(m=>m.embedded)&&!caption&&print){
    const app=visualApps.find(k=>vizName(k)==='TextTrueType')!
    const l=visualLayer(nextId(),app)
    l.values[4]=.23
    l.values[6]=.78
    layers.push({...l,name:'Identification'})
  }
  const p={...src,layers,text:title,media,aspect:format.aspect,width:format.width,fps:format.fps}
  if(!validVisual(p))throw Error('This combination exceeds the layer or file limit.')
  return {...base.effect,visual:p}
}
