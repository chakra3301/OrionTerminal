import type { HarmonicLayer } from './harmonicBank'
import type { harmonicResponse } from './harmonicFilter'

// Per-part spectrum before pitch and stereo spreading. Generated once per
// audio quantum and shared by the unison voices of a note.
export function harmonicShape(bank:HarmonicLayer,timbres:Float32Array[]){
  const {maps,options,light,custom}=bank,tau=Math.PI*2
  const volume=new Float64Array(256),phase=new Float64Array(256),pitch=new Float64Array(256)
  const bands=new Float64Array(6)
  const source=new Float64Array(256)
  const result={volume,phase,pitch}
  return (v:Float64Array,m:Float64Array,_time=0,positive=0)=>{
    if(light){
      const type=Math.round(v[104]!),timbre=timbres[type]??timbres[0]!
      const useFile=type===11&&custom
      for(let i=0;i<6;i++)bands[i]=(3**(1+v[i+5]!/1024)-1)/2
      const grit=Math.sign(v[40]!)*.8*(65**(Math.abs(v[40]!)/1000)-1)/64
      const amount=Math.max(0,Math.min(1,v[23]!/1000+v[24]!/1000*positive))
      for(let i=0;i<256;i++) {
        const h=i+1
        const band=Math.min(5,Math.log2(h)),k=Math.floor(band)
        const t=(1-Math.cos(Math.PI*(band-k)))*.5
        const gain=bands[k]!*(1-t)+bands[Math.min(5,k+1)]!*t
        const mask=v[11+i%12]!/1000
        const protection=i===0?Math.min(1,v[1]!/256):Math.min(1,v[1]!/4096/i)**2
        const weight=1-amount*(1-mask)*(1-protection)
        volume[i]=(useFile?custom[i]!:timbre[i]!)*weight*gain
        phase[i]=useFile?custom[i+524]!:timbre[i+256]!
        pitch[i]=grit?-grit*Math.sin(tau*i/15):0
      }
      return result
    }
    if(!maps)return result
    const mix=Math.min(1,Math.max(0,v[4]!*m[3]!/1000))
    const prism=v[26]!*m[23]!/1000,protection=v[8]!/1024
    const threshold=v[9]!*m[21]!/1024
    const harm=v[27]!*m[19]!/1000
    const width=v[28]!*m[20]!/500
    const strength=v[29]!/256
    for(let i=0;i<256;i++){
      const x=maps.a[i]!,y=maps.b[i]!
      let z=x+mix*(y-x)
      switch(options[0]){
        case 1:z=Math.max(0,y-x*mix);break
        case 2:z=x*(1+mix*(y*4-1));break
        case 3:z=Math.max(x,y);break
        case 4:z=Math.min(x,y);break
      }
      const level=maps.eq[i]!*z
      volume[i]=source[i]=threshold>=1?level:Math.min(Math.max(0,threshold)*2,level)
      phase[i]=maps.phase[i]!
      const shift=prism*(maps.prism[i]!-.5)*2*(1-protection*maps.mask[i]!)
      pitch[i]=options[3]?(i+1)*(2**shift-1):shift*12
    }
    if(harm>0)for(let j=0;j<4;j++){
      const k=Math.round(v[30+j]!)
      if(k===-1)continue
      const ratio=Math.max(.125,1+width*(k+1))
      for(let i=0;i<256;i++){
        const target=Math.round((i+1)*ratio)-1
        if(target>=256)break
        if(target>=0)volume[target]=volume[target]!+source[i]!*harm*strength/Math.max(1,ratio)
      }
    }
    return result
  }
}

// Dynamics and spectral attenuation can move independently of the oscillator
// phase. A pluck is a family of different harmonic decay rates.
export function harmonicColor(bank:HarmonicLayer,note:number,filter:typeof harmonicResponse){
  const {light,options}=bank
  let lastCutoff=0,lastTime=0,activity=0
  const tau=Math.PI*2
  return (v:Float64Array,m:Float64Array,time:number,gate=Infinity,velocity=1,motion?:{cutoff:number;lfo:number;positive:number})=>{
    const raw=light?v[31]!:v[75]!
    // Pluck is an exponential amplitude envelope per partial. Velocity
    // scales the time constant after the knob has been converted to time.
    const pluckTime=light?Math.max(0,time-.0043-(v[35]!>=.5?gate:.05*(101**(v[26]!/1000)-1))):time
    const pluck=raw>=999.99?0:light?
      pluckTime/(.05428+.026*(1001**(raw/1000)-1)*(v[32]!>=.5?velocity**2:1)):
      pluckTime*40/(2**(raw/100)+1.2)
    let oscillator=0
    const tone=(second:boolean)=>{
      const o=second?12:0,k=second?1:0
      const shape=light?Math.round(v[100]!):options[13+k]!
      if(shape<0||shape>=17)return
      const cutoff=light?motion?.cutoff??v[54]!:v[o+52]!+8192*m[4+k]!*v[o+56]!*m[31+k]!/1000
      const resonance=light?v[59]!:v[57+o]!*m[8+k]!
      const width=light?v[56]!:v[54+o]!*m[6+k]!
      if(cutoff>=8192&&!resonance&&[0,4,8,9,10,11,13].includes(shape))return
      if(light&&v[64]!>=.5){
        const dt=Math.max(.001,time-lastTime)
        if(lastTime>0)activity=Math.min(1,activity*Math.exp(-dt*24)+Math.abs(cutoff-lastCutoff)/24)
        lastCutoff=cutoff;lastTime=time
      }
      const response=filter({time,shape,cutoff,width,light,adaptive:light&&v[63]!>=.5,linear:light&&v[60]!>=.5,octave:!(light?v[55]:v[53+o]),note,tracking:light?v[57]!:v[55+o]!,
        resonance:light&&v[64]!>=.5?resonance*activity:resonance,resOffset:light?v[61]!:v[60+o]!+m[12+k]!*2400,resWidth:light?500:v[59+o]!*m[10+k]!,
        resShape:light?v[101]!:options[15+k]===108?9:options[15+k]!-100})
      if(!second)oscillator=response.hz
      return response
    }
    const mix=light?1:Math.max(-1,Math.min(1,v[74]!*m[14]!/1000))
    const first=mix>-1?tone(false):undefined,second=mix<1?tone(true):undefined
    const depth=Math.max(0,Math.min(1,light?v[71]!/1000:v[76]!*m[16]!/1000))
    const mode=Math.round(light?v[72]!:v[77]!)
    const lfo=motion?.lfo??0
    const width=light?v[73]!/10000+v[74]!*lfo/(mode===2?2000:8000):v[78]!/10000+m[17]!
    const speed=(light?v[77]!:v[80]!)/1000
    const offset=(light?v[75]!:v[79]!)/1000+(light?v[76]!*lfo/2000:m[18]!)+
      (light?v[78]!:v[81]!)*(note-(light?47.623683:60))/12000+
      (time-(light?.002:0))*Math.sign(speed)*(2**Math.abs(speed)-(light?0:1))/32
    const phaser=light?v[102]!:options[10]!-200
    const density=2**(8*width)
    const cycle=phaser===6?2:phaser===7?4:1
    const angle=(hz:number,i:number)=>cycle*offset+(mode===2?(i+1)*(width+(phaser===7?2:0)):
      mode===1?-hz*density/51200:-Math.log2(hz)*density*.046875)
    const shift=phaser===9&&depth>0?(hz:number,i:number)=>
      2**(-Math.SQRT2*.25*depth**3*Math.cos(tau*angle(hz,i))):undefined
    const color=(hz:number,i:number,from=0,to=3)=>{
      let gain=1
      if(from<1&&to>=1){
        const a=first?first(hz,i):1,b=second?second(hz,i):1
        gain=mix<0?a+(a-b)*mix:a*(1+(b-1)*(1-mix))
      }
      if(from<3&&to>=3&&pluck>0)gain*=Math.exp(-pluck*(i+1))
      if(from<2&&to>=2&&depth>0&&!shift){
        const x=angle(hz,i)
        // Twins alternates peaks, Cascade rises through four turns.
        const u=Math.abs(x-2*Math.round(x*.5))
        const distance=Math.abs(u-.5)
        const cos=.5-.5*Math.cos(tau*x)
        let wave:number
        switch(phaser){
          case 1:wave=Math.sqrt(5)*(1-2*distance)**2;break
          case 2:wave=Math.SQRT2*Math.sqrt(cos);break
          case 3:wave=2.4909*cos**6;break
          case 4:wave=4.0716*Math.exp(-16.58*distance);break
          case 5:{
            const d=distance*distance*100
            wave=3.7569/(1+d*(3.296+d*(4.561+d*(4.152+2.527*d))))
            break
          }
          case 6:wave=.75793/(1+2.2722*u*u)**9+3.03172/(1+4.5444*(1-u)**2)**9;break
          case 7:wave=.35555*(1+2*x-8*Math.floor((1+2*x)/8))*(1-cos);break
          case 8:{
            const edge=.5*Math.exp(-173.25*Math.abs(.125-distance))
            wave=2.087*(distance<.125?1-edge:edge)**3;break
          }
          default:wave=1.633*cos
        }
        gain*=1+depth*(wave-1)
      }
      return gain
    }
    const strength=(11**(v[59]!/1000)-1)/5
    return Object.assign(color,{oscillator,shift,self:light?strength*(v[64]!>=.5?activity:1):1})
  }
}
