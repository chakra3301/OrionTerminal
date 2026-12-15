import { initialBands, settings, eqWidth, type EqBand } from './fx'
import { eqFrequency, eqPosition } from './insertEq'
import { clamp, type Effect } from './model'
import { spaceKeys, spaceSpecs } from './fxSpace'

// Event 213 fixed-word layouts are documented at fileformats.org. The
// dial conversions below use independently measured impulse responses.
export const legacyNames=['Fruity 7 Band EQ','Fruity Reeverb','Fruity Parametric EQ']
const centers=[63,250,500,1500,3000,5000,8000]
const freeTypes:EqBand['type'][]=['lowpass','bandpass','highpass','notch','lowshelf','peaking','highshelf']
// During import a Free Filter with an unusual range becomes one active EQ
// band. Distinguish its native automation IDs from Parametric EQ 2's IDs.
export const freeFilterBand=new WeakSet<Effect>()
export const legacyRoom=new WeakMap<Effect,number>()
const eq=():Effect=>({type:'eq',mix:1,amount:.5,enabled:true,params:{trim:0},bands:initialBands()})
const ok=(x:number,max:number)=>x>=0&&x<=max

// FL 3.6 sends predate the revision word. The control order matches
// revision 1, but the payload contains normalized single-precision dials.
export function oldFloatDials(view:DataView,scales:readonly number[]) {
  if(view.byteLength!==scales.length*4)return
  const migrated=new DataView(new ArrayBuffer(view.byteLength+4))
  migrated.setUint32(0,1,true)
  for(const [i,scale] of scales.entries()){
    const value=view.getFloat32(i*4,true)
    if(!(value===0||value>=1e-7&&value<=1))return
    migrated.setInt32(4+i*4,Math.round(value*scale),true)
  }
  return migrated
}

export function readLegacy(name:string,view:DataView):Effect|undefined {
  const length=view.byteLength
  if(length<4)return
  const n=(i:number)=>view.getInt32(i*4,true)
  switch(name.toLowerCase()) {
    case 'fruity parametric eq': {
      if(length!==116||!ok(n(28),256))return
      const fx=eq()
      for(const [i,band] of fx.bands!.entries()){
        if(!ok(n(i+21),7)||Math.abs(n(i))>1800||!ok(n(i+7),65536)||!ok(n(i+14),65536))return
        band.type=freeTypes[n(i+21)-1]??'peaking'
        band.enabled=n(i+21)!==0
        band.frequency=20*1000**(n(i+7)/65536)
        band.gain=n(i)/100
        band.q=clamp(eqWidth(band.type).toQ(n(i+14)),.1,18)
      }
      // EQ 1 has a fader (including true silence), not EQ 2's ±18 dB knob.
      fx.params={legacyVolume:n(28)}
      return fx
    }
    case 'fruity 7 band eq': {
      if(length!==32||n(0)!==1)return
      const fx=eq()
      for(const [i,band] of fx.bands!.entries()){
        if(Math.abs(n(i+1))>1800)return
        band.gain=n(i+1)/100
        band.frequency=centers[i]!
        // Measured half-gain points span two octaves at 250–1500 Hz
        // and one octave at 3 and 5 kHz. Outer bands are shelves.
        band.q=i===0||i===6?Math.SQRT1_2:i<4?2/3:Math.SQRT2
      }
      return fx
    }
    case 'fruity free filter': {
      if(!((length===20&&n(0)===1)||(length===21&&n(0)===2&&view.getUint8(20)<=1))||
        ![1,2,3,4].every(i=>ok(n(i),1024)))return
      const type=freeTypes[clamp(Math.floor((n(1)-100)*7/600),0,6)]!
      const frequency=clamp(eqFrequency(n(2)/1024),20,16000)
      const q=.1+18.9*n(3)/1024
      if((type==='lowpass'||type==='highpass')&&q>=.35&&q<=12)
        return {type,mix:1,amount:.5,enabled:true,params:{cutoff:frequency,q,slope:0,trim:0}}
      const fx=eq()
      for(const [i,band] of fx.bands!.entries())band.enabled=i===3
      const gain=['lowshelf','peaking','highshelf'].includes(type)?36*(n(4)/1024-.5):0
      fx.bands![3]={type,frequency,gain,enabled:true,q:clamp(q,.1,18)}
      freeFilterBand.add(fx)
      return fx
    }
    case 'fruity chorus': {
      if(length===48){
        const migrated=oldFloatDials(view,[1024,5000,1024,5000,5000,5000,1024,1024,1024,1024,5000,1024])
        return migrated&&readLegacy(name,migrated)
      }
      if(length!==52||n(0)!==1||![1,3,7,8,9,10,12].every(i=>ok(n(i),1024))||
        ![2,4,5,6,11].every(i=>ok(n(i),5000)))return
      // Preserve each LFO. The single-rate midpoint remains a usable
      // fallback when the host cannot register an audio worklet.
      const depth=n(2)/2000
      const rate=[4,5,6].reduce((sum,i)=>sum+5*(n(i)/5000)**2,0)/3
      return {type:'chorus',mix:1,amount:.5,enabled:true,params:{
        native:1,...Object.fromEntries(spaceKeys.chorus.map((key,i)=>[key,n(i+1)])),
        time:clamp(30*n(1)/1024+depth,2,30),depth:Math.max(depth,.05),
        rate:Math.max(rate,.04),spread:n(3)/1024,feedback:0,trim:0,
      }}
    }
    case 'fruity reeverb': {
      if(length===40){
        const migrated=oldFloatDials(view,[65536,65536,250,65536,65536,40,65536,65536,65536,65536])
        return migrated&&readLegacy(name,migrated)
      }
      if(length!==44||n(0)!==1||![1,2,4,5,7,8,9,10].every(i=>ok(n(i),65536))||
        !ok(n(3),250)||!ok(n(6),40))return
      const dry=n(9),wet=n(10)
      const fx:Effect={type:'reverb',mix:wet/Math.max(1,dry+wet),amount:.5,enabled:true,params:{
        lowCut:clamp(n(1)*4000/65536,20,2000),highCut:clamp(Math.min(n(2),n(8))*24000/65536,450,20000),
        pre:Math.min(240,n(3)),size:n(4)/65536,diffusion:Math.max(.05,n(5)/65536),
        decay:clamp(.1+n(7)*20/65536,.18,4.5),trim:0,
      }}
      legacyRoom.set(fx,dry/65536)
      return fx
    }
  }
}

export function writeLegacy(fx:Effect,preset:boolean) {
  const get=settings(fx)
  const words=(...values:number[])=>{
    const buf=new Uint8Array(values.length*4)
    const view=new DataView(buf.buffer)
    values.forEach((v,i)=>view.setInt32(4*i,Math.round(v),true))
    return buf
  }
  if(fx.type==='lowpass'||fx.type==='highpass'){
    const state=new Uint8Array(21)
    state.set(words(2,fx.type==='lowpass'?100:300,1024*eqPosition(get('cutoff')),clamp(1024*(get('q')-.1)/18.9,14,644),512))
    return state
  }
  if(fx.type==='chorus'&&fx.params?.native)return words(1,...spaceKeys.chorus.map(get))
  const depth=clamp(get('depth'),0,2.5)
  const delay=1024*clamp((get('time')-depth)/30,0,1)
  const rate=5000*Math.sqrt(clamp(get('rate')/5,0,1))
  return words(1,delay,depth*2000,get('spread')*1024,rate,rate,rate,0,0,0,0,2500,preset&&fx.mix<.75?0:1024)
}

export function readCompressor(view:DataView):Effect|undefined{
  const n=(i:number)=>view.getInt32(4*i,true)
  if(view.byteLength===24){
    const data=oldFloatDials(view,[600,296,600,4000,3999,7])
    if(!data)return
    const level=(i:number)=>data.getInt32(4*i,true)
    data.setInt32(4,level(1)-600,true)
    data.setInt32(8,level(2)+4,true)
    data.setInt32(12,level(3)-300,true)
    data.setInt32(20,Math.max(1,Math.round((level(5)+1)/10)),true)
    return readCompressor(data)
  }
  if(view.byteLength<28||n(0)<1||n(0)>3||view.byteLength!==24+n(0)*4)return
  const extra:Record<string,number>={uiRevision:n(0)}
  if(n(0)>=2)extra.uiMeter=n(7)
  if(n(0)>=3)extra.uiMode=n(8)
  for(const [i,key] of spaceKeys.compressor.entries())extra[key]=n(i+1)
  for(const [key,value] of Object.entries(extra)){
    const spec=spaceSpecs.compressor[key]!
    if(value<spec.min||value>spec.max)return
  }
  return {type:'compressor',mix:1,enabled:true,amount:.5,params:{
    native:1,...extra,
    threshold:n(1)/10,ratio:clamp(n(2)/10,1,20),trim:clamp(n(3)/10,-24,18),
    attack:clamp(n(4)/10,.1,250),release:clamp(n(5),10,1000),knee:[0,6,7,15][n(6)&3]!,
  }}
}
