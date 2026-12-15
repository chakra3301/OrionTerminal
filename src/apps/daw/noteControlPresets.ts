import { autoMap, defaultEnvelope, defaultKeyboard, dot, newArticulator, type Articulator, type ModCurve } from './noteController'

export const keyMaps=['Two octaves · white','Chromatic octave','White octave','Full keyboard','Gross Beat · 36 slots','Pitch · eight octaves','Reverse octave','Velocity and hold']
export function keyboardPreset(index:number){
  const p=defaultKeyboard()
  if(index===1||index===2||index===6)p.low=60
  if(index===3){p.low=0;p.high=127}
  if(index===4)p.high=83
  if(index===5){p.low=12;p.high=108}
  if(index===7){p.off=true;p.offValue=.5;p.attack=96;p.release=160}
  autoMap(p,index===0||index===2?'white':index===6?'reverse':'all')
  return p
}
export const envelopeMaps=['Default','Velocity gate','Note gate','Note decay','Note LFO','Key switches · C2–G2','XY crossfade','Empty']
export function envelopePreset(index:number){
  const p=defaultEnvelope()
  if(!index)return p
  if(index===6)p.view=[0,4,6,4]
  p.parts=p.parts.map((_,i)=>{
    const a=newArticulator(index===4||index===7)
    const env=a.curves[0]!
    if(index===1||index===2||index===5){
      env.points=[dot(0,1,0,0),dot(1,1),dot(1,0)]
      env.options=[0,-1,-1,-1,1]
      if(index===1)a.curves[3]!.points[0]!.y=0
      if(index===5)a.low=a.high=24+i
    }
    if(index===3)env.points=[dot(0,1,0,0),dot(1.6,0,.335)]
    if(index===4){
      const lfo=a.curves[1]!
      lfo.knobs[0]=40898
      lfo.options=[3,-1,-1,-1,-1]
      lfo.points[0]!.y=1
    }
    if(index===6){
      env.options[1]=0
      a.values[0]=256
      a.levels[0]=1
      for(let j=0;j<2;j++){
        const end=(i>>j)&1
        a.curves[4+j]!.points=[dot(0,1-end,0,0),dot(1,end,end?.25:-.25)]
      }
    }
    return a
  })
  return p
}

export function setArtValue(a:Articulator,index:number,value:number){
  a.values[index]=value
  if(index<3)a.levels[index]=value/256
  else if(index<7)a.curves[0]!.knobs[index-3]=value
  else a.curves[1]!.knobs[index-7]=value
}

export function insertNode(curve:ModCurve,x:number,y:number){
  if(curve.points.length>=4096)return
  const i=curve.points.findIndex(pt=>pt.x>x)
  if(i<0){curve.points.push(dot(x,y));return}
  curve.points.splice(i,0,dot(x,y))
  for(let j=2;j<5;j++)if(curve.options[j]!>=i)curve.options[j]=curve.options[j]!+1
}
export function removeNode(curve:ModCurve,index:number){
  if(index<=0||index>=curve.points.length)return
  curve.points.splice(index,1)
  for(let i=2;i<5;i++)if(curve.options[i]!>=index)
    curve.options[i]=curve.options[i]===index?-1:curve.options[i]!-1
}
