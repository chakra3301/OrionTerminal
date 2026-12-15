import { fnFlag, fnValue, functionFlags, functionRanges, timeKnob, type FunctionFlag, type FunctionKey } from './channelFunctions'
import { clamp, type Channel } from './model'
import type { RackEntry } from './formatsFlChannel'

function assign(c:Channel,k:FunctionKey,x:number){
  const [lo,hi,initial]=functionRanges[k]
  if(x>=lo&&x<=hi&&x!==initial)(c.misc??={})[k]=x
}
function flag(c:Channel,k:FunctionFlag,v:boolean) {
  if(v!==functionFlags[k])(c.misc??={})[k]=v
}
// The pre-FL 6 channel blocks use 128 steps for the same range that
// newer writers encode as 12800. The 5.3 preview already uses new units.
export const channelScale=(version:number)=>version>0&&version<5_003_000?100:1

export function readFunctions(row:RackEntry,id:number,value:number,d:DataView,version=0) {
  if(row.type===5)return
  const c=row.channel
  const int=(off:number)=>d.getInt32(off,true)
  // Early presets store linear subdivisions (48 per step). 193 marks
  // the open end of the gate or arpeggiator, now 1447 on the time knob.
  const timing=(n:number)=>version>0&&version<3_005_002&&n>=0&&n<=193?n===193?1447:timeKnob(n/48):n
  if(id===89)assign(c,'shift',timing(value))
  else if(id===97)assign(c,'swing',value)
  else if(id===138) {
    assign(c,'modY',(value&65535)-128)
    assign(c,'modX',(value>>>16)-128)
  }else if(id===221&&d.byteLength>=9){
    if(int(0)>0&&int(0)<=64)c.sampler={...c.sampler,polyphony:int(0)}
    assign(c,'slide',timing(int(4)))
    flag(c,'mono',!!(d.getUint8(8)&1))
    flag(c,'porta',!!(d.getUint8(8)&2))
  }else if(id===209&&d.byteLength>=20){
    assign(c,'feedback',int(0)*channelScale(version))
    assign(c,'pan',clamp(int(4)*channelScale(version)-6400,-6400,6400))
    assign(c,'pitch',int(8))
    assign(c,'echoes',int(12))
    assign(c,'delay',int(16))
  }else if(id===215&&d.byteLength>=64){
    flag(c,'pingPong',!!(d.getUint8(10)&2))
    flag(c,'fat',!!(d.getUint8(10)&4))
    assign(c,'direction',int(40))
    assign(c,'range',int(44))
    assign(c,'chord',int(48))
    assign(c,'time',Math.min(1447,timing(int(52))))
    assign(c,'arpGate',int(56))
    flag(c,'arpSlide',!!d.getUint8(60))
    flag(c,'fullPorta',!!d.getUint8(62))
    flag(c,'addRoot',!!d.getUint8(63))
    if(d.byteLength>=66)assign(c,'gate',timing(d.getUint16(64,true)))
    if(d.byteLength<76)return
    if(int(72)>0&&int(68)>=0&&int(68)<=int(72)){
      assign(c,'low',int(68))
      assign(c,'high',int(72))
    }
    if(d.byteLength>=96)assign(c,'repeat',int(92))
  }else if(id===228&&d.byteLength>=16){
    const group=row.tracker?'key':'velocity'
    row.tracker=true
    assign(c,group+'Mid' as FunctionKey,int(0))
    assign(c,group+'Pan' as FunctionKey,int(4))
    assign(c,group+'X' as FunctionKey,int(8))
    assign(c,group+'Y' as FunctionKey,int(12))
  }else if(id===229&&d.byteLength>=20){
    assign(c,'levelPan',int(0)*channelScale(version))
    assign(c,'levelX',int(12))
    assign(c,'levelY',int(16))
  }
}

export function writeFunctions(d:DataView,c:Channel) {
  const f=c.misc
  const int=(at:number,key:FunctionKey)=>d.setInt32(at,fnValue(f,key),true)
  d.setUint8(10,(f?.fat?4:0)|(f?.pingPong?2:0))
  int(40,'direction')
  int(44,'range')
  int(48,'chord')
  int(52,'time')
  int(56,'arpGate')
  d.setUint8(60,Number(!!f?.arpSlide))
  d.setUint8(62,Number(fnFlag(f,'fullPorta')))
  d.setUint8(63,Number(!!f?.addRoot))
  int(64,'gate')
  int(68,'low')
  d.setInt32(72,fnValue(f,'high')===127?256:fnValue(f,'high'),true)
  int(92,'repeat')
}

type Writer={numeric:(id:number,n:number)=>void;blob:(id:number,b:Uint8Array)=>void}
export function writeChannelControls(out:Writer,c:Channel) {
  const f=c.misc
  const n=(key:FunctionKey)=>fnValue(f,key)
  const block=(id:number,values:number[],flags?:number)=>{
    const bytes=new Uint8Array(values.length*4+Number(flags!==undefined)),d=new DataView(bytes.buffer)
    values.forEach((x,i)=>d.setInt32(4*i,x,true))
    if(flags!==undefined)bytes[bytes.length-1]=flags
    out.blob(id,bytes)
  }
  if(f?.shift)out.numeric(89,f.shift)
  if(f?.swing!==undefined)out.numeric(97,f.swing)
  if(f?.feedback||f?.pan||f?.pitch||f?.delay!==undefined||f?.echoes||f?.modX||f?.modY){
    block(209,[n('feedback'),n('pan')+6400,n('pitch'),n('echoes'),n('delay')])
    out.numeric(138,n('modY')+128+65536*(n('modX')+128))
  }
  if(c.sampler?.polyphony||f?.mono||f?.porta||f?.slide!==undefined)
    block(221,[c.sampler?.polyphony??0,n('slide')],(f?.mono?1:0)|(f?.porta?2:0))
  if(c.multiplier!==undefined||f?.levelPan||f?.levelX||f?.levelY)
    block(229,[n('levelPan'),Math.round((c.multiplier??1)*12800),0,n('levelX'),n('levelY')])
  if(f&&(Object.keys(f).some(k=>k.startsWith('velocity')||k.startsWith('key')))){
    for(const track of ['velocity','key'] as const)block(228,[n(`${track}Mid`),n(`${track}Pan`),n(`${track}X`),n(`${track}Y`)])
  }
}
