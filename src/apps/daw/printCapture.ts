import { Mixer } from './audioMixer'
import { encodePcm, renderDefaults } from './bounce'
import { prepareShaping } from './fxShaping'
import { makeChannel, makeInsert, type Project } from './model'
import { tempoMap } from './tempo'
import { activeNativeEffect, nativeDestination, renderNativeEffects } from './unitEffects'

export function printable(p:Project,bus:number|undefined) {
  const row=bus===undefined?undefined:p.inserts[bus]
  if(!bus||!row||row.bypass||!row.effects.some(f=>f?.enabled))return false
  // Isolated prints have no access to the other tracks' detector feeds.
  return !row.effects.some(f=>f?.enabled&&((f.type==='native'&&!activeNativeEffect(f))||(f.params?.sidechain??0)>0))
}

// Print only the armed insert's effects. The mic never feeds the speakers.
// The take is routed past these slots when placed, so it isn't processed twice.
export async function printCapture(p:Project,bus:number,file:File,step:number,signal:AbortSignal) {
  if(!printable(p,bus))throw new Error('Use a connected insert without external sidechain inputs to print effects.')
  const header=new DataView(await file.slice(0,44).arrayBuffer())
  const rate=header.getUint32(24,true)
  const bits=header.getUint16(34,true)===24?24:16
  const frames=header.getUint32(40,true)/header.getUint16(32,true)
  if(!frames||frames*2*bits/8+44>96*1024*1024)throw new Error('The stereo print would exceed 96 MiB. Your dry take is available from File.')
  signal.throwIfAborted()
  const decoder=new OfflineAudioContext(2,1,rate)
  const raw=await decoder.decodeAudioData(await file.arrayBuffer())
  const project:Project={...p,channels:[makeChannel('sample','Input',bus)],layers:undefined,
    inserts:p.inserts.map((row,i)=>({...makeInsert(i),volume:1,effects:i===bus?row.effects:[]})),
    automation:p.automation.filter(a=>a.target==='tempo'||(a.insert===bus&&a.target.startsWith('fx:')))}
  const clock=tempoMap(project)
  const mix=await renderNativeEffects(project,frames,rate,signal,undefined,async pass=>{
    const ctx=new OfflineAudioContext(2,frames,rate)
    await prepareShaping(ctx)
    const mixer=new Mixer(ctx,nativeDestination(ctx,pass))
    try {
      mixer.update(project,'song')
      mixer.automate(step,clock.step(clock.time(step)+frames/rate),0,15/p.bpm,clock)
      const player=ctx.createBufferSource()
      player.buffer=raw
      player.connect(mixer.insertInput(bus)!)
      signal.throwIfAborted()
      player.start()
      return await ctx.startRendering()
    } finally { mixer.destroy() }
  })
  signal.throwIfAborted()
  const wav=encodePcm(mix.getChannelData(0),mix.getChannelData(1),{...renderDefaults,rate,bits})
  return new File([wav],file.name.replace(/\.wav$/i,'')+' · FX.wav',{type:'audio/wav'})
}
