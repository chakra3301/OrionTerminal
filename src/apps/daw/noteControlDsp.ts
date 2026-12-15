import type { Articulator, ModCurve, NoteController } from './noteController'

// An integer avalanche keeps successive strikes of one pitch decorrelated.
// Seed by event order so that re-bouncing a take reproduces its modulation.
export function strikeRandom(id:number,pitch:number) {
  let v=(id^Math.imul(pitch+1,0x9e3779b9))>>>0
  v=Math.imul(v^(v>>>16),0x85ebca6b)
  v=Math.imul(v^(v>>>13),0xc2b2ae35)
  return ((v^(v>>>16))>>>0)/4294967296
}

export interface ControlStrike {
  id:number
  frame:number
  end:number
  elapsed:number
  pitch:number
  velocity:number
  bpm:number
  random:number
  modX?:number
  modY?:number
}

// Kept self-contained for the AudioWorklet. A negative sample is the
// untriggered sentinel. Each destination can then retain its own value.
export function noteProcessor(initial:NoteController,rate:number,ppq=960){
  let patch=initial
  const portCount=patch.kind==='keyctrl'?2:8
  const outputs=new Float64Array(portCount).fill(-1)
  const active=new Array<ControlStrike|undefined>(8)
  const stack:ControlStrike[]=[]
  const held=new Array<number>(8).fill(0)
  const pending:ControlStrike[]=[]
  let next=0,until=Infinity
  let attack=1,release=1
  const target=[-1,-1]
  const clip=(x:number)=>Math.min(1,Math.max(0,x))
  // Note expression has 128 steps below centre and 127 above. The
  // articulator's pad adds the signed byte offset before mapping.
  const axis=(pad:number,n=.5)=>clip(pad+(n-.5)*(n>.5?254/256:1))
  const constant=new WeakMap<ModCurve,boolean>()
  function flat(c:ModCurve){
    let same=constant.get(c)
    if(same===undefined){
      same=c.points.every(point=>point.y===c.points[0]!.y)
      constant.set(c,same)
    }
    return same
  }
  const seconds=(n:number)=>.0203*Math.expm1(Math.min(256,n)*.00952)
  const slew=(n:number)=>n<=0?1:-Math.expm1(-1/(rate*seconds(n)))
  function setGoal(p:number,x:number){
    if(outputs[p]!<0)outputs[p]=x
    target[p]=x
  }
  function map(c:ModCurve,x:number,end=c.points.length,start=0,from?:number){
    const a=c.points
    let l=start,r=end
    while(l<r){
      const m=(l+r)>>>1
      if(a[m]!.x<=x)l=m+1
      else r=m
    }
    const first=from??a[start]!.y
    if(l<=start)return first
    const pa=a[l-1]!
    const y=l-1===start?first:pa.y
    if(l>=end)return y
    const pb=a[l]!
    const t=(x-pa.x)/(pb.x-pa.x)
    const k=-pb.tension*13.815511557963774
    const u=Math.abs(k)<.00001?t:Math.expm1(k*t)/Math.expm1(k)
    return y+(pb.y-y)*u
  }
  function envelope(c:ModCurve,t:number,keyTime:number,tempo:number){
    const pts=c.points
    const last=pts.length-1
    if(last===0)return pts[0]!.y
    const scale=c.options[0]!&1?tempo/60:2
    const loop=c.options[3]!
    const decay=c.options[2]!
    const sustain=c.options[4]!
    const hold=sustain>=0&&sustain<=last
    const edge=hold?sustain:last
    const end=pts[edge]!.x
    const split=decay>=0&&decay<=edge?pts[decay]!.x:end
    const attackScale=Math.max(.0001,c.knobs[0]!/128)
    const decayScale=Math.max(.0001,c.knobs[1]!/128)
    const at=(hold?Math.min(keyTime,t):t)*scale
    let pos=at<split*attackScale?at/attackScale:split+(at-split*attackScale)/decayScale
    if(pos>end&&loop>=0&&loop<edge&&pts[loop]!.x<end) {
      const origin=pts[loop]!.x
      pos=origin+(pos-origin)%(end-origin)
    }
    let level=map(c,Math.min(pos,end),edge+1)
    if(hold&&pos>split&&end>split&&c.knobs[2]){
      const initial=map(c,split,edge+1)
      const difference=pts[edge]!.y-initial
      const fraction=Math.abs(difference)>1e-8?(level-initial)/difference:clip((pos-split)/(end-split))
      level+=c.knobs[2]!/128*fraction
    }
    if(!hold||t<keyTime||edge===last)return level
    const releaseTime=end+(t-keyTime)*scale/Math.max(.0001,c.knobs[3]!/128)
    return map(c,releaseTime,pts.length,edge,clip(level))
  }
  function value(a:Articulator,s:ControlStrike,frame:number,x:number,y:number){
    const tick=60/s.bpm/ppq
    const t=(frame-s.frame+s.elapsed)/rate+tick
    const duration=(s.end-s.frame+s.elapsed)/rate+tick
    const curves=a.curves
    const envEnabled=!!curves[0]!.options[1]
    const env=envEnabled?envelope(curves[0]!,t,duration,s.bpm):(a.bipolar?.5:0)
    const low=curves[1]!
    const envLevel=a.values[1]!/256
    const base=a.values[0]!/256
    const key=map(curves[2]!,s.pitch/120)
    const vel=map(curves[3]!,clip(s.velocity)*127/128)
    let mx=map(curves[4]!,axis(x,s.modX)),my=map(curves[5]!,axis(y,s.modY))
    // Flat multiplicative mappings contribute both a held gain and a
    // continuous pad value. A moving mapping applies just once.
    if(!a.bipolar){
      if(flat(curves[4]!))mx*=mx
      if(flat(curves[5]!))my*=my
    }
    const random=map(curves[6]!,s.random)
    let lfo=0
    if(low.options[1]){
      // Phase follows the render clock in global mode. A free LFO runs
      // one control tick ahead of the amplitude detector.
      const lead=.00315+tick
      const clock=(low.options[0]!&2?Math.min(frame,s.end)/rate+lead:Math.min(t,duration))*(low.options[0]!&1?s.bpm/120:1)
      const cycles=clock*.0032*(10001**clip(low.knobs[0]!/65536)-1)
      const mod=map(low,Math.min(t,duration)*2)
      lfo=(1-4*Math.abs((cycles+.25)%1-.5))*a.values[2]!/256*(mod-.5)
    }
    return a.bipolar?clip(base+(env-.5)*envLevel+lfo+key+vel+mx+my+random-2.5):
      clip((base+env*envLevel+lfo)*key*vel*mx*my*random)
  }
  function keyTargets(){
    if(patch.kind!=='keyctrl')return
    const s=stack[stack.length-1]
    if(s){
      setGoal(0,patch.values[s.pitch]!)
      setGoal(1,clip(s.velocity))
    }else if(patch.off)setGoal(0,patch.offValue)
  }
  function update(p:NoteController){
    patch=p
    if(p.kind==='keyctrl'){
      attack=slew(p.attack)
      release=slew(p.release)
      keyTargets()
    }else for(let i=0;i<8;i++){
      // Free-running XY surfaces and key switches can set a link at rest.
      const a=p.parts[i]!
      if(!active[i]&&((p.view[2]!&4)!==0||a.low===a.high)){
        active[i]={id:-1,frame:0,end:0,elapsed:0,pitch:a.low,velocity:1,bpm:120,random:.5}
        held[i]=0
      }
    }
  }
  update(initial)
  function push(s:ControlStrike){
    if(next>0&&(next>1024||next===pending.length)){pending.splice(0,next);next=0}
    let at=pending.length
    while(at>next&&pending[at-1]!.frame>s.frame)at--
    if(at===pending.length)pending.push(s)
    else pending.splice(at,0,s)
  }
  function up(id:number,frame:number){
    for(let i=next;i<pending.length;i++)if(pending[i]!.id===id)pending[i]!.end=Math.min(pending[i]!.end,frame)
    for(const n of stack)if(n.id===id){n.end=Math.min(n.end,frame);until=Math.min(until,n.end)}
    for(const n of active)if(n?.id===id)n.end=Math.min(n.end,frame)
  }
  function frame(n:number){
    let changed=false
    if(n>=until){
      until=Infinity
      for(let j=stack.length-1;j>=0;j--){
        if(stack[j]!.end<=n){stack.splice(j,1);changed=true}
        else until=Math.min(until,stack[j]!.end)
      }
    }
    while(next<pending.length&&pending[next]!.frame<=n){
      const s=pending[next++]!
      if(s.end<=s.frame)continue
      if(patch.kind==='keyctrl'){
        if(s.pitch<patch.low||s.pitch>patch.high)continue
        if(stack.length>=256)stack.shift()
        stack.push(s)
        until=Math.min(until,s.end)
        changed=true
      }else{
        for(let j=0;j<8;j++){
          const a=patch.parts[j]!
          if(s.pitch<a.low||s.pitch>a.high)continue
          active[j]=s
          held[j]=-1
        }
      }
    }
    if(patch.kind==='keyctrl'){
      if(changed)keyTargets()
      for(let j=0;j<2;j++){
        const delta=target[j]!-outputs[j]!
        outputs[j]=outputs[j]!+delta*(delta>0?attack:release)
      }
    }else for(let j=0;j<8;j++){
      const s=active[j]
      if(!s||held[j]!>n)continue
      outputs[j]=value(patch.parts[j]!,s,n,patch.x,patch.y)
      held[j]=Math.min(s.end>n?s.end:Infinity,n+Math.max(1,Math.floor(rate/2000)))
    }
    return outputs
  }
  return {push,up,frame,update,map,envelope}
}
