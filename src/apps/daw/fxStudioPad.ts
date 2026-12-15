import type { StudioRun } from './fxStudioDsp'

export function padBeats(x:number){
  return [.125,.25,.375,.5,.75,1,2,4,8][Math.round(x*8)]!
}

// A stereo performance processor with a shared tempo-synchronized LFO.
// All delay memory is fixed at construction and reused between modes.
export function makeEffector(rate:number,beats:typeof padBeats):StudioRun{
  const tau=2*Math.PI,len=Math.ceil(rate*2)+16
  const clamp=(x:number)=>Math.max(0,Math.min(1,x))
  const safe=(x:number)=>Number.isFinite(x)?Math.min(12,Math.max(-12,x)):0
  let phase=0,ring=0,previous=-1,write=0,grain=0,grainLength=0
  let startBeat=-10,priorStep=-1,gate=1
  const vowels=[[800,1150,2900],[400,1700,2600],[300,2220,3150],[450,800,2830],[325,700,2530]]
  function side(ch:number){
    const line=new Float32Array(len)
    const memory=new Float64Array(12)
    const delays=[.0297,.0371,.0411,.0437].map((d,i)=>
      new Float32Array(Math.round((d+ch*.00067*(i+1))*rate)))
    const heads=new Int32Array(4),tail=new Float64Array(4)
    let feedback=0,held=0,next=0,low=0,band=0,store=0
    function read(n:number){
      const samples=Math.min(len-2,Math.max(1,n)),i=Math.floor(samples)
      const at=(write+len-i)%len
      return line[at]!+(samples-i)*(line[(at+len-1)%len]!-line[at]!)
    }
    function reset(){
      line.fill(0)
      memory.fill(0)
      delays.forEach(buffer=>buffer.fill(0))
      heads.fill(0)
      tail.fill(0)
      feedback=held=next=low=band=store=0
    }
    function effect(mode:number,v:number,x:number,y:number,t:number,period:number){
      let value=v
      switch(mode){
        case 0:{
          const drive=1+80*x*x
          const z=Math.tanh(v*drive*4)
          low+=(z-low)*(1-Math.exp(-tau*180*90**y/rate))
          value=low
          break
        }
        case 1:{
          const levels=2**Math.max(1,Math.round(16-15*y))
          if(next<=0){held=Math.round(v*levels)/levels;next+=1+Math.floor(53*x*x)}
          next--
          value=held
          break
        }
        case 2:{
          const depth=(1+Math.sin(tau*(t+.18*ch)))*.5
          const delayed=read(3+rate*(.00012+.008*x*depth))
          v+=.94*y*delayed
          value=v+.78*delayed
          break
        }
        case 3:{
          const center=130*64**(.5+.5*x*Math.sin(tau*(t-.25+.15*ch)))
          const tangent=Math.tan(Math.PI*Math.min(rate*.44,center)/rate)
          const k=(tangent-1)/(tangent+1)
          let a=v+.93*y*feedback
          for(let j=0;j<6;j++){
            const b=k*a+memory[j]!
            memory[j]=a-k*b
            a=b
          }
          feedback=safe(a)
          value=v+feedback
          break
        }
        case 4:{
          const hz=x<.5?24*800**(2*x):24*800**(2*x-1)
          const g=Math.tan(Math.PI*Math.min(rate*.46,hz)/rate)
          const k=2**(.5-4.5*y)
          const high=(v-(k+g)*band-low)/(1+g*(g+k)),bp=g*high+band,lp=g*bp+low
          band=safe(2*bp-band)
          low=safe(2*lp-low)
          value=x<.5?lp:high
          break
        }
        case 5:{
          const d=read(2+Math.min(rate,period))
          const a=1-Math.exp(-tau*110*150**y/rate)
          low+=a*(d-low)
          v+=.98*x*low
          value=v
          break
        }
        case 6:{
          // Four damped feedback paths mixed by a lossless Householder matrix.
          let sum=0
          for(let j=0;j<4;j++){
            const tap=delays[j]![heads[j]!]!
            tail[j]=.74*tap+.26*tail[j]!
            sum+=tail[j]!
          }
          const gain=.45+.53*x
          for(let j=0;j<4;j++){
            const buffer=delays[j]!,head=heads[j]!
            buffer[head]=safe(v+gain*(tail[j]!-.5*sum))
            heads[j]=(head+1)%buffer.length
          }
          value=v+.5*y*(tail[0]!+tail[1]! - tail[2]! - tail[3]!)
          break
        }
        case 7:{
          const far=Math.max(0,(x-.5)*(ch?-2:2))
          value=read(3+rate*(86/44100)*far)*(1-.06*far**3)
          break
        }
        case 8:value=v*gate;break
        case 9:{
          // Reverse grains, crossfaded at their boundaries.
          const n=Math.max(40,Math.floor(grainLength*.9))
          const d=1+2*Math.min(n,grain)
          const f=clamp(grain/40)
          value=store*(1-f)+read(d)*f
          if(grain>=40)store=value
          break
        }
        case 10:{
          value=.13*v
          const a=Math.min(3,Math.floor(4*x)),mix=4*x-a
          for(let j=0;j<3;j++){
            const freq=((1-mix)*vowels[a]![j]!+mix*vowels[a+1]![j]!)*2**(y-.5)
            const g=Math.tan(Math.PI*Math.min(rate*.45,freq)/rate),k=.12
            const hp=(v-(k+g)*memory[j]!-memory[3+j]!)/(1+g*(g+k))
            const bp=g*hp+memory[j]!,lp=g*bp+memory[3+j]!
            memory[j]=safe(2*bp-memory[j]!)
            memory[3+j]=safe(2*lp-memory[3+j]!)
            value+=bp*(.9-.25*j)
          }
          break
        }
        case 11:value=v*Math.sin(ring);break
      }
      line[write]=safe(v)
      return safe(value)
    }
    return {reset,effect}
  }
  const left=side(0),right=side(1)
  return (input,output,p,bpm,beat)=>{
    const mode=Math.round(p('mode')),shape=Math.round(p('shape'))
    const pass=p('bypass')>=.5,mix=pass?0:p('blend')
    const gain=p('input')**2,out=10**(2.4*(p('output')-.5))
    const step=beats(p('sync'))/16**p('speed'),period=rate*60/bpm*step
    const baseX=p('x'),baseY=p('y'),mx=p('xDepth')*2-1,my=p('yDepth')*2-1
    if(previous!==mode){
      previous=mode
      left.reset()
      right.reset()
      grain=0
      ring=tau*32*415.87316**baseX*137/rate
      gate=1
      grainLength=period
    }
    if(Math.abs(startBeat-beat)>1e-4||step!==priorStep)phase=(beat/step)%1
    startBeat=beat+output[0]!.length*bpm/(60*rate)
    priorStep=step
    for(let i=0;i<output[0]!.length;i++){
      const wave=shape===0?Math.sin(tau*phase):shape===1?phase*2-1:phase>=.5?1:-1
      const x=clamp(baseX+wave*mx),y=clamp(baseY+wave*my)
      if(mode===8){
        const target=y*y+(1-y*y)*clamp(phase/(.03+1.43*x))**5
        gate+=(target-gate)*(1-Math.exp(-1/(rate*.0019)))
      }
      const l=(input[0]?.[i]??0)*gain,r=((input[1]??input[0])?.[i]??0)*gain
      const a=left.effect(mode,l,x,y,phase,period),b=right.effect(mode,r,x,y,phase,period)
      output[0]![i]=safe(out*(l+(a-l)*mix))
      output[1]![i]=safe(out*(r+(b-r)*mix))
      write=(write+1)%len
      if(mode===11)ring=(ring+tau*32*415.87316**x/rate)%tau
      phase+=1/period
      grain++
      if(phase>=1||grain>len/2-2){
        if(phase>=1)phase-=1
        grain=0
        grainLength=Math.min(period,len/2-2)
      }
    }
  }
}
