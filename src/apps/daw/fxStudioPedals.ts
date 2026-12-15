import type { Control } from './fx'
import type { ReadDial } from './fxStudioDsp'

const knob=(name:string,initial:number,max=6000,step=1):Control=>({name,min:0,max,initial,step,unit:''})
const unit=(name:string,initial=.5)=>knob(name,initial,1,.001)
const list=(name:string,choices:string[],initial=0):Control=>({...knob(name,initial,choices.length-1),choices})
const flag=(name:string,initial=0)=>list(name,['Off','On'],initial)

export const pedalNames=['Empty','Distortion','Chorus','Flanger','Phaser','Reverb','Delay','Gate','Tone EQ','Compressor','Modulator','Tube drive']
export const pedalLabels=[[],['Drive','Comb','Body','Glass'],['Width','Speed','Intensity'],['Width','Speed','Intensity'],
  ['Speed','Tune','Width','Intensity'],['Decay','Damping','Mix'],['Time','Decay','Mix'],['Attack','Release','Threshold'],
  ['Low','Middle','Treble','High'],['Threshold','Ratio','Attack','Release'],['Pitch','Amp','Pan','Rate'],['Low','High','Gain']]
export const pedalEq=[50,250,500,1000,2000,4000,8000,16000]
export const pedalSpecs:Record<string,Control>={
  input:unit('Input'),output:unit('Pedal out'),eqOn:flag('EQ'),
  cabinet:list('Cabinet',['Off','A · Open','B · Bright','C · Dark','D · Stack','E · Wide',
    ...Array.from({length:48},(_,i)=>'Cab '+(i+6))]),
}
const slots=['A','B','C','D']
const pedalWords=['input','output','eqOn',...pedalEq.map((_,i)=>'eq'+i),'cabinet']
pedalEq.forEach((hz,i)=>pedalSpecs['eq'+i]=unit(hz>=1000?hz/1000+' kHz':hz+' Hz'))
for(let i=0;i<5;i++){
  const id='p'+i
  pedalSpecs[id+'Kind']=list('Pedal '+(i+1),pedalNames,i?0:1)
  pedalSpecs[id+'On']=flag('Enabled',1)
  pedalWords[39+i]=id+'On'
  pedalWords[45+i]=id+'Kind'
  for(let j=0;j<4;j++){
    const key=id+slots[j]
    pedalSpecs[key]=unit('Pedal '+(i+1)+' · '+slots[j])
    pedalWords[13+i*5+j]=key
  }
}

// The portable bank stores 50 little-endian floats and a 256-byte label.
// Unused modules may contain the initial half value instead of zero.
export function pedalData(view:DataView){
  if((view.byteLength!==468&&view.byteLength!==472)||view.getUint32(0,true)!==0x464c5353||
    view.getUint32(4,true)!==460||view.getUint32(8,true)!==0x48435231)return
  if(view.byteLength===472&&view.getUint32(468,true)!==0)return
  const params:Record<string,number>={}
  for(let i=0;i<50;i++){
    const x=view.getFloat32(12+4*i,true),key=pedalWords[i]
    const c=key?pedalSpecs[key]:undefined
    if(!(x>=0&&x<=(c?.max??1)))return
    if(!key||!c)continue
    if(c.choices&&!Number.isInteger(x)&&!(x===.5&&i>=45))return
    params[key]=c.choices?Math.floor(x):x
  }
  return params
}
export function writePedals(p:ReadDial,source?:Uint8Array<ArrayBuffer>,preset=false){
  const bytes=source??new Uint8Array(preset?472:468),view=new DataView(bytes.buffer)
  const before=source?pedalData(view):undefined
  if(!before){
    view.setUint32(0,0x464c5353,true)
    view.setUint32(4,460,true)
    view.setUint32(8,0x48435231,true)
    bytes.set(new TextEncoder().encode('Orion'),212)
  }
  for(let i=0;i<50;i++){
    const key=pedalWords[i],value=key?p(key):.5
    if(!before||key&&before[key]!==value)view.setFloat32(12+i*4,value,true)
  }
  return bytes
}

// The saved frequency slider spans fourteen octaves. Delay time is in
// 192 subdivisions per beat, independent of the phaser sweep clock.
export const phaseHz=(value:number)=>1.25*2**(14*value/2048000)
export function phaseRate(p:ReadDial,bpm:number){
  const n=p('speed')
  const segment=(a:number,b:number,t:number)=>a*(b/a)**t
  const sync=!!p('sync')
  const hz=n<49152?segment(.025,sync?1/6:.15,n/49152):
    n<98304?segment(sync?1/6:.15,sync?.46:.81,(n-49152)/49152):
      n<147456?segment(sync?.46:.81,sync?4/3:3.6,(n-98304)/49152):
        segment(sync?4/3:3.6,sync?4.4:10,(n-147456)/49152)
  return sync?hz*bpm/120:segment(Math.max(.002,p('lowRate')/1000),Math.max(.002,p('highRate')/10000),
    Math.log(hz/.025)/Math.log(600))
}
const freq=(name:string,x:number)=>knob(name,x,2048000)
export const phaserSpecs:Record<string,Control>={
  min:freq('Minimum',896070),max:freq('Maximum',1588996),feedback:knob('Feedback',3000),manual:flag('Manual'),
  frequency:freq('Frequency',125),engine:list('Engine',['OTA','Classic']),speed:knob('Speed',1,196608),
  sync:flag('Host sync'),shape:list('Shape',['Triangle','Sine']),tension:knob('Tension',0),
  phase:knob('Start phase',0),stereo:knob('L / R phase',0),echo:flag('Echo'),keep:flag('Keep pitch'),
  echoMix:knob('Echo mix',0),pan:knob('Stereo',3000),time:knob('Time',1,768),echoSync:flag('Beat sync'),
  decay:knob('Feedback',0),lp:knob('Low pass',3200,2048000),hp:knob('High pass',2000,2048000),
  blend:knob('Dry / wet',50,100),mono:flag('Mono input'),noise:knob('Noise',0),gate:flag('Noise gate'),
  color:knob('Color',0),shelf:knob('Color Hz',5000,2048000),inputHP:knob('Input HP',2000,80000),
  feedbackHP:knob('Loop HP',2000,80000),lowRate:knob('Rate 1',25,150000),highRate:knob('Rate 2',150000,150000),
  scale:knob('LFO scale',6000),pull:knob('LFO pull',0),hq:flag('HQ',1),drive:knob('Drive',5000,650000),
  invert:flag('Invert FB'),
}
const modern=Object.keys(phaserSpecs)
const legacy=['min','max','feedback','manual','frequency','speed','sync','shape','tension','stereo','blend','mono',
  'noise','gate','echo','keep','echoMix','pan','time','echoSync','decay','lp','hp','color','shelf','inputHP',
  'feedbackHP','lowRate','highRate','scale','pull','hq']
// Some early presets migrated to v3 with old UI values outside the
// current dial range. Clamp these for playback, preserving their raw values
// only on no-op exchange. Times and buffer sizes never depend on raw data.
const migrated=new Set(['echo','keep','hp','blend','shelf','feedbackHP','highRate'])
export function phaserData(view:DataView){
  if(view.byteLength<4)return
  const version=view.getUint32(0,true)
  if(!(version===1&&view.byteLength===132||version===3&&view.byteLength===149&&view.getUint8(148)===0))return
  const params:Record<string,number>={}
  const fields=version===1?legacy:modern
  for(const [i,key] of fields.entries()){
    const x=view.getInt32(4+i*4,true),c=phaserSpecs[key]!
    if(x<0||x>c.max&&!migrated.has(key))return
    params[key]=Math.min(c.max,x)
  }
  return params
}
export function writePhaser(p:ReadDial,source?:Uint8Array<ArrayBuffer>){
  const old=source?.length===132&&modern.every(key=>legacy.includes(key)||p(key)===phaserSpecs[key]!.initial)
  const bytes=old?source:source?.length===149?source:new Uint8Array(149)
  const view=new DataView(bytes.buffer),before=phaserData(view)
  view.setUint32(0,old?1:3,true)
  for(const [i,key] of (old?legacy:modern).entries()){
    const value=Math.round(p(key))
    if(before?.[key]!==value)view.setInt32(4+i*4,value,true)
  }
  return bytes
}
