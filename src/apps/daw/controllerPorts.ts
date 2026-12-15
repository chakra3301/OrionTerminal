import { surfacePorts } from './surface'
import { padPorts, isPad } from './controllerPad'
import type { ControllerOutput, Effect } from './model'

export function mixerOutputs(fx?:Pick<Effect,'type'|'surface'>|null):readonly ControllerOutput[]{
  if(!fx)return []
  if(fx.type==='surface')return surfacePorts(fx)
  if(isPad(fx.type))return padPorts(fx.type)
  return fx.type==='formula'?['formula']:fx.type==='peak'?['sum','peak','lfo']:[]
}

export const portNames:Record<ControllerOutput,string>={
  note:'Note',velocity:'Velocity',art1:'Articulator 1',art2:'Articulator 2',art3:'Articulator 3',art4:'Articulator 4',
  art5:'Articulator 5',art6:'Articulator 6',art7:'Articulator 7',art8:'Articulator 8',peak:'Peak',lfo:'LFO',sum:'Peak + LFO',
  formula:'Out',x:'X',y:'Y',z:'Z',
}
