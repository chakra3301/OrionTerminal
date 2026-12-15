import { chorusGeometry,makeFlangus } from './fxStudioDsp'
import { makeChamber } from './fxSpaceDsp'

// Shared by all the notes in an instrument. Keep the delay, modulated
// voices, and reverb running after each individual note has ended.
export type HarmonicFxParams=Record<string,Float32Array>
export function harmonicEffects(rate:number,light:boolean,bank=makeFlangus,geometry=chorusGeometry,space=makeChamber) {
  const tau=2*Math.PI
  const limit=(x:number,a=0,b=1)=>Math.min(b,Math.max(a,x))
  const roundEven=(n:number)=>n%1===.5?2*Math.round(n/2-.25):Math.round(n)
  const volume=(x:number)=>(11**limit(x/1000)-1)*.1
  const stereo=(n:number)=>[new Float32Array(n),new Float32Array(n)] as const
  const position=(p:number,n:number)=>p>=0?p:p+n
  // Calibrated from single-note sweeps through the shared modulation and
  // room processors. Final columns compensate for each bank's output trim.
  const modes=[
    [4,512,768,8,128,-32,.98],[5,1024,856,0,128,68,.971],[7,512,512,128,128,54,.968],
    [6,561,854,0,0,38,.974],[1,136,312,0,0,128,1],[2,86,632,0,0,0,1],
    [1,42,944,0,0,-22,1],[9,81,170,0,0,-66,.966],[7,19,985,0,0,0,1],
  ]
  const rooms=[
    [75,40,0,40,100,15,40,100,500],[19,112,18,40,100,22,50,100,500],
    [33,21,27,90,100,45,31,150,298],[400,60,31,60,65,23,37,70,330],
    [100,36,0,35,100,6,36,100,330],[100,60,0,17,100,5,30,90,330],
  ]
  const cKeys=['order','depth','speed','delay','spread','cross']
  const rKeys=['rLow','rHigh','rPre','rSize','rDiffusion','rDecay','rDamp','rBass','rCross','rWidth']
  const cMap:Record<string,number>={dry:0,wet:128},rMap:Record<string,number>={wetLevel:256}
  const chorusValue=(key:string)=>cMap[key]??0
  const roomValue=(key:string)=>rMap[key]??0
  const input:Float32Array[]=[],work:Float32Array[]=[]
  const dial=(v:number)=>1-(5**(1-v)-1)*.25
  const bandL=new Float64Array(2),bandH=new Float64Array(2)
  const lower=1-Math.exp(-tau*180/rate),upper=1-Math.exp(-tau*3600/rate)
  // Two alternating recirculating taps, with a stereo offset on alternating
  // returns only. The feedback period stays aligned to the beat.
  let stereoTime=0
  const echo=(maximum:number)=>{
    const length=Math.max(1,maximum)+Math.ceil(rate*.021)+2
    const even=stereo(length),odd=stereo(length)
    let cursor=0
    return (l:number,r:number,delay:number,mode:number,feedback:number,amount:number,out:Float64Array)=>{
      const offset=light?mode===1?0:Math.round(rate*(mode===2?.001:.02)):Math.round(rate*.005*Math.abs(stereoTime))
      const a=position(cursor-delay,length),b=position(a-offset,length)
      for(let k=0;k<2;k++){
        const x=k?r:l,e=even[k]!,o=odd[k]!
        const flip=(light?mode===2:stereoTime>0)?k===0:k===1
        out[k]=x+amount*(o[flip?b:a]!+e[flip?a:b]!)
        o[cursor]=x+e[a]!*feedback
        e[cursor]=o[a]!*feedback
      }
      if(++cursor===length)cursor=0
    }
  }
  const dynamics=(type:number)=>{
    const delay=Math.round(rate*([0,.002,.0036,.0036,0][type]??0))
    const lines=stereo(Math.max(1,delay))
    const decay=Math.exp(-1/(.045*rate))
    let index=0,peak=0,env=1
    return (l:number,r:number,mix:number,out:Float64Array)=>{
      const level=Math.max(Math.abs(l),Math.abs(r))
      peak=Math.max(level,peak*decay)
      const t=type===1?Math.min(.974,2.02/Math.max(.00001,peak)):
        type===2?2.11/(.324+peak):2.76*(1-Math.exp(-peak*1.53))/Math.max(.001,peak)
      env+=(t-env)*(env>t?.063:.002)
      for(let k=0;k<2;k++){
        const x=k?r:l
        const line=lines[k]!
        const a=delay?line[index]!:x
        line[index]=x
        out[k]=type===1?a*env:type===4?(.832+.05*mix)*Math.tanh(a*7):a+(type===2?.92*mix+.52*mix*(1-mix):mix)*(a*env-a)
      }
      if(++index>=lines[0].length)index=0
    }
  }
  let curChorus=0,curEcho=0,curRoom=0,curComp=0,size=0
  let detune:ReturnType<typeof makeFlangus>|undefined,repeat:ReturnType<typeof echo>|undefined
  let reverb:ReturnType<typeof makeChamber>|undefined,compress:ReturnType<typeof dynamics>|undefined
  const out=new Float64Array(2),tone=new Float64Array(2)
  return (left:Float32Array|undefined,right:Float32Array|undefined,lout:Float32Array,rout:Float32Array,p:HarmonicFxParams,order:number[],distortion:number,compression:number)=>{
    const read=(n:number,init=0)=>p['n'+n]?.[0]??init
    const ix=(n:number,hi:number)=>Math.round(limit(read(n),0,hi))
    const bpm=limit(p.bpm?.[0]??120,10,522)
    const doubled=read(810)<0
    const chorusStyle=light?ix(90,9):ix(804,9)
    const chorusAmount=limit(light?read(91)/1000:Math.abs(read(810))/1000)
    const send=light?ix(92,3):read(811)>.5?1+ix(812,2):0
    const level=volume(read(light?93:813))
    stereoTime=light?0:limit(read(815)/128,-4,4)
    const feedback=limit(read(light?94:816)/1000,0,light?.9:.995)
    const ticks=light?read(95,144):read(814,144)
    const delay=limit(roundEven(rate*(ticks<0?-ticks/1000:ticks*60/(192*bpm))),1,Math.ceil(rate*12))
    const verb=light?ix(96,6):read(794)>.5?read(798)>60?2:1:0
    const wet=light?volume(read(97))*.5:limit(read(795)/1000)*.5
    const comp=light?ix(103,4):compression
    const amount=limit(read(light?98:821,500)/1000)
    const drive=1+20*(11**limit(read(789)/1000)-1)/10
    const asym=limit(read(790)/1000,-1,1)
    const blend=limit(read(791)/1000)
    const cutoff=1-Math.exp(-tau*Math.min(rate*.49,50*400**limit(read(793)/1000))/rate)
    const post=light?1:limit(read(784,1000)/1000,0,2)
    if(curChorus!==chorusStyle){
      curChorus=chorusStyle
      detune=chorusStyle?bank(rate,geometry):undefined
    }
    if(curEcho!==send||delay>size&&send){
      curEcho=send;size=Math.max(delay,Math.min(Math.ceil(120/bpm*rate),Math.ceil(rate*12)))
      repeat=send?echo(size):undefined
    }
    if(curRoom!==verb){
      curRoom=verb
      reverb=verb?space(rate):undefined
    }
    if(curComp!==comp){
      curComp=comp
      compress=comp?dynamics(comp):undefined
    }
    const n=lout.length
    if(left)lout.set(left)
    if(right||left)rout.set(right??left!)
    if(!curEcho&&!curChorus&&!curRoom&&!curComp&&!distortion&&post===1)return
    input[0]=lout;input[1]=rout
    if(work[0]?.length!==n){work[0]=new Float32Array(n);work[1]=new Float32Array(n)}
    const a=work[0]!,b=work[1]!
    const lowGain=light?1:read(822,1000)/1000,midGain=light?1:read(823,1000)/1000,highGain=light?1:read(824,1000)/1000
    for(let j=0;j<order.length;j++){
      switch(order[j]){
        case 0:
          if(!light&&distortion&&blend>0)for(let i=0;i<n;i++){
            out[0]=lout[i]!;out[1]=rout[i]!
              for(let k=0;k<2;k++){
                const x=out[k]!,v=x*drive*(1+asym*Math.sign(x)*.85)
                let y=0
                switch(distortion){
                  case 1:y=limit(v,-1,1);break
                  case 2:y=limit(v,-1,1)*(1-.3*limit(Math.abs(v)-1));break
                  case 3:y=limit(v,-1,1);y-=y**3/3;break
                  case 5:y=Math.sin(limit(v,-3,3));break
                  case 6:y=2/Math.PI*Math.asin(Math.sin(v));break
                  case 7:y=Math.sin(v);break
                  default:y=Math.tanh(v)
                }
                tone[k]=tone[k]!+(y-tone[k]!)*cutoff
                out[k]=x+(tone[k]!/Math.sqrt(drive)-x)*blend
              }
              lout[i]=out[0]!;rout[i]=out[1]!
          }
          break
        case 1:if(detune){
          const preset=modes[chorusStyle-1]!
          for(let i=0;i<cKeys.length;i++)cMap[cKeys[i]!]=light?preset[i]!:read(804+i,preset[i])
          detune(input,work,chorusValue,bpm,0)
          const direct=dial(1-chorusAmount),gain=dial(chorusAmount)*(light?preset[6]!:doubled?-1:1)
          for(let i=0;i<n;i++){
            lout[i]=direct*lout[i]!+gain*a[i]!
            rout[i]=direct*rout[i]!+gain*b[i]!
          }
        }break
        case 2:if(repeat)for(let i=0;i<n;i++){
          repeat(lout[i]!,rout[i]!,delay,send,feedback,level,out)
          lout[i]=out[0]!;rout[i]=out[1]!
        }break
        case 3:if(reverb){
          const source=rooms[verb-1]!
          for(let i=0;i<rKeys.length;i++)rMap[rKeys[i]!]=source[i]??0
          if(!light){
            rMap.rHigh=limit(2*101**(read(796,796)/1000),5,221)
            rMap.rDamp=limit(2*101**(read(801,796)/1000),5,221)
            rMap.rWidth=read(797,0)*.25
            rMap.rSize=limit(read(798,40),1,100)
            rMap.rDiffusion=limit(read(799,100),0,100)
            rMap.rDecay=limit(1+.8*(101**(read(800,390)/640)-1),1,200)
            rMap.rCross=[170,300,500,760,1100][ix(802,4)]!
          }
          reverb(input,work,roomValue,bpm)
          for(let i=0;i<n;i++){
            lout[i]=lout[i]!+a[i]!*wet
            rout[i]=rout[i]!+b[i]!*wet
          }
        }break
        case 4:if(compress)for(let i=0;i<n;i++){
          compress(lout[i]!,rout[i]!,amount,out)
          for(let k=0;k<2;k++){
            const x=out[k]!
            bandL[k]=bandL[k]!+lower*(x-bandL[k]!)
            bandH[k]=bandH[k]!+upper*(x-bandH[k]!)
            input[k]![i]=x*highGain+bandL[k]!*(lowGain-midGain)+bandH[k]!*(midGain-highGain)
          }
        }break
      }
    }
    for(let i=0;i<n;i++){
      lout[i]=Number.isFinite(lout[i])?limit(lout[i]!*post,-4,4):0
      rout[i]=Number.isFinite(rout[i])?limit(rout[i]!*post,-4,4):0
    }
  }
}
