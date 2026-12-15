import type { StudioConfig, StudioRun, ReadDial } from './fxStudioDsp'

import { shapeProgress } from './fxShapeMath'
import { curve } from './formatsCurve'

type TapeConfig=StudioConfig & {begin?:number;end?:number;keys?:Float32Array}
export function makeGrossBeat(rate:number,config:TapeConfig,segment=shapeProgress,spline=curve):StudioRun {
  // Keep the last two bars. Bound storage at very low tempos or extreme
  // output rates. A separate short history keeps dry and hold independent.
  const size=Math.min(768000,Math.ceil(rate*12))+40
  const left=new Float32Array(size),right=new Float32Array(size)
  const dryL=new Float32Array(16),dryR=new Float32Array(16)
  let pos=0,short=0,previous=-1,velocity=1,level=1,smoothed=1
  let prevL=0,prevR=0,biasL=0,biasR=0,bandL=0,bandR=0,baseL=0,baseR=0
  const speed=1-100**(-1000/rate),fall=100**(-40/rate)
  const dcFast=1-Math.exp(-1800/rate),dcSlow=1-Math.exp(-25.5/rate)
  // Measured tap fits. The 16-tap kernel widens to 32 samples when speed
  // changes. Above unity the cutoff tracks the new Nyquist frequency.
  const density=1024
  const sinc=new Float32Array(16*density+2),window=new Float32Array(16*density+2)
  for(let i=0;i<sinc.length;i++){
    const z=Math.PI*i/density
    sinc[i]=i?Math.sin(z)/z:1
    window[i]=.34+.5*Math.cos(z/16)+.16*Math.cos(z/8)
  }
  function deck(prefix:string,base:number){
    let pressed=0,latched=-1,knob=-1,port=-1,released=false
    let selected=-1,active=-1,queued=Infinity,fired=0,offset=0,last=-1
    let bank=config.tables,table:Float32Array|undefined,meta:Float32Array|undefined,at=0
    const state={active:0,queued:-1,phase:0,linked:false,hold:false,nearJump:false}
    function key(id:number,link:number){
      const value=link>=0?config.keys?.[base?1:0]??0:0
      released=link!==port&&latched>=0
      if(link!==port||id!==knob&&!value)latched=-1
      port=link
      knob=id
      if(value!==pressed){
        if(value){
          latched=(value&63)-1
          selected=-1
        }else if(latched>=0&&config.tables.keyHeld?.[(base?36:0)+latched]){
          released=true
          latched=-1
        }
        pressed=value
      }
      return latched<0?id:latched
    }
    function trigger(id:number,now:number,initial=false){
      active=id
      fired=now
      const sync=meta?.[base+id*5+1]??5
      const step=sync?2**(sync-3):0
      offset=initial?0:step?Math.floor((now+1e-9)/step)*step:now
      queued=Infinity
      state.active=id
      state.queued=-1
      last=-1
    }
    function request(id:number,now:number,linked=false){
      meta=config.tables.slots
      if(id===selected)return
      selected=id
      if(active<0){trigger(id,now,true);return}
      if(id===active&&!pressed){queued=Infinity;state.queued=-1;return}
      const sync=linked||released?0:meta?.[base+id*5]??5
      const step=sync?2**(sync-3):0
      queued=step?Math.ceil((now-1e-9)/step)*step:now
      state.queued=id
    }
    function read(now:number,advance:number){
      if(now>=queued-1e-9)trigger(selected,now)
      if(active>0&&meta?.[base+active*5+2]&&now>=fired+4-1e-9)trigger(0,now)
      if(last!==active||bank!==config.tables){
        last=active
        bank=config.tables
        table=bank[prefix+active]
        at=0
      }
      state.linked=!!meta?.[base+active*5+3]
      const hold=meta?.[base+active*5+4]
      state.hold=hold===1||hold===2&&now>=fired+4-1e-9
      const t=(now+advance-offset)*.25+1e-12,x=t-Math.floor(t)
      state.phase=x
      state.nearJump=false
      if(!table)return 1
      if(x<table[at]!||at+4<table.length&&x>=table[at+4]!){
        let a=0,b=table.length/4
        while(a<b){
          const mid=(a+b)>>>1
          if(table[mid*4]!<=x)a=mid+1
          else b=mid
        }
        at=Math.max(0,a-1)*4
      }
      const start=table[at+1]!
      if(at+4>=table.length)return start
      if(table[at+7]===2){
        // The full-width interpolation window opens one 96th of a beat
        // ahead of a step, even where the incoming slope stays level.
        state.nearJump=table[at+5]!==start&&table[at+4]! - x<1/384
        return start
      }
      const span=table[at+4]! - table[at]!
      if(span<=0||x<=table[at]!)return start
      const v=(x-table[at]!)/span
      const shaped=table[at+7]===0&&!table[at+6]?v:segment(table[at+7]!,table[at+6]!,v,spline)
      return start+(table[at+5]! - start)*shaped
    }
    return {state,request,read,key}
  }
  const tape=deck('time',0),gate=deck('volume',180)
  const pole=(n:number,k:number)=>n?1-Math.exp(-1000/(rate*k*(501**(n/10000)-1))):1
  return (input,output,p,bpm,beat,dry)=>{
    const span=rate*480/bpm,db=8/span,advance=db*(1+(p('advance')?Math.round(.002*rate):0))
    const mix=p('timeMix')/256,amount=p('volumeMix')/256
    const attack=pole(p('attack'),.153545),release=pole(p('release'),.30709)
    const tension=p('tension')/256,k=Math.log(1001)*Math.abs(tension),normal=tension?1/Math.expm1(k):1
    const declick=p('clicks')>=.5,dc=p('dc')>=.5
    const start=config.begin??0,end=config.end??output[0]!.length
    const port=p('midiPort')
    const volumeSlot=gate.key(Math.round(p('volumeSlot')),port)
    tape.request(tape.key(Math.round(p('timeSlot')),port),beat+db*start)
    for(let i=start;i<end;i++){
      const now=beat+db*i
      const value=tape.read(now,advance)
      gate.request(tape.state.linked?tape.state.active:volumeSlot,now,tape.state.linked)
      let gain=gate.read(now,advance)
      if(tension>0)gain=1-Math.expm1((1-gain)*k)*normal
      else if(tension<0)gain=Math.expm1(gain*k)*normal
      const alpha=gain>level?attack:release
      level+=(gain-level)*alpha
      smoothed+=(level-smoothed)*alpha
      const scale=1-amount+smoothed*amount
      const rawL=input[0]?.[i]??0,rawR=(input[1]??input[0])?.[i]??0
      dryL[short]=rawL;dryR[short]=rawR;short=(short+1)&15
      const a=dryL[short]!,b=dryR[short]!
      if(dry){dry[0]![i]=a;dry[1]![i]=b}
      if(tape.state.hold){
        const repeat=(pos+size-Math.min(size-1,Math.round(span/2)))%size
        left[pos]=left[repeat]!
        right[pos]=right[repeat]!
      }else{
        left[pos]=rawL
        right[pos]=rawR
      }
      const distance=Math.max(15,Math.min(size-17,15+span*(1-value)))
      const delta=previous<0?1:1+previous-distance
      const jumped=Math.abs(delta-1)>32
      velocity+=speed*(Math.abs(delta)-velocity)
      previous=distance
      const u=pos+size-distance,index=Math.floor(u),part=u-index
      let l=0,r=0
      if(velocity<=1.00000002&&part===0){
        const tap=index%size
        l=left[tap]!
        r=right[tap]!
      }else{
        const wide=Math.abs(velocity-1)>2e-8||tape.state.nearJump
        const ratio=1/Math.max(1,velocity),radius=wide?16:8,stretch=wide?1:2
        let at=(index-radius+1)%size
        for(let j=1-radius;j<=radius;j++){
          const x=Math.abs(j-part)*density
          const w=x*stretch,v=x*ratio,wi=w|0,vi=v|0
          const weight=(window[wi]!+(window[wi+1]! - window[wi]!)*(w-wi))*
            (sinc[vi]!+(sinc[vi+1]! - sinc[vi]!)*(v-vi))*ratio
          l+=left[at]!*weight
          r+=right[at]!*weight
          if(++at===size)at=0
        }
      }
      if(jumped&&declick){biasL=prevL-l;biasR=prevR-r}
      if(declick){l+=biasL;r+=biasR}
      biasL*=fall;biasR*=fall
      prevL=l;prevR=r
      l=scale*(a+mix*(l-a))
      r=scale*(b+mix*(r-b))
      if(dc){
        bandL+=dcFast*(l-bandL);bandR+=dcFast*(r-bandR)
        baseL+=dcSlow*(bandL-baseL);baseR+=dcSlow*(bandR-baseR)
        l-=baseL;r-=baseR
      }
      output[0]![i]=l
      output[1]![i]=r
      if(++pos===size)pos=0
    }
    const meter=config.meter
    if(meter){
      meter[0]=tape.state.active;meter[1]=tape.state.queued;meter[2]=tape.state.phase
      meter[3]=gate.state.active;meter[4]=gate.state.queued;meter[5]=gate.state.phase
      meter[6]=smoothed;meter[7]=Math.max(0,(previous-15)/span)
    }
  }
}

// Select a periodic input in a decimated analysis stream, then refine its
// integer period at the output sample rate. Period quantization matters:
// the measured output error follows f - sampleRate/round(sampleRate/f).
export function makePitcher(rate:number,config?:TapeConfig):StudioRun {
  const divide=Math.max(1,Math.floor(rate/8500)),hz=rate/divide
  const longest=Math.ceil(hz/45),size=1<<Math.ceil(Math.log2(rate*.1+32)),mask=size-1
  // Labels are rounded Hz. Measured low gates correspond to slightly
  // shorter lags, especially at the bottom two settings.
  const minima=[44100/200,44100/250,44100/400,44100/550,44100/800]
  const base=9,interval=Math.max(1,Math.round(rate*.004))
  const smooth=1-Math.exp(-1/(rate*.002))
  const removeDC=1-Math.exp(-2*Math.PI*5/rate)
  let cursor=0,samples=0,tick=0
  function detector(){
    const data=new Float32Array(size)
    const half=longest*3,history=new Float32Array(half*2),score=new Float32Array(longest+2)
    let sum=0,left=divide,pos=0
    function push(x:number){
      data[cursor]=x
      sum+=x
      if(!--left){
        history[pos]=history[pos+half]=sum/divide
        sum=0;left=divide
        if(++pos===half)pos=0
      }
    }
    function read(min:number){
      const max=Math.min(Math.ceil(hz/min)+1,longest-1,Math.floor((samples/divide-2)*.5))
      if(max<hz/1020)return 0
      const end=pos+half,from=end-max
      let power=0,signed=0
      for(let i=from;i<end;i++){
        const x=history[i]!
        power+=x*x;signed+=x
      }
      if(power-signed*signed/max<max*1e-8)return 0
      let cumulative=0,best=0
      for(let lag=1;lag<=max+1;lag++){
        let cost=0
        for(let i=from;i<end;i++){
          const x=history[i]! - history[i-lag]!
          cost+=x*x
        }
        cumulative+=cost
        score[lag]=cumulative?lag*cost/cumulative:1
        if(lag>2&&score[lag-1]!<.2&&score[lag]!>score[lag-1]!){
          best=lag-1
          break
        }
      }
      if(!best||best<hz/1100-.5)return 0
      const a=score[best-1]!,b=score[best]!,c=score[best+1]!
      const near=Math.round(divide*(best+Math.max(-.5,Math.min(.5,(a-c)*.5/(a+c-2*b||1)))))
      const spread=Math.ceil(.42*divide)
      let period=near,error=Infinity
      const width=Math.min(max*divide,Math.max(near*2,Math.round(rate*.006)))
      for(let n=near-spread;n<=near+spread;n++){
        let cost=0
        for(let j=0;j<width;j+=divide){
          const v=data[(cursor-j)&mask]! - data[(cursor-j-n)&mask]!
          cost+=v*v
        }
        if(cost<error){period=n;error=cost}
      }
      return period>=rate/1000&&period<=Math.round(rate/min)?period:0
    }
    return {data,push,read}
  }
  const left=detector(),right=detector()
  function nearest(midi:number,p:ReadDial){
    const note=Math.round(midi)
    if(p('bypass'+((note+120)%12))>=.5)return midi
    let target=midi,distance=7
    for(let n=note-6;n<=note+6;n++){
      if(Math.abs(n-midi)<distance&&p('key'+((n+120)%12))>=.5){
        target=n;distance=Math.abs(n-midi)
      }
    }
    return target
  }
  function sample(x:Float32Array,delay:number){
    const start=cursor-delay,i=Math.floor(start),f=start-i
    const a=x[(i-1)&mask]!,b=x[i&mask]!,c=x[(i+1)&mask]!,d=x[(i+2)&mask]!
    return b+.5*f*((c-a)+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)))
  }
  const blend=(x:number)=>x*x*(3-2*x)
  const window=new Float32Array(2049)
  for(let i=0;i<=2048;i++)window[i]=.5+.5*Math.cos(i*Math.PI/2048)
  function grain(data:Float32Array,target:Float32Array,period:number,ratio:number,speed:number){
    // Find a consistent excitation peak, then refine the source epoch
    // between samples. The output pulse clock stays strictly independent.
    // In harmonic sweeps the strongest attack sits about .73 ms
    // before the center even as the source pitch changes.
    const lead=.00073*rate
    let best=cursor-base-period-Math.ceil(lead),score=-Infinity
    for(let i=best-period,end=best;i<end;i++){
      const edge=data[(i+1)&mask]! - data[(i-1)&mask]!
      if(edge>score){best=i;score=edge}
    }
    const before=data[best&mask]! - data[(best-2)&mask]!
    const after=data[(best+2)&mask]! - data[best&mask]!
    const center=cursor-best-lead-Math.max(-.5,Math.min(.5,(before-after)*.5/(before+after-2*score||1)))
    const width=period/speed,limit=Math.floor(width)
    const scale=Math.min(1,2*speed/ratio),k=2048/width
    for(let j=-limit;j<=limit;j++){
      const tap=(cursor+limit+j)&mask
      target[tap]=target[tap]!+window[Math.round(Math.abs(j)*k)]!*scale*sample(data,center-j*speed)
    }
  }
  // The regular dual read heads stay a pitch period apart. In formant
  // mode the output clock instead triggers a fresh, pitch-synchronous
  // grain. Its own read speed can reshape the resonances independently.
  function voice(gain=0){
    const pulses=new Float32Array(size)
    let phase=0,period=0,ratio=1,wet=0,until=0,overlap=false,dc=0
    return {
      goal:1,level:0,aim:0,
      tick(data:Float32Array,raw:number,lag:number,slew:number,formant:boolean,timbre:number){
        gain+=(this.level-gain)*smooth
        if(!this.level&&gain<.00001){
          if(overlap){pulses.fill(0);overlap=false}
          gain=phase=wet=period=until=dc=0
          return 0
        }
        const active=lag>0&&(Math.abs(this.goal-1)>.000001||formant||Math.abs(ratio-1)>.0001)
        if(!period&&lag)period=lag
        wet+=((active?1:0)-wet)*smooth
        ratio+=(this.goal-ratio)*slew
        if(!period||!active&&wet<.00001){
          if(overlap){pulses.fill(0);overlap=false}
          phase=until=wet=dc=0
          return raw*gain
        }
        if(lag)period+=(lag-period)*smooth
        let value=0
        if(formant){
          if(--until<=0){
            overlap=true
            grain(data,pulses,Math.round(period),ratio,timbre)
            until=Math.max(2,Math.floor(period/ratio+1e-6))
          }
          value=pulses[cursor]!
          pulses[cursor]=0
          dc+=removeDC*(value-dc)
          value-=dc
        }else{
          if(overlap){pulses.fill(0);overlap=false}
          until=dc=0
          phase+=(1-ratio)/period
          phase-=Math.floor(phase*.5)*2
          const x=phase>=1?phase-1:phase,mix=blend(x)
          value=mix*sample(data,base+x*period)+(1-mix)*sample(data,base+(1+x)*period)
        }
        return gain*(raw+wet*(value-raw))
      },
    }
  }
  function channel(){
    return {period:0,voices:[voice(1),voice(),voice(),voice()]}
  }
  const a=channel(),b=channel()
  const keys=new Float32Array(4),panL=new Float32Array(4),panR=new Float32Array(4)
  let lastRef=0,lastMin=-1,lastBypass=false,count=1,mix=0
  function tune(side:ReturnType<typeof channel>,p:ReadDial,ref:number,fine:number,harmony:boolean,octaves:boolean,vel:boolean,bypass:boolean){
    const f=side.period?rate/side.period:0,note=f?69+12*Math.log2(f/ref):0
    const to=nearest(note,p)
    for(let i=0;i<4;i++){
      const v=side.voices[i]!,m=keys[i]!,key=m>>7
      const target=m?octaves||harmony?key:key+12*Math.round((note-key)/12):to
      const semitones=bypass?fine:target-note+fine
      const goal=f?2**(Math.max(-36,Math.min(36,semitones))/12):1
      v.aim=f*goal
      v.goal=goal
      v.level=i<count?(m&&vel?(m&127)/127:1)/Math.sqrt(count):0
    }
  }
  return (input,output,p,_bpm,_beat,dry)=>{
    const start=config?.begin??0,end=config?.end??output[0]!.length
    const ref=440*2**((2*p('hertz')-1)/12),fine=p('fine')*2-1
    const speed=p('speed'),minimum=minima[Math.round(p('minimum'))]??110
    const slew=1-Math.exp(-1/(rate*(.00035+.342*(1-speed)**3)))
    const side=p('reference')<.5?0:p('reference')<1?1:2
    const harmony=p('harmonize')>=.5&&p('bypassAll')<.5
    const octaves=p('octaves')>=.5,midi=p('bypassAll')<.5&&(p('midi')>=.5||octaves||harmony)
    const held=midi?config?.keys:undefined,vel=p('velocity')>=.5&&!octaves
    const bypass=p('bypassAll')>=.5||midi&&!held?.[0]
    const formant=p('formant')>=.5&&!bypass,timbre=2**(2*p('gender')-1)
    count=0
    let changed=lastRef!==side||lastMin!==minimum||lastBypass!==bypass
    for(let i=0;i<4;i++){
      const code=(harmony?held?.[i+1]:i?0:held?.[0])??0
      if(keys[i]!==code)changed=true
      keys[i]=code
      if(code)count++
      const pan=harmony&&code?p('stereo')*(p('pan'+i)*2-1):0
      panL[i]=Math.min(1,1-pan)
      panR[i]=Math.min(1,1+pan)
    }
    if(!count)count=1
    const source=harmony&&keys[0]?p('amount'):0
    lastRef=side;lastMin=minimum;lastBypass=bypass
    if(changed)tick=0
    for(let i=start;i<end;i++){
      const x=input[0]?.[i]??0,y=(input[1]??input[0])?.[i]??0
      if(dry){dry[0]![i]=x;dry[1]![i]=y}
      left.push(x);right.push(y);samples++
      if(--tick<=0){
        tick=interval
        const l=side===2?0:left.read(minimum),r=side?right.read(minimum):0
        a.period=side===2?r:l
        b.period=side?r:l
        tune(a,p,ref,fine,harmony,octaves,vel,bypass)
        tune(b,p,ref,fine,harmony,octaves,vel,bypass)
      }
      const l=left.data[(cursor-base)&mask]!,r=right.data[(cursor-base)&mask]!
      mix+=(source-mix)*smooth
      let u=0,v=0
      for(let j=0;j<4;j++){
        u+=panL[j]!*a.voices[j]!.tick(left.data,l,a.period,slew,formant,timbre)
        v+=panR[j]!*b.voices[j]!.tick(right.data,r,b.period,slew,formant,timbre)
      }
      output[0]![i]=u+(l-u)*mix*.5
      output[1]![i]=v+(r-v)*mix*.5
      cursor=(cursor+1)&mask
    }
    const meter=config?.meter
    if(meter){
      meter[0]=a.period?rate/a.period:0;meter[1]=b.period?rate/b.period:0
      for(let i=0;i<4;i++)meter[i+2]=i<count?a.voices[i]!.aim:0
      meter[6]=b.voices[0]!.aim
      meter[7]=keys[0]?count:0
    }
  }
}
