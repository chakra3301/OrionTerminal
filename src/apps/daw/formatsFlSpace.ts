import { graphicKey, graphicMap } from './fxStudioGraphic'
import { studioNames, studioSpecs, studioValue } from './fxStudio'
import type { Effect } from './model'

type Kind='equo'|'luxeverb'
const equo=Object.keys(studioSpecs.equo)
const luxe=Object.keys(studioSpecs.luxeverb)
const base=(type:Kind,params:Record<string,number>):Effect=>({type,params,amount:.5,enabled:true,mix:1})

// The graphic equalizer keeps a snapshot of the current sliders, three
// switches per band, then the eight morph banks and the static master.
function graphic(view:DataView){
  const version=view.getInt32(0,true)
  if(!(version===3&&view.byteLength===4139||version===4&&view.byteLength===4143))return
  const params:Record<string,number>={uiVersion:version}
  const maps:NonNullable<Effect['maps']>={}
  const value=(index:number)=>view.getFloat32(4+4*index,true)
  for(let i=0;i<1023;i++){
    if(i<186&&i%2){
      if(view.getUint32(4+4*i,true)>2)return
    }else if(!(value(i)>=0&&value(i)<=2))return
  }
  for(let k=0;k<3;k++){
    const store=(key:string,get:(j:number)=>number,initial=1)=>{
      const map=graphicMap(get)
      if(map.some(q=>q.y!==initial*.5))maps[key]=map
    }
    store('current'+k,j=>value(6*j+k*2))
    store('state'+k,j=>view.getUint32(8+8*(3*j+k),true),0)
    for(let i=0;i<9;i++)store(graphicKey((i+1)%9,k),j=>value(186+93*i+3*j+k))
  }
  for(let i=0;i<10;i++)params[equo[i]!]=view.getInt32(4096+4*i,true)
  for(let i=0;i<3;i++)params[equo[10+i]!]=view.getUint8(4136+i)
  if(version===4)params.uiFlag=view.getInt32(4139,true)
  return {...base('equo',params),maps}
}

function luxeVerb(view:DataView){
  const version=view.getInt32(0,true)
  if(![7,8,9].includes(version)||view.byteLength!==({7:165,8:169,9:211} as Record<number,number>)[version])return
  const params:Record<string,number>={uiVersion:version,sidechain:view.getInt32(4,true)}
  for(let i=0;i<5;i++)params[luxe[52+i]!]=view.getUint8(8+i)
  const count=version===7?38:version===8?39:49
  for(let i=0;i<count;i++)params[luxe[i]!]=view.getInt32(13+i*4,true)
  if(version===9){
    // Some early factory states carry non-boolean tail bytes.
    for(const [i,key] of ['uiOptionA','uiOptionB'].entries()){
      const n=view.getUint8(209+i)
      if(n>1)params[key]=n
      else params['sync'+(i+1)]=n
    }
  }
  return base('luxeverb',params)
}

export function readSpace(type:Kind,view:DataView):Effect|undefined {
  if(view.byteLength<4)return
  const effect=type==='equo'?graphic(view):luxeVerb(view)
  if(!effect)return
  for(const [name,value] of Object.entries(effect.params!)){
    const spec=studioSpecs[type][name]
    if(!spec||value<spec.min||value>spec.max)return
  }
  return effect
}

export function writeSpace(type:Kind,fx:Effect){
  const get=(key:string)=>Math.round(studioValue(type,fx.params,key))
  const name=studioNames[type]
  if(type==='equo'){
    const version=get('uiVersion'),state=new Uint8Array(version===3?4139:4143),view=new DataView(state.buffer)
    view.setInt32(0,version,true)
    for(let j=0;j<31;j++)for(let k=0;k<3;k++){
      const index=3*j+k
      const value=(key:string,fallback=.5)=>2*(fx.maps?.[key]?.[j]?.y??fallback)
      view.setFloat32(4+8*index,value('current'+k),true)
      view.setInt32(8+8*index,Math.round(value('state'+k,0)),true)
      for(let i=0;i<9;i++)view.setFloat32(4+4*(186+i*93+index),value(graphicKey((i+1)%9,k)),true)
    }
    for(let i=0;i<10;i++)view.setInt32(4096+4*i,get(equo[i]!),true)
    for(let i=0;i<3;i++)state[4136+i]=get(equo[10+i]!)
    if(version===4)view.setInt32(4139,get('uiFlag'),true)
    return {name,state}
  }
  const version=get('pitchMode')?9:get('uiVersion')
  const state=new Uint8Array(version===7?165:version===8?169:211),view=new DataView(state.buffer)
  view.setInt32(0,version,true)
  view.setInt32(4,get('sidechain'),true)
  for(let i=0;i<5;i++)state[8+i]=get(luxe[52+i]!)
  for(let i=0;i<(version===7?38:version===8?39:49);i++)view.setInt32(13+4*i,get(luxe[i]!),true)
  if(version===9){
    state[209]=get('sync1')||get('uiOptionA')
    state[210]=get('sync2')||get('uiOptionB')
  }
  return {name,state}
}
