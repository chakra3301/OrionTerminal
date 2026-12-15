import { makeHalfBand } from './fxOversample'
import type { StudioConfig, StudioRun, ReadDial } from './fxStudioDsp'

// Cascaded trapezoidal state-variable filters. Unlike a direct form IIR,
// the state remains well-behaved under fast sweeps and pattern jumps.
export function makeFilter(rate:number){
  const s1=new Float64Array(5),s2=new Float64Array(5)
  let a=0,b=0,c=0,d=0,lo=1,bp=0,hi=0,k=1,count=0,limit=0
  return {
    tune(hz:number,damping:number,poles:number,l:number,m:number,h:number,drive=0){
      const g=Math.tan(Math.PI*Math.min(.475,Math.max(4,hz)/rate))
      k=damping
      a=1/(1+g*(g+k))
      b=a*g
      c=b*g
      lo=l
      bp=m
      hi=h
      count=poles
      limit=drive
      d=drive?1/Math.tanh(drive):0
    },
    run(x:number){
      for(let i=0;i<count;i++){
        const v=x-s2[i]!,mid=s1[i]!*a+b*v,low=s2[i]!+s1[i]!*b+c*v
        s1[i]=2*mid-s1[i]!
        s2[i]=2*low-s2[i]!
        x=low*lo+k*mid*bp+(x-low-k*mid)*hi
        if(limit)x=d*Math.tanh(limit*x)
        else x=Math.min(12,Math.max(-12,x))
      }
      return x
    },
  }
}

export function bankHz(x:number,type:number){
  const n=(1501**(x/65536)-1)/1500
  return Math.min(20000,type===1?132.34+43967.66*n:4.6+26455.4*n)
}

export function bankGain(gain:number){
  const x=Math.min(1,Math.max(0,gain/256))
  return .01+x*(.341+x*(2.95355+x*(.60245+x*.093)))
}

export function makeDelayBank(sampleRate:number,build:typeof makeFilter,hertz=bankHz,converter=makeHalfBand,amplitude=bankGain):StudioRun{
  const fader=(x:number)=>Math.sign(x)*(11**(Math.abs(x)/128)-1)/10
  let rate=sampleRate,size=0,offsetSize=0,steps=0
  const leftRate=converter(),rightRate=converter()
  const histL=new Float64Array(13),histR=new Float64Array(13)
  const peakQ=[.01,.0256,.0672,.172,.438,1.094,2.603,5.579,10]
  const shelfQ=[0,.4834,1.3279,3.12366,8.99284]
  let pos=0,offsetPos=0
  const limit=(x:number)=>Math.max(-8,Math.min(8,x))
  // Native delay times land on the closest even sample at exact half ticks.
  const round=(v:number)=>Math.abs(v-Math.floor(v)-.5)<1e-7?
    Math.floor(v)+(Math.floor(v)&1):Math.round(v)
  const pan=()=>({
    ll:1,lr:0,rl:0,rr:1,
    set(value:number,level:number){
      const a=Math.abs(value)*Math.PI/512
      const side=Math.cos(a)-Math.sin(a),strong=Math.cos(a)+Math.sin(a)
      const cross=strong*(1-side)*.5
      this.ll=level*(value>0?side:strong-cross)
      this.rr=level*(value<0?side:strong-cross)
      this.lr=value>0?level*cross:0
      this.rl=value<0?level*cross:0
    },
  })
  function filter(){
    const left=build(rate),right=build(rate)
    return {left:left.run,right:right.run,
      tune(type:number,order:number,cutoff:number,q:number,gain:number){
        const position=q/65536
        let hz=hertz(cutoff,type)
        // Stacked sections share the requested gain and resonance. The
        // corresponding bandpass sections instead widen in octaves.
        const level=amplitude(gain)**(1/(1+order))
        const root=Math.sqrt(level)
        let k=(.1+49.9*(2001**position-1)/2000)**(-1/(1+order))
        if(type===2||type===3){
          const angle=2*Math.PI*Math.min(.475,hz/rate)
          const width=.02885+.346*(101**position-1)
          k=2*Math.sinh(Math.min(16,width*(order+1)*(Math.LN2/2)*angle/Math.sin(angle)))
        }else if(type===5||type===7){
          const x=4*position,i=Math.min(3,Math.floor(x))
          const slope=shelfQ[i]!+(x-i)*(shelfQ[i+1]!-shelfQ[i]!)
          k=Math.sqrt(2+(root+1/root)*slope)
          hz=Math.atan(Math.tan(Math.PI*Math.min(.475,hz/rate))*Math.sqrt(type===5?1/root:root))*rate/Math.PI
        }else if(type===6){
          const x=8*position,i=Math.min(7,Math.floor(x))
          k=peakQ[i]!*(peakQ[i+1]!/peakQ[i]!)**(x-i)/root
        }
        const low=type===2||type===4?0:type===5?level:1
        const band=type===2?1:type===6?level:type>=5?root:0
        const high=type===1||type===2?0:type===7?level:1
        left.tune(hz,k,type?order+1:0,low,band,high)
        right.tune(hz,k,type?order+1:0,low,band,high)
      }}
  }
  function create(index:number){
    const prefix='bank'+index
    let l:Float32Array|undefined,r:Float32Array|undefined
    let preL:Float32Array|undefined,preR:Float32Array|undefined
    const ins=filter(),fb=filter()
    let mode=0,first=0,amount=0,delayFrames=1,offsetFrames=0
    const inputPan=pan(),feedbackPan=pan(),out=pan()
    let send=0,direct=1,cross=0,grain=0,phase=0,shape=0,scale=0,post=0
    return {
      set(p:ReadDial,bpm:number,feedback:number){
        if(!p(prefix+'on'))return false
        if(!l){
          l=new Float32Array(size)
          r=new Float32Array(size)
          preL=new Float32Array(offsetSize)
          preR=new Float32Array(offsetSize)
        }
        const knob=(k:string)=>p(prefix+k)
        mode=knob('mode')
        first=knob('first')
        post=knob('post')
        amount=feedback*knob('fbLevel')/128
        const delay=knob('time')*(knob('sync')?60/(1920*bpm):1/3840)
        const offset=knob('offset'),extra=.0005*(1001**(Math.abs(offset)/512)-1)
        delayFrames=Math.min(size-1,Math.max(1,round(delay*rate)))
        offsetFrames=Math.sign(offset)*Math.round(extra*rate)
        inputPan.set(knob('pan'),fader(knob('level')))
        out.set(knob('outPan'),fader(knob('out')))
        feedbackPan.set(knob('fbPan'),1)
        send=fader(knob('send'))
        grain=knob('grain')/(256*delayFrames)
        shape=-Math.log(10001)*knob('shape')/128
        scale=shape?1/Math.expm1(shape):0
        const width=knob('separation')/128
        cross=width<0?.5*width+.25*width*width:(5**width-1)/8
        direct=width<0?1-.25*width*width:1-cross
        ins.tune(knob('type'),knob('slope'),knob('cut'),knob('q'),knob('gain'))
        fb.tune(knob('fbType'),knob('fbSlope'),knob('fbCut'),knob('fbQ'),knob('fbGain'))
        return true
      },
      run(x:number,y:number){
        let a=x*inputPan.ll+y*inputPan.rl+carryL,b=y*inputPan.rr+x*inputPan.lr+carryR
        if(!post){a=ins.left(a);b=ins.right(b)}
        if(mode){
          preL![offsetPos]=a
          preR![offsetPos]=b
          if(offsetFrames<0)a=preL![(offsetPos+offsetSize+offsetFrames)%offsetSize]!
          if(offsetFrames>0)b=preR![(offsetPos+offsetSize-offsetFrames)%offsetSize]!
          const read=(pos+size-delayFrames)%size
          const oldL=l![read]!,oldR=r![read]!
          const echoL=mode===3?oldR:oldL,echoR=mode===3?oldL:oldR
          const u=echoL*direct+echoR*cross,v=echoR*direct+echoL*cross
          const z=mode===2?b:a,w=mode===2?a:b
          const add=first?1:amount
          const lIn=z*add+u*amount,rIn=w*add+v*amount
          l![pos]=limit(fb.left(lIn*feedbackPan.ll+rIn*feedbackPan.rl))
          r![pos]=limit(fb.right(rIn*feedbackPan.rr+lIn*feedbackPan.lr))
          a=u
          b=v
          if(grain){
            phase=(phase+grain)%1
            const window=.5-.5*Math.cos(2*Math.PI*phase)
            const g=shape?Math.expm1(shape*window)*scale:window
            a*=g
            b*=g
          }
        }
        if(post){a=ins.left(a);b=ins.right(b)}
        carryL=a*send
        carryR=b*send
        sumL+=a*out.ll+b*out.rl
        sumR+=b*out.rr+a*out.lr
      },
    }
  }
  let carryL=0,carryR=0,sumL=0,sumR=0
  const banks:ReturnType<typeof create>[]=[],active:typeof banks=[]
  const dryL=new Float32Array(3),dryR=new Float32Array(3)
  let head=0
  return (input,output,p,bpm,_beat,aligned)=>{
    const next=p('oversample')?2:1
    if(next!==steps){
      steps=next
      rate=sampleRate*steps
      size=Math.min(384000,Math.ceil(rate*4))+1
      offsetSize=Math.ceil(rate*.5)+1
      pos=offsetPos=0
      histL.fill(0)
      histR.fill(0)
      for(let i=0;i<8;i++)banks[i]=create(i)
    }
    const dry=fader(p('dry')),wet=fader(p('wet')),level=fader(p('input')),feedback=fader(p('feedback'))
    active.length=0
    for(const bank of banks)if(bank.set(p,bpm,feedback))active.push(bank)
    for(let i=0;i<output[0]!.length;i++){
      const l=input[0]?.[i]??0,r=(input[1]??input[0])?.[i]??0
      if(aligned){
        aligned[0]![i]=steps===2?dryL[head]!:l
        aligned[1]![i]=steps===2?dryR[head]!:r
        dryL[head]=l
        dryR[head]=r
        head=(head+1)%3
      }
      leftRate.up(histL,steps,l)
      rightRate.up(histR,steps,r)
      for(let n=0;n<steps;n++){
        const a=leftRate.work[n]!,b=rightRate.work[n]!
        carryL=carryR=sumL=sumR=0
        for(let j=0;j<active.length;j++)active[j]!.run(a*level,b*level)
        leftRate.work[n]=a*dry+sumL*wet
        rightRate.work[n]=b*dry+sumR*wet
        pos=(pos+1)%size
        offsetPos=(offsetPos+1)%offsetSize
      }
      output[0]![i]=leftRate.down(histL,steps,1)
      output[1]![i]=rightRate.down(histR,steps,1)
    }
  }
}

export function makeLovePhilter(rate:number,config:StudioConfig,build:typeof makeFilter,converter=makeHalfBand):StudioRun{
  const fader=(x:number)=>Math.sign(x)*(11**(Math.abs(x)/128)-1)/10
  // Measured cutoff and pole damping at 32-unit intervals. The SVF,
  // resonant pair and biquad families use different control laws.
  const svf=[71,212,445,826,1451,2483,4192,7050,11909]
  const pair=[75,182,363,673,1209,2134,3738,6538,11488]
  const lp=[132,176,286,558,1239,2936,7172,17738,44100]
  const band=[5,31,96.6,261,670,1691,4240,10598,26471]
  const analog=[97,235,511,1012,2003,3683,6905,13360,27779]
  const pairQ=[1.011,.9465,.823,.6272,.402,.2167,.1035,.0463,.02]
  const lpQ=[9.9854,7.1727,4.1361,1.973,.84,.338,.1327,.0516,.02]
  const bandQ=[.036,.08,.184,.396,.778,1.53,3.33,9.85,29.36]
  const shelfQ=[1.415,1.925,2.431,2.99,3.578,4.301,5.23,6.52,8.63]
  const peakQ=[.0013,.0032,.0084,.0215,.0547,.1367,.3254,.6974,1.25]
  function lookup(a:number[],x:number){
    const i=Math.min(7,Math.floor(x/32))
    return a[i]!*(a[i+1]!/a[i]!)**(x/32-i)
  }
  function frequency(x:number,type:number){
    return lookup(type===0?svf:type<=2?pair:type===3?lp:type===11?analog:band,x)
  }
  function value(tbl:Float32Array,x:number){
    const u=Math.min(1,Math.max(0,x))*(tbl.length-1),i=u|0
    return tbl[i]!+((tbl[i+1]??tbl[i]!)-tbl[i]!)*(u-i)
  }
  let x=0,y=0,pattern=0,sendL=0,sendR=0,wetL=0,wetR=0
  let follower=0,env=0,lfo=0,dt=0
  function create(index:number,internal:number){
    const prefix='b'+index
    const left=build(internal),right=build(internal),nextL=build(internal),nextR=build(internal)
    const lastL=build(internal),lastR=build(internal)
    let alt=false,offset=false
    function mod(field:string,multiply=false,knob=field){
      const key=prefix+field,control=prefix+knob
      let amount=0,beats=4,table:Float32Array|undefined,loop:Float32Array|undefined
      let input:Float32Array|undefined,osc:Float32Array|undefined
      let period=4,speed=0,k=0,norm=1,skew=0,width=0,origin=0,last=NaN
      // The two half-cycles have independent attack and decay slopes.
      // Pulse width inserts a plateau before the polarity changes.
      function lfoWave(phase:number){
        const t=phase-Math.floor(phase)
        const positive=(1+width)*.5
        const length=1-Math.abs(width)
        const left=length*(1+(t<positive?skew:-skew))*.25,right=length*.5-left
        const a=t<positive?t:t-positive,b=t<positive?positive-t:1-t
        const h=Math.min(1,a/Math.max(left,1e-9),b/Math.max(right,1e-9))
        return (t<positive?1:-1)*(k?Math.expm1(k*h)*norm:h)
      }
      return {
        init(p:ReadDial,beat:number){
          const a=config.tables[key+'X'],b=config.tables[key+'Y']
          table=config.tables[key+pattern]
          loop=config.tables[key+pattern+'Loop']
          input=config.tables[key+'Input']
          osc=config.tables[key+'LFO']
          if(osc){
            period=Math.max(1/16,p(key+'Period'))
            const hz=16*Math.expm1(Math.log(10001)*p(key+'Speed')/65536)/10000
            if(Math.abs(beat-last)<.5)origin+=(speed-hz)*beat
            else origin=0
            origin-=Math.floor(origin)
            last=beat
            speed=hz
            const tension=p(key+'Tension')/128
            k=-Math.sign(tension)*2*Math.expm1(Math.abs(tension)*3.1)
            norm=k?1/Math.expm1(k):1
            width=p(key+'Phase')/128
            skew=Math.abs(width)===1?width:p(key+'Skew')/128
            if(Math.abs(width)===1)width=0
          }else last=NaN
          beats=Math.max(1/16,p(key+'Length'+pattern))
          if(multiply)amount=(field==='Volume'?fader(p(control)):p(control))*(a?value(a,x):1)*(b?value(b,y):1)
          else amount=p(key)+256*((a?value(a,x)-.5:0)+(b?value(b,y)-.5:0))
          return !!(table||input||osc)
        },
        get(beat:number){
          let v=amount
          if(table){
            const phase=beat/beats
            const w=value(phase>=1&&loop?loop:table,phase-Math.floor(phase))
            v=multiply?v*w:v+256*(w-.5)
          }
          if(input){
            const w=value(input,follower)
            v=multiply?v*w:v+256*(w-.5)
          }
          if(osc){
            const phase=beat/period
            const wave=lfoWave(Math.max(0,beat-16*dt)*speed+origin)
            const w=lfo*wave*(2*value(osc,phase-Math.floor(phase))-1)
            v=multiply?v*(1+w):v+128*w
          }
          return v
        },
      }
    }
    const filter=mod('Cutoff'),res=mod('Res'),volume=mod('Volume',true),pan=mod('Pan')
    const bass=mod('P4',true,'Low'),bandGain=mod('P5',true,'Band'),treble=mod('P6',true,'High'),mix=mod('P7',true,'Mix')
    let drive=0,gain=0,widthL=0,widthR=0,amount=1,send=0,type=0,mode=0
    let low=0,mid=0,high=0,animated=false,envAmount=1,base=0,bipolar=false,shaping=false
    let gainRoot=1,analogDrive=1,levelLow=0,levelMid=0,levelHigh=0
    let shape:Float32Array|undefined
    function tune(left:ReturnType<typeof build>,right:ReturnType<typeof build>,c:number,q:number){
      let hz=frequency(c,type)
      let k=1
      // Most types split the signal after the same integrator pair. The
      // shelf and bell filters use the boost inside the feedback network.
      if(type===0){
        const a=Math.max(.2,alt?4-2.5*q/128:1-.9*q/256)
        hz*=1+(a-.55)*hz/(internal*.96)
        k=a*(1+a*Math.PI*hz/(2*internal))
        low=levelLow
        mid=levelMid/k
        high=levelHigh
      }else if(type===1||type===2){
        k=lookup(pairQ,q)
        const b=2*Math.tan(Math.PI*Math.min(.45,hz/internal))
        const m=Math.min(4,b/k)
        mid=type===1?m:1-m
      }else if(type===4||type===5)k=lookup(bandQ,q)
      else if(type===8||type===10){
        const slope=lookup(shelfQ,q)
        k=Math.sqrt(2+(gainRoot+1/gainRoot)*(slope*slope-2)/8.125)
        const shift=Math.sqrt(type===8?1/gainRoot:gainRoot)
        hz=Math.atan(Math.tan(Math.PI*Math.min(.45,hz/internal))*shift)*internal/Math.PI
      }else if(type===9)k=lookup(peakQ,q)*8/gainRoot
      else if(type===11){
        hz*=Math.max(.5,.5+.5*q/128)
        k=Math.max(.15,.7-.0044*q)+.15*Math.max(0,1-analogDrive/64)
      }else k=lookup(lpQ,q)
      left.tune(hz,k,1,low,mid,high)
      right.tune(hz,k,1,low,mid,high)
    }
    function update(beat:number){
      const v=volume.get(beat),w=Math.min(1,Math.max(-1,pan.get(beat)/128))
      widthL=v*Math.min(1,1-w)
      widthR=v*Math.min(1,1+w)
      amount=shaping?Math.min(1,Math.max(0,mix.get(beat)/128)):0
      if(!mode)return
      if(type===0){
        levelLow=fader(Math.min(128,bass.get(beat)))
        levelMid=fader(Math.min(128,bandGain.get(beat)))
        levelHigh=fader(Math.min(128,treble.get(beat)))
      }else if(type>=8){
        // Shelf and bell controls are bipolar, six octaves either side of unity.
        // Changing gain also alters damping, keeping boost and cut reciprocal.
        const drive=Math.min(128,bass.get(beat))
        gainRoot=2**((drive-64)*3/64)
        const level=gainRoot*gainRoot
        analogDrive=drive
        low=type===8?level:type===11?.65*6**(Math.max(0,drive-64)/64):1
        mid=type===9?level:type===11?0:gainRoot
        high=type===10?level:type===11?0:1
      }
      const c=Math.min(256,Math.max(0,base+(filter.get(beat)-base)*envAmount))
      const q=Math.min(256,Math.max(0,res.get(beat)))
      tune(left,right,c,offset?0:q)
      if(mode>1)tune(nextL,nextR,Math.min(256,c+(offset?mode===2?69:35:0)),offset&&mode===2?q:0)
      if(mode>2)tune(lastL,lastR,Math.min(256,c+(offset?60:0)),offset?q:0)
    }
    function shaper(v:number){
      const scaled=v*drive
      const wet=shape?(bipolar?2*value(shape,(scaled+1)*.5)-1:Math.sign(scaled)*value(shape,Math.abs(scaled))):
        Math.min(1,Math.max(-1,scaled))
      return v+amount*(wet-v)
    }
    return {
      set(p:ReadDial,beat:number){
        if(!p(prefix+'Enabled'))return false
        const knob=(key:string)=>p(prefix+key)
        type=knob('Type')
        mode=knob('Mode')
        offset=mode>3
        if(offset)mode-=2
        alt=!!knob('Alt')
        shape=config.tables[prefix+'Shape']
        bipolar=!!knob('Bipolar')
        shaping=!!knob('Shape')
        drive=knob('Amp')/128
        gain=fader(knob('Input'))
        send=fader(knob('Send'))
        envAmount=knob('Env')/128
        base=knob('Cutoff')
        low=type===2||type===4||type===6?0:1
        mid=type===4?1:type===7?-1:0
        high=type<=1||type===3||type===4?0:1
        const a=filter.init(p,beat),b=res.init(p,beat),c=pan.init(p,beat),d=volume.init(p,beat)
        const e=(type===0||type>=8)&&bass.init(p,beat),f=type===0&&bandGain.init(p,beat)
        const g=type===0&&treble.init(p,beat),h=shaping&&mix.init(p,beat)
        animated=a||b||c||d||e||f||g||h
        update(beat)
        return true
      },
      run(a:number,b:number,beat:number,refresh:boolean){
        if(animated&&refresh)update(beat)
        const u=a*gain+sendL,v=b*gain+sendR
        let l=mode?left.run(u):u,r=mode?right.run(v):v
        if(mode>1){l=nextL.run(l);r=nextR.run(r)}
        if(mode>2){l=lastL.run(l);r=lastR.run(r)}
        if(amount){
          l=shaper(l)
          r=shaper(r)
        }
        sendL=l*send
        sendR=r*send
        wetL+=l*widthL
        wetR+=r*widthR
      },
    }
  }
  const banks:ReturnType<typeof create>[]=[],active:typeof banks=[]
  const l=converter(),r=converter(),histL=new Float64Array(52),histR=new Float64Array(52)
  const dryL=new Float32Array(5),dryR=new Float32Array(5)
  let index=0,stages=-1
  const pole=(n:number)=>n?1-Math.exp(-367/(rate*(81**(n/16384)-1))):1
  return (input,output,p,bpm,beat,dry)=>{
    const next=2*Math.round(p('sampling'))
    if(next!==stages){
      stages=next
      for(let i=0;i<8;i++)banks[i]=create(i,rate*(1<<stages))
      histL.fill(0)
      histR.fill(0)
    }
    const factor=1<<stages,delay=stages===4?5:stages===2?4:0
    x=p('localX')/1024
    y=p('localY')/1024
    pattern=Math.round(p('pattern'))
    dt=bpm/(rate*60)
    lfo=fader(p('lfoAmount'))
    const level=fader(p('level')),ief=fader(p('follower'))
    const attack=pole(p('followerAttack')),release=pole(p('followerRelease'))
    active.length=0
    for(const b of banks)if(b.set(p,beat))active.push(b)
    for(let i=0;i<output[0]!.length;i++){
      const a=input[0]?.[i]??0,b=(input[1]??input[0])?.[i]??0
      const peak=Math.max(Math.abs(a),Math.abs(b))
      env+=(peak-env)*(peak>env?attack:release)
      follower=Math.min(1,env*ief)
      if(dry){
        const n=(index+5-delay)%5
        dry[0]![i]=delay?dryL[n]!:a
        dry[1]![i]=delay?dryR[n]!:b
      }
      dryL[index]=a
      dryR[index]=b
      index=(index+1)%5
      l.up(histL,factor,a)
      r.up(histR,factor,b)
      for(let j=0;j<factor;j++){
        wetL=wetR=sendL=sendR=0
        const refresh=!j&&!(i&3)
        for(let k=0;k<active.length;k++)active[k]!.run(l.work[j]!,r.work[j]!,beat+i*dt,refresh)
        l.work[j]=wetL
        r.work[j]=wetR
      }
      output[0]![i]=level*l.down(histL,factor,stages)
      output[1]![i]=level*r.down(histR,factor,stages)
    }
  }
}

// At 44.1 kHz the two original filters have different poles even when
// their knobs match. Scale the normalized resonant angle at other rates.
export function makeStudioFilter(rate:number,fast:boolean):StudioRun{
  const fader=(x:number)=>(11**(x/1024)-1)/10
  let frequency=0,resonance=0,low=0,band=0,high=0,center=0,double=0
  const leak=1-Math.exp(-2*Math.PI*4/rate)
  function section(){
    let lo=0,ba=0
    return (x:number)=>{
      if(fast){
        const y=frequency*x+(1-frequency+resonance)*lo-resonance*ba
        ba=lo
        lo=y
        return y
      }
      lo+=frequency*ba
      const hi=x-lo-resonance*ba
      ba+=frequency*hi
      return low*lo+band*ba+high*hi
    }
  }
  function channel(){
    const a=section(),b=section()
    let dc=0
    return (x:number)=>{
      let y=a(x)
      if(double)y=b(y)
      if(center){dc+=(y-dc)*leak;y-=dc}
      return y
    }
  }
  const left=channel(),right=channel()
  return (input,output,p)=>{
    const c=p('cutoff')/1024,q=p('reso')/1024
    if(fast){
      frequency=Math.min(1,(Math.exp(6.2986*c)-.90774)/(543.81-.90774)*(44100/rate)**2)
      resonance=(1.00167*(1-Math.exp(-3.999*q)))**(44100/rate)
    }else{
      frequency=Math.min(1,(26**c-1)/25*44100/rate)
      resonance=1-.8*q
      low=fader(p('low'))
      band=fader(p('band'))
      high=fader(p('high'))
      center=p('center')
      double=p('double')
    }
    for(let i=0;i<output[0]!.length;i++){
      output[0]![i]=left(input[0]?.[i]??0)
      output[1]![i]=right((input[1]??input[0])?.[i]??0)
    }
  }
}
