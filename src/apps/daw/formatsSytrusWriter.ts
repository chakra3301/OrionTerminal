import { writeSytrusFx } from './formatsSytrusFx'
import { defaultFmFx } from './fmFx'
import { zlibSync } from 'fflate'
import { defaultFm, fmCoefficients, type FmOperator, type FmSettings } from './fm'
import { faderGain } from './levels'
import { clamp } from './model'
import { cutoffPosition } from './fmMod'
import { fmTarget } from './fmMotion'
import { fmBands, routeFilter, type FmBus } from './fmRouting'

const inverseGain=(amount:number)=>Math.log1p(10*Math.max(0,amount))/Math.log(11)
// Construct a new v25 state. All tables, articulators, harmonic banks and
// routing controls are derived from the editable patch. No templates or
// data from the original plugin are required at runtime.
export function writeSytrus(fm:FmSettings=defaultFm,presetTune=0,modX=.5,modY=.5) {
  const bytes=new Uint8Array(256*1024)
  const view=new DataView(bytes.buffer)
  let pos=0
  function room(size:number) {
    if(pos+size>bytes.length)throw new Error('Simplify the FM envelopes and controller maps before exporting Sytrus. The decompressed patch exceeds 256 KiB.')
  }
  const int=(...values:number[])=>{
    room(4*values.length)
    for(const v of values){view.setInt32(pos,Math.round(v),true);pos+=4}
  }
  const float=(...values:number[])=>{
    room(4*values.length)
    for(const v of values){view.setFloat32(pos,v,true);pos+=4}
  }
  const point=(delta:number,level:number,tension=0,shape=0)=>{
    room(24)
    view.setFloat64(pos,delta,true)
    view.setFloat64(pos+8,level,true)
    view.setFloat32(pos+16,tension,true)
    view.setUint32(pos+20,shape,true)
    pos+=24
  }
  const map=(start:number,end:number)=>{
    int(3,3,2)
    point(0,start)
    point(1,end)
    int(0,-1,-1,-1,-1)
  }
  function stages(knobs?:number[],n=4){
    for(let i=0;i<n;i++)int(((knobs?.[i]??.5)-(i%4===2?.5:0))*256)
  }
  function articulate(neutral:number[],op?:FmOperator,filter?:FmBus|true) {
    neutral.forEach((level,index)=>{
      const env=op&&index===1?op:undefined
      const f=filter===true?undefined:filter
      const part=op??f
      const curve=part&&index<4?fmTarget(part,index):undefined
      const motion=part?.maps?.[index]
      int(3,0)
      float(1,1)
      if(curve){
        int(1,3,curve.points.length)
        const scale=curve.bpm?curve.bpm/60:2
        let prev=0
        for(const p of curve.points){
          point((p.time-prev)*scale,p.level,p.tension,p.shape)
          prev=p.time
        }
        int(curve.bpm?1:0,-1,curve.attack??Math.min(1,curve.points.length-1),curve.loop,curve.hold)
        stages(curve.knobs)
      }else{
        int(1,3,4)
        point(0,0)
        // Non-tempo-synced durations are in half seconds. A positive
        // tension approximates the exponential fall of an FM Operator.
        point((env?.attack??.005)*2,1)
        point((env?.decay??.25)*2,env?.sustain??1,env?5/Math.log1p(1e6):0)
        point((env?.release??.02)*2,0)
        int(0,env?-1:0,1,-1,2,128,128,0,128)
      }
      const lfo=motion?.lfo
      if(lfo){
        const e=lfo.amount
        int(2,3,e.points.length)
        const scale=lfo.sync?(e.bpm??120)/60:2
        let prev=0
        for(const p of e.points){
          point((p.time-prev)*scale,p.level,p.tension,p.shape)
          prev=p.time
        }
        int(+lfo.sync+2*+lfo.song,-1,-1,e.loop,e.hold,lfo.speed*65536,
          (lfo.shape??0)*128,(lfo.skew??0)*128,(lfo.pulse??0)*128,0)
      }else{
        int(2,3,2)
        point(0,.5)
        point(1,.5)
        int(0,0,-1,-1,-1,32000,0,0,0,0)
      }
      const settings=f??fm
      const x=op?index===1?op.levelX:index===2?op.modX:undefined:
        filter?index===2?settings.cutoffX:index===3?settings.resonanceX:undefined:undefined
      const y=op?index===1?op.levelY:index===2?op.modY:undefined:
        filter?index===2?settings.cutoffY:index===3?settings.resonanceY:undefined:undefined
      for(let j=0;j<6;j++) {
        const table=[motion?.key,motion?.velocity,x??motion?.x,y??motion?.y,undefined,motion?.unison][j]
        if(table?.length===65){
          const keep=table.map((_,i)=>i).filter(i=>!i||i===64||Math.abs(2*table[i]! - table[i-1]! - table[i+1]!)>1e-12)
          int(3,3,keep.length)
          let prev=0
          for(const i of keep){
            point((i-prev)/64,clamp(table[i]!,0,1))
            prev=i
          }
          int(0,-1,-1,-1,-1)
        }else map(level,level)
      }
    })
  }
  const total=fm.operators.reduce((n,op)=>n+(op.enabled?op.output*op.level:0),0)
  const volume=fm.native?fm.volume:.68*fm.volume/Math.max(1,total)
  int(clamp(128*inverseGain(volume),0,160),128,clamp(presetTune,-24,24))
  const route=(to:number,from:number,value:number)=>{
    view.setInt32(12+4*(9*to+from),Math.round(clamp(value,-1,1)*256),true)
  }
  const filtered=fm.filter!=='off'
  const position=(v:number)=>Math.sign(v)*inverseGain(Math.abs(v))
  fm.operators.forEach((op,source)=>{
    if(!op.enabled)return
    // Native modulation is a phase index of 8π times the fader gain.
    // Non-native patches use a quadratic index with a maximum of 8.
    fm.matrix[source]!.forEach((value,target)=>{
      const gain=fm.native?faderGain(Math.abs(value)):value**2/Math.PI
      route(target,source,Math.sign(value)*inverseGain(gain*fm.depth))
    })
    fm.ring?.[source]?.forEach((value,target)=>route(9+target,source,value))
    route(source,6,op.pan)
    if(fm.routing){
      route(source,7,position((fm.routing.aux?.[source]??0)*op.output))
      route(source,8,position(fm.routing.direct[source]!*op.output))
      fm.routing.filters.forEach((filter,i)=>route(6+i,source,position(filter.input[source]!*op.output)))
    }else if(filtered)route(6,source,inverseGain(op.output))
    else route(source,8,inverseGain(op.output))
  })
  if(fm.routing)fm.routing.filters.forEach((f,i)=>{
    route(6+i,7,position(f.aux??0))
    route(6+i,8,position(f.output))
  })
  else if(filtered)route(6,8,1)
  pos=660
  stages(fm.stages,8)
  int(fm.unison,fm.width*128,(fm.unisonLevel??100/128)*128,clamp(256*inverseGain(fm.detune/43.85),0,256),0,
    (fm.unisonPhase??0)*128)
  writeSytrusFx(25,view,fm.fx??defaultFmFx())
  pos=760
  int(modX*512,modY*512)
  // Zero-length UTF-16 comment, followed by six operator sections.
  pos=1138
  for(const op of fm.operators) {
    int((op.phase/360+1)%1*256,op.enabled?op.level*(op.inverted?-256:256):0,op.pitchRange??1200)
    pos+=28
    const frequency=(op.fixed?op.frequency:op.ratio)*2**(op.fine/1200)
    int(op.fixed?0:clamp(frequency*10000,1,640000),op.fixed?Math.min(999999,frequency*100):(op.offsetHz??0)*100,0)
    let shape=['Sine','Triangle','Saw','Square','Pulse'].indexOf(op.wave)
    room(2048)
    if(op.partials) {
      op.partials.levels.forEach((n,h)=>view.setFloat32(pos+4*h,n,true))
      op.partials.phases.forEach((n,h)=>view.setFloat32(pos+4*(h+256),n,true))
      shape=0
    } else if(shape<0) {
      const {real,imag}=fmCoefficients(op,0)
      let max=.00001
      for(let h=1;h<real.length;h++)max=Math.max(max,Math.hypot(real[h]!,imag[h]!))
      for(let h=1;h<real.length;h++) {
        const a=real[h]!,b=imag[h]!
        const level=Math.hypot(a,b)/max
        if(level<1e-6)continue
        view.setFloat32(pos+4*(h-1),level,true)
        const phase=(Math.atan2(a,b)/(2*Math.PI)+1)%1
        view.setFloat32(pos+4*(h-1+256),phase,true)
      }
      shape=0
    } else view.setFloat32(pos,1,true)
    pos+=2048
    int(op.wave==='Draw'&&!op.partials?0:op.shape??shape*128,0,0,0,128)
    pos+=8
    articulate([.5,1,1,.5,.5,1],op)
  }
  for(let i=0;i<3;i++) {
    const f=fm.routing?routeFilter(fm,i):undefined
    const kind=f?.filter??(i===0?fm.filter:'lowpass')
    const res=256*Math.sqrt(clamp(((f?.resonance??fm.resonance)-1)/2.5,0,1))
    const mix=f?fmBands(f).map(x=>128*inverseGain(x)):
      [kind==='lowpass'||kind==='notch'?128:0,kind==='bandpass'?128:0,kind==='highpass'||kind==='notch'?128:0]
    int(kind==='off'?0:f?.stages??1,128,256*cutoffPosition(f?.cutoff??fm.cutoff),res,
      ...mix,
      128,0,position(f?.next??0)*256)
    pos+=48
    map(0,1)
    pos++
    articulate([.5,1,.5,.5,1,1,1,1],undefined,f??(i===0?true:undefined))
  }
  pos+=40
  articulate([.5,1])
  pos+=2
  const packed=zlibSync(bytes.subarray(0,pos),{level:3})
  const state=new Uint8Array(packed.length+4)
  state.set([3,0,25,0])
  state.set(packed,4)
  return state
}
