// Capture controls are intentionally session-only. A new take never restores
// the previous monitor output. Passing no settings keeps the original PCM path.
export interface MonitorSettings {
  level:number // percent, 0 = no output
  print:boolean
  mask:number // C in bit zero, 0 = through
  speed:number // ms
  strength:number // percent
  reference:number // Hz
  minimum:number // Hz
  side:number // 0 = sum, 1 = left, 2 = right
}
export const monitorDefaults:MonitorSettings={
  level:0,print:false,mask:0,speed:38,strength:100,reference:440,minimum:85,side:0,
}

export function checkMonitor(settings?:MonitorSettings){
  if(!settings)return
  const {level,print,mask,speed,strength,reference,minimum,side}=settings
  if(typeof print!=='boolean'||![level,mask,speed,strength,reference,minimum,side].every(Number.isInteger)||
    level<0||level>50||mask<0||mask>4095||speed<0||speed>300||strength<0||strength>100||
    reference<400||reference>480||minimum<55||minimum>300||side<0||side>2||(!mask&&print))
    throw new Error('Check the pitch correction and headphone settings.')
}

// This closure is shared by the worklet and legacy Web Audio callback.
// The native Core Audio implementation mirrors it in daw_pitch.h.
// No allocations in the audio loop. A short, downsampled normalized
// autocorrelation finds the first convincing period, including fundamentals
// with stronger upper harmonics. Time-domain read heads are one period apart.
export function makeMonitor(rate:number,s:MonitorSettings){
  const divide=Math.max(1,Math.round(rate/11025)),downRate=rate/divide
  const last=Math.ceil(downRate/s.minimum)+1,first=Math.floor(downRate/1200)
  const delay=Math.ceil(rate/s.minimum)+2
  const len=2*delay+8
  const history=new Float32Array(2*last+1),corr=new Float32Array(last+1)
  const left=new Float32Array(len),right=new Float32Array(len)
  let write=0,at=0,mean=0,ready=false,count=0,probe=0,period=rate/200,desired=period
  let cents=0,want=0,phase=0,envelope=0,key=-100
  const attack=1-Math.exp(-1/(.003*rate)),slew=1-Math.exp(-1/(.001*rate*Math.max(1,s.speed)))
  const run={delay,hz:0,aim:0,l:0,r:0,tick}
  function detect(){
    let energy=0
    const start=write+history.length-1
    for(let i=0;i<last;i++)energy+=history[(start-i)%history.length]!**2
    if(energy<last*1e-6)return 0
    let best=first
    for(let lag=first-1;lag<=last;lag++){
      let cross=0,power=0
      for(let k=0;k<last;k++){
        const x=history[(start-k)%history.length]!,y=history[(start-k-lag)%history.length]!
        cross+=x*y;power+=y*y
      }
      corr[lag]=2*cross/(energy+power)
      if(lag<=first)continue
      const peak=corr[lag-1]!
      if(peak>corr[lag]!&&peak>=corr[lag-2]!){
        if(peak>.88){best=lag-1;break}
        if(peak>corr[best]!)best=lag-1
      }
    }
    const a=corr[best-1]!,b=corr[best]!,c=corr[best+1]!
    if(b<.74||b<a||b<c)return 0
    const f=downRate/(best+.5*(a-c)/(a+c-2*b||1))
    return f>=s.minimum&&f<=1200?f:0
  }
  function tune(hz:number) {
    const note=hz?69+12*Math.log2(hz/s.reference):0
    let target=-100,distance=7
    for(let i=Math.round(note)-6;i<=Math.round(note)+6;i++){
      const cost=Math.abs(i-note)-(key===i?.09:0)
      if((s.mask&(1<<(i%12)))&&cost<distance){distance=cost;target=i}
    }
    key=hz>0?target:-100
    run.hz=hz
    run.aim=key>=0?s.reference*2**((key-69)/12):0
    if(run.aim){
      desired=rate/hz
      want=(key-note)*s.strength
      if(envelope<.01){period=desired;phase=0;cents=0}
    }else want=0
  }
  function tick(x:number,y:number,draining=false) {
    left[at]=x;right[at]=y
    mean+=s.side===1?x:s.side===2?y:.5*(x+y)
    if(++count===divide){
      history[write]=mean/divide
      write=(write+1)%history.length
      count=0;mean=0
      if(!write)ready=true
      if(!draining&&ready&&--probe<=0){
        tune(detect())
        probe=Math.round(.005*downRate)
      }
    }
    envelope+=attack*((run.aim&&s.strength?1:0)-envelope)
    cents+=slew*(want-cents)
    period+=attack*(desired-period)
    const dry=(at+len-delay)%len
    at=(at+1)%len
    const a=left[dry]!,b=right[dry]!
    if(envelope<.0001){run.l=a;run.r=b;return}
    phase+=(2**(cents/1200)-1)/period
    phase-=Math.floor(phase)
    const t1=dry+phase*period+len,t2=t1-period
    const u=Math.floor(t1),v=Math.floor(t2)
    const f=t1-u,g=t2-v,mix=phase*phase*(3-2*phase)
    const i=u%len,j=(u+1)%len,k=v%len,h=(v+1)%len
    const l=(1-mix)*((1-f)*left[i]!+f*left[j]!)+mix*((1-g)*left[k]!+g*left[h]!)
    const r=(1-mix)*((1-f)*right[i]!+f*right[j]!)+mix*((1-g)*right[k]!+g*right[h]!)
    run.l=a+(l-a)*envelope;run.r=b+(r-b)*envelope
  }
  return run
}

type Send=(frame:number,left:Float32Array,right:Float32Array,hz:number,aim:number)=>void
// The recorder timeline always starts at the original input timestamp.
// Discard delay priming and flush the delayed final samples exactly once.
export function monitorRecorder(rate:number,settings:MonitorSettings|undefined,send:Send,factory=makeMonitor){
  const tuner=settings?.mask?factory(rate,settings):undefined
  const print=!!settings?.print,listen=!!settings?.level
  const a=new Float32Array(4096),b=new Float32Array(4096)
  let clock=-1,used=0,skip=print&&tuner?tuner.delay:0,done=false
  function flush(){
    if(!used)return
    send(clock,a.slice(0,used),b.slice(0,used),tuner?.hz??0,tuner?.aim??0)
    clock+=used
    used=0
  }
  function write(l:number,r:number){
    if(skip){skip--;return}
    a[used]=l;b[used]=r
    if(++used===a.length)flush()
  }
  function block(at:number,left:Float32Array,right?:Float32Array,outL?:Float32Array,outR?:Float32Array){
    if(done)return
    if(clock<0)clock=at
    for(let i=0;i<left.length;i++){
      const x=left[i]!,y=right?.[i]??x
      const l=Number.isFinite(x)?x:0,r=Number.isFinite(y)?y:0
      if(tuner)tuner.tick(l,r)
      const u=tuner?tuner.l:l,v=tuner?tuner.r:r
      write(print?u:l,print?v:r)
      if(outL)outL[i]=listen?Math.max(-1,Math.min(1,u)):0
      if(outR)outR[i]=listen?Math.max(-1,Math.min(1,v)):0
    }
  }
  function finish(){
    if(done)return
    done=true
    if(clock>=0&&tuner&&print)for(let i=0;i<tuner.delay;i++){
      tuner.tick(0,0,true);write(tuner.l,tuner.r)
    }
    flush()
  }
  return {block,finish}
}

// Serialize only our two processor factories. Configuration is structured
// data passed as processorOptions, never interpolated into source code.
export function monitorWorklet(){
  return `
const __name = fn => fn
const makeMonitor = ${makeMonitor.toString()}
const recorder = ${monitorRecorder.toString()}
class OrionRecorder extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.rec=recorder(sampleRate,options.processorOptions,
      (...packet)=>this.port.postMessage(packet),makeMonitor)
    this.port.onmessage=()=>{
      this.rec.finish()
      this.done=true
      this.port.postMessage(null)
    }
  }
  process(inputs,outputs){
    if(this.done)return false
    const [l,r]=inputs[0]
    if(l)this.rec.block(currentFrame,l,r,outputs[0][0],outputs[0][1])
    return true
  }
}
registerProcessor('orion-pcm-recorder',OrionRecorder)`
}
