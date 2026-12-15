import { velocityGain } from './levels'
import { rawPercussion, type PercussionVoice } from './percussion'

const tau=2*Math.PI
const min1=(n:number)=>Math.max(0,Math.min(n,1))
const clip=(v:number)=>Math.min(1,Math.max(-1,v))
function noiseSource(seed:number) {
  let n=seed|1
  return ()=>{n^=n<<13;n^=n>>>17;n^=n<<5;return n/2147483648}
}
type Control=(n:number)=>number
const samples=(seconds:number,sr:number)=>new Float32Array(Math.min(Math.ceil(sr*4),Math.max(32,Math.ceil(seconds*sr))))

// A pitch fall and an independent amplitude envelope. The note controls
// the starting frequency at half keyboard tracking. The end is fixed.
export const kickFrequency=(end:number)=>65.4063913*2**((-1200+2400*end)/1200)
const kickDecay=(v:number,floor:number,ceiling:number)=>
  -44100*Math.log1p(-floor-(ceiling-floor)*(1001**(1-v)-1)*.001)
export const kickPitchRate=(v:number)=>kickDecay(v,.0003,.01)
export const kickAmpRate=(v:number)=>kickDecay(v,.00002,.005)
function fruit(v:Control,sr:number,velocity:number,gate:number,pitch:number) {
  const base=kickFrequency(v(1))
  let freq=1046.50226*2**((-2400+v(0)*6000)/1200+(pitch-60)/24)
  const fall=Math.exp(-kickPitchRate(v(2))/sr)
  const rate=kickAmpRate(v(3)),release=Math.exp(-rate/sr)
  const out=samples(Math.min((5.5+v(5))/rate,gate+.01),sr)
  let phase=v(4)*Math.PI/2,env=1
  const drive=v(5),volume=1.06066*velocityGain(velocity)
  for(let i=0;i<out.length;i++){
    const wave=Math.sin(phase)*env
    const grit=Math.sqrt(3)*(Math.abs(wave)<.375?wave:.375*Math.sign(wave)*(Math.abs(wave)/.375)**.1)
    out[i]=volume*(wave+(grit-wave)*drive)*min1((gate+.01-i/sr)*100)
    phase+=tau*Math.min(freq,sr*.48)/sr
    freq=Math.max(base,freq*fall)
    env*=release
  }
  return out
}

export const bassHz=(base:number,ratio:number)=>16*2**(4*base+4*(ratio-.5))
export const bassDuration=(duration:number)=>.03+.875*duration**2.55
function bass(v:Control,sr:number,velocity:number,noiseName?:string){
  const ratio=2**(4*(v(1)-.5))
  const base=bassHz(v(6),.5),peak=7*Math.LN2*v(7)
  const end=bassDuration(v(2))
  const out=samples(end/ratio,sr)
  const dt=ratio/sr
  const rate=1/(.001+.76*v(8)**2.8)
  const sweep=Math.exp(-rate*dt),subSweep=Math.exp(-rate*2**(2-4*v(11))*dt)
  const subBase=base*2**(v(9)-.5),subPeak=peak+1.4*(v(10)-.5)
  const blend=v(3),drive=1+5*v(4)**3
  const gain=.36*velocity*1.28*10**(2*v(0)-1)
  const attack=.00005+.25*v(5)**4
  let angle=0,sub=(v(12)-.5)*Math.PI,main=1,shadow=1
  const noise=noiseSource((v(19)*65536)|0)
  const noiseStart=v(16)**3*.5+.0001,decay=.004+v(17)**3*.52
  const cutoff=1-Math.exp(-tau*35*500**v(22)*dt)
  const clickHz=100*100**v(14)
  const color=noiseName?.includes('Clap')?1:noiseName?.includes('Metal')?2:0
  const partial=90*2**(6*v(20))
  let memory=0
  for(let i=0;i<out.length;i++){
    const t=i*dt
    const env=min1(t/attack)*(.75+.25*min1(t/.05))*min1((end-t)/(.52*end))
    const layer=Math.sin(angle)*(1-blend*.5)+Math.sin(sub)*blend
    const click=Math.sin(tau*clickHz*t)*v(15)*Math.exp(-t/(.00035+.006*(1-v(13))))
    const impact=color===1?(.3+.7*Math.cos(225*t)**4):1
    const noiseEnv=impact*min1(t/noiseStart)*Math.exp(-t/decay)
    const r=noise()
    const grain=color===2?r*Math.cos(tau*partial*t):.8*r+.2*Math.sin(tau*partial*t)
    memory+=cutoff*(grain-memory)
    const x=layer*env+click+v(21)*(.5+v(18))*noiseEnv*memory
    out[i]=gain*Math.tanh(drive*x)/Math.tanh(drive)
    angle+=tau*dt*Math.min(sr*.45/ratio,base*Math.exp(peak*main))
    sub+=tau*dt*Math.min(sr*.45/ratio,subBase*Math.exp(subPeak*shadow))
    main*=sweep
    shadow*=subSweep
  }
  return out
}

export const liveHz=(v:number)=>15.97*1000**v
export const liveRate=(v:number)=>3490*10**(-4*v)
const liveVolume=(v:number)=>v>0?Math.exp((v*127-85)*.0544):0
function live(v:Control,sr:number,velocity:number,gate:number) {
  const scale=(i:number,j:number)=>min1(v(i)+(v(j)-.5)*2*(velocity-1))
  const f1=liveHz(scale(4,25)),f2=liveHz(scale(10,27))
  const bandwidth=1000**(v(5)-.5)-1
  const a=liveVolume(scale(8,26)),b=liveVolume(scale(14,28))
  const rate1=liveRate(v(7)),rate2=liveRate(v(13)),attack=.15*v(12)**3
  const release=4*liveRate(v(21))
  const sweepRate=liveRate(v(6))
  const count=Math.max(1,Math.min(24,Math.round(100*v(18)))),gap=.004+.18*v(19)**2
  const out=samples(Math.min(gate+Math.min(.55,5/release),Math.max(6/rate1,6/rate2+attack)+(count-1)*gap),sr)
  const random=noiseSource(377),tone=scale(2,30)
  const harmonics=2*scale(3,31)-1
  const bright=1-Math.exp(-tau*180*100**tone/sr)
  const floor=.236*velocityGain(velocity)**2*(11**(v(0)*1.28)-1)/(11**.86-1)
  const wave=rawPercussion('drumsynth',15,v(15))
  const noisePitch=2**(scale(16,29)*4-2)
  const inverse=v(22)>.5?-1:1
  let phase=0,angle=0,held=0,body=0
  for(let i=0;i<out.length;i++){
    const now=i/sr
    const hit=Math.min(count-1,Math.floor(now/gap))
    const t=now-hit*gap
    const env=Math.exp(-rate1*t)
    const drop=Math.exp(-rate2*Math.max(t-attack,0))
    const env2=min1(t/Math.max(.0001,attack))*(drop+(min1(1-rate2*t*.35)-drop)*v(9))
    const freq=f1*(1+bandwidth*Math.exp(-sweepRate*t))
    if(i===0||t<1/sr){phase=Math.PI/4*v(23);angle=0}
    const noise=random()
    const mod=v(32)>.5?1+v(5)*noise*5:1
    const sine=Math.sin(phase)
    const shape=sine+Math.abs(harmonics)*Math.sin((harmonics<0?3:2)*phase)
    const first=shape*env*inverse*a
    const tone2=Math.sin(angle)
    if(i%Math.max(1,Math.floor(3/noisePitch))===0)held=noise
    const color=wave<0?held:Math.sin((wave+1)*angle*noisePitch*.25)
    const mix=tone2+v(11)*((held+(color-held)*v(17))-tone2)
    const second=mix*b*env2
    const click=v(23)*Math.exp(-2000*t)
    const signal=first+second*(1-v(33)+v(33)*sine)+click
    body+=bright*(signal-body)
    const gain=Math.exp(-release*Math.max(now-gate,0)-hit*v(20))
    out[i]=floor*gain*clip(body+2*tone*(signal-body))
    phase+=tau*Math.min(sr*.48,(v(32)>.5?f1:freq)*mod)/sr
    angle+=tau*Math.min(sr*.48,f2*(1+v(11)*noise))/sr
  }
  return out
}

// Approximate the two-dimensional skin with coupled, inharmonic damped
// modes. The mallet has a separate noisy decay. The body, swept sine,
// moving mid band and two shelves remain independent of the MIDI key.
export const padFrequency=(size:number,pitch:number)=>38*2**(2*pitch-1)/(.024+size)
function membrane(v:Control,sr:number,velocity:number,gate:number) {
  const values=Array.from({length:30},(_,i)=>v(i))
  for(let j=0;j<4;j++){
    const n=Math.round(v(j+30)*28)
    if(n>0)values[n+1]=min1(values[n+1]!+(v(j+34)-values[n+1]!)*velocity)
  }
  const c=(i:number)=>values[i]!
  const speed=2**(2*c(29)-1)
  const freq=padFrequency(c(11),c(29))*(.96+.1*c(8))
  const end=Math.min(gate,.004+3*c(28)**3)
  const decay=.185+.74*c(6)**2.5
  const length=(.004+decay*c(11)**1.65+.52*c(3)**4)/speed
  const out=samples(Math.min(end+.1,Math.max(length,c(17)>.08?end+.1:0)),sr)
  const weight=Math.exp(1.68*(.52-c(10))+5*(.41-c(8)))
  const power=c(2)**2.65*(1+1.8*min1((c(2)-.45)/.35)**2)
  const kick=(1-c(4))*power*.38*weight*min1(8*c(11))
  const mallet=c(4)*power*(.09+.72*c(8)**3)*(.1+2*c(3)**2)
  const noise=noiseSource(13067+Math.round(c(5)*2483)+(c(0)<.5?Math.round(velocity*99):0))
  const strike=.001+.12*c(3)**3
  const delay=Math.max(0,Math.round((c(11)-.24)*.01328*sr/speed))
  const bright=.06+.94*c(7)
  const ratios=[1,1.54+.12*c(12),2.13+.2*c(9),2.88+.35*c(12),4.4+c(9),6.8+5*c(10),10+7*c(8)]
  const modes=ratios.map((ratio,j)=>{
    const center=Math.min(sr*.44,freq*ratio*(1+c(8)**3*j*.6))
    const over=j===0?1:(.17+bright*.42)*(.85+.5*c(10))/Math.sqrt(j)
    const seconds=length/(5.3+j*(2.2-1.9*c(10)))
    const env=Math.exp(-1/(sr*seconds))
    const phase=j?c(9)*j:0
    return {phase,env,amp:over,step:tau*center/sr}
  })
  const hi=Math.min(.96,1-Math.exp(-tau*(80+17000*c(24)**2)/sr))
  const lo=1-Math.exp(-tau*(5+1250*c(13)**3)/sr)
  const ring=27*2**(4*c(15))
  const ringGain=c(17)**5.45*9
  let low=0,high=0,lp=0,bp=0,angle=0,value=0,fade=1
  const width=.25+1.1*(1-c(20))
  const hold=Math.max(1,Math.round(70**c(27)))
  const degrade=Math.exp(-100*min1(2*c(27)-.7)**4/sr)
  const update=1/(.002+.52*c(23)**3)
  const buzz=Math.min(.28,.25*c(3)**2)
  const rate=.012+.13*c(8)**2
  for(let i=delay;i<out.length;i++){
    const t=(i-delay)/sr
    const fall=Math.exp(-t/rate)
    const tap=noise()*Math.exp(-t/strike)
    let wave=0
    for(const m of modes){
      wave+=m.amp*Math.sin(m.phase)
      m.phase+=m.step*(1+fall*(.35+.48*c(8)))+buzz*tap
      m.amp*=m.env
    }
    const r=20+ring*4*Math.exp(-t*(1+12*c(16)))
    angle+=tau*r/sr
    const tension=1+.35*c(8)*Math.exp(-t/.012)
    const x=(wave*kick+tap*mallet)*tension+ringGain*Math.sin(angle)
    low+=lo*(x-low)
    const cut=x-low*(1+.36*c(14))
    const p=Math.exp(-t*update)
    const mid=.004+.64*min1(c(18)+(c(21)-.5)*p)**2
    lp+=mid*bp
    bp+=mid*(cut-lp-width*bp)
    const shaped=cut+bp*((c(19)-.5)+(c(22)-.5)*p)*1.8
    high+=hi*(shaped-high)
    if(i%hold===0)value=high+(shaped-high)*c(25)*(1+c(26)*.5)
    out[i]=.707*Math.tanh(value*1.42)*fade*Math.exp(-Math.max(0,i/sr-end)*54)
    fade*=degrade
  }
  return out
}

export function synthesizePercussion(kind:PercussionVoice,values:number[],sr:number,velocity:number,
  duration:number,noise?:string,pitch=60) {
  const v=(i:number)=>values[i]!
  const out=kind==='fruitkick'?fruit(v,sr,velocity,duration,pitch):kind==='bassdrum'?bass(v,sr,velocity,noise):
    kind==='drumsynth'?live(v,sr,velocity,duration):membrane(v,sr,velocity,duration)
  const fade=Math.min(out.length,Math.round(.002*sr))
  for(let i=0;i<out.length;i++){
    const x=out[i]!
    out[i]=Number.isFinite(x)?Math.max(-2,Math.min(2,x))*Math.min(1,(out.length-i-1)/fade):0
  }
  return out
}
