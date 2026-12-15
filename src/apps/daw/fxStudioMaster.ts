import type { StudioRun } from './fxStudioDsp'

export const bassCut=(x:number)=>17*7.35**(x/10000)
export const bassGain=(x:number)=>(26**(x/10000)-1)/25
export const emphasisDelay=(rate:number,q:number,truePeak=0)=>Math.round(rate*.054)+[0,6,7,8,8][q]!+(truePeak?11:0)
export const squeezeStep=(x:number)=>2**(15*(x/32768-1))
export const punchTime=(x:number,rate:number)=>rate**(x/44100)

// Two cascaded Butterworth stages per band. Sum the matched all-pass
// response for the unshaped reference so the wet knob stays phase-coherent.
export function makeLifter(rate:number,cutoff:typeof bassCut,fader:typeof bassGain):StudioRun{
  const length=Math.round(.01*rate)
  let cursor=0
  const sides=Array.from({length:2},(_,ch)=>({
    line:new Float32Array(length),low:new Float32Array(length),high:new Float32Array(length),
    filter:new Float64Array(10),lim:0,sub:0,
    tail:new Float32Array(Math.round(rate*(ch?.0179:.0127))),at:0,
  }))
  return (input,output,p,_bpm,_beat,dry)=>{
    const f=cutoff(p('cut')),g=Math.tan(Math.PI*f/rate),k=Math.SQRT2,a=1/(1+g*(g+k))
    const cut=p('lowcut'),h=Math.tan(Math.PI*cutoff(cut)/rate),b=1/(1+h*(h+k))
    const ahead=!!p('lookahead'),blend=p('active')?p('blend')/10000:0,multi=p('multiband')
    const pre=fader(p('pre'))/fader(5000),boost=5**((p('low')-5000)/5000)
    const polarity=p('invert')?-1:1,slope=p('slope')/10000
    const low=p('lowOn')*boost*polarity,high=p('highOn')*fader(p('high'))
    const harmonic=2.7-1.35*slope-3*slope*slope,drive=2+10*(1-slope)
    const depth=.88*p('depth')/10000,diffuse=p('diffuse')/10000
    const release=Math.exp(-1/(rate*.090)),split=1-Math.exp(-Math.PI*f/rate)
    for(let ch=0;ch<2;ch++){
      const s=sides[ch]!,z=s.filter,d=dry?.[ch],y=output[ch]!,src=input[ch]??input[0]
      for(let i=0;i<y.length;i++){
        const x=src?.[i]??0
        let lo=x,hi=x
        for(let j=0;j<8;j+=2){
          const v=j<4?lo:hi,bp=a*(z[j]!+g*(v-z[j+1]!)),lp=z[j+1]!+g*bp
          z[j]=2*bp-z[j]!;z[j+1]=2*lp-z[j+1]!
          if(j<4)lo=lp
          else hi=v-k*bp-lp
        }
        const at=(cursor+i)%length,plain=ahead?s.line[at]!:x
        s.lim=Math.max(s.lim*release,Math.abs(lo*pre))
        const bass=ahead?s.low[at]!:lo,air=ahead?s.high[at]!:hi
        s.line[at]=x;s.low[at]=lo;s.high[at]=hi
        if(d)d[i]=plain
        const shaped=bass*pre/Math.max(1,s.lim,Math.abs(bass*pre))
        s.sub+=split*(shaped-s.sub)
        // Split fundamentals from overtones before the second saturator,
        // retaining less intermodulation on stacked bass notes.
        const u=multi?s.sub:shaped
        const tail=multi?Math.tanh(drive*(shaped-u)):0
        const v=(Math.tanh(drive*u)+tail)/drive
        let wet=v*(harmonic+(multi?-.25:0))+(shaped-v)*.15
        const echo=s.tail[s.at]! - depth*wet
        s.tail[s.at]=wet+depth*echo
        s.at=(s.at+1)%s.tail.length
        wet=air*high+low*(wet+diffuse*echo)
        const bp=b*(z[8]!+h*(wet-z[9]!)),lp=z[9]!+h*bp
        z[8]=2*bp-z[8]!;z[9]=2*lp-z[9]!
        if(cut)wet-=k*bp+lp
        y[i]=(bass+air)*(1-blend)+blend*wet
      }
    }
    cursor=(cursor+output[0]!.length)%length
  }
}

// Linked, delayed peak envelopes. A monotonic deque gives each detector
// a bounded lookahead window with amortized constant work per sample.
export function makeEmphasis(rate:number,latency:typeof emphasisDelay):StudioRun{
  const capacity=latency(rate,4,1)+4
  const sides=Array.from({length:2},()=>({
    plain:new Float32Array(capacity),line:new Float32Array(capacity),times:new Float64Array(capacity),values:new Float32Array(capacity),
    first:0,last:0,gain:1,prev:0,dc:0,fast:0,slow:0,
  }))
  const samples=[0,0],peaks=[0,0]
  let clock=0
  const follow=(ms:number)=>1-Math.exp(-1000/(ms*rate))
  const fast=follow(2),slow=follow(70),dc=follow(32)
  return (input,output,p,_bpm,_beat,dry)=>{
    const quality=Math.round(p('quality')),delay=latency(rate,quality,p('truePeak')),bypass=p('bypass'),mode=p('mode')
    const gain=10**(p('input')*.00012),amount=p('intensity')/10000,link=p('link')/10000
    const hard=p('character')/9,ceiling=(11**(p('ceiling')/10000)-1)/10
    const attack=follow(2+p('envelope')),release=follow(48+130*(1-hard))
    const midSide=p('ms'),block=p('dc')
    const knee=mode===3?1-.5*amount*(1-hard):1
    for(let i=0;i<output[0]!.length;i++,clock++){
      const l=input[0]?.[i]??0,r=input[1]?.[i]??l
      for(let ch=0;ch<2;ch++){
        const s=sides[ch]!,x=midSide?.5*(l+(ch?-r:r)):ch?r:l
        s.dc+=dc*(x-s.dc)
        const v=(block?x-s.dc:x)*gain
        s.fast+=fast*(Math.abs(v)-s.fast)
        s.slow+=slow*(Math.abs(v)-s.slow)
        const trans=Math.min(1,Math.max(0,(s.fast-s.slow)/(s.fast+.001)))
        const energy=mode===2?trans*amount:mode===1?hard*.2:0
        const u=v*(1+.8*energy)
        let peak=Math.abs(u)
        // Include a local parabolic estimate of intersample peaks.
        if(quality)peak=Math.max(peak,Math.abs(s.prev)+Math.min(.1,Math.abs(s.prev-u)*.05))
        s.prev=u
        let start=s.first,end=s.last
        while(start<end&&s.times[start%capacity]!<clock-delay)start++
        while(end>start&&s.values[(end-1)%capacity]!<=peak)end--
        s.values[end%capacity]=peak
        s.times[end%capacity]=clock
        s.first=start;s.last=end+1
        peaks[ch]=s.values[start%capacity]!
        samples[ch]=s.line[(clock+capacity-delay)%capacity]!
        s.line[clock%capacity]=u
        s.plain[clock%capacity]=ch?r:l
      }
      const max=Math.max(peaks[0]!,peaks[1]!)
      for(let ch=0;ch<2;ch++){
        const s=sides[ch]!,peak=peaks[ch]!+(max-peaks[ch]!)*link
        const limit=1/Math.max(1,peak)
        const target=limit**(1-hard*(mode===3?amount:.12+(mode===2?.23*amount:mode===1?.22:0)))
        s.gain+=(target-s.gain)*(s.gain>target?attack:release)
        const y=samples[ch]!*s.gain
        samples[ch]=Math.abs(y)>knee&&knee<1?Math.sign(y)*(1-(1-knee)*Math.exp((knee-Math.abs(y))/(1-knee))):y
      }
      for(let ch=0;ch<2;ch++){
        const d=dry?.[ch],x=sides[ch]!.plain[(clock+capacity-delay)%capacity]!
        if(d)d[i]=x
        const processed=midSide?samples[0]!+(ch?-1:1)*samples[1]!:samples[ch]!
        output[ch]![i]=bypass?x:ceiling*Math.max(-1,Math.min(1,processed))
      }
    }
  }
}

export function makeSqueeze(rate:number,quantum:typeof squeezeStep,time:typeof punchTime):StudioRun{
  const sides=Array.from({length:2},()=>({z1:0,z2:0}))
  let phase=0
  return (input,output,p)=>{
    const gain=p('gain')/127,mix=p('blend')/128
    const step=quantum(p('bits')),pre=p('pre'),filterOn=p('filterOn'),mode=p('filter')
    const filter=Math.min(.455*rate,20*1000**(p('cut')/65536))
    const g=Math.tan(Math.PI*filter/rate),k=2/16**(p('res')/65536),a=1/(1+g*(g+k))
    const amount=p('punch')/65536
    const preserve=time(p('preserve'),rate),link=p('link')
    const impact=link?(link===1?1:link===2?2:.5)*preserve:p('impact')?time(p('impact'),rate):0
    const cycle=impact+preserve
    phase%=cycle
    const process=(x:number,gate:number)=>{
      const v=Math.round(x/step)*step
      return v+gate*(x*amount-v)
    }
    for(let i=0;i<output[0]!.length;i++){
      // Integrate partial samples at both ends instead of rounding either
      // time. Short repeat controls otherwise drift audibly within a beat.
      const gate=Math.max(0,Math.min(1,impact-phase))+Math.min(impact,Math.max(0,phase+1-cycle))
      phase=(phase+1)%cycle
      for(let ch=0;ch<2;ch++){
        const s=sides[ch]!,x=(input[ch]??input[0])?.[i]??0
        let y=pre?x:process(x,gate)
        if(filterOn){
          const bp=a*(s.z1+g*(y-s.z2)),lp=s.z2+g*bp,hp=y-k*bp-lp
          s.z1=2*bp-s.z1;s.z2=2*lp-s.z2
          y=mode===0?lp:mode===1?hp:mode===2?k*bp:mode===3?lp+hp:lp+hp-k*bp
        }
        if(pre)y=process(y,gate)
        output[ch]![i]=gain*(x+mix*(y-x))
      }
    }
  }
}
