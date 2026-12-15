// MiniSynth stores its 43 normalized controls as little-endian floats.
// Parse only this exact version and skip the platform-dependent patch name.
// See fileformats.org/audio/music-project/flp/plugin/minisynth/.
const signature=[0x99,0x46,0x4c,0x53,0x0d,0x0a,0x1a,0x0a]
export function readMini(view:DataView){
  const word=(i:number)=>view.getUint32(i,true)
  const tag=(i:number,name:string)=>[...name].every((c,j)=>view.getUint8(i+j)===c.charCodeAt(0))
  if(view.byteLength<214||!tag(0,'SSLF')||word(4)!==view.byteLength-8||signature.some((n,i)=>view.getUint8(i+8)!==n))return
  const size=view.getUint16(28,true)*2
  const end=30+size
  if(view.byteLength!==214+size||!tag(16,'HEAD')||word(20)!==size+6||word(24)!==0x10001||
    !tag(end,'DATA')||word(end+4)!==176||!tag(end+8,'0rev'))return
  const values=Array.from({length:43},(_,i)=>view.getFloat32(end+12+4*i,true))
  if(values.every(n=>Number.isFinite(n)&&n>=0&&n<=1))return values
}
export function writeMini(values:readonly number[]){
  if(values.length!==43||!values.every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw new Error('Invalid MiniSynth controls.')
  const bytes=new Uint8Array(214)
  const view=new DataView(bytes.buffer)
  const word=(i:number,n:number)=>view.setUint32(i,n,true)
  const tag=(i:number,name:string)=>bytes.set(new TextEncoder().encode(name),i)
  tag(0,'SSLF')
  word(4,206)
  bytes.set(signature,8)
  tag(16,'HEAD')
  word(20,6)
  word(24,0x10001)
  tag(30,'DATA')
  word(34,176)
  tag(38,'0rev')
  values.forEach((v,i)=>view.setFloat32(42+4*i,v,true))
  return bytes
}
