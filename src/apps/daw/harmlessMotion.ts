import type { curve } from './formatsCurve'

// Per-note modulation. The alternate filter mode scales an envelope into
// the available range above or below the dial. The regular mode is bipolar.
export function lightMotion(v:Float64Array,time:number,note:number,velocity:number,random:number,
  shape:typeof curve,phaseOffset=0,globalTime=0){
  const unit=(x:number)=>Math.max(0,Math.min(1,x))
  const duration=(raw:number)=>.12*(1001**(raw/1000)-1)
  const t=Math.max(0,time-.002)
  const attack=duration(v[48]!),decay=duration(v[49]!)
  const env=t<attack?shape(0,v[50]!/1000,t/attack):
    decay>0?1-shape(0,-v[51]!/1000,unit((t-attack)/decay)):0
  const speed=v[89]!/1000
  const wave=Math.round(v[86]!)
  const freq=speed?Math.sign(speed)*2**Math.abs(speed)/32:0
  const phase=(time+globalTime)*freq+phaseOffset
  const p=phase-Math.floor(phase),tau=Math.PI*2
  const sine=-Math.sin(p*tau)
  const delay=.05*(101**(v[88]!/1000)-1)
  const fade=delay>0?unit(time/delay)**2:1
  const source=()=>{
    switch(wave){
      case 1:return p<1/12?-Math.sin(3*p*tau):p>11/12?-Math.sin(3*p*tau):2.4*(p-.5)
      case 2:return Math.tanh(sine*5)
      case 3:return 2*p-1
      case 4:return p<.5?-1:1
      case 5:return p<1/3?-1:p<2/3?0:1
      case 6:return 4*Math.abs(p-.25-Math.round(p-.25))-1
      case 7:return 2*p**3-1
      case 8:return .5*Math.sin((2*p+.38)*tau)+.5*Math.cos((3*p+.16)*tau)
      case 9:return env
      case 10:return v[54]!/8192
      case 11:return 2*random-1
      case 12:return velocity
      case 13:return unit((note-60+6*speed)/36)
      default:return sine
    }
  }
  const lfo=source()*fade
  const positive=wave>=9&&wave!==11?lfo:(lfo+fade)*.5
  const depth=v[52]!/1000*(v[53]!>=.5?velocity:1)
  const modulation=v[58]!/1000
  const base=v[54]!
  const adaptive=(amount:number)=>amount*(amount<0?base:8192-base)
  const cutoff=v[47]!>=.5?base+adaptive(depth)*env+adaptive(modulation)*positive:
    base+4096*((2*env-1)*depth+modulation*lfo)
  const vibrato=Math.sin(tau*(time*6+.018))*v[41]!*.075*unit(time*3)**2
  const pitch=vibrato+Math.sign(v[42]!)*12*(101**(Math.abs(v[42]!)/1000)-1)*lfo
  return {cutoff,pitch,lfo,positive}
}


// Pan and detune are indexed separately. An odd voice count keeps the
// center note in tune and mirrors the remaining pitch signs on the right.
export function lightUnison(){
  const classic=[65.775,80.175,69.675,88.575,77.325,84.675,66.525,83.775,73.275]
  const blurred=[66.785395,80.7324,68.36828,82.69035,77.55894,87.51422,64.05025,90.47016,75]
  return (order:number,k:number,mode:number,detune:number,phase:number)=>{
    if(order<=1)return {ratio:1,phase:0}
    const side=2*k/(order-1)-1
    const sign=(k%2?-1:1)*(order%2&&side>0?-1:1)
    const width=mode===1?75:mode===2?blurred[k]!:classic[k]!
    const ratio=2**(sign*Math.abs(side)*width*detune/1200)
    // Blurring deliberately winds through many complete cycles. Its final
    // fractional phase is quantized to single precision by the oscillator.
    const start=mode===2?Math.fround(1e5*phase**8*ratio)%1:phase*k/order
    return {ratio,phase:start}
  }
}


// Attack uses a variable initial level below 200 ms. The effective
// duration can change with the key pressure independently of the pluck.
export function lightEnvelope(v:Float64Array,time:number,gate:number,velocity:number,releaseVelocity:number){
  const attack=.05*(101**(v[26]!/1000)-1)*(v[29]!>=.5?Math.max(0,1-1.125*velocity):1)
  const duration=attack>=.2?attack:attack*(2-5*attack)
  const t=Math.max(0,Math.min(time,gate)-.00645)
  const decay=.026052*(1001**(v[27]!/1000)-1)
  const level=t<duration?1+(t-duration)/Math.max(.2,duration):v[27]!>=999.5?1:
    Math.exp(-Math.max(0,t-duration-.0111-Math.min(.03,attack))/Math.max(.0179,decay+.01095))
  const sensitivity=v[30]!>=.5?Math.max(0,2*(1-releaseVelocity)):1
  const release=(.005407*(101**(v[28]!/1000)-1)+.00218)*sensitivity
  const gap=Math.min(.00652,release*.7)
  const tail=Math.max(.00652,release+.0018*Math.exp(-release*120))
  return level*(1-Math.exp(-time/.0018))*Math.exp(-Math.max(0,time-gate-gap)/tail)
}

// The harmonizer copies partials at fixed integer ratios. The width knob
// controls how many copies contribute and their cubic roll-off. Each
// contribution is bounded before the final sum is normalized.
export function lightHarmonizer(){
  const result=new Float64Array(256),source=new Float64Array(256)
  return (volume:Float64Array,v:Float64Array,velocity:number,lfo:number,
    before?:(i:number)=>number)=>{
    const mode=Math.round(v[84]!)
    const wet=(v[79]!/1000)**2
    const scale=v[82]!>=.5?velocity:1
    const width=1+(mode<3?5:10)*Math.max(0,Math.min(1,(v[80]!*scale+v[81]!*lfo)/1000))
    const strength=2**(v[83]!/256)
    const shift=mode<3?mode:mode===4?1:0
    if(before){
      for(let i=0;i<256;i++)source[i]=volume[i]!*before(i)
    }else source.set(volume)
    result.set(source)
    let total=1
    for(let j=1;j<width;j++){
      const ratio=mode<3?2**j:mode===4?j*2:j+1
      const gain=wet*Math.min(1,strength*(1.1*(1-j/width))**3)
      total+=gain
      for(let h=1,dest=ratio+shift-1;dest<256;h++,dest+=ratio){
        result[dest]=result[dest]!+source[h-1]!*gain
      }
    }
    for(let i=0;i<256;i++)result[i]=result[i]!/total
    return result
  }
}
