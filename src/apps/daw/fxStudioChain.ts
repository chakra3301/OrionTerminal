import { makeHalfBand } from './fxOversample'
import type { Control } from './fx'
import type { Effect } from './model'
import type { StudioRun } from './fxStudioDsp'

const dial=(name:string,initial:number,max=10000,min=0):Control=>({name,min,max,initial,step:1,unit:''})
const list=(name:string,choices:string[],initial=0):Control=>({...dial(name,initial,choices.length-1),choices})
const toggle=(name:string,on=0)=>list(name,['Off','On'],on)
export const chainTypes=['Distortion','Filter','Chorus','Cabinet']
const driveModes=['Overdrive','Fast distortion','Soft clip','Classic','Flat hat','Cube','Log','Sine',
  'Asymmetric','Color','Clamp','Saturate','Tube','Asym. fold','Wave fold','Aperture','Abrasive','Crusher']
const filters=['Low pass 6','High pass 6','Low pass 12','High pass 12','Band pass','Low pass 24','High pass 24',
  'Notch','LP 12 alt','Band alt','HP 12 alt','LP 24 alt','Peak','Comb −','Comb +','Vowel','Phaser 1','Phaser 2',
  'Phaser 3','Low shelf','High shelf','All pass']

// Parameters from inactive algorithms remain editable after switching
// back to a module. Each record has 32-bit dials and three packed flags.
const block={
  Revision:dial('Revision',4,4,3),Kind:list('Module',chainTypes),Drive:list('Shape',driveModes,3),
  HQ:list('HQ',['Off','2×','4×','8×','16×']),Center:toggle('DC cut',1),On:toggle('Enabled',1),Filter:list('Filter',filters,2),Flag:toggle('Flag',1),
  Cabinet:dial('Cabinet',1,48,1),
  PreBand:dial('Pre band',0),Color:dial('Color',5000),PreAmp:dial('Preamp',0),PostFilter:dial('Post filter',10000),
  PostGain:dial('Post gain',0),Boost:toggle('Boost'),
  Fold:dial('Fold',500),Bias:dial('Bias',5000),Phase:dial('Phase',5000),Shape:dial('Shape',10000),
  Open:dial('Aperture',500),Shift:dial('Shift',5000),Width:dial('Width',5000),Angle:dial('Angle',10000),
  Waves:dial('Waves',2000),Mirror:toggle('Mirror'),
  Pre:dial('Pre',128,192,64),Threshold:dial('Threshold',10,10,1),DistMix:dial('Dry / wet',128,128),
  Post:dial('Post',128,128),Alt:toggle('Mode B'),
  Soft:dial('Threshold',100,128),SoftPost:dial('Post',128,160),
  Amount:dial('Drive',500,1000),Offset:dial('Bias',0,500,-500),Level:dial('Level',1000,1000),
  Static:toggle('Static'),Tone:dial('Tone',950,1100),
  Dust:dial('Noise',2000),CrushRate:dial('Rate',5000),CrushBits:dial('Depth',2000),Noise:dial('Grain',5000),
  ColorHz:dial('Color',8400),Dither:toggle('Dither'),Smear:dial('Blur',0),Edge:dial('Edge',0),
  Input:dial('Input',5000),Blend:dial('Mix',10000),Output:dial('Output',5000),
  Cut:dial('Cutoff',10000),Res:dial('Resonance',0),
  InWidth:dial('Input sep.',0,1000,-1000),OutWidth:dial('Output sep.',0,1000,-1000),
  Delay:dial('Delay',108,216,1),Speed:dial('Rate',2880,6000),Depth:dial('Depth',1500,6000),
  Blur:dial('Blur',1995,6000),Feedback:dial('Feedback',0,6000),ToneCh:dial('Color',0,3000,-3000),Spare:toggle('Spare'),
  Spread:list('Stereo',['Mono','Stereo','Wide'],1),
}
const keys=Object.keys(block) as (keyof typeof block)[]
// Controller IDs omit the per-module setup fields, the final preset
// flags and the rack footer. Their order is independent of signal order.
const dials=keys.slice(keys.indexOf('PreBand'),keys.indexOf('ToneCh')+1)
export const chainKeys=Array.from({length:4},(_,i)=>dials.map(k=>'d'+i+k)).flat()
const sizes=keys.map((_,i)=>i===4||i===5||i===7?1:4)
export const chainSpecs:Record<string,Control>={
  uiVersion:dial('Revision',5,5,3),clip:toggle('Soft clip',1),uiMeters:toggle('Meters',1),
  uiExtra:dial('View',0,4),uiLength:dial('Length',4,4),
}
for(let i=0;i<4;i++){
  chainSpecs['order'+i]=dial('Order',i,3)
  for(const key of keys)chainSpecs['d'+i+key]={...block[key]}
  chainSpecs['d'+i+'Kind']!.initial=i
  chainSpecs['d'+i+'On']!.initial=i===0?1:0
}
export const chainControl=(key:string)=>/^d[0-3]/.test(key)&&!key.endsWith('Revision')&&
  (!chainSpecs[key]?.choices||/^d[0-3](Boost|Mirror|Alt|Dither)$/.test(key))
export function chainRow(kind:number,drive:number){
  if(kind===1)return 'Cut Res'
  if(kind===2)return 'Delay Speed Depth Blur Feedback ToneCh Spread'
  if(kind===3)return 'Cabinet InWidth OutWidth'
  if(!drive)return 'PreBand Color PreAmp PostFilter PostGain Boost'
  if(drive===1)return 'Pre Threshold DistMix Post Alt'
  if(drive===2)return 'Soft SoftPost'
  if(drive===14)return 'Fold Bias Phase Shape'
  if(drive===15)return 'Open Shift Width Angle Waves Mirror'
  if(drive===16||drive===17)return 'Dust CrushRate CrushBits Noise ColorHz Dither Smear Edge'
  return 'Amount Offset Level Tone'
}

export function readChain(data:DataView):Effect|undefined{
  if(data.byteLength<13||data.byteLength>958)return
  const word=(at:number)=>data.getInt32(at,true)
  const version=word(0),length=word(4)
  if(version<3||version>5||length<0||length>4)return
  let at=8
  const params:Record<string,number>={uiVersion:version,uiLength:length}
  for(let i=0;i<4;i++){
    if(i>=length){params['d'+i+'On']=0;continue}
    if(at+227>data.byteLength)return
    const revision=word(at)
    if((revision!==3&&revision!==4)||(revision===4&&at+231>data.byteLength))return
    for(let j=0;j<keys.length-(revision===3?1:0);j++){
      const field=keys[j]!,spec=block[field]
      const value=sizes[j]===1?data.getUint8(at):word(at)
      if(value<spec.min||value>spec.max)return
      // The packed switch after Center stores bypass, independently
      // from the flag that follows the filter type.
      params['d'+i+field]=field==='On'?1-value:value
      at+=sizes[j]!
    }
  }
  if(at+(version===3?5:version===4?25:26)!==data.byteLength||data.getUint8(at)>1)return
  params.clip=data.getUint8(at)
  if(version>=4&&word(at+1)!==4)return
  for(let i=0;version>=4&&i<4;i++){
    const target=word(at+5+i*4)
    if(target<0||target>=4)return
    params['order'+i]=target
  }
  const extra=word(at+(version===3?1:21))
  if(extra<0||extra>4)return
  params.uiExtra=extra
  if(version===5){
    if(data.getUint8(at+25)>1)return
    params.uiMeters=data.getUint8(at+25)
  }
  return {type:'distructor',enabled:true,mix:1,amount:.5,params}
}

export function writeChain(get:(key:string)=>number){
  let length=get('uiLength')
  for(let i=length;i<4;i++)if(get('d'+i+'On'))length=i+1
  const raw=new Uint8Array(958),data=new DataView(raw.buffer)
  let at=0
  const put=(v:number,bytes=4)=>{
    if(bytes===1)raw[at]=v
    else data.setInt32(at,v,true)
    at+=bytes
  }
  let version=Math.round(get('uiVersion'))
  for(let i=0;i<4;i++){
    if(get('order'+i)!==i)version=Math.max(4,version)
    if(get('d'+i+'Spread')!==1)version=5
  }
  put(version);put(length)
  for(let i=0;i<length;i++){
    const id='d'+i
    const version=get(id+'Spread')!==1?4:get(id+'Revision')
    for(let j=0;j<keys.length-(version===3?1:0);j++){
      const field=keys[j]!,value=get(id+field)
      put(field==='On'?1-value:value,sizes[j])
    }
  }
  put(get('clip'),1)
  if(version>=4){
    put(4)
    for(let i=0;i<4;i++)put(get('order'+i))
  }
  put(get('uiExtra'))
  if(version===5)put(get('uiMeters'),1)
  return raw.slice(0,at)
}

export function chainLatency(values:Record<string,number>|undefined){
  let count=0
  for(let i=0;i<4;i++){
    const id='d'+i
    if((values?.[id+'On']??(i===0))&&values?.[id+'HQ'])count+=4
  }
  return count
}

// Each module owns its own stereo histories. Re-ordering never swaps
// parameter identities or discards a chorus tail. All shapes are original
// approximations, including the resonant speaker models below.
export function makeChain(rate:number,oversample=makeHalfBand):StudioRun{
  const size=Math.ceil(.09*rate)+2
  const clip=(x:number)=>Math.max(-1,Math.min(x,1))
  const safe=(x:number)=>Math.max(-5,Math.min(x,5))
  const fader=(x:number)=>(11**(x/128)-1)/10
  const freq=(x:number)=>Math.min(.46*rate,20*1000**(x/10000))
  const smooth=(hz:number)=>1-Math.exp(-Math.PI*2*hz/rate)
  const {up,down,work}=oversample()
  const frac=(x:number)=>x-Math.floor(x)
  const fold=(x:number)=>1-4*Math.abs(frac(x*.25+.25)-.5)
  const side=()=>({
    mem:new Float64Array(12),ring:new Float32Array(size),dry:new Float32Array(4),wet:new Float32Array(4),
    center:0,bass:0,treble:0,tick:0,hold:0,seed:11,last:0,z:new Float64Array(4*13),
  })
  const slots=Array.from({length:4},()=>({sides:[side(),side()],index:0,phase:0}))
  const dryLine=[new Float32Array(16),new Float32Array(16)]
  const order=[0,1,2,3],source=[0,0],bus=[0,0]
  let position=0
  return (input,output,p,_bpm,_beat,dry)=>{
    const n=output[0]!.length
    let visited=0,total=0,ahead=0
    for(let i=0;i<4;i++){
      const target=Math.round(p('order'+i))
      if(!(visited&(1<<target))){order[total++]=target;visited|=1<<target}
    }
    for(let i=0;i<4;i++)if(!(visited&(1<<i)))order[total++]=i
    for(let ch=0;ch<2;ch++){
      const x=input[ch]??input[0]
      if(x)output[ch]!.set(x)
      else output[ch]!.fill(0)
    }
    for(let slot=0;slot<4;slot++){
      const key=order[slot]!,state=slots[key]!,id='d'+key
      const read=(key:string)=>p(id+key)
      if(!read('On'))continue
      const kind=read('Kind'),drive=read('Drive'),filter=read('Filter')
      const hq=!!read('HQ'),cutDC=!!read('Center')&&kind===0
      // Filter modules use at most two stages even at the higher HQ settings.
      const stages=kind===0&&drive<16?read('HQ'):kind===1&&filter!==13&&filter!==14?Math.min(2,read('HQ')):0
      const factor=1<<stages,internalRate=rate*factor
      const pole=(hz:number)=>1-Math.exp(-Math.PI*2*hz/internalRate)
      const dc=pole(5)
      if(hq)ahead+=4
      const gain=read('Input')/5000,out=read('Output')/5000,mix=read('Blend')/10000
      const amount=read('Amount')/1000,offset=read('Offset')/500,level=read('Level')/1000
      const power=16**(amount-.5),tone=pole(freq(read('Tone')*10))
      const pre=fader(read('Pre')),post=fader(read('Post')),threshold=(11-read('Threshold'))*.095
      const distMix=read('DistMix')/128,alt=read('Alt')>=.5,soft=Math.min(.999,read('Soft')/128),softPost=fader(read('SoftPost'))
      const band=read('PreBand')/10000,color=pole(freq(read('Color')))
      const amp=(1+12*(read('PreAmp')/10000)**2)*(read('Boost')>=.5?8:1)
      const postLow=pole(freq(read('PostFilter'))),postLevel=10**(-read('PostGain')/5000)
      const bias=read('Bias')/5000-1,phase=read('Phase')/5000-1,shape=read('Shape')/10000,waves=read('Waves')/1000
      const folds=1+read('Fold')/500,open=1+read('Open')/500,angle=read('Angle')/10000
      const shift=read('Shift')/5000-1,width=.1+1.8*read('Width')/10000,mirror=read('Mirror')>=.5
      const dust=read('Dust')/10000,dither=read('Dither')>=.5,crush=2**(15-14*read('CrushBits')/10000)
      const hold=1+Math.round(65*(read('CrushRate')/10000)**5),noise=read('Noise')/10000
      const colorLP=smooth(freq(read('ColorHz'))),smear=read('Smear')/10000,edge=read('Edge')/10000
      const cut=Math.min(internalRate*.49,20*2**(read('Cut')/1000)),res=read('Res')/10000
      const g=Math.tan(Math.PI*cut/internalRate),k=1-.99*res,a=1/(1+g*(g+k))
      const coeff=pole(cut),comb=Math.round(rate/cut),shelf=2**(4*res-2)-1
      const voices=1+Math.round(5*read('Blur')/6000)
      const delay=rate*.00012*read('Delay'),depth=rate*.012*read('Depth')/6000
      const speed=(.035+5*(read('Speed')/6000)**2)*2*Math.PI/rate,spread=read('Spread')
      const fb=.92*read('Feedback')/6000,shade=read('ToneCh')/3000,shadeFreq=smooth(700*18**(1-Math.abs(shade)))
      const cab=read('Cabinet'),inWidth=read('InWidth')/1000,outWidth=read('OutWidth')/1000
      const cabLow=smooth(45+12*(cab%9)),cabHigh=smooth(2600+(cab*719)%4300)
      const reflection=Math.round(rate*(.00037+(cab%13)*.00009))
      const shapeDrive=(x:number)=>{
        const v=(x+offset*.5)*power
        switch(drive){
          case 0:return Math.tanh(amp*x)*postLevel
          case 1:{
            const z=x*pre/threshold
            return post*(x+distMix*((alt?Math.tanh(z):clip(z))-x))
          }
          case 2:{
            const excess=Math.max(0,Math.abs(x)-soft)
            return softPost*(excess?Math.sign(x)*(1-(1-soft)*Math.exp(-excess/(1-soft))):x)
          }
          case 3:return level*Math.tanh(1.35*v)
          case 4:return level*clip(1.5*v)
          case 5:{const u=clip(1.26*v);return level*u*(1-u*u/3)}
          case 6:return level*Math.sign(v)*Math.log1p(2*Math.abs(v))/Math.log(3)
          case 7:return level*Math.sin(v*2.35)
          case 8:return level*Math.tanh(v*(v<0?.78:1.6))
          case 9:return level*2/Math.PI*Math.atan(v*5)
          case 10:return level*clip(v)
          case 11:return level*Math.tanh(v*1.05)
          case 12:return level*(Math.tanh(v-.2)+.197375)
          case 13:return level*fold(v*(v<0?2*amount:1))
          case 14:{
            const v=fold(x*folds+bias+phase)
            return v+(Math.sin(v*Math.PI/2)-v)*(1-shape)
          }
          case 15:{
            const z=(x+shift)*open/width
            return (mirror?Math.abs(z):z)*(angle+(1-angle)*Math.cos(waves*z))/(1+Math.max(0,Math.abs(z)-1))
          }
          default:return x
        }
      }
      for(let i=0;i<n;i++){
        const left=output[0]![i]!,right=output[1]![i]!
        const sep=kind===3?inWidth:kind===2&&!spread?1:0
        source[0]=(left+(right-left)*.5*sep)*gain
        source[1]=(right+(left-right)*.5*sep)*gain
        for(let ch=0;ch<2;ch++){
          const s=state.sides[ch]!,mem=s.mem
          if(stages)up(s.z,factor,source[ch]!)
          else work[0]=source[ch]!
          for(let inner=0;inner<factor;inner++){
            let x=work[inner]!,y=x
            if(kind===0){
              if(drive===0){s.bass+=color*(x-s.bass);x+=band*(s.bass-x)}
              if(drive>=16){
                if(s.tick--<=0){
                  s.tick=hold-1
                  s.seed=(Math.imul(1664525,s.seed)+1013904223)>>>0
                  const rnd=s.seed/2147483648-1
                  const u=x*(drive===16?1+6*dust:1)+Math.abs(x)*noise*dust*rnd
                  s.hold=Math.round(u*crush+(dither?rnd*.5:0))/crush
                }
                s.bass+=colorLP*(1-smear*.97)*(s.hold-s.bass)
                y=s.bass+edge*(s.hold-s.bass)
              }else{
                y=shapeDrive(x)
                if(drive===0||drive>=3&&drive<=13){
                  s.treble+=(drive===0?postLow:tone)*(y-s.treble)
                  y=s.treble
                }
              }
              if(cutDC){s.center+=dc*(y-s.center);y-=s.center}
            }else if(kind===1){
              if(filter<2){
                s.bass+=coeff*(x-s.bass)
                y=filter===0?s.bass:x-s.bass
              }else if(filter===13||filter===14){
                const tap=s.ring[(state.index+size-comb)%size]!
                y=x+(filter===13?-1:1)*(.1+.84*res)*tap
                s.ring[state.index]=safe(y)
              }else if(filter>=16&&filter<=18){
                for(let j=0;j<2*(filter-15);j++){
                  const z=mem[j]!+(1-g)/(1+g)*y
                  mem[j]=y-(1-g)/(1+g)*z
                  y=z
                }
                y=.5*(x+y)
              }else{
                const passes=filter===5||filter===6||filter===11?2:1
                for(let j=0;j<2*passes;j+=2){
                  const diff=y-mem[j+1]!,bp=a*(mem[j]!+g*diff),lp=mem[j+1]!+g*bp,hp=y-k*bp-lp
                  mem[j]=2*bp-mem[j]!
                  mem[j+1]=2*lp-mem[j+1]!
                  switch(filter){
                    case 3:case 6:case 10:y=hp;break
                    case 4:case 9:y=k*bp;break
                    case 7:y=lp+hp;break
                    case 12:y+=shelf*k*bp;break
                    case 15:y=Math.tanh(1.7*bp+.3*lp);break
                    case 19:y+=shelf*lp;break
                    case 20:y+=shelf*hp;break
                    case 21:y-=2*k*bp;break
                    default:y=lp;break
                  }
                  if(filter>=8&&filter<=11)y=Math.tanh(y*1.2)
                }
              }
            }else if(kind===2){
              s.ring[state.index]=safe(x+fb*s.last)
              y=0
              for(let j=0;j<voices;j++){
                const lag=delay+depth*(1+Math.sin(state.phase+j*2.39996+ch*spread*Math.PI/2))
                const at=(state.index+size-lag)%size,ix=Math.floor(at)
                y+=s.ring[ix]!+(at-ix)*(s.ring[(ix+1)%size]! - s.ring[ix]!)
              }
              y/=voices
              s.bass+=shadeFreq*(y-s.bass)
              y+=shade<0?(y-s.bass)*shade:-s.bass*shade
              s.last=y
            }else{
              s.bass+=cabLow*(x-s.bass)
              const tap=s.ring[(state.index+size-reflection)%size]!
              y=Math.tanh((x-s.bass)*1.55+tap*(cab%2?.33:-.28))
              s.ring[state.index]=y
              s.treble+=cabHigh*(y-s.treble)
              s.last+=cabHigh*(s.treble-s.last)
              y=s.last-.15*tap
            }
            work[inner]=y
          }
          bus[ch]=safe(stages?down(s.z,factor,stages):work[0]!)
        }
        const sepOut=kind===3?outWidth:0
        for(let ch=0;ch<2;ch++){
          const x=ch?right:left,s=state.sides[ch]!,ix=(position+i)%4
          const y=bus[ch]!+(bus[1-ch]! - bus[ch]!)*.5*sepOut
          output[ch]![i]=safe(out*((1-mix)*(hq?s.dry[ix]!:x)+mix*(hq&&!stages?s.wet[ix]!:y)))
          if(hq){s.wet[ix]=y;s.dry[ix]=x}
        }
        if(kind>=2||kind===1&&(filter===13||filter===14))state.index=(state.index+1)%size
        if(kind===2)state.phase=(state.phase+speed)%(2*Math.PI)
      }
    }
    const soft=!!p('clip')
    for(let ch=0;ch<2;ch++){
      const x=input[ch]??input[0],line=dryLine[ch]!,y=output[ch]!,d=dry?.[ch]
      for(let i=0;i<n;i++){
        const at=(position+i)&15
        if(d)d[i]=ahead?line[(at+16-ahead)&15]!:x?.[i]??0
        line[at]=x?.[i]??0
        if(soft&&Math.abs(y[i]!)>.84)y[i]=Math.sign(y[i]!)*(1-.16*Math.exp((.84-Math.abs(y[i]!))/.16))
      }
    }
    position=(position+n)&15
  }
}
