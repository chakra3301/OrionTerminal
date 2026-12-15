// Some FL libraries store a complete Vorbis stream inside a WAVE file.
// The outer container can still supply cue and sample-loop metadata.
export function vorbisStream(bytes:ArrayBuffer){
  const v=new DataView(bytes)
  if(v.byteLength<44||v.getUint32(0)!==0x52494646||v.getUint32(8)!==0x57415645)return
  const end=v.getUint32(4,true)+8
  if(end>v.byteLength)return
  let vorbis=false
  for(let i=12;i+8<=end;){
    const tag=v.getUint32(i),n=v.getUint32(i+4,true)
    i+=8
    if(n>end-i)return
    if(tag===0x666d7420&&n>=16) {
      const code=v.getUint16(i,true)
      vorbis=code>=0x674f&&code<=0x6751||code>=0x676f&&code<=0x6771
    }
    if(vorbis&&tag===0x64617461&&n>=27&&v.getUint32(i)===0x4f676753&&v.getUint8(i+4)===0)
      return bytes.slice(i,i+n)
    i+=n+(n&1)
  }
}
