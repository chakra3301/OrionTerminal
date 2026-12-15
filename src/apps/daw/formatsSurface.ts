import { Reader } from './formatsBinary'
import { clamp, type Effect } from './model'
import { newSurface, starterSurface, surfaceKey, validSurface, widgetTypes, type Widget } from './surface'

const decoder=new TextDecoder('utf-16le')
const types=['VectorWheel','QuickXYZ','VectorSlider','QuickBtn','VectorCheckBox','VectorBevel','QuickLabel','VectorDigiWheel']
const clean=(s:string)=>s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g,' ').trim().slice(0,4096)
const rgb=(bgr:number)=>'#'+[bgr&255,bgr>>>8&255,bgr>>>16&255].map(n=>n.toString(16).padStart(2,'0')).join('')
const bgr=(s:string)=>parseInt(s.slice(5,7)+s.slice(3,5)+s.slice(1,3),16)
const field=(s:string)=>s.replace(/[\r\n\u0000]/g,' ').slice(0,4096)

// Surface rev 1 contains fixed-size headers followed by independent
// control records. Read only scalar properties from the text description.
// No class is instantiated or resource path resolved from an input file.
export function readSurface(view:DataView):Effect|undefined {
  if(view.byteLength<80||view.byteLength>8*1024*1024)return
  const bytes=new Uint8Array(view.buffer,view.byteOffset,view.byteLength)
  const r=new Reader(bytes)
  const surface=newSurface()
  const params:Record<string,number>={}
  const revision=r.dword(true)
  // Early Patcher effect templates hold a header-only surface.
  if(revision===0){
    if(bytes.length!==80||view.getUint32(4,true)!==2000||view.getUint32(8,true)!==64||
      view.getUint32(12,true)!==0||view.getUint32(16,true)!==1||bytes.subarray(20).some(Boolean))return
    return {type:'surface',enabled:true,amount:.5,mix:1,surface,params}
  }
  if(revision!==1)return
  let count=0,header=false
  let w:Widget|undefined
  let props=new Map<string,string>()
  try {
    while(r.remaining){
      if(++count>16384)return
      const tag=r.dword(true),size=r.dword(true)
      if(r.dword(true)!==0||size>1024*1024)return
      const data=r.take(size)
      const v=new DataView(data.buffer,data.byteOffset,data.byteLength)
      const int=(i=0)=>v.getInt32(4*i,true)
      const real=(i=0)=>v.getFloat32(4*i,true)
      if(tag===2000){
        if(size!==64||header||count!==1)return
        header=true
      }else if(tag===2002){
        if(size!==8)return
        surface.width=int();surface.height=int(1)
      }else if(tag===2003){
        if(size!==4)return
      }else if(tag===2100){
        if(w||size!==32||surface.items.length>=1024)return
        const kind=widgetTypes[int()]
        if(!kind)return
        w={kind,ports:[],name:'',caption:'',hint:'',x:0,y:0,w:0,h:0,initial:0,
          min:0,max:kind==='button'||kind==='check'?1:65536,
          color:'#88bccb',rail:'#202931',text:'#d6e2e9',font:11,speed:1024,latch:false,vertical:true}
        props=new Map()
      }else if(w){
        if(tag===2103){
          if(size%2||size>8192)return
          w.name=field(decoder.decode(data))
        }else if(tag===2104){
          if(size!==16)return
          w.w=real(2);w.h=real(3);w.x=real()-w.w/2;w.y=real(1)-w.h/2
        }else if(tag===2102){
          if(size!==12||w.ports.length>=2)return
          const x=real(),port=int(2)
          if(!Number.isFinite(x)||x<0||x>1||port<0||port>=256)return
          w.ports.push(port)
          params[surfaceKey(port)]=x
        }else if(tag>=2105&&tag<=2107){
          if(size%2)return
          for(const l of decoder.decode(data).split(/[\r\n]/)){
            const match=/^  ([a-zA-Z.]{1,64}) = (.{0,4096})$/.exec(l)
            if(match&&props.size<512)props.set(match[1]!,match[2]!)
          }
        }else if(tag===2101){
          const numeric=(k:string,fallback:number)=>{
            const text=props.get(k)
            if(!text||! /^-?\d{1,10}$/.test(text))return fallback
            return clamp(Number(text),-2147483648,2147483647)
          }
          const color=(keys:string[],fallback:string)=>{
            for(const key of keys)if(props.has(key))return rgb(numeric(key,bgr(fallback)))
            return fallback
          }
          w.caption=clean(props.get('Caption')??'')
          w.hint=clean(props.get('Hint')??'')
          w.latch=w.kind==='check'||props.get('StayDown')==='True'
          w.vertical=props.get('Orientation')!=='trHorizontal'
          w.color=color(['FillColor','CheckOnColor','CursorColor','Color'],w.color)
          w.text=color(['QuickFont.Color'],w.text)
          w.rail=color(['RailColor','CheckOffColor','Color'],w.rail)
          w.font=clamp(Math.abs(numeric('QuickFont.Height',11)),1,256)
          w.min=numeric('Min',w.min);w.max=numeric('Max',w.max)
          const initial=numeric('DefaultValue',w.min)
          w.initial=w.kind==='xy'?.5:w.max===w.min?0:clamp((initial-w.min)/(w.max-w.min),0,1)
          w.speed=Math.max(0,numeric('MoveSpeed',w.speed))
          surface.items.push(w)
          w=undefined
        }
      }
    }
    surface.waiting=surface.items.flatMap(item=>item.ports)
    if(header&&!w&&validSurface(surface))return {type:'surface',enabled:true,amount:.5,mix:1,surface,params}
  }catch{return}
}

function words(...values:number[]){
  const b=new Uint8Array(values.length*4)
  const v=new DataView(b.buffer)
  values.forEach((a,i)=>v.setInt32(i*4,a,true))
  return b
}
function wide(s:string){
  const b=new Uint8Array(s.length*2)
  const v=new DataView(b.buffer)
  for(let i=0;i<s.length;i++)v.setUint16(i*2,s.charCodeAt(i),true)
  return b
}

export function writeSurface(fx:Effect) {
  const s=fx.surface??starterSurface
  if(fx.type!=='surface'||!validSurface(s))throw new Error('Invalid Control Surface layout.')
  const parts:Uint8Array[]=[words(1)]
  function chunk(tag:number,data:Uint8Array=new Uint8Array()) {
    parts.push(words(tag,data.length,0),data)
  }
  chunk(2000,words(6+s.items.length,...Array<number>(15).fill(0)))
  chunk(2002,words(s.width,s.height))
  chunk(2003,words(2))
  for(const w of s.items){
    const id=widgetTypes.indexOf(w.kind)
    chunk(2100,words(id,0,0,0,0,0,0,0))
    chunk(2103,wide(field(w.name)))
    const bounds=words(0,0,0,0)
    const v=new DataView(bounds.buffer)
    ;[w.x+w.w/2,w.y+w.h/2,w.w,w.h].forEach((n,i)=>v.setFloat32(i*4,n,true))
    chunk(2104,bounds)
    for(const port of w.ports) {
      const x=fx.params?.[surfaceKey(port)]??w.initial
      if(!Number.isFinite(x)||x<0||x>1)throw new Error('Invalid Control Surface value.')
      const record=words(0,0,port)
      const v=new DataView(record.buffer)
      v.setFloat32(0,x,true)
      v.setFloat32(4,w.initial,true)
      chunk(2102,record)
    }
    const paint:string[]=[],behavior:string[]=[]
    const ink=bgr(w.color),rail=bgr(w.rail)
    if(w.kind==='slider'||w.kind==='knob'){
      paint.push('FillColor = '+ink,'FillPressedColor = '+ink,'RailColor = '+rail)
      if(w.kind==='slider')behavior.push('Orientation = '+(w.vertical?'trVertical':'trHorizontal'))
    }else if(w.kind==='xy')paint.push('Color = '+rail,'CursorColor = '+ink,'CursorPressedColor = '+ink)
    else if(w.kind==='check')paint.push('CheckOffColor = '+rail,'CheckOnColor = '+ink)
    else paint.push('Color = '+ink)
    if(['check','button','label','number'].includes(w.kind)){
      paint.push('QuickFont.Color = '+bgr(w.text))
      behavior.push('QuickFont.Height = '+w.font)
      if(w.kind!=='number')behavior.push('Caption = '+clean(w.caption))
    }
    if(w.kind==='button')behavior.push('StayDown = '+(w.latch?'True':'False'))
    if(w.kind==='knob'||w.kind==='slider'||w.kind==='number'){
      behavior.push('Min = '+w.min,'Max = '+w.max,'DefaultValue = '+Math.round(w.min+w.initial*(w.max-w.min)),'MoveSpeed = '+w.speed)
    }
    if(w.hint)behavior.push('Hint = '+clean(w.hint))
    const property=(lines:string[])=>wide('control T'+types[id]+'\r\n'+lines.map(l=>'  '+l+'\r\n').join('')+'end\r\n')
    chunk(2105,property([...paint,...behavior]))
    chunk(2106,property(paint))
    chunk(2107,property(behavior))
    chunk(2101)
  }
  const data=new Uint8Array(parts.reduce((total,b)=>total+b.length,0))
  let pos=0
  for(const b of parts){data.set(b,pos);pos+=b.length}
  return data
}
