import type { StudioConfig, StudioRun } from './fxStudioDsp'
import { makeVoiceCarrier,makeVoiceFilter } from './fxVoiceCarrier'
import { makeVoiceBands,voiceHz } from './fxVoiceBands'
import { makeMaximus } from './fxStudioMax'
import { enhancerProfiles } from './fxEnhance'

// Two independent sidechains or an interleaved stereo source. Run a bank
// of constant-peak-gain filters, one detector per band, then reuse each
// envelope on the two carrier channels. State survives 128-frame blocks.
export function makeVocoder(rate:number,config:StudioConfig,modern:boolean,
                            carrierFactory=makeVoiceCarrier,filterFactory=makeVoiceFilter,
                            dynamics=makeMaximus,boost=enhancerProfiles[0]!,
                            bandFactory=makeVoiceBands,frequency=voiceHz):StudioRun{
  const tau=2*Math.PI
  const safe=(x:number)=>Number.isFinite(x)?Math.min(8,Math.max(-8,x)):0
  const limit=(x:number)=>Math.max(0,Math.min(1,x))
  const fader=(x:number)=>(11**(x/128)-1)/10
  const fall=(ms:number)=>1-Math.exp(-1000/(rate*Math.max(.06,ms)))
  const vocal=modern?bandFactory(rate,config,frequency):undefined
  const synth=carrierFactory(rate)
  const modPass=filterFactory(rate,true),carPass=filterFactory(rate,false),noisePass=filterFactory(rate,true)
  const consonants=filterFactory(rate,true)
  consonants.tune(52000)
  // Enhancement is applied to the combined pass-through and band paths.
  // A zero setting bypasses both the crossovers and their lookahead.
  const amount=new Float32Array(1)
  const enhance=modern?dynamics(rate,{values:boost.values,tables:boost.tables,enhancer:true,amount}):undefined
  const read=(key:string)=>boost.values[key]??0
  const delay=Math.round(rate*.002)+Math.round(rate*boost.ahead/1000)
  const dryL=new Float32Array(delay),dryR=new Float32Array(delay)
  let cursor=0
  function finish(input:Float32Array[],output:Float32Array[],dry:Float32Array[]|undefined,strength:number){
    const L=output[0]!,R=output[1]!,meter=config.meter
    if(enhance&&strength){
      amount[0]=strength
      enhance(output,output,read,0,0)
    }
    let peak=0
    for(let i=0;i<L.length;i++){
      L[i]=strength?Math.max(-1,Math.min(1,L[i]!*1.06)):safe(L[i]!)
      R[i]=strength?Math.max(-1,Math.min(1,R[i]!*1.06)):safe(R[i]!)
      if(meter)peak=Math.max(peak,Math.abs(L[i]!),Math.abs(R[i]!))
      if(modern&&dry?.length){
        const x=input[0]?.[i]??0,y=input[1]?.[i]??x
        dry[0]![i]=strength?dryL[cursor]!:x
        dry[1]![i]=strength?dryR[cursor]!:y
        dryL[cursor]=x
        dryR[cursor]=y
        if(++cursor>=delay)cursor=0
      }
    }
    if(meter)meter[4]=peak
  }
  const table=(name:string,x:number,defaultLevel=.5)=>{
    const t=config.tables[name]
    return t?t[Math.round(limit(x)*(t.length-1))]!:defaultLevel
  }
  let seed=393501
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2147483648-1}
  const empty:Float32Array[]=[]
  const banks=Array.from({length:modern?0:128},()=>({
    mod:new Float64Array(8),l:new Float64Array(8),r:new Float64Array(8),env:0,
  }))
  // Transposed direct form II. Coefficients are shared across the section
  // cascade and stereo channels and rebuilt only at control rate.
  function run(original:Float32Array,data:Float32Array,state:Float64Array,hz:number,width:number,n:number,order:number){
    const w=tau*Math.min(.462,Math.max(12,hz)/rate)
    const a=Math.sin(w)*Math.min(2,width)*.5
    const g=a/(1+a),k=2*Math.cos(w)/(1+a),q=(a-1)/(1+a)
    for(let j=0;j<order;j++){
      let u=state[j*2]!,v=state[j*2+1]!
      const source=j?data:original
      for(let i=0;i<n;i++){
        const x=source[i]! * g
        const y=x+u
        u=v+k*y
        v=q*y-x
        data[i]=y
      }
      state[j*2]=safe(u)
      state[j*2+1]=safe(v)
    }
  }
  const block=()=>new Float32Array(256)
  let l=block(),r=block(),mod=block(),ml=block(),a=block(),b=block()
  let sibilant=0,carrierLevel=0
  const envRise=fall(2),envFall=fall(16)
  return (input,output,p,_tempo,_beat,_dry,modSide,carSide)=>{
    const n=output[0]!.length,L=output[0]!,R=output[1]!
    if(n>l.length){
      const grow=()=>new Float32Array(n)
      l=grow();r=grow();mod=grow();ml=grow();a=grow();b=grow()
    }
    if(!modern&&!p('active')){L.fill(0);R.fill(0);return}
    const split=modern?!!p('interlace'):true,swap=!modern&&!!p('swap')
    // Interlaced Vocodex patches read the insert's L/R even if the
    // stored modulator selector points to a previous mixer sidechain.
    const modBus=modern&&split?0:p('modBus'),carBus=modern&&split?0:p('carrierBus')
    const source=modBus>0?modSide??empty:input
    const carrier=carBus>0?carSide??empty:input
    const internal=carBus<0
    const mono=!internal&&split&&carBus===0
    const noise=modern?fader(p('noise')/100):0,wet=modern?(7**(p('wet')/1000)-1)/6:fader(p('wet'))
    const ampM=modern?fader(p('modDry')/100):fader(p('modDry'))
    const ampC=modern?fader(p('carDry')/100):fader(p('carDry'))
    const fromCar=modern&&p('uiOption3'),fromSibilant=modern&&p('uiOption4')
    const toMod=modern&&p('contour'),toNoise=modern&&p('uiOption2')
    const meter=config.meter
    if(modern){
      modPass.tune(p('modCut'))
      carPass.tune(p('carCut'))
      noisePass.tune(p('noiseCut'))
    }
    if(internal)synth(p,l,r,n)
    let modPeak=0,carPeak=0
    for(let i=0;i<n;i++){
      const l0=source[0]?.[i]??0,r0=source[1]?.[i]??l0
      const m1=split&&modBus===0?(swap?r0:l0):l0,m2=split&&modBus===0?m1:r0
      const signal=(m1+m2)*.5
      const car=internal?l[i]!:carrier[0]?.[i]??0
      const other=internal?r[i]!:carrier[1]?.[i]??car
      const x=mono&&!swap?other:car,y=mono?x:other
      mod[i]=signal
      const peak=Math.max(Math.abs(x),Math.abs(y))
      modPeak=Math.max(modPeak,Math.abs(m1),Math.abs(m2));carPeak=Math.max(carPeak,peak)
      carrierLevel+=(peak-carrierLevel)*(peak>carrierLevel?envRise:envFall)
      const high=fromSibilant?Math.abs(consonants.step(signal,0)):0
      sibilant+=(high-sibilant)*(high>sibilant?envRise:envFall)
      const contour=(fromCar?limit(4*carrierLevel):1)*(fromSibilant?limit(.0025+40*sibilant):1)
      const extra=noise?noisePass.step(random(),0)*noise*(toNoise?contour:1):0
      l[i]=x+extra
      r[i]=y+extra
      const pass=ampM*(toMod?contour:1)
      L[i]=pass*(modern?modPass.step(m1,0):m1)+ampC*(modern?carPass.step(x,0):x)
      R[i]=pass*(modern?modPass.step(m2,1):m2)+ampC*(modern?carPass.step(y,1):y)
    }
    if(meter){
      meter[0]=meter[0]!+1
      meter[1]=p('bands')
      meter[2]=modPeak;meter[3]=carPeak
    }
    const strength=modern&&p('enhance')>=.5?p('enhance')/1000:0
    if(!wet){
      meter?.fill(0,5)
      finish(input,output,_dry,strength)
      return
    }
    if(vocal){
      vocal(l,r,mod,mono,L,R,p,wet)
      finish(input,output,_dry,strength)
      return
    }
    const bands=Math.round(p('bands')),width=p('width')
    const analysis=Math.round(p('analysis')),synthesis=Math.round(p('synthesis'))
    const low=Math.min(p('minimum'),p('maximum')-1),high=Math.max(low+1,p('maximum'))
    const invert=p('invert'),linear=p('scale')/128
    const legacyFreq=(u:number)=>{
      const f=low+(high-low)*u
      return (1-linear)*65*210**(f/128)+linear*(65+13600*(f/128))
    }
    const shift=p('shift'),freeze=p('freeze')>=.5
    const up=fall(p('attack')),down=fall(p('release'))
    const makeup=22.2*(.35+1.3*(high-low)/128)/Math.max(.42,(width/50)**1.25)
    const bw=Math.max(.012,Math.min(2,width/50*4.5/bands))
    for(let j=0;j<bands;j++){
      const state=banks[j]!,t=(j+.5)/bands
      const pitch=legacyFreq(t)*2**(shift/1200)
      run(mod,ml,state.mod,legacyFreq(invert?1-t:t),bw,n,analysis)
      run(l,a,state.l,pitch,bw,n,synthesis)
      if(!mono)run(r,b,state.r,pitch,bw,n,synthesis)
      const gain=wet*2*table('bandGain',t)*makeup*Math.min(1.6,Math.sqrt(16/bands))
      let env=state.env
      for(let i=0;i<n;i++){
        if(!freeze){
          const x=Math.abs(ml[i]!)
          env+=(x>=env?up:down)*(x-env)
        }
        L[i]=L[i]!+env*gain*a[i]!
        R[i]=R[i]!+env*gain*(mono?a[i]!:b[i]!)
      }
      state.env=safe(env)
    }
    finish(input,output,_dry,strength)
  }
}
