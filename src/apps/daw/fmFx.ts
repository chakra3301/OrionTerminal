// Raw values make the signed output trims and integer delay times reversible.
// Layout is shared by the editor, validation and versioned preset exchange.
const chorus=[
  ['order','Voices',0,9,4],['depth','Depth',0,1024,512],['speed','Speed',0,1024,768],
  ['delay','Delay',0,128,8],['spread','Spread',0,128,128],['cross','Cross',-128,128,-32],
  ['wet','Wet',-128,128,128],['dry','Dry',0,128,128],['wetOnly','Wet only',-1,0,-1],
] as const
const delay=[
  ['feedback','Feedback',0,128,64],['time','Time',0,384,144],['offset','Offset',-512,512,0],
  ['level','Level',-128,128,64],['mode','Mode',0,2,0],['sync','Sync',0,1,1],['on','On',0,1,0],
] as const
const reverb=[
  ['low','Low cut',19,3000,75],['high','High cut',5,221,40],['pre','Pre-delay',0,384,0],
  ['size','Size',1,100,40],['diffusion','Diffusion',0,100,100],['decay','Decay',1,200,15],
  ['damping','Damping',5,221,40],['color','Color',0,4,2],['level','Level',-128,128,25],['on','On',0,1,0],
] as const
type Settings<T extends readonly (readonly [string,...unknown[]])[]>=Record<T[number][0],number>
export type FmFx={chorus:Settings<typeof chorus>;delay:Settings<typeof delay>[];reverb:Settings<typeof reverb>}
export const fxControls={chorus,delay,reverb}
export function defaultFmFx():FmFx {
  const init=<T extends typeof chorus|typeof delay|typeof reverb>(defs:T)=>
    Object.fromEntries(defs.map(([key,,,,v])=>[key,v])) as Settings<T>
  return {chorus:init(chorus),delay:[init(delay),init(delay),init(delay)],reverb:init(reverb)}
}
export function cloneFx(fx?:FmFx) {
  return fx&&{chorus:{...fx.chorus},delay:fx.delay.map(d=>({...d})),reverb:{...fx.reverb}}
}
export function validFx(fx?:FmFx) {
  if(fx===undefined)return true
  function valid(v:Record<string,number>,spec:typeof chorus|typeof delay|typeof reverb) {
    return !!v&&spec.every(([key,,min,max])=>Number.isInteger(v[key])&&v[key]!>=min&&v[key]!<=max)
  }
  return !!fx&&valid(fx.chorus,chorus)&&valid(fx.reverb,reverb)&&Array.isArray(fx.delay)&&
    fx.delay.length===3&&Array.from(fx.delay).every(v=>valid(v,delay))
}
