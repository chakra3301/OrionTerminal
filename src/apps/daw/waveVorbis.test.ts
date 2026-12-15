// @vitest-environment node
import { expect, it } from 'vitest'
import { vorbisStream } from './waveVorbis'

it('finds a complete Vorbis bitstream inside RIFF without mistaking ordinary PCM for Ogg',()=>{
  const v=new DataView(new ArrayBuffer(110))
  v.setUint32(0,0x52494646);v.setUint32(4,102,true);v.setUint32(8,0x57415645)
  v.setUint32(12,0x666d7420);v.setUint32(16,26,true);v.setUint16(20,0x674f,true)
  v.setUint32(46,0x4a554e4b);v.setUint32(50,3,true)
  v.setUint32(58,0x64617461);v.setUint32(62,43,true)
  v.setUint32(66,0x4f676753)
  expect(vorbisStream(v.buffer)).toEqual(v.buffer.slice(66,109))
  v.setUint16(20,1,true)
  expect(vorbisStream(v.buffer)).toBeUndefined()
  v.setUint16(20,0x674f,true)
  v.setUint32(62,51,true)
  expect(vorbisStream(v.buffer)).toBeUndefined()
  v.setUint32(62,43,true)
  expect(vorbisStream(v.buffer.slice(0,-1))).toBeUndefined()
})
