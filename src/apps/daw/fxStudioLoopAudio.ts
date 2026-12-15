import type { StudioRun,StudioConfig } from './fxStudioDsp'

// A two-millisecond stereo peak detector followed by a variable
// clipper. A rolling maximum avoids rescanning the whole lookahead.
export function makeShortLimiter(rate:number,config?:StudioConfig):StudioRun{
  const delay=Math.round(rate*.002),capacity=delay+2
  const times=new Float64Array(capacity),values=new Float32Array(capacity)
  const left=new Float32Array(delay),right=new Float32Array(delay)
  const release=1-Math.exp(-1/(rate*.077)),attack=1-Math.exp(-5/delay)
  let clock=0,first=0,last=0,envelope=1
  function clip(x:number,soft:boolean){
    const a=Math.abs(x)
    return soft&&a>.87?Math.sign(x)*(.87+.13*Math.tanh((a-.87)/.13)):Math.min(.9999,Math.max(-.9999,x))
  }
  return (input,output,p,_bpm,_beat,dry)=>{
    const gain=10**(p('input')*.00012),amount=p('intensity')/10000
    const soft=!!p('soft'),post=p('match')?1/gain:1,bypass=!!p('bypass')
    const threshold=1+amount*amount*1.12
    for(let i=0;i<output[0]!.length;i++,clock++){
      const l=input[0]?.[i]??0,r=input[1]?.[i]??l,at=clock%delay
      const peak=Math.max(Math.abs(l),Math.abs(r))*gain
      while(first<last&&times[first%capacity]!<clock-delay)first++
      while(last>first&&values[(last-1)%capacity]!<=peak)last--
      times[last%capacity]=clock
      values[last++%capacity]=peak
      const target=1/Math.max(1,values[first%capacity]!/threshold)
      envelope+=(target-envelope)*(target<envelope?attack:release)
      const d0=left[at]!,d1=right[at]!
      left[at]=l;right[at]=r
      if(dry){dry[0]![i]=d0;dry[1]![i]=d1}
      const g=gain*((1-amount**5)*envelope+amount**5)
      output[0]![i]=bypass?d0:post*clip(g*d0,soft)
      output[1]![i]=bypass?d1:post*clip(g*d1,soft)
      if(config?.meter){
        const m=config.meter
        m[0]=Math.max(m[0]!*.99986,Math.abs(output[0]![i]!))
        m[1]=Math.max(m[1]!*.99986,Math.abs(output[1]![i]!))
        m[2]=bypass?0:Math.max(m[2]!*.99986,1-Math.min(g/gain,1/Math.max(1,peak)))
      }
    }
  }
}

// A position change moves the virtual stylus over the record. The motor
// keeps running after release unless Hold is enabled. The host provides
// only 44.1 kHz stereo tables that were explicitly loaded or relinked.
export function makeScratch(rate:number,config:StudioConfig):StudioRun{
  let head=0,target=0,last=0,speed=0,tail=0,previous:Float32Array|undefined
  function sample(data:Float32Array,pos:number){
    const n=data.length,i=Math.floor(pos),f=pos-i
    const a=data[(i+n-1)%n]!,b=data[i]!,c=data[(i+1)%n]!,d=data[(i+2)%n]!
    return b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a)))
  }
  return (input,output,p)=>{
    const {left,right}=config.tables
    const n=left?.length??0,position=p('position')
    if(left!==previous){
      last=position
      head=target=position*Math.max(0,n-1)
      speed=tail=0
      previous=left
    }
    if(n&&position!==last){
      target=position*(n-1)
      last=position
      tail=rate*(.012+.055*p('smooth4'))
    }
    const motor=p('hold')>=.5||Math.abs(p('speed')-.5)<.0001?0:4*(p('speed')-.5)*44100/rate
    const smooth=1-Math.exp(-1/(rate*(.0002+.015*p('smooth1')**3)))
    const gain=p('mute')>=.5||p('active')<.5?0:p('irPeak')*p('level')/.78
    const pan=p('pan'),gl=gain*Math.min(1,2*(1-pan)),gr=gain*Math.min(1,2*pan)
    const accel=1-Math.exp(-1/(rate*(.0005+.078*(1-p('accel'))**2)))
    const pull=(.002+.029*p('sensitivity'))*44100/rate
    const max=(.25+15.75*p('smooth3'))*44100/rate
    const damp=.9+.09998*p('smooth2')
    for(let i=0;i<output[0]!.length;i++){
      const l=input[0]?.[i]??0,r=input[1]?.[i]??l
      let x=l,y=r
      if(n&&left&&right){
        if(tail>0){
          const v=Math.max(-max,Math.min(max,(target-head)*pull))
          speed+=(v-speed)*smooth
          if(Math.abs(target-head)>.1&&tail<=2&&Math.abs(speed)>.01)tail=2
          tail--
        }else speed+=(motor-speed)*(motor?accel:1-damp)
        if(Math.abs(speed)<.00001)speed=0
        head=tail>0?Math.min(n-1,Math.max(0,head+speed)):(head+speed+n*64)%n
        const f=Math.min(1,Math.abs(speed)*rate/3000)
        x+=f*gl*sample(left,head)
        y+=f*gr*sample(right,head)
      }
      output[0]![i]=x;output[1]![i]=y
    }
    if(config.meter){config.meter[0]=n?head/n:0;config.meter[1]=speed*rate/44100}
  }
}

// Shared stereo history, two independent read heads and a fast/slow
// detector. A clicked marker retriggers one head immediately. Clocked
// triggers use beat position so tempo changes do not restart the pattern.
export function makeTransporter(rate:number,config?:StudioConfig):StudioRun{
  const size=Math.min(960000,Math.ceil(rate*16)),latency=Math.floor(rate*.005)
  const shortest=Math.ceil(rate*.01),longest=Math.floor(size*.45)
  const left=new Float32Array(size),right=new Float32Array(size)
  const beats=[.125,.25,1/3,.5,2/3,1,4/3,2,4,8,16,32,64]
  const fastRate=1-Math.exp(-1/(rate*.001)),slowRate=1-Math.exp(-1/(rate*.05))
  const level=(x:number)=>(11**(x/12800)-1)/10
  const heads=[0,1].map(()=>({at:0,start:0,len:0,step:1,updated:0,click:0}))
  let clock=0,first=0,fast=0,slow=0,lastHit=-rate,gap=rate*.32,phase=0,prevBeat=0,division=-1
  let ready=true,flush=false,seed=7315
  const count=Math.floor(rate/32),meter=config?.meter
  function reset(){
    first=clock;fast=slow=0
    meter?.fill(0)
    lastHit=clock-rate;gap=rate*.32
    for(const h of heads){h.len=0;h.updated=clock}
  }
  function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
  return (input,output,p,bpm,beat,dry,sidechain,_carrier,send)=>{
    const span=rate*60/bpm
    const mode=p('mode'),delay=p('look')?latency:0
    const bypass=p('bypass')>=.5,skip=p('skip')>=.5
    const hold=p('flush')>=.5
    if((hold&&!flush)||(p('clear')&&beat+.0001<prevBeat))reset()
    prevBeat=beat;flush=hold
    const ratio=p('ratio')/500,spread=p('spread')/512-1,sensitivity=.004*(100**(.5-p('sensitivity')/1024))
    const minIndex=Math.min(12,Math.round(p('minimum')))
    const minimum=mode===3?span*beats[minIndex]!:rate*.012*1.51**minIndex
    const trigger=Math.round(p('trigger')),period=(mode===1||mode===3)&&trigger?span*beats[Math.min(12,trigger-1)]!:0
    const bounce=2**((512-p('bounce'))/512),reverse=p('reverse')/10000,shift=p('shift')/10000
    const ignore=p('ignore')/10000,up=p('up')/10000
    const source=p('source'),key=p('sidechain')?sidechain:input,stereo=p('stereo')
    const dl=level(p('dry')),a=level(p('loopA'))*.5,b=level(p('loopB'))*.5
    const clickA=p('clickA'),clickB=p('clickB'),deterministic=p('deterministic')
    const route=p('sendOut')&&send
    for(let i=0;i<output[0]!.length;i++,clock++){
      const l=input[0]?.[i]??0,r=input[1]?.[i]??l
      left[clock%size]=l;right[clock%size]=r
      if(meter){
        const j=Math.floor(clock/count)%256
        meter[0]=j
        meter[4+j]=Math.max(clock%count?meter[4+j]!:0,Math.abs(l),Math.abs(r))
      }
      const index=clock-delay,at=(index+size)%size
      const dlIn=index>=first?left[at]!:0,drIn=index>=first?right[at]!:0
      if(dry){dry[0]![i]=dlIn;dry[1]![i]=drIn}
      const x=key?.[0]?.[i]??0,y=key?.[1]?.[i]??x
      const amp=Math.abs(source===0?x:source===1?y:(x+y)*.5)
      fast+=fastRate*(amp-fast);slow+=slowRate*(amp-slow)
      if(fast<slow*1.25||fast<sensitivity*.46)ready=true
      const hit=ready&&fast>slow*1.45+sensitivity&&clock-lastHit>.025*rate
      if(meter)meter[3]=hit?1:meter[3]!*.99945
      if(hit){
        if(lastHit>first)gap+=.3*(clock-lastHit-gap)
        ready=false;lastHit=clock
      }
      const now=period?Math.floor((beat*span+i)/period):-1
      const tempo=period>0&&division!==now
      division=now
      phase=(phase+Math.max(0,-spread)*10/rate)%1
      const width=spread<0?Math.sin(Math.PI*2*phase):spread
      let loopL=0,loopR=0
      for(let j=0;j<2;j++){
        const h=heads[j]!
        if(meter)meter[1+j]=h.len>0?(h.start+h.at-clock)/(count*256):-1
        const click=j?clickB:clickA,manual=click!==h.click
        h.click=click
        const elapsed=index-h.updated
        let min=minimum/(j?ratio:1)
        if(mode===2)min*=Math.max(.25,Math.min(4,gap/(rate*.32)))**(1-minIndex/6)
        const wanted=Math.max(shortest,Math.min(longest,Math.round(min)))
        if(deterministic&&(hit||manual||tempo))seed=Math.imul(index+37,19571+j*2134)
        if(index>first+32&&(manual||((tempo||(hit&&!skip&&elapsed>=wanted))&&random()>=ignore))){
          const direction=random()<reverse?-1:1
          h.step=direction*(random()<shift?(random()<up?2:.5):1)
          h.len=Math.min(index-first,mode===1||mode===3?wanted:Math.min(longest,Math.max(64,elapsed)))
          h.start=index-h.len;h.at=direction<0?h.len-1:0;h.updated=index
        }
        if(h.len<1||h.start<clock-size)continue
        const frame=(Math.floor(h.at)+h.start)%size
        const next=(frame+1)%size,f=h.at-Math.floor(h.at)
        let u=left[frame]!+(left[next]! - left[frame]!)*f
        let v=right[frame]!+(right[next]! - right[frame]!)*f
        if(!stereo)u=v=(u+v)*.5
        const fade=delay?Math.min(1,(h.at+1)/delay,(h.len-h.at)/delay):1
        const gain=(j?b:a)*fade,pan=j?width:-width
        loopL+=u*gain*Math.sqrt(1-pan)
        loopR+=v*gain*Math.sqrt(1+pan)
        h.at+=h.step
        if(h.at<0||h.at>=h.len){
          if(mode===1){
            const len=Math.min(index-first,longest,Math.max(shortest,Math.round(h.len*bounce)))
            h.len=len;h.start=index-len
          }
          h.at=(h.at+h.len)%h.len
        }
      }
      if(route){route[0]![i]=bypass?0:loopL;route[1]![i]=bypass?0:loopR}
      output[0]![i]=bypass?dlIn:dl*dlIn+(route?0:loopL)
      output[1]![i]=bypass?drIn:dl*drIn+(route?0:loopR)
    }
  }
}
