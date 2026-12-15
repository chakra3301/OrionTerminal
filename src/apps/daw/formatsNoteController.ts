import { newArticulator, newCurve, validNoteController, type Articulator, type EnvelopeController, type KeyController, type ModCurve, type NoteController } from './noteController'

function keyboard(v:DataView):KeyController|undefined {
  const version=v.byteLength===501?0:v.getInt32(0,true)
  // Early presets stored just ten octaves without a version field. Modern state keeps
  // four extra keys beyond MIDI's 0..127. Preserve the whole table.
  const keys=v.byteLength===501?120:132
  if(v.byteLength!==501&&v.byteLength!==549&&v.byteLength!==553)return
  const start=keys===120?8:12
  const values=Array.from({length:keys},(_,i)=>v.getFloat32(start+i*4,true))
  while(values.length<132)values.push(values.at(-1)!)
  const end=start+4*keys
  const p:KeyController={kind:'keyctrl',version,values,low:v.getInt32(end,true),high:v.getInt32(end+4,true),
    attack:v.getInt32(start-8,true),release:v.getInt32(start-4,true),
    offValue:v.byteLength===549?0:v.getFloat32(end+8,true),off:!!v.getUint8(v.byteLength-1)}
  return validNoteController(p)?p:undefined
}
function readEnvelope(v:DataView):EnvelopeController|undefined {
  if(v.byteLength<380||v.byteLength>512*1024)return
  let at=0,budget=16384
  const int=()=>{const n=v.getInt32(at,true);at+=4;return n}
  const float=()=>{const n=v.getFloat32(at,true);at+=4;return n}
  const double=()=>{const n=v.getFloat64(at,true);at+=8;return n}
  const words=(n:number)=>Array.from({length:n},int)
  const version=int()
  const legacy=version===5
  if(!legacy&&version!==6&&version!==0x60003)return
  const controls=Array.from({length:legacy?4:8},()=>words(11))
  const p:EnvelopeController={kind:'envctrl',version,x:legacy?.5:int()/65536,y:legacy?.5:int()/65536,view:words(4),parts:[]}
  for(const values of controls) {
    const mode=int()
    if((mode!==0&&mode!==1)||int()!==3)return
    const levels=Array.from({length:3},float)
    const curves:ModCurve[]=[]
    for(let i=0;i<(legacy?4:7);i++){
      if(int()!==Math.min(i+1,3)||int()!==3)return
      const count=int()
      if(count<1||count>4096||(budget-=count)<0||at+24*count>v.byteLength)return
      let x=0
      const points=Array.from({length:count},()=>({x:x+=double(),y:double(),tension:float(),flags:int()}))
      curves.push({points,options:words(5),knobs:words(i===0?4:i===1?5:0)})
    }
    while(curves.length<7)curves.push(newCurve(curves.length,!!mode))
    const a:Articulator={values,levels,bipolar:!!mode,curves,low:int(),high:int()}
    p.parts.push(a)
  }
  while(p.parts.length<8)p.parts.push(newArticulator(true))
  return at===v.byteLength&&validNoteController(p)?p:undefined
}

export function readNoteController(name:string,v:DataView):NoteController|undefined {
  try{return /Keyboard/i.test(name)?keyboard(v):readEnvelope(v)}catch{return}
}
export function writeNoteController(p:NoteController):Uint8Array {
  if(!validNoteController(p))throw new Error('Invalid note controller state.')
  if(p.kind==='keyctrl'){
    const legacy=p.version===0&&(p.high<120||p.high===256)&&p.values.slice(120).every(n=>n===p.values[119])
    const keys=legacy?120:132
    const bytes=new Uint8Array(legacy?501:p.version===1&&!p.offValue?549:553)
    const v=new DataView(bytes.buffer)
    const start=legacy?8:12
    if(!legacy)v.setInt32(0,bytes.length===553?2:1,true)
    v.setInt32(start-8,p.attack,true)
    v.setInt32(start-4,p.release,true)
    for(let i=0;i<keys;i++)v.setFloat32(start+4*i,p.values[i]!,true)
    v.setInt32(start+keys*4,p.low,true)
    v.setInt32(start+4+keys*4,p.high,true)
    if(bytes.length!==549)v.setFloat32(start+keys*4+8,p.offValue,true)
    bytes[bytes.length-1]=+p.off
    return bytes
  }
  // Eight articulators share global performance controls. The editor
  // values are separate from the live integer parameter bank at the head.
  // FL's four-articulator format predates the XY plane and random map.
  // Only upgrade when an edit uses one of the extended fields.
  const legacy=p.version===5&&p.x===.5&&p.y===.5&&p.view[1]!<4&&
    p.parts.slice(0,4).every(a=>a.curves.slice(4).every((c,i)=>JSON.stringify(c)===JSON.stringify(newCurve(4+i,a.bipolar))))&&
    p.parts.slice(4).every(a=>JSON.stringify(a)===JSON.stringify(newArticulator(true)))
  const parts=legacy?p.parts.slice(0,4):p.parts
  const count=legacy?4:7
  const n=parts.reduce((n,a)=>n+a.curves.slice(0,count).reduce((total,c)=>total+c.points.length,0),0)
  const bytes=new Uint8Array((legacy?196+4*192:380+8*288)+n*24)
  const v=new DataView(bytes.buffer)
  let at=0
  const int=(n:number)=>{v.setInt32(at,n,true);at+=4}
  const float=(n:number)=>{v.setFloat32(at,n,true);at+=4}
  const double=(n:number)=>{v.setFloat64(at,n,true);at+=8}
  int(p.version===5&&!legacy?6:p.version)
  for(const a of parts)a.values.forEach(int)
  if(!legacy){
    int(Math.round(p.x*65536))
    int(Math.round(p.y*65536))
  }
  p.view.forEach(int)
  for(const a of parts) {
    int(+a.bipolar)
    int(3)
    a.levels.forEach(float)
    a.curves.slice(0,count).forEach((c,index)=>{
      int(Math.min(3,index+1))
      int(3)
      int(c.points.length)
      let x=0
      for(const point of c.points){
        double(point.x-x)
        x=point.x
        double(point.y)
        float(point.tension)
        int(point.flags)
      }
      c.options.forEach(int)
      c.knobs.forEach(int)
    })
    int(a.low)
    int(a.high)
  }
  if(at!==bytes.length)throw new Error('Envelope Controller state length mismatch.')
  return bytes
}
