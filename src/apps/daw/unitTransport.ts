import { invoke, isTauri } from '@tauri-apps/api/core'

export function unitRequest(header:unknown,audio?:Uint8Array) {
  const bytes=new TextEncoder().encode(JSON.stringify(header))
  if(bytes.length>1024*1024 || (audio && audio.length>44+4*44100*180))throw new Error('Native plugin request is too large.')
  const frame=new Uint8Array(bytes.length+1+(audio?.length??0))
  frame.set(bytes)
  if(audio)frame.set(audio,bytes.length+1)
  return frame
}

export async function unitCommand(header:unknown,audio?:Uint8Array) {
  if(!isTauri())throw new Error('Open Orion Studio on macOS to use installed native plugins.')
  return invoke<ArrayBuffer>('daw_audio_unit',unitRequest(header,audio))
}
