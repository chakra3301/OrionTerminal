// Worklet factories use only their arguments and local state. The same
// functions are run directly in the offline calibration tests.
export type StudioConfig={values:Record<string,number>;tables:Record<string,Float32Array>;meter?:Float32Array}
export type ReadDial=(key:string)=>number
export type StudioRun=(input:Float32Array[],output:Float32Array[],p:ReadDial,bpm:number,beat:number,
  dry?:Float32Array[],modulator?:Float32Array[],carrier?:Float32Array[],send?:Float32Array[],
  middle?:Float32Array[],high?:Float32Array[])=>void
export type StudioFactory=(rate:number,config:StudioConfig)=>StudioRun

// Follow the baseline independently on each side. Two cascaded states
// remove DC without introducing a click on an isolated transient.
export function makeCenter(rate:number):StudioRun{
  const fast=1-Math.exp(-1800/rate),slow=1-Math.exp(-5/rate)
  const band=new Float64Array(2),base=new Float64Array(2)
  return (input,output,p)=>{
    const on=p('remove')>=.5
    for(let c=0;c<2;c++){
      const read=input[c]??input[0],write=output[c]!
      let a=band[c]!,b=base[c]!
      for(let i=0;i<write.length;i++){
        const x=read?.[i]??0
        a+=fast*(x-a)
        b+=slow*(a-b)
        write[i]=on?x-b:x
      }
      band[c]=a;base[c]=b
    }
  }
}

export function makeStereoShaper(rate:number):StudioRun{
  const size=Math.ceil(rate*.501)+1
  function side(){
    const buffer=new Float32Array(size)
    let pos=0,u=0,v=0
    return (x:number,samples:number,k:number)=>{
      if(k){
        const y=k*x+u
        u=x-k*y
        x=k*y+v
        v=y-k*x
      }else u=v=0
      buffer[pos]=x
      const value=buffer[(pos+size-samples)%size]!
      pos=(pos+1)%size
      return value
    }
  }
  const left=side(),right=side()
  const gain=(x:number)=>Math.sign(x)*(3**(Math.abs(x)/12800)-1)*.5
  return (input,output,p,_bpm,_beat,_dry,_modulator,_carrier,send)=>{
    const difference=p('diff')?send:undefined
    const ll=gain(p('ll')),lr=gain(p('lr')),rl=gain(p('rl')),rr=gain(p('rr'))
    const post=p('post'),delay=p('delay'),phase=p('phase')
    const samples=Math.round(.0005*rate*(1001**(Math.abs(delay)/4096)-1))
    const hz=10+21990*(5001**(1-Math.abs(phase)/4096)-1)/5000
    const g=Math.tan(Math.PI*Math.min(hz/rate,.4999))
    const k=(g-1)/(g+1)
    for(let i=0;i<output[0]!.length;i++){
      const x=input[0]?.[i]??0,y=(input[1]??input[0])?.[i]??0
      let l=x,r=y
      if(!post){
        l=left(l,delay<0?samples:0,phase<0?k:0)
        r=right(r,delay>0?samples:0,phase>0?k:0)
      }
      const a=l*ll+r*rl,b=l*lr+r*rr
      output[0]![i]=post?left(a,delay<0?samples:0,phase<0?k:0):a
      output[1]![i]=post?right(b,delay>0?samples:0,phase>0?k:0):b
      // Difference is the residual of the complete processor, including
      // pre/post phase and delay, before the host's slot mix.
      if(difference){
        difference[0]![i]=x-output[0]![i]!
        difference[1]![i]=y-output[1]![i]!
      }
    }
  }
}

export function chorusGeometry(rate:number){
  const deltas=new Float64Array(18),offsets=new Float64Array(18)
  const widths=new Float64Array(9),shifts=new Float64Array(9)
  const rates=[.00006628,.00011823,.00021146,.00037967,.00068608,.0012552,.00235,.0046065,.01]
  // Per-voice drift measured from isolated transients. The right bank
  // runs through the remaining positions in reverse. It does not just
  // invert a copy of the left modulation when spread is high.
  const drift=[-.0649109,.0795212,.0424415,-.9897383,-.0454706,.0670898,-.005991,-.0571589,.1257207,-.1031912,.0629609,-.9898192,.1299687,-.0917909,-.017919,.1004011,-.033712,.1046]
  function mod(x:number){
    const z=x-Math.floor(x)
    const half=z<.5?z:1-z
    return half<.25?8*half*half:1-8*(.5-half)**2
  }
  function tune(p:ReadDial){
    const count=Math.round(p('order'))
    const base=.01*rate*(11**(p('delay')/128)-1)
    const floor=20*rate/44100
    const depth=floor+(.05*rate-floor)*(11**(p('depth')/1024)-1)/10
    const speed=p('speed')/128,step=Math.min(7,Math.floor(speed))
    const speedValue=rates[step]!*(rates[step+1]!/rates[step]!)**(speed-step)
    const spread=(1001**(p('spread')/128)-1)/1000
    for(let j=0;j<count;j++){
      const fraction=1-j/count
      shifts[j]=spread*.5*fraction
      const width=widths[j]=floor+(depth-floor)*fraction
      for(let side=0;side<2;side++){
        const k=j+9*side,d=drift[side?2*count-1-j:j]!*spread*spread
        offsets[k]=Math.max(8*rate/44100,base*(1-spread*(1-fraction)+d*fraction))
        deltas[k]=speedValue*((1-spread)/depth+(spread+d)/width)
      }
    }
    return count
  }
  return {tune,mod,shifts,offsets,widths,deltas}
}

export function makeFlangus(rate:number,geometry=chorusGeometry,initialFrame=0):StudioRun{
  const size=Math.ceil(rate*.17)+8
  const left=new Float32Array(size),right=new Float32Array(size)
  const phases=new Float64Array(18)
  const {tune,mod,shifts,offsets,widths,deltas}=geometry(rate)
  const direct=[.96936,.82304,.68451,.57894,.49936,.43814,.38989,.35101,.31907]
  const crossed=[.82304,.54941,.41612,.33527,.2808,.24157,.21196,.18882,.17023]
  const fader=(x:number)=>Math.sign(x)*(11**(Math.abs(x)/128)-1)/10
  let pos=0
  function tap(data:Float32Array,distance:number){
    // The two-tap interpolator uses the nearest sample, so the residual
    // is signed. Rounding down would lose the upper sidebands.
    const n=Math.round(distance),a=(pos+size-n)%size
    return data[a]!+(data[(a+size-1)%size]!-data[a]!)*(distance-n)
  }
  return (input,output,p)=>{
    const count=tune(p),cross=p('cross')/128
    // A sleeping FM return can skip silent buffers. Resume each tap's
    // modulation at the phase it would have reached on the project clock.
    if(initialFrame){
      for(let j=0;j<phases.length;j++)phases[j]=(initialFrame*deltas[j]!)%1
      initialFrame=0
    }
    const dry=fader(p('dry'))
    const share=Math.abs(cross)
    const gain=fader(p('wet'))*(direct[count-1]!*(1-share)+crossed[count-1]!*share*4*count/(3*count+1))
    for(let i=0;i<output[0]!.length;i++){
      const l=left[pos]=input[0]?.[i]??0,r=right[pos]=(input[1]??input[0])?.[i]??0
      let a=0,b=0
      for(let j=0;j<count;j++){
        const shift=shifts[j]!
        const u=phases[j]=(phases[j]!+deltas[j]!)%1
        const v=phases[j+9]=(phases[j+9]!+deltas[j+9]!)%1
        const lTap=tap(left,offsets[j]!+mod(u+shift)*widths[j]!)
        const rTap=tap(right,offsets[j+9]!+(1-mod(v+shift))*widths[j]!)
        const opposing=cross*(1-j/count)
        a+=lTap+opposing*rTap
        b+=rTap+opposing*lTap
      }
      output[0]![i]=dry*l+gain*a
      output[1]![i]=dry*r+gain*b
      pos=(pos+1)%size
    }
  }
}
