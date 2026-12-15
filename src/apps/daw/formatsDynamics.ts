import { settings } from './fx'
import { decodeLimiterState, limiterAmount, limiterMs, limiterRanges, limiterRatio, limiterStateValid, limiterTime, panRate, panSpeed } from './fxDynamics'
import { clamp, type Effect } from './model'

// Plugin state layout follows the FLP descriptors for Fruity Limiter and
// PanOMatic at fileformats.org. Scales come from stepped level/LFO probes.
const gain=(n:number,base=7)=>(base**(n/1000)-1)/(base-1)
const position=(v:number,base=7)=>1000*Math.log1p(v*(base-1))/Math.log(base)
const level=(n:number,base=7)=>n===0?-80:20*Math.log10(gain(n,base))
const fromLevel=(db:number,base=7)=>db<=-80?0:position(10**(db/20),base)

export function readEffect(name:string,state:DataView,_bpm:number):Effect|undefined {
  const word=(i:number)=>state.getInt32(4*i,true)
  switch(name.toLowerCase()){
    case 'fruity panomatic': {
      if(state.byteLength!==24||word(0)<0||word(0)>256||word(1)<0||word(1)>320||
         word(2)<0||word(2)>2||word(3)<0||word(3)>2||word(4)<0||word(4)>128||
         word(5)<0||word(5)>55000)return
      return {type:'panomatic',enabled:true,mix:1,amount:.5,params:{
        pan:word(0)/128-1,volume:word(1)/256,shape:word(2),target:word(3),depth:word(4)/128,rate:panRate(word(5)),
      }}
    }
    case 'fruity limiter': {
      if(!limiterStateValid(state))return
      // Preserve the inactive parameter bank, display flags, reserved bytes
      // and external sidechain index when saving an edited project.
      const nativeState=btoa(String.fromCharCode(...new Uint8Array(state.buffer,state.byteOffset,state.byteLength)))
      return {type:'limiter',enabled:true,mix:1,amount:.5,nativeState,params:{
        native:1,limitGain:level(word(1)),saturation:gain(word(2),3),limitCeiling:level(word(3),3),
        limitAttack:limiterMs(word(4)),attackCurve:word(5)-1,limitRelease:limiterMs(word(6)),releaseCurve:word(7)-1,
        hold:limiterMs(word(8)),compThreshold:level(word(9)),compRatio:limiterRatio(word(10)/1000),
        compKnee:word(11)/1000,compAttack:limiterMs(word(12)),compRelease:limiterMs(word(13)),
        compCurve:word(14)-1,compRms:limiterMs(word(15)),gateGain:gain(word(16)),
        gateThreshold:level(word(17)),gateRelease:limiterMs(word(18)),
        sidechain:word(0)>=6?clamp(word(41),0,125):0,
        safety:word(0)===7?state.getUint8(168)&1:0,
      }}
    }
  }
}

export function writeEffect(fx:Effect,_bpm:number,_preset:boolean):{name:string;state:Uint8Array}|undefined {
  if(fx.type!=='panomatic'&&fx.type!=='limiter')return
  const p=settings(fx)
  if(fx.type==='panomatic'){
    const state=new Uint8Array(24),view=new DataView(state.buffer)
    const values=[128*(1+p('pan')),256*p('volume'),p('shape'),p('target'),128*p('depth'),panSpeed(p('rate'))]
    values.forEach((n,i)=>view.setInt32(i*4,Math.round(n),true))
    return {name:'Fruity PanOMatic',state}
  }
  const original=fx.nativeState&&decodeLimiterState(fx.nativeState)
  const state=original&&(!p('safety')||original.length===169)&&(!p('sidechain')||original.length>=168)?original:new Uint8Array(169)
  const view=new DataView(state.buffer)
  const put=(i:number,v:number)=>view.setInt32(i*4,Math.round(v),true)
  if(state!==original){
    if(original)state.set(original)
    else {put(37,50);put(39,0x01010101)}
    put(0,7)
  }
  const values=[
    fromLevel(p(p('native')?'limitGain':'gain')),position(p('native')?p('saturation'):1-p('softness'),3),fromLevel(p(p('native')?'limitCeiling':'ceiling'),3),
    limiterTime(p(p('native')?'limitAttack':'attack')),p('attackCurve')+1,limiterTime(p(p('native')?'limitRelease':'release')),p('releaseCurve')+1,
    limiterTime(p('hold')),fromLevel(p('compThreshold')),1000*limiterAmount(p('compRatio')),
    1000*p('compKnee'),limiterTime(p('compAttack')),limiterTime(p('compRelease')),p('compCurve')+1,
    limiterTime(p('compRms')),position(p('gateGain')),fromLevel(p('gateThreshold')),limiterTime(p('gateRelease')),
  ]
  values.forEach((value,i)=>{
    const [min,max]=limiterRanges[i]!
    put(i+1,clamp(value,min,max))
    if(!original)put(i+19,clamp(value,min,max))
  })
  if(state.length>=168)put(41,p('sidechain'))
  if(state.length===169)state[168]=(state[168]!&0xfe)|p('safety')
  return {name:'Fruity Limiter',state}
}
