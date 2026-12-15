export type SpectralFilter={
  shape:number;cutoff:number;width:number;octave:boolean;note:number;tracking:number
  resonance:number;resOffset:number;resWidth:number;resShape:number;time?:number
  light?:boolean;adaptive?:boolean;linear?:boolean
}

// Frequency-domain slopes measured with a single saw, sampled at intervals
// of 125 width units. Each 250 units doubles the span in octaves. Once the
// curve is wider than three octaves its unused edge moves past the dial.
export function harmonicResponse(settings:SpectralFilter) {
  const {cutoff,shape,octave,note,tracking,resonance,resOffset,resWidth,resShape}=settings
  const width=2**(settings.width/250)
  const extra=Math.max(0,width/3-1)
  const high=shape===3||shape===7
  const both=shape===1||shape===2||shape===5||shape===6||shape>=14
  const from=6.198-(high?0:extra)
  const to=14.05326+(both||high?extra:0)
  const trackingOffset=(note-47.62)/12*tracking/1000
  const center=from+(to-from)*Math.min(1,Math.max(0,cutoff/8192))+trackingOffset
  const hz=2**center
  const peak=center+resOffset/1200
  const depth=(11**(resonance/1000)-1)*1.118
  const radius=.16*2**((resWidth-500)/250)
  const pi=Math.PI
  // The resonance curve scales the existing filter output. A cutoff above
  // the sampled spectrum can still drive the separate sine oscillator.
  const light=settings.light
  const centerHz=2**peak
  const widthOct=light&&settings.adaptive?Math.max(.05,4.752*2**((note-69)/12)):1
  const resonanceLevel=11**(resonance/1000)-1
  const response=(frequency:number,partial=0)=>{
    if(shape>=17||frequency<=0)return 1
    const log=Math.log2(frequency)
    const q=octave?(log-center)/width:(frequency-hz)/Math.max(1,hz*width*.67)
    const u=high?-q:both?Math.abs(q):q
    const x=Math.max(0,u)
    const cos=Math.cos(pi*Math.min(x,.5))
    let gain=1
    switch(shape){
      case 0:case 1:case 3:gain=2**(-11.965*x);break
      case 2:gain=1-2**(-11.959*x);break
      case 4:case 5:case 7:gain=cos**4;break
      case 6:gain=(1-cos*cos)**2;break
      case 8:gain=x>=1/3?0:Math.cos(1.5*pi*x);break
      case 9:gain=Math.exp(-10*x)+.085*Math.sin(2.25*pi*x)**2*Math.exp(-2*x);break
      case 10:gain=Math.exp(-22.18*x*x);break
      case 11:gain=x>=1?0:(1-x)**2*Math.cos(3*pi*x)**2;break
      case 12:gain=q<0?Math.cos(pi*.5*Math.max(-1,q))**2:2**(-11.965*x);break
      case 13:gain=1/(1+21*x*x+85*x**4);break
      case 14:gain=Math.cos(2*pi*Math.min(.5,x))**4;break
      case 15:gain=(.1+Math.cos(2*pi*x)**6)*Math.exp(-2.6*x);break
      case 16:gain=Math.cos(pi*Math.min(.5,Math.max(0,x-.165)*1.5))**4;break
    }
    if(light&&resonance>0&&resShape!==8){
      const order=Math.log2(1+partial)
      const linear=settings.linear
      const x=Math.abs(linear?(frequency-centerHz)/2665:(log-peak)/widthOct)
      if(x>1)return gain
      const scale=Math.max(0,.36865*order+(settings.adaptive?.3225:linear?-.553:-.046))
      let curve=0
      switch(resShape){
        case 1:{
          const u=Math.cos(pi*1.5*Math.min(x,1/3))**2
          curve=u*(-.147+u*(-1.566+u*(4.667+u*(-2.267+u*.684))))
          break
        }
        case 2:curve=.945*Math.cos(pi*4*Math.min(.125,Math.max(0,x-.0625)))**6;break
        case 3:curve=5*Math.exp(-33.2*x);break
        case 4:curve=.473*Math.cos(pi*Math.min(.5,Math.max(0,x-1/3)))**2;break
        case 5:curve=.771*Math.cos(pi*Math.min(.5,Math.abs(x-.375)/.75))**6;break
        case 6:curve=-.068*Math.max(0,1-2*x)**2.8;break
        case 7:{
          const u=Math.cos(pi*.8*Math.min(.625,x))**2
          curve=u*(-.546+u*(9.043+u*(-20.811+u*(15.93-5.036*u))))
          break
        }
        default:curve=Math.cos(pi*Math.min(.5,x))**6
      }
      return gain*Math.max(0,1+resonanceLevel*scale*curve)
    }
    if(depth>0){
      const z=(log-peak)/radius
      const bump=Math.exp(-z*z)
      switch(resShape){
        case 1:gain+=depth*(1-2*z*z)*bump;break
        case 2:gain+=depth*bump*bump;break
        case 3:gain+=depth*Math.max(0,1-Math.abs(z));break
        case 4:gain+=depth*.42*Math.exp(-(Math.abs(z*.31)**4));break
        case 5:gain+=depth*.65*Math.exp(-((Math.abs(z)-2)**2));break
        case 6:gain*=1-bump;break
        case 7:gain=Math.min(1,gain*(1-bump**.12));break
        case 8:{
          // Select a changing, sparse set of harmonics. The pitch offset
          // changes how long the selection holds. Hashing the bin avoids
          // consuming the voice's unison/phase random sequence.
          const step=Math.floor((settings.time??0)*28.71*2**(resOffset/1200))
          let x=Math.imul(Math.round(frequency*8),987713)+Math.imul(step,233017)
          x=Math.imul(x^(x>>>13),0x85ebca6b)
          const v=((x^(x>>>16))>>>0)/4294967296
          const amount=resonance/1000
          const factor=1+amount**4*(15+6*(1-amount))
          gain=v<1/(factor*factor)?gain*factor:0
          break
        }
        // Harmor uses a low-pass resonance on many presets. The dip
        // follows the bump, leaving the pass band intact.
        case 9:gain+=depth*bump*(1-z)*.64;break
        default:gain+=depth*bump
      }
    }
    return Math.max(-16,Math.min(16,gain))
  }
  return Object.assign(response,{hz:centerHz})
}
