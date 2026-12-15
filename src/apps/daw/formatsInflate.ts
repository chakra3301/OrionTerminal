import { Unzlib } from 'fflate'

// The payload starts with a revision and one zlib stream. Feed small blocks
// to bound output growth, including when opening an untrusted project.
// fflate skips zlib's Adler trailer, so verify it separately.
export const patchLimit=256*1024
export function inflatePatch(data:Uint8Array,limit=patchLimit,minimum=25_000) {
  if(data.length<10||limit<minimum||limit>2*1024*1024)return
  const bytes=new Uint8Array(limit)
  let size=0
  const stream=new Unzlib(chunk=>{
    if(chunk.length>limit-size)throw new Error('Oversized compressed patch')
    bytes.set(chunk,size)
    size+=chunk.length
  })
  for(let i=4;i<data.length;i+=2048)stream.push(data.subarray(i,i+2048),i+2048>=data.length)
  if(size<minimum)return
  let a=1,b=0
  for(let i=0;i<size;i++) {
    a=(a+bytes[i]!)%65521
    b=(b+a)%65521
  }
  if(new DataView(data.buffer,data.byteOffset+data.length-4,4).getUint32(0)!==b*65536+a)return
  return new DataView(bytes.buffer,0,size)
}
