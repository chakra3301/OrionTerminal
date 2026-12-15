import { clamp, type Channel } from './model'
import { gain } from './audioNodes'
import { bend, type Motion } from './expression'
import { currentKeys, selectKeysZone } from './keysBank'
import { defaultKeys, keyBanks, keysBank } from './keysSettings'
import { keysDecay, keysRelease, type KeysStrip } from './keysStrip'

export function prepareKeys(c:Channel,key:number,velocity:number,start:number,sensitivity:number,strip?:KeysStrip) {
  const patch=c.piano??defaultKeys()
  const name=keysBank(patch.name)
  const values=strip?.at(start)??patch.values
  const bank=currentKeys(name)
  const v=clamp(Math.round(velocity*128),1,127)
  const hardness=2*values[2]!-1+(2*values[3]!-1)*(v-100)/100
  const zone=bank?selectKeysZone(bank,clamp(Math.round(key+hardness*5),0,127),v):undefined
  const high=clamp((key-60)/48,0,1)
  const tuning=(Math.sin(Math.round(key)*1.831+.2)*50*values[9]!*values[9]!+
    (values[10]!-.5)*100*high*high+(strip?0:values[8]!*200-100))
  const dynamics=clamp((v/100)**(values[6]!*3.2),.005,1.9)
  const amount=clamp(values[4]!+(values[5]!-.5)*(100-v)/64,0,1)
  const cutoff=Math.max(500,20500*2**(-5.4*amount))
  const width=clamp((key-60)*values[7]!/39,-.94,.94)
  const tail=clamp((bank&&!bank.releaseHigh&&key>=95?3.8:keysRelease(values[1]!))*sensitivity,.008,9)
  return {name,zone,tuning,dynamics,cutoff,width,tail,decay:keysDecay(values[0]!),hardness,
    factor:bank?.factor??1,electric:name===keyBanks[2],organ:name===keyBanks[3]}
}

type Timbre=ReturnType<typeof prepareKeys>
type Source=AudioBufferSourceNode|OscillatorNode

export function playKeys(ctx:BaseAudioContext,target:AudioNode,t:Timbre,key:number,start:number,
  stop:number,duration:number,elapsed:number,played:number,motion?:Motion[],strip?:KeysStrip) {
  const notes:Source[]=[]
  const {zone,organ,electric}=t
  const amp=gain(ctx,1)
  const envelope=(time:number)=>Math.max(.00001,Math.exp(-6.91*time/t.decay))
  amp.gain.setValueAtTime(envelope(elapsed),start)
  const gate=start+duration
  amp.gain.exponentialRampToValueAtTime(envelope(elapsed+duration),gate)
  amp.gain.exponentialRampToValueAtTime(.000001,stop)
  const color=ctx.createBiquadFilter()
  color.type='lowpass'
  color.Q.value=-3
  color.frequency.value=Math.min(ctx.sampleRate/2,t.cutoff)
  // Velocity changes sample selection as well as level. Keep the gain stage
  // linear so the different electric piano layers retain their own attack.
  const power=gain(ctx,t.dynamics*(zone?t.factor*.29:1))
  amp.connect(color).connect(power)
  if(t.width){
    const balance=ctx.createStereoPanner()
    balance.pan.value=t.width
    power.connect(balance).connect(target)
  }else power.connect(target)

  const connect=(source:Source,into:AudioNode,offset=0)=>{
    source.connect(into)
    if(motion)bend(source,motion,start)
    strip?.tune(source)
    if('buffer' in source)source.start(start,offset)
    else source.start(start)
    source.stop(stop)
    notes.push(source)
  }

  if(zone) {
    const sample=ctx.createBufferSource()
    sample.buffer=zone.audio
    const rate=clamp(2**((key-zone.root+t.tuning*.01)/12),1/128,128)
    sample.playbackRate.value=rate
    let offset=played*rate
    if(zone.end>zone.start) {
      sample.loop=true
      sample.loopStart=zone.start
      sample.loopEnd=zone.end
      if(offset>=zone.end)offset=zone.start+((offset-zone.start)%(zone.end-zone.start))
    }
    if(offset<zone.audio.duration)connect(sample,amp,offset)
  }else{
    // Independent modal instrument for sessions without a local sample set.
    // Use separate decay times for the soundboard, tines and hammer, and
    // a stretched string pair above the wound bass register.
    const f=440*2**((key+t.tuning*.01-69)/12)
    const brightness=clamp(.4+.4*t.hardness+.23*t.dynamics,.02,1)
    const ring=clamp(3*2**((54-key)/26),.4,7)
    const part=(ratio:number,weight:number,seconds:number,partials?:number[])=>{
      if(f*ratio>ctx.sampleRate*.48)return
      const level=(time:number)=>weight*Math.exp(-time/seconds)
      if(level(elapsed)<.00001)return
      const osc=ctx.createOscillator()
      osc.frequency.value=f*ratio
      const phase=2*Math.PI*f*ratio*played
      if(partials||phase){
        const harmonics=partials??[1]
        const real=new Float32Array(1+harmonics.length)
        const imag=new Float32Array(real.length)
        harmonics.forEach((a,i)=>{
          real[i+1]=a*Math.sin((i+1)*phase)
          imag[i+1]=a*Math.cos((i+1)*phase)
        })
        osc.setPeriodicWave(ctx.createPeriodicWave(real,imag,{disableNormalization:true}))
      }
      const depth=gain(ctx,level(elapsed))
      if(Number.isFinite(seconds)){
        depth.gain.setValueAtTime(level(elapsed),start)
        depth.gain.exponentialRampToValueAtTime(Math.max(.000001,level(elapsed+stop-start)),stop)
      }
      depth.connect(amp)
      connect(osc,depth)
    }
    if(organ){
      part(1,.23,Infinity,[1,.6,.26,.33,0,.08,0,.09])
      part(.5,.088,Infinity,[1,0,.64])
      part(3,.064,.066)
    }else if(electric){
      part(1,.39,ring,[1,.19,.064])
      part(2.001,.08,ring*.4)
      part(4.012,.17*brightness,.23)
      part(7.31,.11*brightness,.048)
    }else{
      const stiffness=.00018+.00062*clamp((key-60)/38,0,1)
      const partial=(n:number)=>n*Math.sqrt((1+n*n*stiffness)/(1+stiffness))
      part(1,.28,ring,[1,.09,.055])
      part(1.0008,.116,ring*.91)
      part(partial(2),.132,ring*.54)
      part(partial(3),.155*brightness,ring*.47)
      part(partial(4),.08*brightness,.22,[1,.6,.22])
      part(5.06,.07*brightness,.035,[1,.25,.5,.25,.1,.08])
    }
  }
  return {notes,keyUp(at:number,until:number){
    const time=Math.max(start,at)
    if(time>=until)return
    amp.gain.cancelScheduledValues(time)
    amp.gain.exponentialRampToValueAtTime(envelope(elapsed+time-start),time)
    amp.gain.exponentialRampToValueAtTime(.000001,until)
  }}
}
