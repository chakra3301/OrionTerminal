import type { StudioRun } from './fxStudioDsp'
import type { phaseHz,phaseRate } from './fxStudioPedals'

// Five independently stateful, serial pedals, a master EQ and a speaker.
// All storage is allocated up front. A new pedal type starts with cleared
// filter history and ages old delay taps out without clearing entire rings.
export function makePedals(rate:number):StudioRun{
  const tau=Math.PI*2
  const frequency=(hz:number)=>Math.min(rate*.46,hz)
  const smooth=(hz:number)=>1-Math.exp(-tau*frequency(hz)/rate)
  const clamp=(x:number)=>Math.max(-12,Math.min(12,x))
  function biquad(){
    let z1=0,z2=0,b0=1,b1=0,b2=0,a1=0,a2=0
    let lastF=-1,lastGain=0,lastQ=0,lastKind=0
    // Peak, low/high shelf, low/high pass.
    function set(f:number,gain:number,q=1.4,kind=0){
      if(f===lastF&&gain===lastGain&&q===lastQ&&kind===lastKind)return
      lastF=f;lastGain=gain;lastQ=q;lastKind=kind
      const w=frequency(f)*tau/rate,c=Math.cos(w),alpha=Math.sin(w)/(2*q)
      const a=10**(gain/40)
      let d=1+alpha
      if(kind===1||kind===2){
        const sign=kind===1?1:-1,h=a+1,k=a-1,s=2*Math.sqrt(a)*alpha
        d=h+sign*k*c+s
        b0=a*(h-sign*k*c+s)/d
        b1=2*a*(sign*k-h*c)/d
        b2=a*(h-sign*k*c-s)/d
        a1=-2*(sign*k+h*c)/d
        a2=(h+sign*k*c-s)/d
      }else if(kind===3||kind===4){
        const sign=kind===3?1:-1
        b0=b2=.5*(1-sign*c)/d;b1=2*sign*b0
        a1=-2*c/d;a2=(1-alpha)/d
      }else{
        d=1+alpha/a
        b0=(1+alpha*a)/d;b2=(1-alpha*a)/d
        a1=b1=-2*c/d;a2=(1-alpha/a)/d
      }
    }
    function step(x:number){
      const y=b0*x+z1
      z1=b1*x-a1*y+z2
      z2=b2*x-a2*y
      return y
    }
    return {set,step,reset(){z1=z2=0}}
  }
  function stage(index:number,ch:number){
    const id='p'+index,kindKey=id+'Kind',on=id+'On',ka=id+'A',kb=id+'B',kc=id+'C',kd=id+'D'
    const size=rate+4,ring=new Float32Array(size),allpass=new Float64Array(4)
    const q1=biquad(),q2=biquad(),q3=biquad(),q4=biquad()
    const taps=[.01927,.02373,.02963,.03581].map((t,i)=>Math.round((t+.00052*ch*(1-i%2*2))*rate))
    const room=new Float64Array(4)
    let type=0,pos=0,age=0,phase=0,level=0,last=0,amount=0,delay=0,feedback=0
    let a=0,b=0,c=0,d=0,r=0,s=0,t=0,u=0
    function setup(p:(key:string)=>number){
      const algorithm=p(on)>=.5?p(kindKey):0
      if(type!==algorithm){
        q1.reset();q2.reset();q3.reset();q4.reset()
        allpass.fill(0);room.fill(0)
        level=last=amount=feedback=delay=phase=age=0;type=algorithm
      }
      a=p(ka);b=p(kb);c=p(kc);d=p(kd)
      if(type===1){
        r=8*32**a;s=.5/(1+5*a)
        q1.set(115,0,.83,4);q2.set(155,18*c-5,.91)
        q3.set(570*14**d,0,.77,3);q4.set(1890,10*b-4,1.2)
      }else if(type===2||type===3){
        r=(.04+3.9*b*b)/rate
        s=type===2?.0085*rate:.00045*rate
      }else if(type===4){
        r=(.03+4*a*a)/rate
        s=135*15**b
      }else if(type===5){
        r=.43+.55*a;s=smooth(15300*18**(-b))
      }else if(type===6){
        r=rate*Math.max(.1,a)*.994;s=.001*44100/rate
        if(!delay)delay=r
      }else if(type===7){
        r=1-Math.exp(-1/(rate*(.0003+.13*a*a)))
        s=1-Math.exp(-1/(rate*(.005+.37*b*b)))
        t=.001*100**c
      }else if(type===8){
        q1.set(200,(a-.5)*34,.9,1);q2.set(680,(b-.5)*34,1.2)
        q3.set(1800,(c-.5)*34,1.2);q4.set(5000,(d-.5)*34,.9,2)
      }else if(type===9){
        r=.013*35**a;s=.98*b
        t=1-Math.exp(-1/(rate*(.0008+.05*c*c)))
        u=1-Math.exp(-1/(rate*(.009+.62*d*d)))
      }else if(type===10){
        r=(.06+13*d*d)/rate
      }else if(type===11){
        q1.set(22*34**a,0,.88,4);q2.set(650*23**b,0,.82,3)
        q3.set(840,6,1.1)
        r=1.4*55**c
      }
    }
    function tap(n:number){
      if(n>age)return 0
      const j=Math.floor(n),a=(pos+size-j)%size
      return ring[a]!+(n-j)*(ring[(a+size-1)%size]!-ring[a]!)
    }
    function push(x:number){
      ring[pos]=x
      if(++pos===size)pos=0
      if(age<size)age++
    }
    // First-order antiderivative antialiasing for the waveshaper.
    const integral=(v:number)=>Math.abs(v)-Math.log1p(Math.abs(v))
    function shape(x:number){
      const delta=x-last
      const y=Math.abs(delta)<1e-5?x/(1+Math.abs(x)):(integral(x)-integral(last))/delta
      last=x
      return y
    }
    function step(x:number){
      switch(type){
        case 1:{
          const y=q4.step(q2.step(q1.step(x))),comb=tap(rate*.0017)
          push(y)
          return q3.step(shape((y-b*comb)*r))*s
        }
        case 2:{
          phase=(phase+r)%1
          const theta=tau*(phase+.18*ch),offset=a*rate*.003
          const y=tap(s+offset*Math.sin(theta))+tap(s*1.3+offset*Math.sin(theta+2.1))
            +tap(s*1.8+offset*Math.sin(theta+4.2))+tap(s*2+offset*Math.sin(theta+3.14))
          push(x)
          return x-.5*c*y
        }
        case 3:{
          phase=(phase+r)%1
          const y=tap(s+a*rate*.0038*(1+Math.sin(tau*phase+ch*1.8)))
          push(x-.46*y)
          return x-c*y
        }
        case 4:{
          phase=(phase+r)%1
          const k=Math.tan(Math.PI*frequency(s*2**(c*2.4*Math.sin(phase*tau+ch*.7)))/rate)
          const g=(k-1)/(k+1)
          let y=x+feedback*.52
          for(let j=0;j<4;j++){
            const v=g*y+allpass[j]!
            allpass[j]=y-g*v;y=v
          }
          feedback=y
          return x+d*y*.63
        }
        case 5:{
          const w=room[0]!,v=room[1]!,y=room[2]!,z=room[3]!
          const sum=(w+v+y+z)*.5
          for(let j=0;j<4;j++){
            const n=taps[j]!,at=(j*size>>2)+pos%n
            const value=age>=n?ring[at]!:0
            ring[at]=.35*x+r*(sum-room[j]!)
            room[j]=room[j]!+s*(value-room[j]!)
          }
          pos++;if(age<size)age++
          return x+c*(w-v+y-z)*.73
        }
        case 6:{
          delay+=(r-delay)*s
          phase=(phase+.91/rate)%1
          const y=tap(Math.min(size-2,delay*(1+.0039*Math.sin(phase*tau))))
          push(x-y*b*.93)
          return x-y*(.06+.53*c)
        }
        case 7:{
          const y=Math.abs(x)
          if(y>t)level=.008*rate
          amount+=level>0?(1-amount)*r:-amount*s
          if(level>0)level--
          return x*amount
        }
        case 8:return q4.step(q3.step(q2.step(q1.step(x))))
        case 9:{
          level+=(Math.abs(x)-level)*(Math.abs(x)>level?t:u)
          return level>r?x*(r/level)**s:x
        }
        case 10:{
          phase=(phase+r)%1
          const m=Math.sin(tau*phase)
          const y=a?tap(2+rate*.004*a*(1+m)):x
          push(x)
          return y*(1-b*.5*(1-m))*(1+(ch?c:-c)*Math.cos(tau*phase))
        }
        case 11:{
          const y=shape(r*q3.step(q1.step(x))+.13)-.13/1.13
          return q2.step(y)*.32
        }
        default:return x
      }
    }
    return {setup,step}
  }
  const centers=[50,250,500,1000,2000,4000,8000,16000]
  const equalizer=centers.map((hz,i)=>({hz,id:'eq'+i}))
  const cabinetTone=[1906,3015,1174,1820,1314],cabinetBoost=[.39,.52,.32,.44,.36]
  function channel(ch:number){
    const pedals=Array.from({length:5},(_,i)=>stage(i,ch)),bands=centers.map(biquad)
    const hpf=biquad(),low=biquad(),peak=biquad(),lp=biquad(),lp2=biquad()
    hpf.set(42,0,.707,4)
    let previous=0
    return (source:Float32Array|undefined,dest:Float32Array,p:(key:string)=>number)=>{
      const gain=10**((p('input')-.5)*2.4),out=10**((p('output')-.5)*2.4)
      const eq=p('eqOn'),cab=p('cabinet')
      for(const pedal of pedals)pedal.setup(p)
      if(eq)for(let i=0;i<8;i++){
        const {hz,id}=equalizer[i]!
        bands[i]!.set(hz,(p(id)-.5)*72,i===7?.707:1.4,i===7?2:0)
      }
      const model=(cab-1)%5
      const level=cab?cabinetBoost[model]!:1
      if(cab){
        // Parametric cabinet approximation, no vendor impulses.
        const shift=cab>5?1+.13*Math.sin(cab*.79):1
        low.set(86*shift,14,2.2);peak.set(cabinetTone[model]!*shift,6,2.3)
        lp.set((model===1?8300:4800)*shift,0,.77,3)
        lp2.set((model===1?9500:6900)*shift,0,.77,3)
      }
      for(let i=0;i<dest.length;i++){
        let x=(source?.[i]??0)*gain
        for(let j=0;j<5;j++)x=pedals[j]!.step(x)
        if(eq)for(let j=0;j<8;j++)x=clamp(bands[j]!.step(x))
        if(cab){
          const y=lp2.step(lp.step(peak.step(low.step(x))))*level
          x=previous;previous=y
        }
        dest[i]=clamp(hpf.step(x)*out)
      }
    }
  }
  const left=channel(0),right=channel(1)
  return (input,output,p)=>{
    left(input[0],output[0]!,p);right(input[1]??input[0],output[1]!,p)
  }
}

// Four all-pass sections. Running the nonlinear stages twice at HQ also
// keeps the upper notch close to its analog frequency. The dry tap and
// the outer mix have the same fixed latency in either quality mode.
export function makeVintagePhase(rate:number,hz:typeof phaseHz,speed:typeof phaseRate):StudioRun{
  const tau=2*Math.PI,base=Math.round(.001*rate),size=Math.ceil(4*rate)+2
  const coeff=(f:number)=>1-Math.exp(-tau*Math.max(0,Math.min(rate*.48,f))/rate)
  function side(ch:number){
    const history=new Float32Array(base+5),echo=new Float32Array(size),z=new Float64Array(4)
    let head=0,pos=0,phase=0,prev=0,feed=0,key=0,color=0,low=0,high=0,old=0,time=0,fade=0
    let hp=0,inside=0,rand=ch?43171:82337
    function read(n:number){
      const j=Math.floor(n),a=(pos+size-j)%size
      return echo[a]!+(n-j)*(echo[(a+size-1)%size]!-echo[a]!)
    }
    return (source:Float32Array|undefined,other:Float32Array|undefined,dest:Float32Array,dry:Float32Array|undefined,
      p:(key:string)=>number,bpm:number,beat:number)=>{
      const quality=!!p('hq'),steps=quality?2:1,latency=base+(quality?4:0)
      const lo=hz(p('min')),hi=hz(p('max')),manual=p('manual')?hz(p('frequency')):0
      const hertz=speed(p,bpm),sync=p('sync'),sine=p('shape')
      const increment=hertz/rate
      if(sync)phase=(beat*hertz*60/bpm+p('phase')/6000)%1
      const offset=ch*p('stereo')/6000
      const depth=1/(1+p('scale')/6000*hertz*.21),pull=1/(1+p('pull')/6000*hertz*.3)
      const tension=1+p('tension')/1000
      const wet=p('blend')/100,mono=!!p('mono'),noise=.004*(p('noise')/6000)**3,gate=!!p('gate')
      const feedback=(p('invert')?-1:1)*p('feedback')/6000*.971
      const ota=p('engine')===0,drive=.15+8*p('drive')/650000
      const filter=coeff(p('inputHP')/100),loop=coeff(p('feedbackHP')/(100*steps))
      const shelf=coeff(p('shelf')/100),boost=10**(p('color')/5000)-1
      const enabled=!!p('echo'),keep=!!p('keep')
      const target=Math.max(1,Math.min(size-2,p('time')*(p('echoSync')?60/bpm:.25)*rate/192))
      if(!time)time=target
      if(keep&&Math.abs(time-target)>.3&&!fade){old=time;time=target;fade=1}
      const pan=p('pan')/3000-1,width=Math.abs(pan)
      const delayMix=enabled?p('echoMix')/6000:0,panGain=Math.max(0,(ch?pan:-pan))
      const direct=Math.sqrt(1-width)+Math.max(0,(ch?-pan:pan))*Math.SQRT2
      const delayed=Math.sqrt(1-width)+panGain*Math.SQRT2
      const decay=p('decay')/6000*.95,lp=coeff(21000*2**(-p('lp')/155000)),highpass=coeff(p('hp')/100)
      const off=1/(.014*rate)
      for(let i=0;i<dest.length;i++){
        const sample=source?.[i]??0,raw=mono?.5*(sample+(other?.[i]??sample)):sample
        history[head]=raw
        const x=history[(head+history.length-latency)%history.length]!
        head=(head+1)%history.length
        if(dry)dry[i]=x
        hp+=filter*(x-hp)
        const input=x-hp
        let center=manual
        if(!center){
          const t=(phase+offset+.25)%1
          let v=sine?.5-.5*Math.cos(tau*t):1-Math.abs(t*2-1)
          if(tension>1)v=1-(1-v)**tension
          center=Math.max(.2,lo*(hi/lo)**(.5+(v-.5)*depth)*pull)
        }
        phase=(phase+increment)%1
        const g=Math.tan(Math.PI*Math.min(center/(rate*steps),.47)),k=(g-1)/(g+1)
        for(let j=0;j<steps;j++){
          inside+=loop*(feed-inside)
          let y=(steps===2&&!j?(input+prev)*.5:input)+feedback*(feed-inside)
          if(ota)y=Math.tanh(y*drive)/drive
          for(let n=0;n<4;n++){
            const v=k*y+z[n]!
            z[n]=y-k*v
            y=v
          }
          feed=Math.max(-6,Math.min(6,y))
        }
        prev=input
        const signal=(1-wet)*input+wet*feed
        color+=(signal-color)*shelf
        let out=signal+color*boost
        if(noise){
          key=Math.max(Math.abs(x),key*.9997)
          rand=(Math.imul(rand,1664525)+1013904223)>>>0
          if(!gate||key>.0001)out+=noise*(rand/2147483648-1)
        }
        if(!keep)time+=(target-time)*.00085
        let tap=read(time)
        if(fade){tap+=fade*(read(old)-tap);fade=Math.max(0,fade-off)}
        low+=lp*(tap-low)
        high+=highpass*(low-high)
        echo[pos]=enabled?Math.max(-8,Math.min(8,out+decay*(low-high))):0
        if(++pos===size)pos=0
        if(enabled)out=direct*out+delayed*delayMix*tap
        dest[i]=Math.max(-12,Math.min(12,out))
      }
    }
  }
  const left=side(0),right=side(1)
  return (input,output,p,bpm,beat,dry)=>{
    left(input[0],input[1],output[0]!,dry?.[0],p,bpm,beat)
    right(input[1]??input[0],input[0],output[1]!,dry?.[1],p,bpm,beat)
  }
}
