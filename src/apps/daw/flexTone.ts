import { bend, type Motion } from './expression'
import { defaultFlex, flexPitch } from './flex'
import type { FlexStrip } from './flexAudio'
import { clamp, type Channel } from './model'
import { gain } from './audioNodes'
import { flexLayerGain, flexNote, flexProfile, gmRegisters, type FlexProfile } from './flexProfile'

function envelopeTime(base:number,n:number) {
  return n<=0?.001:clamp(base*2**(10*(n-.5))+.32*Math.max(0,n-.5)**2,.001,6)
}
function hold(n:number) {return Math.max(0,n-.5)**2*4}
function sustain(base:number,n:number) {
  return n<=.5?base*n*2:base+(1-base)*(n-.5)*2
}
export function flexChannel(c:Channel,at:number,strip?:FlexStrip):Channel {
  const patch=c.flex??defaultFlex()
  const values=strip?.snapshot(at)??patch.values
  const v=flexProfile(patch)
  const release=envelopeTime(v.release,values[4]!)
  return {...c,flex:{...patch,values},attack:Math.max(c.attack,envelopeTime(v.attack,values[0]!)),
    release:Math.max(c.release,Math.min(7,release*(v.family==='techno'?1:1+2*values[14]!))),
    sampler:{...c.sampler,hold:hold(values[1]!),decay:envelopeTime(v.decay,values[2]!),sustain:sustain(v.sustain,values[3]!)}}
}

function fingerprint(label:string) {
  let h=17
  for(let i=0;i<label.length;i++)h=Math.imul(h^label.charCodeAt(i),0x01000193)
  return h>>>0
}
const tables=new WeakMap<BaseAudioContext,Map<string,PeriodicWave>>()
function spectrum(ctx:BaseAudioContext,name:string,profile:FlexProfile,id:number,band=0,hz=440) {
  // Reuse the spectral table for nearby notes. For the three-band GM
  // families, the upper two layers emphasize fixed frequency regions.
  const zone=Math.round(2*Math.log2(hz/440))
  if(band)name+='/'+band+'/'+zone
  let table=tables.get(ctx)
  if(!table)tables.set(ctx,table=new Map())
  const known=table.get(name)
  if(known)return known
  const re=new Float32Array(band?97:profile.shape==='vowel'?513:49)
  const im=new Float32Array(re.length)
  const {tone,slope,shape}=profile
  const falloff=slope+(id%257/256-.5)*.35
  for(let i=1;i<im.length;i++) {
    let level=1/i**falloff
    switch(shape) {
      case 'drawbar':level=[0,1,.52,.32,.36,0,.17,0,.12][i]??0;break
      case 'sub':level=i===1?1:i%2===0?0:.35/i**slope;break
      case 'warm':if(i>4)level*=.2;break
      case 'hollow':if(!(i%2))level=0;break
      case 'breath':if(i>2)level*=.22;break
      case 'tine':if(i>1)level*=.1;break
      case 'string':level*=Math.abs(Math.sin(i*1.84));break
      case 'bright':if(i<5)level*=.82;break
      case 'vowel':level=(i===2?2.6:i<=3?.9:1+.48*Math.sin(i*.5))/i**.55;break
      default:
        if(tone==='Lead'&&(id&128)&&!(i%2))level*=.23
        if((tone==='Bass'||tone==='Keys')&&i>7)level*=.18
    }
    if(band){
      const freq=440*2**(zone/2)*i
      const center=band===1?1100:4100,width=band===1?1.5:.57
      const accent=2**-((Math.log2(freq/center)/width)**2)
      const rolloff=tone==='Bell'&&band===2?.06:tone==='Brass'?.46:.9
      level=accent/(i**rolloff)
      if(tone==='Organ')level=i===(band===1?4:16)?1:level*.14
      if(tone==='Reed'&&i%2!==0)level*=.45
    }
    const phase=i===1?0:Math.sin(Math.imul(i,id))*(band?2:.68)
    im[i]=level*Math.cos(phase)
    re[i]=level*Math.sin(phase)
  }
  const wave=ctx.createPeriodicWave(re,im)
  if(table.size>=256)table.delete(table.keys().next().value!)
  table.set(name,wave)
  return wave
}

export function playFlex(ctx:BaseAudioContext,amp:AudioNode,c:Channel,hz:number,start:number,stop:number,
  elapsed:number,duration:number,motion?:Motion[],strip?:FlexStrip,velocity?:number) {
  const patch=c.flex??defaultFlex()
  const label=patch.pack+' / '+patch.preset
  const v=flexNote(patch,hz,velocity),{tone,family}=v
  const n=(i:number)=>patch.values[i]!
  const midi=family==='midi'
  const id=fingerprint(label)
  const filter=ctx.createBiquadFilter()
  filter.type='lowpass'
  const harmonics=midi?Math.max(32,8700/hz):v.shape==='vowel'?490:v.shape==='bright'?26:v.shape==='hollow'?18:3.5+((id>>>16)%11)
  filter.frequency.value=clamp(hz*harmonics,200,Math.min(ctx.sampleRate*.41,15400))
  filter.Q.value=-2
  filter.connect(amp)
  const attack=envelopeTime(.007,n(5))
  const peak=attack+hold(n(6))
  const tail=peak+envelopeTime(.21,n(7))
  const end=sustain(.22,n(8))
  const amount=4200*(n(20)-.24)
  const value=(t:number)=>amount*(t<attack?t/attack:t<=peak?1:t<tail?1+(end-1)*(t-peak)/(tail-peak):end)
  filter.detune.setValueAtTime(value(elapsed),start)
  for(const t of [attack,peak,tail,elapsed+duration])if(t>elapsed&&t<elapsed+duration+.0001)
    filter.detune.linearRampToValueAtTime(value(t),start+t-elapsed)
  filter.detune.linearRampToValueAtTime(0,Math.min(stop,start+duration+envelopeTime(.12,n(9))))
  const nodes:OscillatorNode[]=[]
  const root=hz*v.register
  const spread=v.spread+(v.spread>0?(id%7)*.3:0)
  const fall=v.fall?envelopeTime(v.fall,n(2)):0
  function osc(ratio:number,level:number,cents:number,kind:OscillatorType,decay?:number,layer?:number){
    if(root*ratio>=ctx.sampleRate*.49||!level)return
    const o=ctx.createOscillator(),g=gain(ctx,level)
    o.frequency.value=root*ratio
    if(kind==='custom')o.setPeriodicWave(spectrum(ctx,label,v,id,layer,root))
    else o.type=kind
    o.detune.value=cents+(strip?0:flexPitch(n(39))*100)
    if(family==='trap'){
      const f=root*ratio
      const pitch=(t:number)=>f*(1+.29*Math.exp(-t/.13)+1.85*Math.exp(-t/.009))
      o.frequency.setValueAtTime(pitch(elapsed),start)
      for(const t of [.003,.006,.012,.018,.028,.044,.07,.12,.18,.25,.36,.5,.8])
        if(t>elapsed&&t-elapsed<stop-start)o.frequency.exponentialRampToValueAtTime(pitch(t),start+t-elapsed)
    }else if(tone==='Drum') {
      const f=root*ratio
      o.frequency.setValueAtTime(f*(1+2.8*Math.exp(-elapsed/.023)),start)
      o.frequency.setTargetAtTime(f,start,.023)
    }
    if(motion)bend(o,motion,start)
    if(decay) {
      g.gain.setValueAtTime(level*Math.exp(-elapsed/decay),start)
      g.gain.setTargetAtTime(0,start,decay)
    }
    if(layer===undefined)o.connect(g)
    else {
      const input=gain(ctx,flexLayerGain(n(10+layer)))
      o.connect(input).connect(g)
      strip?.layer(o,layer,input.gain)
    }
    if(cents){
      const p=ctx.createStereoPanner()
      p.pan.value=Math.sign(cents)*.28
      g.connect(p).connect(filter)
    }else g.connect(filter)
    strip?.follow(o,ratio===1?Math.sign(cents):0)
    o.start(start)
    o.stop(stop)
    nodes.push(o)
  }
  if(midi) {
    // Each level can create sound on its own. The generated layers are a
    // body, a brighter attack or register, and an upper harmonic.
    const [low,mid,high]=gmRegisters(tone,hz,v.register>1)
    osc(1,v.body*low,-spread,'custom',fall,0)
    osc(1,mid,spread,'custom',fall,1)
    osc(1,high,0,'custom',tone==='Keys'?.13:fall,2)
    if(v.edge)osc(v.ratio,v.edge*low,0,'sine',.061,0)
    if(n(13)>.001)osc(.5,.15*low*n(13),0,'sine',fall,0)
    if(n(16)>.001)osc(4.18,.19*n(16),0,'sine',.09,2)
  } else {
    const layered=tone==='Lead'||tone==='Pad'||tone==='Strings'||family==='pluck'
    const decay=fall||(['Pluck','Drum','Bell','Keys'].includes(tone)?v.decay*.23:0)
    const techno=family==='techno'
    const octave=techno?n(12):0
    const punch=techno?n(14):0
    osc(1,v.body*(1-.28*octave),-spread,'custom',fall)
    osc(v.ratio,v.layer+.05*n(11)+v.body*.31*octave,spread,layered?'custom':'sine',decay)
    if(punch>.001)osc(v.ratio*2,.6*v.body*punch,0,'triangle',.061)
    if(v.edge)osc(4,v.edge,0,'sine',.036)
    if(n(13)>.001||tone==='Bass'&&family==='other')
      osc(v.register<=.25?1:.5,.125*n(13)+(tone==='Bass'&&family==='other'?.075:0),0,'sine',fall)
    if(techno&&n(18)>.5)osc(3,v.body*(n(18)-.5)*.85,0,'sawtooth',.095)
    if(techno&&n(16)>.001)osc(2,v.body*n(16)*.64,0,'sawtooth',decay)
    else if(n(16)>.001||tone==='Bell')osc(4.18,.16*n(16)+(tone==='Bell'?.07:0),0,'sine',.1+.28*n(16))
  }
  return nodes
}
