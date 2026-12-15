import { Reader, finishImport } from './formatsBinary'
import { readClassic } from './formatsClassic'
import { readPercussion } from './formatsPercussion'
import { readGms } from './formatsGms'
import { readMorphine } from './formatsMorphine'
import { emptyProject, makeChannel } from './model'
import { importFL } from './formatsFlReader'
import { importMidi } from './formatsMidi'

export { exportFsc, exportFst, exportFlp, exportMixerPreset } from './formatsFlWriter'
export { importMixerPreset, preparePatcher, importVfxPreset } from './formatsFlReader'
export { importAutomationPreset, exportAutomationPreset, prepareAutomationPreset, type AutomationPreset } from './formatsAutomationPreset'
export type { VfxOutput } from './formatsVfx'
export { canExportMixerPreset } from './formatsFlEffects'
export { exportFlZip, exportPlayableFlZip, importFlZip } from './formatsZip'
export { exportMidi } from './formatsMidi'
export { openFlPresetSource, exportFlPreset, exportFlGeneratorEdit, presetChannelValues, type FlPresetSource } from './formatsFlPresetSource'
export { listFlGenerators, openFlGenerator, openFlSource, inspectFlEdits, exportFlEdits, type FlSource } from './formatsFlEdits'

export function importSequence(bytes: Uint8Array, filename: string) {
  if (bytes.length > 128 * 1024 * 1024) throw new Error('Sequence files must be 128 MB or smaller.')
  if(/\.mrp$/i.test(filename)){
    const warnings=new Set<string>()
    const patch=readMorphine(bytes,warnings)
    if(!patch)throw new Error('This Morphine preset is damaged or unsupported.')
    const p=emptyProject()
    const channel=makeChannel(patch.noise?'sample':'additive',patch.name,1)
    channel.additive=patch.additive
    channel.source=patch.noise??'Morphine'
    channel.release=patch.release
    p.channels.push(channel)
    return finishImport(p,filename,warnings)
  }
  if(/\.tbio$/i.test(filename)){
    const warnings=new Set<string>()
    const patch=readClassic('Toxic Biohazard',bytes,warnings)
    if(!patch)throw new Error('This Toxic Biohazard preset is damaged or unsupported.')
    if(bytes.length===9914)patch.name=filename.replace(/\.tbio$/i,'').slice(0,127)
    const p=emptyProject()
    p.channels.push({...makeChannel('toxic',patch.name,1),source:'Toxic Biohazard',classic:patch})
    return finishImport(p,filename,warnings)
  }
  if(/\.dmpatch$/i.test(filename)){
    const warnings=new Set<string>()
    const patch=readPercussion('Drumpad',bytes,warnings)
    if(!patch)throw new Error('This Drumpad preset is damaged or unsupported.')
    const p=emptyProject()
    p.channels.push({...makeChannel('drumpad',patch.name,1),source:'Drumpad',percussion:patch})
    return finishImport(p,filename,warnings)
  }
  if(/\.gmsynth$/i.test(filename)){
    const warnings=new Set<string>()
    const patch=readGms(bytes,warnings)
    if(!patch)throw new Error('This GMS instrument file is damaged or unsupported.')
    const p=emptyProject()
    p.channels.push({...makeChannel('gms',patch.name,1),source:'GMS',gms:patch})
    return finishImport(p,filename,warnings)
  }
  const signature = new Reader(bytes).tag()
  if (signature === 'MThd') return importMidi(bytes, filename)
  if (signature === 'FLhd') return importFL(bytes, filename)
  throw new Error('Choose an FL Studio project, score, supported channel preset or standard MIDI file.')
}
