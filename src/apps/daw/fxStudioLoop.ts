import type { Control } from './fx'
import type { ReadDial } from './fxStudioDsp'

const dial=(name:string,initial:number,max=10000,min=0,step=1):Control=>({name,min,max,initial,step,unit:''})
const list=(name:string,choices:string[],initial=0):Control=>({...dial(name,initial,choices.length-1),choices})
const flag=(name:string,initial=0)=>list(name,['Off','On'],initial)
const knob=(name:string,x=.5)=>dial(name,x,1,0,.001)

export const shortLimiter:Record<string,Control>={
  input:dial('Input',0,10000,-10000),intensity:dial('Emphasis',5013),soft:list('Clipping',['Hard','Soft']),
  match:flag('Level match'),bypass:flag('Bypass'),uiMeter:flag('Meter',1),uiExtra:dial('Extra',10000),
}
export const scratchControls:Record<string,Control>={
  position:knob('Platter',0),active:flag('Record',1),accel:knob('Acceleration'),sensitivity:knob('Sensitivity',.25),
  pan:knob('Pan'),level:knob('Volume',.78),hold:flag('Hold',1),speed:knob('Speed'),mute:flag('Mute'),
  smooth1:knob('Smooth 1'),smooth2:knob('Smooth 2',.908),smooth3:knob('Smooth 3',.999),smooth4:knob('Smooth 4',.4),
  uiMode:dial('Mode',9,255),irPeak:dial('Source',1,64,0,.001),
}
export const scratchWords=Object.keys(scratchControls).slice(0,14)
const level=(name:string)=>dial(name,12800,16000)
export const loopRate=['1/32','1/16','1/12','1/8','1/6','1/4','1/3','1/2','1 bar','2 bars','4 bars','8 bars','16 bars']
export const loopControls:Record<string,Control>={
  dry:level('Dry'),loopA:level('Loop A'),loopB:level('Loop B'),reverse:dial('Reverse',0),
  shift:dial('Shift',0),up:dial('Down / up',0),sensitivity:dial('Sensitivity',512,1024),
  ratio:dial('A / B',500,8000,1),minimum:dial('Min. length',8,24),spread:dial('Spread',512,1024),
  bounce:dial('Bouncing',512,1024),sidechain:dial('Sidechain',0,125),sendOut:dial('Send',0,125),
  mode:list('Mode',['Auto','Bounce','Adaptive','Tempo']),bypass:flag('Bypass'),ignore:dial('Ignore',0),
  skip:flag('Ignore hits'),flush:flag('Flush'),deterministic:flag('Repeatable'),trigger:dial('Tempo trigger',0,24),
  uiExtra:dial('Trigger',0,64),uiFlags:dial('Options',0,255),clear:flag('Clear on stop',1),
  look:flag('Lookahead',1),source:list('Detect',['Left','Right','Both'],2),stereo:flag('Stereo',1),
  uiTail:dial('Routing',0,125),uiBus:dial('Outputs',0,125),uiVersion:dial('Revision',4,8,3),
  clickA:dial('Catch A',0,65535),clickB:dial('Catch B',0,65535),
}
const words=Object.keys(loopControls).slice(0,20)
export function readLoop(view:DataView){
  if(view.byteLength<4)return
  const version=view.getUint32(0,true)
  if(view.byteLength!==(version===3?85:version===4?94:version===8?110:-1))return
  const p:Record<string,number>={uiVersion:version}
  words.forEach((key,i)=>p[key]=view.getInt32(i*4+4,true))
  const start=version===8?92:84
  if(version===8){
    p.uiExtra=view.getInt32(84,true);p.uiFlags=view.getInt32(88,true)
    p.uiTail=view.getInt32(102,true);p.uiBus=view.getInt32(106,true)
  }
  p.clear=view.getUint8(start)
  if(version!==3){
    p.look=view.getUint8(start+1)
    p.source=view.getInt32(start+2,true)
    p.stereo=view.getInt32(start+6,true)
  }
  for(const [key,value] of Object.entries(p)){
    const {min,max}=loopControls[key]!
    if(value<min||value>max)return
  }
  return p
}
export function writeLoop(p:ReadDial){
  let version=p('uiVersion')
  if(version===3&&(!p('look')||p('source')!==2||!p('stereo')))version=4
  if(version!==3&&version!==8)version=4
  const start=version===8?92:84
  const bytes=new Uint8Array(version===3?85:version===8?110:94)
  const view=new DataView(bytes.buffer)
  view.setUint32(0,version,true)
  words.forEach((key,i)=>view.setInt32(4+i*4,p(key),true))
  if(version===8){
    view.setInt32(84,p('uiExtra'),true);view.setInt32(88,p('uiFlags'),true)
    view.setInt32(102,p('uiTail'),true);view.setInt32(106,p('uiBus'),true)
  }
  bytes[start]=p('clear')
  if(version!==3){
    bytes[start+1]=p('look')
    view.setInt32(start+2,p('source'),true)
    view.setInt32(start+6,p('stereo'),true)
  }
  return bytes
}
