import { inflatePatch } from './formatsInflate'
import { visualFromLegacy, visualRaw, visualToLegacy } from './visualFields'
import type { Effect } from './model'
import {
  validVisual, vizName, visualApps, visualLimit, visualKnobs, visualOf, vizClamp, vizEnable, vizKey, vizParameter,
  type VisualPatch, type VisualLayer, type VisualMedia,
} from './visualizer'

const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true})
const encoder=new TextEncoder()
const label=(s:string)=>s.replace(/\p{Cc}/gu,'').slice(0,192)
const integer=(v:string|undefined,fallback:number)=>v!==undefined&&/^-?\d{1,7}$/.test(v)?Number(v):fallback
const blank='(none)'

// FL stores the text lines and user file list as comma text with doubled
// quotes. Filenames are labels only. Never follow a path, load HTML, run
// a custom effect or execute instructions from a preset.
export function splitVisualList(s:string){
  if(!s)return []
  const items:string[]=[]
  let cell='',quoted=false
  for(let at=0;at<s.length;at++){
    const c=s[at]!
    if(c==='"'){
      if(quoted&&s[at+1]==='"'){cell+=c;at++}
      else quoted=!quoted
    }else if(c===','&&!quoted){
      items.push(cell)
      if(items.length>=512)throw new Error('Too many visualizer entries.')
      cell=''
    }else cell+=c
  }
  items.push(cell)
  return items
}
function quote(text:string){
  const s=text.replace(/\p{Cc}/gu,' ')
  return !s||/[",\s]/.test(s)?'"'+s.replaceAll('"','""')+'"':s
}
const keyOf=(line:string)=>line.slice(0,Math.max(0,line.indexOf('='))).trim()
const sectionOf=(line:string)=>/^\[([^\]]{1,120})\]$/.exec(line)?.[1]
function sections(source:string){
  const ini=new Map<string,Map<string,string>>()
  let current:Map<string,string>|undefined
  for(const line of source.replace(/^\uFEFF/,'').split(/\r\n?|\n/)){
    const name=sectionOf(line)
    if(name){current=new Map();ini.set(name,current);continue}
    const key=keyOf(line)
    if(key&&current)current.set(key,line.slice(line.indexOf('=')+1))
  }
  return ini
}
function visualFile(path:string):VisualMedia{
  const m=/^@EmbeddedFst:"?Name=([^"]+?\.fst)"?,Data=([a-f0-9]+)$/i.exec(path)
  if(m)return {name:label(m[1]!.split(/[\\/]/).pop()!),embedded:m[2]!}
  const name=label(path.split(/[\\/]/).pop()??'')
  const key=path.replaceAll('\\','/')
  if(key.length<=1024&&/^\[(plugpath|presetpath)\][^:\p{Cc}]+\.(?:png|jpe?g|svg)$/iu.test(key)&&
    key.split('/').every(k=>k&&!k.startsWith('.')))return {name,factory:key}
  return {name}
}
const field=(m:VisualMedia)=>m.factory?m.factory.replaceAll('/','\\'):m.embedded?'@EmbeddedFst:"Name='+m.name.replace(/[\\/:"]/g,'_')+'",Data='+m.embedded:m.name.replace(/[\\/:]/g,'_')
function decode(source:string):VisualPatch{
  const ini=sections(source)
  const header=ini.get('General')
  if(!header)throw new Error('Missing visualizer header.')
  // The pre-layer-order UI had three fixed slots, including empty ones.
  const count=integer(header.get('LayerCount'),!header.has('LayerCount')&&ini.has('AppSet0')?3:-1)
  if(count<0||count>visualLimit)throw new Error('Invalid layer count.')
  const order=header.get('LayerOrder')
  const list=order?order.split(',').map(n=>integer(n,-1)):Array.from({length:count},(_,i)=>i)
  if(list.length!==count)throw new Error('Invalid layer order.')
  const layers=list.map((id):VisualLayer=>{
    const item=ini.get('AppSet'+id)
    if(!item)throw new Error('Missing visualizer layer.')
    const precise=item.get('FParamValues')
    const data=precise||item.get('ParamValues')||''
    const app=label(item.get('App')||blank)
    const values=data?data.split(',').map((n,i)=>precise?Number(n):visualFromLegacy(vizName(app),i,Number(n))):[]
    if(values.length>visualKnobs)throw new Error('Too many layer parameters.')
    return {id,app,name:label(item.get('Name')??'')||undefined,values,
      enabled:item.get('Enabled')!=='0',buffer:item.get('UseBufferOutput')==='1',collapsed:item.get('Collapsed')==='1'||undefined,
      input:integer(item.get('Input'),0),image:integer(item.get('ImageIndex'),0)}
  })
  const user=ini.get('UserContent'),target=ini.get('Video export')
  const width=integer(target?.get('VideoW'),1280)
  const ratio=header.get('AspectRatio')
  const aspect=ratio||'16:9'
  const wizard=ini.get('Wizard')
  const text=wizard?.has('Macro0')?[0,1,2].map(i=>wizard.get('Macro'+i)??''):splitVisualList(user?.get('Text')??'')
  const media=splitVisualList(user?.get('Images')??'').map(visualFile)
  return {layers,text,media,aspect,width,fps:integer(target?.get('VideoRenderFps'),30),original:source}
}

// Compressed template files are plain INI layers. Decode at most one
// level and never resolve external paths, streams, HTML or scripts.
export function readVisualTemplate(m:VisualMedia,text:string[]):VisualPatch|undefined{
  const hex=m.embedded
  if(!hex||hex.length%2||hex.length>2**19||!/^[a-fA-F0-9]+$/.test(hex))return
  try{
    const bytes=new Uint8Array(4+hex.length/2)
    for(let i=0;i<hex.length;i+=2)bytes[4+(i>>1)]=parseInt(hex.slice(i,i+2),16)
    const data=inflatePatch(bytes,256*1024,10)
    if(!data)return
    const p=decode(decoder.decode(data))
    if(!validVisual(p)||p.media.some(x=>x.embedded))return
    const macros=['[title]','[author]','[comment]']
    p.text=p.text.map(line=>line.replace(/\[(title|author|comment)\]/gi,key=>text[macros.indexOf(key.toLowerCase())]??''))
    return p
  }catch{return}
}

export function readVisual(d:DataView):Effect|undefined{
  if(d.byteLength<13||d.byteLength>2**20+4||d.getUint32(0,true)!==d.byteLength-4)return
  try{
    const source=decoder.decode(new Uint8Array(d.buffer,d.byteOffset+4,d.byteLength-4))
    const visual=decode(source)
    if(validVisual(visual)){
      const general=sections(source).get('General')
      const params:Record<string,number>={}
      for(const [tag,key] of ['CameraZoom','CameraRotate'].entries()){
        const n=integer(general?.get(key),0)
        if(n&&Math.abs(n)<=1000)params[vizKey(tag)]=.5+n/2000
      }
      return {type:'visualizer',visual,amount:.5,mix:1,enabled:true,...(Object.keys(params).length?{params}:{})}
    }
  }catch{/* Unsupported or malformed visualizer data. */}
}

// Edit only recognized rows in the original sections. Unknown app values,
// inactive slots, paths and opaque layer-private data stay byte-for-byte
// intact whenever that section has not been replaced.
type Changes=Map<string,Map<string,string>>
function replaceRows(source:string,changes:Changes,removed:Set<string>){
  if(!changes.size&&!removed.size)return source
  const eol=source.includes('\n')&&!source.includes('\r')?'\n':'\r\n'
  const lines=source.replace(/^\uFEFF/,'').split(/\r\n?|\n/)
  const out:string[]=[]
  let section=''
  const flush=()=>{
    const keys=changes.get(section)
    if(keys){
      for(const [key,val] of keys)out.push(key+'='+val)
      changes.delete(section)
    }
  }
  for(const line of lines){
    const name=sectionOf(line)
    if(name){flush();section=name}
    if(removed.has(section))continue
    const keys=changes.get(section),key=keyOf(line)
    if(keys?.has(key)){
      out.push(key+'='+keys.get(key))
      keys.delete(key)
    }else out.push(line)
  }
  flush()
  for(const [section,keys] of changes){
    out.push('['+section+']')
    for(const [key,value] of keys)out.push(key+'='+value)
  }
  return (source.startsWith('\uFEFF')?'\uFEFF':'')+out.join(eol).replace(/[\r\n]+$/,'')+eol
}
const order=(patch:VisualPatch)=>patch.layers.map(l=>l.id).join(',')
const fmt=(n:number)=>String(+n.toFixed(7))
function apply(fx:Effect){
  const p=visualOf(fx)
  if(!validVisual(p))throw new Error('The visualizer settings are invalid.')
  const old=p.original?decode(p.original):undefined
  const source=p.original??'\uFEFF[General]\r\nGlWindowMode=0\r\nFPS=1\r\n[Video export]\r\n[UserContent]\r\n'
  const changes:Changes=new Map(),removed=new Set<string>()
  const put=(section:string,key:string,value:string|number)=>{
    if(!changes.has(section))changes.set(section,new Map())
    changes.get(section)!.set(key,String(value))
  }
  const general=sections(source).get('General')
  for(const [tag,key] of ['CameraZoom','CameraRotate'].entries()){
    const value=fx.params?.[vizKey(tag)]
    if(value!==undefined){
      const raw=Math.round((value-.5)*2000)
      if(raw!==integer(general?.get(key),0))put('General',key,raw)
    }
  }
  if(!old||old.layers.length!==p.layers.length)put('General','LayerCount',p.layers.length)
  if(!old||order(old)!==order(p))put('General','LayerOrder',order(p))
  if(old?.aspect!==p.aspect)put('General','AspectRatio',p.aspect)
  if(old?.fps!==p.fps)put('Video export','VideoRenderFps',p.fps)
  if(old?.aspect!==p.aspect||old.width!==p.width){
    const [w,h]=p.aspect.split(':').map(Number)
    put('Video export','VideoW',p.width)
    put('Video export','VideoH',Math.max(2,Math.round(p.width*h!/w!/2)*2))
  }
  if(JSON.stringify(old?.text)!==JSON.stringify(p.text)){
    put('UserContent','Text',p.text.map(quote).join(','))
    if(sections(source).get('Wizard')?.has('Macro0'))for(let i=0;i<3;i++)
      put('Wizard','Macro'+i,(p.text[i]??'').replace(/\p{Cc}/gu,' '))
  }
  if(JSON.stringify(old?.media.map(field))!==JSON.stringify(p.media.map(field)))
    put('UserContent','Images',p.media.map(m=>quote(field(m))).join(','))
  for(const l of old?.layers??[])if(!p.layers.some(t=>t.id===l.id))removed.add('AppSet'+l.id)
  for(const l of p.layers){
    const section='AppSet'+l.id
    const prev=old?.layers.find(t=>t.id===l.id)
    const allowed=(n:number)=>Number.isFinite(n)?vizClamp(n):0
    const enabled=fx.params?.[vizKey(vizEnable(l.id))]??Number(l.enabled)
    if(prev?.app!==l.app){
      if(!visualApps.includes(l.app)&&l.app!==blank)throw new Error('This visualizer layer has no FL equivalent.')
      put(section,'App',l.app)
      put(section,'LayerPrivateData','')
    }
    if((prev?.name??'')!==(l.name??''))put(section,'Name',l.name??'')
    if(!prev||prev.enabled!==(enabled>=.5))put(section,'Enabled',Number(enabled>=.5))
    if(!!prev?.collapsed!==!!l.collapsed)put(section,'Collapsed',Number(!!l.collapsed))
    if(prev?.buffer!==l.buffer)put(section,'UseBufferOutput',Number(l.buffer))
    if(prev?.input!==l.input){put(section,'Input',l.input);if(prev)put(section,'InputName','')}
    if(prev?.image!==l.image)put(section,'ImageIndex',l.image)
    const data=l.values.map((raw,i)=>{
      const override=fx.params?.[vizKey(vizParameter(l.id,i))]
      return override===undefined?raw:visualRaw(vizName(l.app),i,allowed(override))
    })
    if(!prev||prev.app!==l.app||JSON.stringify(data)!==JSON.stringify(prev.values)){
      put(section,'FParamValues',data.map(fmt).join(','))
      put(section,'ParamValues',data.map((n,i)=>visualToLegacy(vizName(l.app),i,n)).join(','))
    }
  }
  return replaceRows(source,changes,removed)
}
export function writeVisual(fx:Effect){
  const bytes=encoder.encode(apply(fx))
  if(bytes.length>2**20)throw new Error('Visualizer state exceeds the FL exchange limit.')
  const result=new Uint8Array(bytes.length+4)
  new DataView(result.buffer).setUint32(0,bytes.length,true)
  result.set(bytes,4)
  return result
}
