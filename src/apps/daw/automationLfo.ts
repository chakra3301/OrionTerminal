import { afterStep, valueAt, periodicShape, visitCycles, type Curve } from './curve'
import { controlDials, fromWire, toWire } from './flControlScale'
import { clamp, type AutomationLfo } from './model'

export function clipLfo():AutomationLfo {
  return {enabled:true,additive:false,amount:64,speed:45819,curve:0,skew:0,pulse:0,min:0,max:1,
    points:[{step:0,value:1}]}
}

export function copyClipLfo(lfo?:AutomationLfo) {
  if(!lfo)return
  const result={...lfo,points:lfo.points.map(p=>({...p}))}
  if(lfo.amountLink)result.amountLink=lfo.amountLink.map(p=>({...p}))
  if(lfo.speedLink)result.speedLink=lfo.speedLink.map(p=>({...p}))
  return result
}
export const lfoPoints=(lfo?:AutomationLfo)=>lfo?lfo.points.length+(lfo.amountLink?.length??0)+(lfo.speedLink?.length??0):0

// Native speed setting is expressed in cycles per signature beat.
// 40898 and 45819 are the nearest controls to 1/2 and 1 cycle.
export function clipLfoRate(speed:number){
  return Math.expm1(Math.log(10001)*speed/65536)/625
}
export function clipLfoSpeed(rate:number){
  return clamp(Math.round(Math.log1p(625*rate)*65536/Math.log(10001)),0,65536)
}
// The linked speed is sampled at the beginning of each tick. Integrate
// forward without resetting phase at a speed change. The inverse map puts
// pulse edges on their exact sample clock even after a trim or speed ramp.
// Extremely long/high-PPQ curves use coarser integration to bound memory.
function linkedClock(speed:Curve,beat:number,ppq:number){
  const ticks=Math.ceil((speed.at(-1)?.step??0)*ppq/beat)
  const stride=Math.max(1,Math.ceil(ticks/65536))
  const dt=stride*beat/ppq
  const n=Math.ceil(ticks/stride)
  const clock=new Float64Array(n+1)
  const rate=(step:number)=>clipLfoRate(512+Math.round(65024*valueAt(speed,step)))/beat
  for(let i=0;i<n;i++)clock[i+1]=clock[i]!+dt*rate(i*dt)
  const tail=rate(n*dt),first=rate(0)
  function phase(step:number){
    if(step<0)return first*step
    if(step>=n*dt)return clock[n]!+(step-n*dt)*tail
    const i=Math.min(n-1,Math.floor(step/dt))
    return clock[i]!+(clock[i+1]! - clock[i]!)*(step/dt-i)
  }
  function at(x:number){
    if(x<0)return x/first
    if(x>=clock[n]!)return n*dt+(x-clock[n]!)/tail
    let low=0,high=n
    while(low+1<high){
      const mid=(low+high)>>>1
      if(clock[mid]!<=x)low=mid
      else high=mid
    }
    return (low+(x-clock[low]!)/(clock[high]! - clock[low]!))*dt
  }
  return {phase,at,rate:first}
}

export function clipLfoOscillator(lfo:AutomationLfo,beat:number,ppq=960) {
  const pulse=lfo.pulse/128
  const rise=(1+lfo.skew/128)*(1-Math.abs(pulse))/4
  const fall=1-2*rise-Math.abs(pulse)
  const high=rise+Math.max(pulse,0),low=high+fall,up=1-rise
  const fixed=clipLfoRate(lfo.speed)/beat
  const {rate,phase,at}=lfo.speedLink?linkedClock(lfo.speedLink,beat,ppq):{
    rate:fixed,phase:(step:number)=>step*fixed,at:(phase:number)=>phase/fixed,
  }
  const k=Math.log(1e18)*Math.expm1(Math.log(21)*Math.abs(lfo.curve)/128)/20
  const span=k&&1/Math.expm1(-k)
  function wave(step:number){
    const cycles=phase(step)
    const x=cycles-Math.floor(cycles)
    const v=x<rise?x/rise:x<high?1:x<low?1-2*(x-high)/fall:x<up?-1:(x-1)/rise
    if(!k)return v
    const a=Math.abs(v)
    const magnitude=lfo.curve>0?Math.expm1(-k*a)*span:1-Math.expm1(-k*(1-a))*span
    return Math.sign(v)*magnitude
  }
  function value(points:Curve,step:number) {
    const base=valueAt(points,step)
    if(!lfo.enabled||(!lfo.amount&&!lfo.amountLink)||lfo.max===lfo.min)return base
    const index=Math.max(0,afterStep(points,step)-1)
    const dial=points[index]?.dial
    const c=dial&&controlDials[dial]
    const mapped=c?toWire(base,c):base
    const position=Math.floor(step*ppq/beat+1e-9)*beat/ppq
    const depth=lfo.amountLink?Math.round(256*valueAt(lfo.amountLink,position))-128:lfo.amount
    const amount=(2*valueAt(lfo.points,step)-1)*depth/128
    const modulation=(lfo.additive?(lfo.max-lfo.min)/2:mapped-lfo.min)*amount*wave(step)
    const out=clamp(mapped+modulation,Math.min(lfo.min,lfo.max),Math.max(lfo.min,lfo.max))
    return c?fromWire(out,c):out
  }
  return {rate,phase,at,value,wave,edges:[0,rise,high,high+fall/2,low,up,1]}
}

// Project only the audible source window. Keep control-point times and
// oscillator corners exact, including narrow pulses and saw resets. Bound
// both MIDI export and Web Audio scheduling before building large arrays.
export function projectClipLfo(points:Curve,lfo:AutomationLfo,beat:number,start:number,end:number,budget=200000,ppq=960,
    osc=clipLfoOscillator(lfo,beat,ppq)) {
  const out:Curve=[]
  const push=(step:number,value:number)=>{
    if(out.length>=budget)throw new Error('Shorten the clip or lower its automation LFO speed.')
    const last=out.at(-1)
    if(last&&last.step===step&&last.value===value)return
    out.push({step,value})
  }
  const first=Math.floor(osc.phase(start)),last=Math.ceil(osc.phase(end))
  if(last-first>budget)throw new Error('Shorten the clip or lower its automation LFO speed.')
  const knots=new Set([start,end])
  function mark(t:number){
    if(t<=start||t>=end)return
    if(knots.size>=budget)throw new Error('Simplify the clip or lower its automation LFO speed.')
    knots.add(t)
  }
  if(lfo.amountLink) {
    const link=lfo.amountLink
    const a=Math.max(0,Math.floor(start*ppq/beat))
    const b=Math.ceil(Math.min(end,link.at(-1)?.step??0)*ppq/beat)
    if(b-a>1_000_000)throw new Error('Shorten the linked LFO level envelope or reduce the project PPQ.')
    let value=Math.round(valueAt(link,a*beat/ppq)*256)
    for(let tick=a+1;tick<=b;tick++){
      const t=tick*beat/ppq
      const next=Math.round(valueAt(link,t)*256)
      if(next!==value)mark(t)
      value=next
    }
  }
  for(const curve of [points,lfo.points,lfo.speedLink??[]]){
    for(let i=afterStep(curve,start);i<curve.length;i++){
      const a=curve[i-1],b=curve[i]!
      if(a&&b.step>a.step&&periodicShape(a)&&a.value!==b.value)
        visitCycles(a,b,Math.max(start,a.step),Math.min(end,b.step),mark)
      if(b.step>=end)break
      mark(b.step)
    }
  }
  // Break at each waveform extremum and zero crossing, including both
  // ends of any pulse plateaus. Fit linear pieces inside each interval.
  if(osc.rate)for(let cycle=first;cycle<last;cycle++){
    for(const edge of osc.edges)mark(osc.at(cycle+edge))
  }
  const at=(step:number)=>osc.value(points,step)
  const fit=(a:number,left:number,b:number,right:number,depth:number)=>{
    const mid=(a+b)/2
    if(depth<11&&a<mid&&mid<b){
      const center=at(mid)
      if(Math.abs(center-(left+right)*.5)>.00035||
        Math.abs(at((a+mid)*.5)-(.75*left+.25*right))>.00035||
        Math.abs(at((mid+b)*.5)-(.25*left+.75*right))>.00035){
        fit(a,left,mid,center,depth+1)
        fit(mid,center,b,right,depth+1)
        return
      }
    }
    push(b,right)
  }
  const steps=Array.from(knots).sort((a,b)=>a-b)
  push(start,at(start))
  for(let i=1;i<steps.length;i++){
    const a=steps[i-1]!,b=steps[i]!
    const epsilon=Math.min((b-a)*1e-5,1e-9)
    // A discontinuous envelope or saw wave needs consecutive knots at
    // the same instant for the left and right limits of its jump.
    let left=out.at(-1)!.value
    const rightSide=at(a+epsilon)
    if(Math.abs(rightSide-left)>1e-6){
      push(a,rightSide)
      left=rightSide
    }
    const right=at(b),leftSide=at(b-epsilon)
    if(Math.abs(leftSide-right)>1e-6){
      fit(a,left,b,leftSide,0)
      push(b,right)
    }else fit(a,left,b,right,0)
  }
  return out
}
