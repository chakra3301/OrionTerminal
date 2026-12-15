import { defaultGms, type GmsPatch } from './gms'

const bank:[string,string[],Record<number,number>][]=[
  ['Orion saw',['Saw','Square','Sine'],{}],
  ['Undertow',['Square Smooth','Saw Mean','Smooth Sub'],{
    0:.75,4:.08,5:.39,6:.6,7:.17,8:.66,12:.44,13:.14,16:.4,22:.44,44:.25,48:.52,49:.61,59:1/3,
  }],
  ['Glass keys',['Rhodes','Sine','Triangle'],{
    4:.16,5:.58,6:.3,7:.55,8:.71,12:.95,41:.08,42:.18,43:.61,48:.2,50:.43,51:.25,57:2/3,
    123:.43,133:.75,153:1,
  }],
  ['Twin lead',['Saw Retro','Saw','Triangle'],{
    4:.09,5:.55,7:.28,8:.6,12:.84,41:.28,42:.27,43:.78,48:.63,49:.37,56:.49,58:.63,59:1/3,
    117:.32,127:.82,147:1,
  }],
  ['Brushed steel',['Liquid','Square Retro','Saw'],{
    4:.12,5:.53,6:.39,7:.66,8:.73,12:.8,41:.12,42:.21,43:.76,48:.12,50:.65,51:.5,57:.598,
    124:.43,134:.55,154:1,
  }],
  ['Airglow',['Silk','String','Vocal'],{
    4:.65,5:.73,6:.82,7:.79,8:.73,12:.72,28:.06,34:.13,41:.41,42:.28,43:.84,48:.67,49:.45,
    55:1/3,59:2/3,124:.79,134:.72,154:1,
  }],
]
export const gmsPresets=bank.map(([name])=>name)
export function gmsPreset(index:number):GmsPatch {
  const p=defaultGms()
  const [name,waves,values]=bank[index]??bank[0]!
  p.name=name
  p.waves=waves.slice()
  Object.assign(p.values,values)
  return p
}
