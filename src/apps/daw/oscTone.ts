import type { OscState } from './oscStrip'

export type Tone={hz:number;played:number;random:number[];noise:number;tables:(Float32Array|undefined)[];waves:number[];steps:number[];scale:number}

// Average a periodic ramp or square over one sample. Rounded saw in
// recent renderers has a long positive pulse. Retain its AC harmonics
// while subtracting the measured 5/8 DC term.
export function oscillatorPrimitive(shape:number,p:number){
  const t=p-Math.floor(p)
  if(shape===1)return t<=.25?2*t*t:t>=.75?2*(t-1)**2:2*t-2*t*t-.25
  if(shape===2)return Math.min(t,1-t)
  if(shape===4)return t<.8125?.375*t:1.625*(1-t)
  return t*t-t
}

export function makeTone(rate:number,tone:Tone,state:OscState,primitive:typeof oscillatorPrimitive){
  const {hz,played,random,tables,scale}=tone
  const dial=state.values
  const waves=new Uint8Array(3),phase=new Float64Array(6)
  const speeds=new Float64Array(6),gains=new Float64Array(6)
  const shift=new Float64Array(3)
  let first=true,noise=tone.noise
  const tau=2*Math.PI
  function update(){
    const two=dial[6]!/128,three=dial[13]!/128
    const carrier=state.am?1:1-three
    for(let i=0;i<3;i++){
      const n=i*7
      const level=i===2?three:carrier*(i===1?two:1-two)
      const depth=level*(state.invert[i]?-1:1)*(state.am&&i===2?-1:scale*Math.SQRT1_2)
      const pan=(1+dial[n]!/64)*Math.PI*.25
      const angle=dial[n+4]!/128
      const p=hz*2**((12+dial[n+2]!+dial[n+3]!/100)/12)
      waves[i]=dial[n+1]!
      for(let side=0;side<2;side++){
        const j=i+side*3
        const speed=side?p*2**(dial[n+5]!/1200):p
        if(first)phase[j]=played*speed+random[i]!*dial[20]!/64
        if(side)phase[j]=phase[j]!+angle-shift[i]!
        speeds[j]=speed/rate
        gains[j]=depth*(side?Math.sin(pan):Math.cos(pan))
      }
      shift[i]=angle
    }
    first=false
  }
  function run(side:number,pitch:number){
    let sum=0
    for(let i=0;i<3;i++){
      const j=side*3+i
      const p=phase[j]!-Math.floor(phase[j]!)
      const step=speeds[j]!*pitch
      phase[j]=p+step
      if(gains[j]===0||step>=.49||step<=0)continue
      const wave=waves[i]!
      let v:number
      if(!wave)v=Math.sin(tau*p)
      else if(wave===5){
        noise=Math.imul(noise,1664525)+1013904223|0
        v=noise/2147483648
      }else if(tables[i]&&wave===tone.waves[i]&&(wave===7||Math.abs(step/tone.steps[i]!-1)<.03)){
        const tab=tables[i]!,x=p*tab.length,k=Math.floor(x)
        v=tab[k]!+(tab[(k+1)%tab.length]!-tab[k]!)*(x-k)
      }else{
        const a=p-1/1024-(wave===4?.0146484375:0)
        v=(primitive(wave,a+step)-primitive(wave,a))/step
      }
      if(i===2&&state.am)sum*=1+v*gains[j]!
      else sum+=v*gains[j]!
    }
    return sum
  }
  return {update,run}
}
