import { readGrid, type GridMap } from './midiSurfaceGrid'
import { activeTarget, chTarget, level, normalized, targetValue, type Target } from './automation'
import { clamp, uid, type Channel, type Project } from './model'

export type SurfaceMessage={source:string;kind:'cc'|'note';channel:number;number:number;value:number}
export type Address=Omit<SurfaceMessage,'value'>
export type Behavior='pickup'|'jump'|'twos'|'offset'|'sign'|'press'
export type SurfaceBinding=Address&{action:string;behavior:Behavior;feedback?:boolean}
export type Profile={pads?:GridMap;name:string;links:SurfaceBinding[];pickup:boolean}
export type RemoteAction={id:string;title:string;group:string;analog?:boolean;row?:number;column?:Column}
export const columns=['volume','pan','mute','solo','select'] as const
type Column=typeof columns[number]
export const bankTitle:Record<Column,string>={volume:'Fader',pan:'Pan',mute:'Mute',solo:'Solo',select:'Select'}
export const behaviors:Record<Behavior,string>={press:'Button',pickup:'Pickup',jump:'Absolute',twos:'Relative ±1 / 127',offset:'Relative 65 / 63',sign:'Relative 1 / 65'}
export const controls:RemoteAction[]=[
  ...Object.entries({
    toggle:'Play / pause',stop:'Stop',play:'Play',arm:'Arm notes and automation',mode:'Song / pattern',
    loop:'Loop',click:'Metronome',back:'Back one bar',next:'Forward one bar',previousMarker:'Previous marker',nextMarker:'Next marker',
    undo:'Undo',redo:'Redo',
  }).map(([id,title])=>({id,title,group:'Transport'})),
  ...Object.entries({
    prevPattern:'Previous pattern',nextPattern:'Next pattern',prevChannel:'Previous channel',nextChannel:'Next channel',
    prevBus:'Previous insert',nextBus:'Next insert',bankLeft:'Previous bank of 8',bankRight:'Next bank of 8',
    mute:'Mute insert',solo:'Solo insert',playlist:'Playlist',piano:'Piano roll',rack:'Channel rack',mixer:'Mixer',
  }).map(([id,title])=>({id,title,group:'Navigation'})),
  ...Object.entries({
    live:'Open Performance',liveToggle:'Play / stop',liveStop:'Stop now',liveStopAll:'Stop all at sync',liveCancel:'Cancel queued clips',
    liveClick:'Metronome',livePrevRows:'Previous 8 tracks',liveNextRows:'Next 8 tracks',livePrevCols:'Previous 8 scenes',liveNextCols:'Next 8 scenes',
  }).map(([id,title])=>({id,title,group:'Performance'})),
  ...Object.entries({
    last:'Last tweaked control',volume:'Insert volume',pan:'Insert pan',separation:'Insert stereo separation',
    chVolume:'Channel volume',chPan:'Channel pan',chModX:'Channel Mod X',chModY:'Channel Mod Y',
    master:'Master volume',swing:'Swing',
  }).map(([id,title])=>({id,title,group:'Selected targets',analog:true})),
  ...columns.flatMap(column=>Array.from({length:8},(_,row)=>({
    id:column+row,title:bankTitle[column]+' '+(row+1),group:'Mixer bank',column,row,analog:column==='volume'||column==='pan',
  }))),
]
export const byAction=new Map(controls.map(c=>[c.id,c]))
export const addressId=(a:Address)=>[a.kind,a.channel,a.number].join('/')
export const addressText=(a:Address)=>'Ch '+(a.channel+1)+' · '+(a.kind==='cc'?'CC ':'Note ')+a.number
export const sameAddress=(a:Address,b:Address)=>addressId(a)===addressId(b)&&(!a.source||!b.source||a.source===b.source)
export const validAddress=(a:Address)=>!!a&&typeof a.source==='string'&&a.source.length<=256&&
  Number.isInteger(a.channel)&&a.channel>=0&&a.channel<16&&Number.isInteger(a.number)&&a.number>=0&&
  (a.kind==='note'?a.number<128:a.kind==='cc'&&a.number<120&&a.number!==64)
// Never send bank, Data Entry, RPN/NRPN, pedal or mode messages as feedback.
export const feedbackAllowed=(a:Address)=>validAddress(a)&&(a.kind==='note'||(
  ![0,6,32,38].includes(a.number)&&!(a.number>=64&&a.number<=69)&&!(a.number>=96&&a.number<=101)))
export function blankProfile(index:number):Profile{return {name:'Layout '+(index+1),links:[],pickup:false}}
export function assign(profile:Profile,b:SurfaceBinding):Profile{
  const action=byAction.get(b.action)
  if(!validAddress(b)||!action||typeof b.feedback!=='boolean'&&b.feedback!==undefined||
    !Object.hasOwn(behaviors,b.behavior)||(action.analog?b.kind!=='cc'||b.behavior==='press':b.behavior!=='press'))return profile
  const links=profile.links.filter(row=>row.action!==b.action&&!sameAddress(row,b))
  links.push({action:b.action,kind:b.kind,channel:b.channel,number:b.number,source:b.source,behavior:b.behavior,feedback:!!b.feedback&&feedbackAllowed(b)})
  return {...profile,links}
}
export function readLayouts(raw:unknown):Profile[] {
  return Array.from({length:4},(_,i)=>{
    let profile=blankProfile(i)
    if(!Array.isArray(raw))return profile
    const slot=raw[i] as Profile|undefined
    if(!slot||!Array.isArray(slot.links)||slot.links.length>controls.length||typeof slot.name!=='string')return profile
    profile.name=slot.name.slice(0,48).trim()||profile.name
    profile.pickup=slot.pickup===true
    const pads=readGrid(slot.pads)
    if(pads)profile.pads=pads
    for(const row of slot.links)if(row&&typeof row==='object')profile=assign(profile,row)
    return profile
  })
}
export function bind(profile:Profile,action:RemoteAction,msg:SurfaceMessage,anySource:boolean,row=false) {
  if(!validAddress(msg))return 'Choose a note or a CC other than sustain and channel mode messages.'
  if(action.analog&&msg.kind!=='cc')return 'Move a continuous controller for this assignment.'
  let result=profile
  for(let i=0;i<(row&&action.column?8:1);i++){
    const id=row&&action.column?action.column+i:action.id
    const previous=profile.links.find(l=>l.action===id)
    const link={...msg,number:msg.number+i,action:id,source:anySource?'':msg.source,
      behavior:previous?.behavior??(action.analog?'pickup' as const:'press' as const),feedback:false}
    if(!validAddress(link))return 'This eight-control row includes sustain or runs past the address limit.'
    result=assign(result,link)
  }
  return result
}
export type SurfaceFocus={project:Project;channel:Channel;index:number;bank:number;last?:Target}
export const mixerBank=(index:number)=>Math.max(0,Math.floor((index-1)/8))*8+1
export function surfaceTarget(a:RemoteAction,{project,channel,index,bank,last}:SurfaceFocus):Target|undefined {
  const insert=a.row===undefined?index:bank+a.row
  const key=a.column??a.id
  switch(key){
    case 'last':return last&&activeTarget(project,last)?last:undefined
    case 'master':return {insert:0,target:'volume'}
    case 'swing':return {insert:0,target:'swing'}
    case 'volume':case 'pan':case 'separation':return project.inserts[insert]?{insert,target:key}:undefined
    case 'chVolume':case 'chPan':case 'chModX':case 'chModY':{
      const control={chVolume:'volume',chPan:'pan',chModX:'modX',chModY:'modY'} as const
      const target={insert:channel.insert,target:chTarget(channel.id,control[key])}
      return activeTarget(project,target)?target:undefined
    }
  }
}
export function relative(raw:number,mode:Behavior) {
  if(mode==='twos')return raw===64?0:raw<64?raw:raw-128
  if(mode==='offset')return raw-64
  if(mode==='sign')return raw<64?raw:64-raw
  return 0
}

// A pickup lock follows the resolved target, not just the controller address.
// Re-arm on switching tracks or when a mouse gesture changes the last value.
type Pickup={sent?:number;seen:number;raw?:number;at:number;group:string;dest:string}
export function surfaceMotion(){
  const values=new Map<string,Pickup>()
  const buttons=new Set<string>()
  const id=(a:Address)=>addressId(a)+':'+a.source
  function trigger(msg:SurfaceMessage) {
    const key=id(msg)
    if(!msg.value){buttons.delete(key);return false}
    if(buttons.has(key))return false
    buttons.add(key)
    return true
  }
  function move(p:Project,target:Target,mode:Behavior,msg:SurfaceMessage,now=performance.now()){
    const dest=target.insert+':'+target.target
    const current=normalized(target.target,targetValue(p,target))
    const key=id(msg),last=values.get(key)
    const prev=last?.dest===dest?last:undefined
    const recent=!!prev&&now-prev.at<350
    const group=recent?prev.group:uid()
    const pos=msg.value/127
    const close=(a:number|undefined)=>a!==undefined&&Math.abs(a-current)<=1.1/127
    const sent=prev?.sent
    const pending=sent!==undefined&&recent&&prev.seen===current
    const caught=sent!==undefined&&(pending||close(sent))
    const crossed=prev?.raw!==undefined&&(prev.seen===current||close(prev.seen))&&(pos-current)*(prev.raw-current)<=0
    if(mode==='pickup'&&!caught&&!crossed&&!close(pos)){
      values.set(key,{at:now,group,raw:pos,seen:current,dest})
      return {pickup:Math.round(current*127),group}
    }
    const position=mode==='pickup'||mode==='jump'?pos:clamp((pending?sent:current)+relative(msg.value,mode)/127,0,1)
    values.set(key,{at:now,group,raw:pos,sent:position,seen:current,dest})
    return {value:level(target.target,position),group}
  }
  function reset(){values.clear();buttons.clear()}
  return {trigger,move,reset}
}
