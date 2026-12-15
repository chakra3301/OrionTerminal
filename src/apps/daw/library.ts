import { referenceChoice } from './formatsReference'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { open } from '@tauri-apps/plugin-dialog'
import { imageReferences, assignImage, type SpectralImage } from './spectralImage'
import { analyzeImage, audioWave } from './spectralAnalysis'
import { runAudioJob } from './wavePitch'
import { audioExt, decodeAudio, fromPath } from './persistence'
import { drumReferences, linkDrum } from './drumKit'
import { cloneDirectWave, waveReferences, linkWave } from './formatsDirectWave'
import { embeddedBytes, prepareAudio, setSample, type Sample } from './media'
import type { Channel } from './model'
import { isEffectPath } from './formatsFlEffects'

export type LibraryEntry={name:string; relative:string; file:()=>Promise<File>; kind?:'mixer-track'}
export const isMixerTrackPreset=(relative:string)=>/(?:^|[\\/])Mixer presets[\\/].+\.fst$|\.orionmix$/i.test(relative)
export const isMixerPreset=(relative:string)=>isMixerTrackPreset(relative)||isEffectPath(relative)
export const isCurvePreset=(relative:string)=>/(?:^|[\\/])(?:Automation Clip|(?:Automation clips|Scores[\\/]Automation)[\\/].+)\.fst$/i.test(relative)
function presetKind(relative:string):LibraryEntry['kind'] {
  if(isMixerTrackPreset(relative))return 'mixer-track'
}
export type Library={
  entries:LibraryEntry[]
  name:string
  root?:string
  truncated:boolean
}
type Catalog={root:string; files:string[]; truncated:boolean; morphine?:string[] | null;visualizer?:string[]|null;render_sample?:string|null;piano_scripts?:string[]|null}
const accepted=/\.(?:flp|fst|fsc|mid|midi|pyscript|orionscript|oriondaw|orionmix|sf2|gmsynth|dmpatch|tbio|mrp)$/i
const leaf=(path:string)=>path.split(/[\\/]/).at(-1)??path
const normalize=(v:string)=>v.normalize('NFC').toLowerCase()

export function fromSelection(files:File[]):Library {
  const name=files[0]?.webkitRelativePath?.split('/')[0] || 'My library'
  const entries:LibraryEntry[]=[]
  for (const file of files) {
    if(!audioExt.test(file.name)&&!accepted.test(file.name))continue
    const relative=file.webkitRelativePath?.split('/').slice(1).join('/')||file.name
    entries.push({name:file.name,relative,file:async()=>file,kind:presetKind(relative)})
    if(entries.length===32000)break
  }
  return {name,entries,truncated:entries.length===32000}
}
export const nativeLibrary=typeof window!=='undefined'&&isTauri()
export async function chooseLibrary(factory:boolean):Promise<Library|undefined> {
  const path=factory?null:await open({directory:true,multiple:false,title:'Choose a music folder'})
  if(!factory&&!path)return
  const catalog=await invoke<Catalog>('daw_music_library',{path})
  const entries:LibraryEntry[]=catalog.files.map(relative=>({name:leaf(relative),relative,
    file:()=>fromPath(catalog.root+'/'+relative),kind:presetKind(relative)}))
  // Supplemental Morphine noise WAVs live outside FL/Data. Only use paths
  // that the native factory scanner enumerated, never names from a patch.
  if(factory)for(const path of catalog.morphine??[]){
    const name=leaf(path)
    entries.push({name,relative:'Morphine/Noise Samples/'+name,file:()=>fromPath(path)})
  }
  if(factory)for(const path of catalog.visualizer??[]){
    const relative='ZGameEditor Visualizer/ComboWizard/'+path.split('/ComboWizard/').pop()
    entries.push({name:leaf(path),relative,file:()=>fromPath(path)})
  }
  if(factory)for(const path of catalog.piano_scripts??[]){
    const name=leaf(path)
    entries.push({name,relative:'Piano roll scripts/'+name,file:()=>fromPath(path)})
  }
  if(factory&&catalog.render_sample){
    const path=catalog.render_sample
    entries.push({name:'RenderSnd.wv',relative:'Artwork/Skins/Default/RenderSnd.wv',file:()=>fromPath(path)})
  }
  return {name:factory?'FL Studio library':leaf(catalog.root),root:catalog.root,truncated:catalog.truncated,entries}
}

export function isMissing(c:Channel) {
  if(c.additive)return imageReferences(c).length>0
  if(c.directWave)return waveReferences(c).length>0
  if(c.drum)return drumReferences(c).length>0
  return !!c.source && !c.sample && audioExt.test(c.source)
}

// Imported paths are never opened. Only a unique file in the chosen collection
// may be attached automatically. Duplicate names require a unique matching
// directory suffix. Ties are left for manual selection.
export function findReferences(channels: Channel[], entries:LibraryEntry[]) {
  const files=new Map<string, LibraryEntry[]>()
  for(const entry of entries) {
    if(!audioExt.test(entry.name))continue
    const key=normalize(entry.name)
    const list=files.get(key)??[]
    list.push(entry)
    files.set(key,list)
  }
  let missing=0, ambiguous=0
  const found=new Map<LibraryEntry,string[]>()
  const match=(id:string,source:string,owner:object)=>{
    const options=files.get(normalize(leaf(source)))
    const entry=options&&referenceChoice(owner,options)
    if(!options)missing++
    else if(!entry)ambiguous++
    else {
      const ids=found.get(entry)??[]
      ids.push(id)
      found.set(entry,ids)
    }
  }
  for(const ch of channels) {
    if(ch.additive)for(const ref of imageReferences(ch))match(ref.id,ref.source,ref.image)
    else if(ch.drum)for(const ref of drumReferences(ch))match(ref.id,ref.source,ref.layer)
    else if(ch.directWave)for(const ref of waveReferences(ch))match(ref.id,ref.source,ch.directWave.zones[ref.index]!)
    else if(isMissing(ch))match(ch.id,ch.source!,ch)
  }
  return {missing,ambiguous,found}
}
export async function linkSources(channels:Channel[], entries:LibraryEntry[], signal:AbortSignal, progress:(message:string)=>void) {
  const {missing,ambiguous,found}=findReferences(channels,entries)
  let size=embeddedBytes(channels)
  let failed=0,large=0
  const links=new Map<string,Sample>()
  const spectra=new Map<string,SpectralImage>()
  const images=new Map(channels.flatMap(c=>imageReferences(c).map(ref=>[ref.id,ref.image] as const)))
  // Preflight each zone against its instrument's independent sample
  // budget without mutating the project during asynchronous file reads.
  const waves=new Map<string,{channel:Channel;index:number}>()
  for(const c of channels)if(c.directWave) {
    const channel={...c,directWave:cloneDirectWave(c.directWave)}
    for(const {id,index} of waveReferences(channel))waves.set(id,{channel,index})
  }
  for(const [entry,ids] of found) {
    if(signal.aborted)break
    if(size>=235*1024*1024){large+=ids.length;continue}
    progress('Linking '+entry.name+'…')
    try {
      const file=await entry.file()
      const pending=ids.filter(id=>images.has(id))
      const remaining=ids.filter(id=>!images.has(id))
      if(pending.length){
        const wave=audioWave((await decodeAudio(file)).audio)
        const done=new Map<string,SpectralImage>()
        for(const id of pending) {
          const ref=images.get(id)!
          const dims=ref.width+'x'+ref.height
          const result=done.get(dims)??await runAudioJob(analyzeImage(wave,entry.name,ref),signal,v=>{
            progress('Analyzing '+entry.name+' · '+Math.floor(v*100)+'%')
          })
          done.set(dims,result)
          const bytes=result.pixels!.length
          if(size+bytes>235*1024*1024){large++;continue}
          spectra.set(id,{...result,source:ref.source})
          size+=bytes
        }
      }
      if(!remaining.length)continue
      const audio=await prepareAudio(file,remaining.some(id=>waves.has(id)))
      if(size+audio.sample.length*remaining.length>235*1024*1024){large+=remaining.length;continue}
      for(const id of remaining) {
        const wave=waves.get(id)
        if(wave&&!linkWave(wave.channel,wave.index,audio)){failed++;continue}
        links.set(id,audio)
        size+=audio.sample.length
      }
    } catch {failed+=ids.filter(id=>!spectra.has(id)&&!links.has(id)).length}
  }
  const apply=(targets:Channel[])=>{
    for(const c of targets) {
      if(c.additive){
        for(const ref of imageReferences(c)){
          const image=spectra.get(ref.id)
          if(image)assignImage(c,ref.index,image)
        }
        continue
      }
      if(c.directWave) {
        for(const ref of waveReferences(c)) {
          const audio=links.get(ref.id)
          if(audio&&normalize(audio.filename)===normalize(ref.source))linkWave(c,ref.index,audio)
        }
        continue
      }
      if(c.drum) {
        for(const ref of drumReferences(c)) {
          const audio=links.get(ref.id)
          if(audio && normalize(audio.filename)===normalize(ref.source))linkDrum(ref.layer,audio)
        }
        continue
      }
      const audio=links.get(c.id)
      if(audio)setSample(c,audio,false)
    }
  }
  const linked=links.size+spectra.size
  const details=[linked+' samples linked']
  if(missing)details.push(missing+' missing')
  if(ambiguous)details.push(ambiguous+' ambiguous names')
  if(large)details.push(large+' over the project size limit')
  if(failed)details.push(failed+' unreadable')
  return {apply,message:details.join(' · '),linked,remaining:missing+ambiguous+failed+large}
}

type Folder={name:string; path:string; depth:number; dirs:Map<string,Folder>; items:number[]}
const folder=(name:string,path:string,depth:number):Folder=>({name,path,depth,dirs:new Map(),items:[]})
export function buildTree(library:Library) {
  const root=folder(library.name,'',0)
  library.entries.forEach((entry,index)=>{
    let dir=root
    for(const name of entry.relative.split(/[\\/]/).slice(0,-1)) {
      if(!name||name==='.'||name==='..')continue
      const branch=dir.dirs.get(name)??folder(name,dir.path+'/'+name,dir.depth+1)
      dir.dirs.set(name,branch)
      dir=branch
    }
    dir.items.push(index)
  })
  return root
}

export type VisibleFile={index:number; depth:number}
export type TreeRow=VisibleFile|Pick<Folder,'depth'|'path'|'name'>
export function treeRows(library:Library, root:Folder, open:Set<string>,query:string) {
  const rows:TreeRow[]=[]
  const search=normalize(query.trim())
  if(search) {
    library.entries.forEach((file,index)=>{if(normalize(file.relative).includes(search))rows.push({index,depth:0})})
  } else {
    function walk(dir:Folder) {
      rows.push(dir)
      if(!open.has(dir.path))return
      for(const child of dir.dirs.values())walk(child)
      for(const index of dir.items)rows.push({index,depth:dir.depth+1})
    }
    walk(root)
  }
  return rows
}
