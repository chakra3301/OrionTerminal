import { invoke, isTauri } from '@tauri-apps/api/core'

// Keep local art in the detached image decoder. Never inject SVG markup
// into the document or allow references to remote images or fonts.
export function localPictureType(key:string,bytes:Uint8Array){
  if(/\.png$/i.test(key)&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)return 'image/png'
  if(/\.jpe?g$/i.test(key)&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg'
  if(/\.svg$/i.test(key)){
    const s=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
    if(/<svg\b/i.test(s)&&!/<(?:script|iframe|object|embed|video|audio|foreignobject|animate|set|!entity)\b|@import|<\?xml-stylesheet|\son[a-z]+\s*=/i.test(s)
      &&!/(?:href|src)\s*=\s*["'](?!#|data:image\/(?:png|jpeg);base64,)|url\(\s*(?!#)/i.test(s))return 'image/svg+xml'
  }
}
export function localPictureKey(m:{factory?:string;data?:string}){
  return m.data??(isTauri()?m.factory:undefined)
}
export async function resolvePicture(key:string){
  const data=await invoke<ArrayBuffer>('daw_visual_image',{key})
  const type=localPictureType(key,new Uint8Array(data))
  if(!type)throw Error('This template uses unsupported artwork. Relink it in Add content.')
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result))
    reader.onerror=()=>reject(Error('Could not read this artwork.'))
    reader.readAsDataURL(new Blob([data],{type}))
  })
}
