import type { StudioRun, StudioConfig, ReadDial } from './fxStudioDsp'

export function makeMaximus(rate:number,config:StudioConfig & {
  begin?:number;end?:number;enhancer?:boolean;amount?:Float32Array
}):StudioRun {
  // Each biquad keeps its integrator state when moving the split frequencies.
  function section(kind:'low'|'phase'|'high'){
    let z1=0,z2=0,a1=0,a2=0,b0=0,b1=0,b2=0
    return {
      tune(g:number,k:number){
        const d=1/(1+g*k+g*g)
        a1=2*(g*g-1)*d
        a2=(1-g*k+g*g)*d
        b0=kind==='low'?g*g*d:kind==='high'?d:a2
        b1=kind==='phase'?a1:kind==='high'?-2*b0:2*b0
        b2=kind==='phase'?1:b0
      },
      run(x:number){
        const y=x*b0+z1
        z1=x*b1-y*a1+z2
        z2=x*b2-y*a2
        return y
      },
    }
  }
  const hz=(x:number)=>30*(16000/30)**(x/65536)
  const warp=(f:number)=>Math.tan(Math.PI*Math.min(.485,f/rate))
  function split(){
    const a=section('low'),b=section('low'),c=section('phase')
    let prev=-1,order=-1,s=0,z=0
    return {
      set(raw:number,steep:number){
        if(raw===prev&&steep===order)return
        const g=warp(hz(raw))
        a.tune(g,steep?Math.SQRT2:2)
        b.tune(g,Math.SQRT2)
        c.tune(g,Math.SQRT2)
        s=(g-1)/(g+1)
        prev=raw
        order=steep
      },
      low:(x:number)=>order?b.run(a.run(x)):a.run(x),
      phase(x:number){
        if(order)return c.run(x)
        const y=x*s+z
        z=x-s*y
        return y
      },
    }
  }
  function cross(){
    const low=split(),high=split(),alignA=split(),alignB=split()
    const cut=Array.from({length:4},()=>section('high'))
    const side=new Float64Array(3)
    let previous=-2,lowOff=false,highOff=false,sign=1
    return {
      set(p:ReadDial){
        const dc=p('lowCut')
        if(dc!==previous){
          previous=dc
          const g=warp(4*2**(dc/16384))
          cut.forEach((f,i)=>f.tune(g,2*Math.cos((2*i+1)*Math.PI/16)))
        }
        lowOff=Math.round(p('lowMode'))===3
        highOff=Math.round(p('highMode'))===3
        const steep=Math.round(p('highSlope'))
        sign=steep||config.enhancer?1:-1
        low.set(p('lowSplit'),Math.round(p('lowSlope')))
        high.set(p('highSplit'),steep)
        // At 24 dB the low branch uses two first-order allpasses, not
        // the single biquad in the treble branch. At 12 dB it inverts.
        alignA.set(p('highSplit'),0)
        alignB.set(p('highSplit'),0)
      },
      run(x:number){
        const v=previous<0?x:cut[3]!.run(cut[2]!.run(cut[1]!.run(cut[0]!.run(x))))
        const bass=lowOff?0:low.low(v),treble=lowOff?v:low.phase(v)-bass
        side[0]=highOff||config.enhancer?bass:sign<0?-bass:alignB.phase(alignA.phase(bass))
        side[1]=highOff?treble:sign*high.low(treble)
        side[2]=highOff?0:sign*high.phase(treble)-side[1]
        return side
      },
    }
  }
  const time=(x:number)=>.002*rate*(501**(x/10000)-1)
  const amp=(x:number)=>(7**(x/1000)-1)/6
  const pole=(frames:number,n:number,speed=1)=>frames<=0?1:-Math.expm1(-Math.LN10*speed*Math.sqrt(n)/frames)
  // The fixed enhancer never holds a detector for more than 10 ms.
  const size=Math.ceil(rate*(config.enhancer?.012:1))+1
  const slew=Math.max(1,Math.round(230*rate/44100))
  const meter=config.meter,interval=Math.max(1,Math.round(rate/100))
  let pos=0
  function band(name:string,bandIndex:number){
    // Derive names once. A single automated knob may require revisiting
    // this function many times per audio block on all four bands.
    const keys=['Mode','Pre','Post','Width','Saturation','Ceiling','AttackCurve','ReleaseCurve',
      'Attack','Release','Release2','Detector','Sustain'].map(suffix=>name+suffix)
    const knobs=new Float64Array(keys.length).fill(NaN)
    const left=new Float32Array(size),right=new Float32Array(size)
    let mode=0,pre=1,post=1,width=1,saturation=0,limit=1,powerShape=1,scale=1
    let attack=1,release=1,release2=1,nAttack=1,nRelease=1,sustain=1,rms=0,delay=0,safety=1
    let table:Float32Array|undefined
    const peaks=new Float32Array(size),times=new Uint32Array(size),squares=new Float64Array(size)
    const rising=new Float64Array(8).fill(1),falling=new Float64Array(8)
    let first=0,end=0,frameId=0,sum=0,valid=0,widthTarget=NaN,delta=0,remain=0
    let inPeak=0,outPeak=0,compression=1,count=0
    const scope=1+bandIndex*769
    function order(n:number,prev:number,values:Float64Array){
      n=Math.max(1,Math.min(8,Math.round(n)))
      if(n>prev)values.fill(values[prev-1]!,prev,n)
      return n
    }
    function detect(value:number){
      sum+=value*value
      squares[pos]=sum
      while(first!==end&&((frameId-times[first]!)>>>0)>=sustain)first=(first+1)%size
      while(first!==end){
        const prev=(end+size-1)%size
        if(peaks[prev]!>value)break
        end=prev
      }
      peaks[end]=value
      times[end]=frameId
      end=(end+1)%size
      frameId=(frameId+1)>>>0
      if(valid<size)valid++
      return rms?Math.sqrt(Math.max(0,(sum-(valid>sustain?squares[(pos+size-sustain)%size]!:0))/sustain)):peaks[first]!
    }
    // The graph's centre is unity. Distance on either axis follows
    // log base three, with -infinity at the origin and +12 dB at 1.
    let previous=NaN,lastGain=1
    function target(x:number){
      if(!table||x<1e-8)return 1
      if(previous===x)return lastGain
      previous=x
      const at=Math.min(table.length-1.000001,Math.log1p(2*x)*(.5/Math.log(3))*(table.length-1))
      const i=at|0
      const out=table[i]!+(table[i+1]! - table[i]!)*(at-i)
      return lastGain=Math.min(64,out/x)
    }
    function color(x:number){
      if(!saturation)return x
      if(!limit)return 0
      const v=Math.abs(x)/limit
      if(saturation<0)return Math.sign(x)*scale*Math.atan(v**powerShape)**(1/powerShape)
      const over=v-1+saturation
      return over>0?Math.sign(x)*limit*(1-saturation*Math.exp(-over/saturation)):x
    }
    const frame=new Float64Array(4)
    return {
      set(p:ReadDial,look:number){
        safety=p('safety')?.975:1
        if(table!==config.tables[name]){
          table=config.tables[name]
          previous=NaN
        }
        let changed=delay!==look
        for(let i=0;i<keys.length;i++){
          const value=p(keys[i]!)
          if(knobs[i]!==value){changed=true;knobs[i]=value}
        }
        if(!changed)return
        const next=Math.round(knobs[0]!)
        if(mode&&!next){
          // A muted detector has a gap in its cumulative sum. On resume
          // discard the stale history without clearing sample-rate arrays.
          first=end=frameId=valid=sum=0
          rising.fill(1)
          falling.fill(0)
        }
        mode=next
        pre=mode?1:amp(knobs[1]!)
        post=amp(knobs[2]!)
        const stereo=knobs[3]!/1000
        const target=1-(stereo>0?(5**stereo-1)/4:stereo)
        if(target!==widthTarget){
          if(Number.isNaN(widthTarget))width=target
          widthTarget=target
          delta=(widthTarget-width)/slew
          remain=width===target?0:slew
        }
        saturation=knobs[4]!/1000
        limit=amp(knobs[5]!)
        if(saturation<0&&limit){
          powerShape=1+19*Math.log(1.01/(.01-saturation))/Math.log(101)
          scale=limit/Math.atan(Math.max(1,4/limit)**powerShape)**(1/powerShape)
        }
        nAttack=order(knobs[6]!,nAttack,rising)
        nRelease=order(knobs[7]!,nRelease,falling)
        attack=pole(time(knobs[8]!),nAttack,2.5)
        release=pole(time(knobs[9]!),nRelease)
        const recovery=time(knobs[10]!)
        release2=recovery?pole(recovery,nAttack):attack
        rms=Math.round(knobs[11]!)
        sustain=Math.max(1,rms?0:look,Math.round(time(knobs[12]!)))
        delay=look
      },
      run(a:number,b:number){
        left[pos]=a
        right[pos]=b
        const separation=width
        if(remain){remain--;width=remain?width+delta:widthTarget}
        const at=(size+pos-delay)%size
        const l=frame[2]=left[at]!,r=frame[3]=right[at]!
        if(mode===3){frame[0]=name==='master'?l*post:0;frame[1]=name==='master'?r*post:0;return frame}
        if(mode===2){frame[0]=frame[1]=0;return frame}
        let gain=pre*post
        if(!mode){
          const center=(a+b)*.5,diff=(a-b)*.5*separation
          let value=detect(Math.abs(center)+Math.abs(diff))
          for(let i=0;i<nRelease;i++){
            const last=falling[i]!
            value=falling[i]=value>=last?value:last+(value-last)*release
          }
          let envelope=target(value*pre)
          for(let i=0;i<nAttack;i++){
            const last=rising[i]!
            envelope=rising[i]=last+(envelope-last)*(envelope>last?release2:attack)
          }
          gain*=envelope*safety
          if(meter)compression=Math.min(compression,envelope)
        }
        const mid=(l+r)*.5,side=(l-r)*.5*separation
        // The older compact processor applies stereo width before the
        // band blend. A zero amount still folds the low end in mode A.
        if(config.enhancer){frame[2]=mid+side;frame[3]=mid-side}
        frame[0]=color(gain*(mid+side))
        frame[1]=color(gain*(mid-side))
        if(meter){
          inPeak=Math.max(inPeak,(Math.abs(mid)+Math.abs(side))*pre)
          outPeak=Math.max(outPeak,Math.abs(frame[0]),Math.abs(frame[1]))
          if(++count>=interval){
            const i=meter[scope-1]!,where=scope+3*i
            meter[where]=inPeak
            meter[where+1]=outPeak
            meter[where+2]=compression
            meter[scope-1]=(i+1)&255
            count=inPeak=outPeak=0
            compression=1
          }
        }
        return frame
      },
    }
  }
  const l=cross(),r=cross(),bands=['low','mid','high'].map(band),master=band('master',3)
  const drySize=size*2,dryL=new Float32Array(drySize),dryR=new Float32Array(drySize)
  let dryPos=0
  return (input,output,p,_bpm,_beat,dry)=>{
    const start=config.begin??0,stop=config.end??output[0]!.length
    const delay=Math.round(time(p('ahead'))),main=Math.round(time(p('masterAttack')))
    l.set(p)
    r.set(p)
    for(const b of bands)b.set(p,delay)
    master.set(p,main)
    const amount=config.amount,mix=amount?.[0]??p('blend')/1000,solo=p('solo')
    for(let j=start;j<stop;j++){
      const left=input[0]?.[j]??0,right=(input[1]??input[0])?.[j]??0
      const a=l.run(left),b=r.run(right)
      let x=0,y=0,c=0,d=0
      for(let i=0;i<3;i++){
        const f=bands[i]!.run(a[i]!,b[i]!)
        if(!solo||solo===i+1){x+=f[0]!;y+=f[1]!}
        c+=f[2]!
        d+=f[3]!
      }
      const blend=amount?.[j]??mix
      const m=master.run(c+(x-c)*blend,d+(y-d)*blend)
      if(dry){
        // The mixer slot's dry signal bypasses both crossovers. It still
        // needs the sum of the two detector lookaheads on either path.
        dryL[dryPos]=left
        dryR[dryPos]=right
        const at=(drySize+dryPos-main-delay)%drySize
        dry[0]![j]=dryL[at]!
        dry[1]![j]=dryR[at]!
        dryPos=(dryPos+1)%drySize
      }
      output[0]![j]=config.enhancer?Math.max(-1,Math.min(1,m[0]!)):m[0]!
      output[1]![j]=config.enhancer?Math.max(-1,Math.min(1,m[1]!)):m[1]!
      pos=(pos+1)%size
    }
  }
}
