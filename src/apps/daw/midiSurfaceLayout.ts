// Portable layouts deliberately exclude port names, device IDs and all output
// permissions. Revalidate both directions: addresses on different hardware may
// collide once they become portable.
import { assign, blankProfile, controls, type Profile, type SurfaceBinding, validAddress } from './midiSurface'
import { readGrid } from './midiSurfaceGrid'

const format='orionmidi'
export const maxLayoutBytes=65536
export function checkLayoutSize(source:string){
  if(source.length>maxLayoutBytes||new TextEncoder().encode(source).length>maxLayoutBytes)
    throw Error('Keep controller files under 64 KiB.')
}
function plain(value:unknown,keys:string[]):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k))
}
export function addBinding(layout:Profile,b:SurfaceBinding):Profile{
  if(!validAddress(b))throw Error('Choose note 0–127 or CC 0–119 on a MIDI channel. CC 64 is reserved for sustain.')
  const next=assign(layout,b)
  if(next===layout)throw Error('Unsupported controller action or response type.')
  if(next.links.length!==layout.links.length+1)
    throw Error('Each action and MIDI address must be unique across all input ports.')
  return next
}
export function readLayout(source:string){
  checkLayoutSize(source)
  let data:unknown
  try{data=JSON.parse(source.replace(/^\ufeff/,''))}catch{throw Error('Invalid controller layout JSON.')}
  if(!plain(data,['format','version','name','links','pickup','pads'])||data.format!==format||data.version!==1)
    throw Error('Choose a version 1 Orion MIDI controller layout.')
  if(typeof data.name!=='string'||!data.name.trim()||data.name.length>48||/[\x00-\x1f\x7f]/.test(data.name)||
    typeof data.pickup!=='boolean'||!Array.isArray(data.links)||data.links.length>controls.length)
    throw Error('Invalid layout name, pickup setting or link list.')
  let profile:Profile={...blankProfile(0),name:data.name.trim(),pickup:data.pickup}
  if(data.pads!==undefined){
    const pads=data.pads
    if(!plain(pads,['first','channel','flip'])||typeof pads.flip!=='boolean')throw Error('Invalid pad layout.')
    profile.pads=readGrid({...pads,feedback:false} as Profile['pads'])
    if(!profile.pads)throw Error('Choose a first pad between 0 and 56 and a valid MIDI channel.')
  }
  for(const link of data.links){
    if(!plain(link,['number','channel','kind','action','behavior'])||typeof link.behavior!=='string'||typeof link.action!=='string')
      throw Error('Invalid controller mapping.')
    profile=addBinding(profile,{...link,source:'',feedback:false} as SurfaceBinding)
  }
  if(!profile.links.length&&!profile.pads)throw Error('Add at least one controller or pad mapping.')
  return profile
}
export function writeLayout({name,pickup,links,pads}:Profile){
  const source=JSON.stringify({
    format,version:1,name,pickup,
    links:links.map(({action,kind,number,channel,behavior})=>({action,kind,number,channel,behavior})),
    pads:pads&&{first:pads.first,channel:pads.channel,flip:pads.flip},
  },null,2)
  readLayout(source)
  return source
}
