import { useState, type ReactNode } from 'react'
import { settings, controls, type Control } from './fx'
import { defaultMap } from './fxStudioAudio'
import { delay3Scale, echoSeconds } from './fxStudioDelay'
import { chorusGeometry } from './fxStudioDsp'
import { differenceOutputs } from './mixerReturns'
import { bankGain, bankHz, makeStudioFilter } from './fxStudioBanks'
import { compressorCutoff } from './fxStudioComp'
import { CompPanel } from './fxCompPanel'
import { VoiceInputs,VoiceKeyboard } from './fxVoicePanel'
import { voiceHz } from './fxVoiceBands'
import { makeBlood, makeTransient, makeSpreader, bypassHz } from './fxStudioColor'
import { maxBands, pitchNotes, type StudioType } from './fxStudio'
import { PitchPanel } from './fxPitchPanel'
import { WaveMap } from './fxShapePanel'
import { GrossPanel } from './fxGrossPanel'
import { DynamicsBanks, DynamicsScope } from './fxDynamicsPanel'
import { clamp, uid, type Effect } from './model'
import { drag } from './controls'
import { padModes,voiceMaps,voiceLabels } from './fxStudio'
import { padBeats } from './fxStudioPad'
import { graphicMap,graphicKey,graphicModes,bandHz } from './fxStudioGraphic'
import { luxeGain,luxeTime,luxeDecay } from './fxStudioLuxe'
import { flangeTime,flangeRate,vintageDelay,vintageRate } from './fxStudioMod'
import { splitGain,splitHz,splitDelay } from './fxStudioSplit'
import { classicTempo,phaserRate,shiftHz } from './fxStudioClassic'
import { Analyzer } from './fxAnalyzerPanel'
import { DbMeter } from './fxMeter'
import { chainRow,chainTypes } from './fxStudioChain'
import { pedalLabels,pedalNames,phaseHz,phaseRate } from './fxStudioPedals'
import { loopRate } from './fxStudioLoop'
import { LoopDisplay,RecordDeck,type DeckProps } from './fxStudioLoopPanel'
import { bassCut,bassGain,punchTime,squeezeStep } from './fxStudioMaster'
import './fxStudio.css'

type Props=DeckProps & {
  type:StudioType;fx:Effect;patch:(values:Partial<Effect>,group?:string)=>void;bpm:number
  parameter:(key:string,spec:Control,off?:boolean)=>ReactNode;wet:Control
}
export const studioSize:Record<StudioType,[number,number]>={
  delay3:[720,416],stereoshaper:[606,296],flangus:[635,298],delaybank:[746,442],
  maximus:[823,500],pitcher:[690,471],grossbeat:[914,568],lovephilter:[803,506],
  filter:[624,292],fastlp:[410,277],center:[386,188],
  blood:[610,302],spreader:[474,316],transient:[588,352],multicomp:[1026,261],
  vocoder:[785,488],vocodex:[818,562],effector:[741,440],
  equo:[794,458],luxeverb:[773,454],
  flanger:[682,357],vintagechorus:[757,364],hyperchorus:[732,368],splitter:[760,432],
  delay1:[670,294],flsend:[488,263],mute2:[406,263],bassboost:[409,288],flphaser:[629,355],frequencys:[671,387],
  spectroman:[643,443],wavecandy:[643,443],dbmeter:[360,438],
  pitchshift:[736,449],
  distructor:[808,302],emphasis:[715,398],lowlifter:[751,420],squeeze:[643,396],
  hardcore:[837,436],vintagephaser:[757,456],
  transporter:[736,426],emphasizer:[566,282],scratcher:[714,464],
}
type Read=(key:string)=>number
const db=(x:number)=>x?(20*Math.log10(Math.abs(x))).toFixed(1)+' dB':'−∞ dB'
const percent=(x:number)=>Math.round(x*100)+'%'
const ms=(x:number)=>x>=1000?(x/1000).toFixed(2)+' s':+x.toFixed(x<10?2:1)+' ms'
const hz=(x:number)=>x>=1000?+(x/1000).toFixed(2)+' kHz':Math.round(x)+' Hz'
const fader=(x:number)=>db((11**(Math.abs(x)/128)-1)/10)
const offset=(x:number,scale:number)=>Math.sign(x)*.5*(1001**(Math.abs(x)/scale)-1)
function unit(type:StudioType,key:string,spec:Control,p:Read,bpm:number){
  if(key==='trim'||key==='mix'||spec.choices)return spec
  const display=(x:number)=>{
    switch(type){
      case 'scratcher':
        if(key==='level')return db(x/.78)
        if(key==='pan')return percent(2*x-1)
        if(key==='speed')return +(4*(x-.5)).toFixed(2)+'×'
        break
      case 'transporter':
        if(key==='minimum')return p('mode')===3?loopRate[Math.min(12,Math.round(x))]!:ms(12*1.51**Math.min(x,12))
        if(key==='trigger')return x?loopRate[clamp(Math.round(x)-1,0,12)]!:'Off'
        if(key==='dry'||key==='loopA'||key==='loopB')return db((11**(x/12800)-1)/10)
        if(key==='ratio')return +(x/500).toFixed(2)+'×'
        if(key==='bounce')return percent(x/512-1)
        if(key==='spread')return x<512?+((1-x/512)*10).toFixed(2)+' Hz':percent(x/512-1)
        if(key==='sidechain'||key==='sendOut')return x?'Send '+Math.round(x):'Off'
        break
      case 'emphasizer':
        if(key==='input')return +(x*.0024).toFixed(1)+' dB'
        break
      case 'hardcore':
        if(key==='input'||key==='output')return +((x-.5)*48).toFixed(1)+' dB'
        if(key.startsWith('eq'))return +((x-.5)*72).toFixed(1)+' dB'
        if(key.endsWith('A')&&p(key.slice(0,2)+'Kind')===6)return ms(Math.max(.1,x)*994)
        break
      case 'vintagephaser':
        if(key==='min'||key==='max'||key==='frequency')return hz(phaseHz(x))
        if(['inputHP','feedbackHP','shelf','hp'].includes(key))return hz(x/100)
        if(key==='lp')return hz(21000*2**(-x/155000))
        if(key==='lowRate'||key==='highRate')return +(x/(key==='lowRate'?1000:10000)).toFixed(3)+' Hz'
        if(key==='phase'||key==='stereo')return Math.round(x*.06)+'°'
        if(key==='speed')return +phaseRate(k=>k==='speed'?x:p(k),bpm).toFixed(3)+' Hz'
        if(key==='time')return p('echoSync')?+(x/192).toFixed(3)+' bt':ms(x*1000/768)
        if(key==='color')return +(x/250).toFixed(1)+' dB'
        if(key==='pan')return percent(x/3000-1)
        break
      case 'distructor':
        if(/(Input|Output)$/.test(key))return db(x/5000)
        if(key.endsWith('Cut'))return hz(20*1000**(x/10000))
        if(key.endsWith('Cabinet')||key.endsWith('Threshold'))return '#'+Math.round(x)
        if(key.endsWith('Delay'))return ms(.12*x)
        if(key.endsWith('Speed'))return +(.035+5*(x/6000)**2).toFixed(2)+' Hz'
        break
      case 'lowlifter':
        if(key==='pre'||key==='high')return db(bassGain(x)/(key==='pre'?bassGain(5000):1))
        if(key==='low')return db(5**((x-5000)/5000))
        if(key==='cut'||key==='lowcut')return !x&&key==='lowcut'?'Off':hz(bassCut(x))
        break
      case 'emphasis':
        if(key==='input')return db(10**(x*.00012))
        if(key==='ceiling')return db((11**(x/10000)-1)/10)
        if(key==='character'||key==='envelope')return String(Math.round(x))
        break
      case 'squeeze':
        if(key==='gain')return db(x/127)
        if(key==='bits')return +(Math.max(1,1-Math.log2(squeezeStep(x)))).toFixed(1)+' bit'
        if(key==='impact'||key==='preserve')return !x&&key==='impact'?'Off':ms(punchTime(x,44100)/44.1)
        if(key==='cut')return hz(20*1000**(x/65536))
        break
      case 'pitchshift':
        if(key==='pitch'||key==='formant')return +(x/100).toFixed(2)+' st'
        if(key==='delay')return p('sync')?+(x/384).toFixed(3)+' bt':ms(1000*x/768)
        if(key==='duration')return ms(x/100)
        if(key==='density')return +(x/100).toFixed(2)+'×'
        break
      case 'wavecandy':case 'spectroman':
        if(key==='amp')return db(2**((x-64)/16))
        if(key==='scale')return percent(x/64)
        if(key==='uiSpeed')return percent(x/100)
        break
      case 'delay1':
        if(key==='speed')return x?classicTempo(x,bpm)+' BPM':'Auto'
        if(key==='steps')return x+' steps'
        if(key==='mode')return x<342?'Normal':x<683?'Inverted':'Ping pong'
        break
      case 'flphaser':
        if(key==='rate')return phaserRate(x,p('range')).toFixed(3)+' Hz'
        if(key==='stages')return String(Math.max(3,x+1))
        if(key==='stereo')return Math.round(x*360/1024)+'°'
        if(key==='range')return x>512?'0–10 Hz':'0–2 Hz'
        if(key==='gain')return db(x/2500)
        break
      case 'flsend':
        if(key==='sendBus')return x<0?'Off':'Send '+(x+1)
        if(key!=='pan')return fader(x/2)
        break
      case 'mute2':return key==='mute'?(x<512?'On':'Off'):x<342?'Left':x<683?'Both':'Right'
      case 'bassboost':
        if(key==='frequency')return hz(20+80*x/1024)
        return db(1+.5*(11**(x/1024)-1))
      case 'frequencys':
        if(key==='sidechain')return x?'Send '+x:'Off'
        if(key==='offset'||key==='phase')return Math.round(.036*(x-5000))+'°'
        if(key==='left'||key==='right')return percent(x/5000-1)
        if(key==='frequency'){
          const f=shiftHz(x,p('range'),bpm)
          return Math.abs(f)>999?(f/1000).toFixed(2)+' kHz':+f.toFixed(3)+' Hz'
        }
        break
      case 'flanger':
        if(key==='delay'||key==='depth')return ms(flangeTime(x/spec.max)*1000)
        if(key==='phase')return x+'°'
        if(key==='rate')return flangeRate(x/5000).toFixed(3)+' Hz'
        if(key.startsWith('invert'))return x>=512?'On':'Off'
        if(key==='dry'||key==='wet'||key==='cross')return db(x/5000)
        break
      case 'vintagechorus':
        if(key==='time1'||key==='time2')return ms(vintageDelay(x)*1000)
        if(key==='phase'||key==='start')return Math.round(x*.06)+'°'
        if(key==='speed')return p('sync')?+(x/384).toFixed(2)+' bt':vintageRate(x).toFixed(3)+' Hz'
        if(key==='gain')return (x/500).toFixed(1)+' dB'
        if(key==='highpass')return hz(10+160*(x/6000)**2)
        break
      case 'hyperchorus':
        if(key==='high'||key==='low')return hz(x)
        if(key==='rate')return (.04+3.2*(x/1000)**2).toFixed(2)+' Hz'
        if(key==='panRate')return (.025+3.4*(x/1000)**2).toFixed(2)+' Hz'
        break
      case 'splitter':
        if(key.endsWith('Out'))return x?'Send '+x:'Off'
        if(key.endsWith('Split'))return hz(splitHz(x))
        if(spec.max===1800)return db(splitGain(x))
        break
      case 'equo':
        if(key==='shift')return +(x/400).toFixed(2)+' bands'
        if(key==='morph')return 'Bank '+(1+x/1000).toFixed(2)
        if(key==='volume')return fader(x)
        if(key==='sendBus')return x<0?'Off':'Send '+(x+1)
        if(key==='width')return (x/100).toFixed(2)
        break
      case 'luxeverb':
        if(spec.max===1400)return db(luxeGain(x))
        if(key==='decay')return ms(luxeDecay(x)*1000)
        if(key==='shift')return (x/10).toFixed(1)+' st'
        if(key==='pitch1'||key==='pitch2')return x+' st'
        if(key==='rate')return +(.04+5*(x/1000)**2).toFixed(2)+' Hz'
        if(key==='threshold'||key==='peakGain')return (x/100).toFixed(1)+' dB'
        if(key==='peakQ')return (x/1000).toFixed(2)
        if(key==='width')return x+'%'
        if(key==='attack'||key==='release'||key==='smooth')return ms((key==='attack'?200:key==='release'?2000:100)*(x/1000)**2)
        if(key==='sidechain')return x?'Send '+x:'Main'
        if(key==='pre'||key.startsWith('delay'))return ms(luxeTime(x)*1000)
        if(spec.max===1536)return +(x/192).toFixed(3)+' bt'
        if(spec.min===20)return hz(x)
        if(spec.max===2000)return percent(x/1000)
        break
      case 'effector':
        if(key==='sync')return padBeats(x)+' bt'
        if(key==='speed')return '×'+(16**x).toFixed(1)
        if(key==='input')return db(x*x)
        if(key==='output')return (48*(x-.5)).toFixed(1)+' dB'
        if(key.endsWith('Depth'))return percent(x*2-1)
        break
      case 'vocoder':
      case 'vocodex':
        if(key==='carrierBus'||key==='modBus')return x<0?'Synth':x?'Send '+x:'Main'
        if(type==='vocodex'&&key==='detune')return Math.round(1.2*Math.min(1000,x))+' ct'
        if(key==='shift')return x+' ct'
        if(type==='vocodex'&&key==='wet')return db((7**(x/1000)-1)/6)
        if(type==='vocodex'&&key==='stretch')return '×'+(2**((x-2000)*.001)).toFixed(2)
        if(type==='vocodex'&&key==='spread')return percent(x/128)
        if(type==='vocodex'&&key==='flat')return percent(x*.01)
        if(key==='minimum'||key==='maximum')return hz(65*210**(x/128))
        if(key==='attack'||key==='release'||key==='holdTime')return ms(type==='vocoder'?x:2*(501**(x/10000)-1))
        if(key.endsWith('Cut'))return (key==='carCut'?x===65536:x===0)?'Open':hz(40*375**(x/65536))
        if(spec.max===160)return fader(x)
        if(spec.max===16000)return fader(x/100)
        if(key.startsWith('note'))return pitchNotes[Math.round(x)%12]!+(Math.floor(x/12)-1)
        if(spec.max<=128)return String(x)
        break
      case 'transient':
        if(key==='split')return hz(5+995*(x/160)**2)
        if(key==='gain')return ((x/80-1)*9).toFixed(1)+' dB'
        if(key!=='drive')return percent(x/80-1)
        break
      case 'blood':
        if(key==='postGain')return db((x/10000)**2)
        break
      case 'spreader':
        if(key==='lowBypass')return hz(bypassHz(x))
        break
      case 'multicomp':
        if(key==='output')return db(4**(x/65536)-1)
        if(key.endsWith('Gain'))return db(8**(x/65536)-1).replace(/^-0\.0 /,'0.0 ')
        if(key.endsWith('Threshold'))return ((x/65536-1)*60).toFixed(1)+' dB'
        if(key.endsWith('Ratio'))return x>=65536?'∞:1':+(1/(1-x/65536)).toFixed(2)+':1'
        if(/(Attack|Release)$/.test(key))return ms(x*.1)
        if(!key.endsWith('Knee'))return hz(compressorCutoff(x))
        break
      case 'maximus':
        if(/Attack$|Sustain$|Release2?$|^ahead/.test(key))return ms(2*(501**(x/10000)-1))
        if(/Pre$|Post$|Ceiling$/.test(key))return db((7**(x/1000)-1)/6)
        if(key==='lowCut')return x<0?'Off':hz(4*2**(x/16384))
        if(key.endsWith('Split'))return hz(30*(16000/30)**(x/65536))
        if(key.endsWith('Curve'))return String(Math.round(x))
        break
      case 'delay3':
        if(key==='time')return p('sync')?+(Math.max(1,x)/192).toFixed(3)+' bt':ms(echoSeconds(x,false,bpm)*1000)
        if(key==='offset')return percent(x/3000-1)
        if(key==='feedback')return percent(1.25*x/6000)
        if(key==='rate')return +delay3Scale().speed(x).toFixed(2)+' Hz'
        if(key==='bits')return x===6000?'Off':+delay3Scale().bits(x).toFixed(1)+' bit'
        if(key==='sampleRate')return x===60000?'Off':hz(delay3Scale().crush(x))
        if(key==='level')return db(delay3Scale().drive(x))
        if(key==='cutoff')return p('filter')===3?'Off':hz(delay3Scale().hz(x/6000,p('filter')))
        if(key==='tone')return x===0?'Off':x>0?'HP '+hz(delay3Scale().hz(x/3000,1)):'LP '+hz(delay3Scale().hz(1+x/3000,0))
        if(key==='wet'||key==='dry'||key==='input')return db(x/6000)
        break
      case 'pitcher':
        if(key==='hertz')return (440*2**((2*x-1)/12)).toFixed(1)+' Hz'
        if(key==='speed')return ms(.35+342*(1-x)**3)
        if(key.startsWith('pan'))return Math.abs(x-.5)<.005?'Center':percent(Math.abs(x*2-1))+(x<.5?' L':' R')
        if(key==='formant')return x>=.5?'On':'Off'
        if(key==='amount')return x===1?'Mix':x===0?'Replace':percent(x)
        if(key==='fine')return Math.round(200*x-100)+' ct'
        if(key==='gender')return percent(x*2-1)
        break
      case 'grossbeat':
        if(key==='attack'||key==='release')return ms((key==='attack'?1:2)*(501**(x/10000)-1))
        break
      case 'delaybank':
        if(key.endsWith('time'))return p(key.slice(0,5)+'sync')?+(x/1920).toFixed(3)+' bt':ms(1000*x/3840)
        if(key.endsWith('offset'))return ms(offset(x,512))
        if(/cut$/i.test(key)){
          const mode=p(key.slice(0,5)+(key.endsWith('fbCut')?'fbType':'type'))
          return mode?hz(bankHz(x,mode)):'Off'
        }
        if(/gain$/i.test(key))return db(bankGain(x))
        if(key.endsWith('grain'))return x?+(x/256).toFixed(2)+'×':'Off'
        if(key.endsWith('fbLevel'))return percent(x/128)
        if(spec.max===160)return (x<0?'↕ ':'')+fader(x)
        break
      case 'lovephilter':
        if(spec.max===160)return (x<0?'↕ ':'')+fader(x)
        if(key==='followerAttack'||key==='followerRelease')return ms(1000*(81**(x/16384)-1)/367)
        if(key.includes('Length')||key.endsWith('Period'))return +Math.max(1/16,x).toFixed(3)+' bt'
        if(key.endsWith('Speed'))return +(16*Math.expm1(Math.log(10001)*x/65536)/10000*bpm/60).toFixed(3)+' Hz'
        if(key.endsWith('Low')){
          const filter=p(key.slice(0,2)+'Type')
          if(filter===11)return percent(x/128)
          if(filter>=8)return db(2**((x-64)*6/64))
          return fader(x)
        }
        if(key.endsWith('Band')||key.endsWith('High'))return fader(x)
        if(key.endsWith('Amp'))return percent(x/128)
        break
      case 'flangus':
        if(key==='order')return String(Math.round(x))
        if(key==='delay')return ms(Math.max(.18,10*(11**(x/128)-1)))
        if(key==='depth')return ms(20/44.1+(50-20/44.1)*(11**(x/1024)-1)/10)
        if(key==='speed'){
          const curve=chorusGeometry(44100)
          curve.tune(p)
          return +(curve.deltas[0]!*44100).toFixed(3)+' Hz'
        }
        if(key==='wet'||key==='dry')return (x<0?'↕ ':'')+fader(x)
        break
      case 'stereoshaper':
        if(key==='delay')return ms(offset(x,4096))
        if(key==='phase')return !x?'Off':(x<0?'L ':'R ')+hz(10+21990*(5001**(1-Math.abs(x)/4096)-1)/5000)
        if(spec.max===25600)return percent(Math.sign(x)*(3**(Math.abs(x)/12800)-1)*.5)
        break
    }
    return percent(x/spec.max)
  }
  return {...spec,display}
}

function Tabs({names,active,set,on}:{names:string[];active:number;set:(i:number)=>void;on?:(i:number)=>boolean}){
  return <div className="dw-studio-tabs">
    {names.map((name,i)=><button type="button" key={i} aria-pressed={active===i} onClick={()=>set(i)}>
      {on&&<i className={on(i)?'on':''}/>}{name}
    </button>)}
  </div>
}

function StudioPlot({p,type,bpm,bank}:{p:Read;type:StudioType;bpm:number;bank:number}){
  const left='#a6e1bd',right='#89bdf1'
  let caption='',legend='',out:ReactNode
  if(type==='vintagephaser'){
    const cycles=clamp(phaseRate(p,bpm)*4,1,7)
    caption=p('manual')?'Fixed frequency':'Sweep ·  L / R'
    legend=p('manual')?hz(phaseHz(p('frequency'))):hz(phaseHz(p('min')))+' → '+hz(phaseHz(p('max')))
    out=[left,right].map((stroke,ch)=>{
      const path=Array.from({length:300},(_,i)=>{
        const t=(i/299*cycles+.25+(ch*p('stereo')+(p('sync')?p('phase'):0))/6000)%1
        let v=p('shape')?.5-.5*Math.cos(t*Math.PI*2):1-Math.abs(t*2-1)
        v=1-(1-v)**(1+p('tension')/1000)
        const n=p('manual')?p('frequency'):p('min')+(p('max')-p('min'))*v
        return (i?'L':'M')+i*600/299+' '+(136-132*n/2048000)
      }).join('')
      return <path key={ch} d={path} fill="none" strokeWidth={ch?2:3} stroke={stroke} strokeDasharray={ch?'6 4':undefined}/>
    })
  }else if(type==='lowlifter'){
    const cutoff=bassCut(p('cut')),low=5**((p('low')-5000)/5000)*p('lowOn')
    const high=bassGain(p('high'))*p('highOn')
    caption='Band levels'
    legend=hz(cutoff)+' crossover'
    out=[left,right].map((stroke,hi)=>{
      const path=Array.from({length:241},(_,i)=>{
        const ratio=(10*200**(i/240)/cutoff)**4
        const value=(hi?high*ratio:low)/(1+ratio)
        return (i?'L':'M')+(i*2.5)+' '+clamp(56-37*Math.log10(value+1e-6),4,138)
      }).join('')
      return <path key={hi} d={path} fill="none" strokeWidth="3" stroke={stroke}/>
    })
  }else if(type==='squeeze'){
    const step=squeezeStep(p('bits'))
    caption='Squarize'
    legend=percent(p('blend')/128)+' wet'
    out=<path d={Array.from({length:600},(_,i)=>{
      const x=i/300-1
      return (i?'L':'M')+i+' '+(70-58*Math.round(x/step)*step)
    }).join('')} stroke={left} strokeWidth="2" fill="none"/>
  }else if(type==='emphasis'){
    const gain=10**(p('input')*.00012),limit=(11**(p('ceiling')/10000)-1)/10
    caption='Input / ceiling'
    legend=db(limit)
    out=<><path d="M0 140L600 4" stroke={right} opacity=".5" strokeDasharray="5 3"/>
      <path d={'M0 140L'+Math.min(600,600/gain)+' '+(140-136*limit*Math.min(1,gain))+'H600'}
        stroke={left} strokeWidth="3" fill="none"/></>
  }else if(type==='mute2'||type==='flsend'){
    const send=type==='flsend'
    const gain=(v:number)=>(11**(v/256)-1)/10
    const level=send?gain(p('volume')):0,pan=send?p('pan')/256:0
    caption=send?'Parallel send':'Main output'
    legend=send?p('sendBus')>=0?'Send '+(p('sendBus')+1):'No target':p('mute')<512?'Muted':'Open'
    out=[left,right].map((fill,c)=>{
      const active=send||p('mute')>=512||(c?p('channel')<342:p('channel')>=683)
      const g=send?level*Math.min(1,1+(c?pan:-pan)):active?1:0
      return <g key={c} transform={'translate(24 '+(60+42*c)+')'}>
        <text fill={fill} y="19" fontSize="25" fontWeight="700">{c?'R':'L'}</text>
        {Array.from({length:32},(_,i)=><rect key={i} x={38+16*i} width="13" height="21" rx="2"
          fill={send&&i>=28?'#f3c58c':fill} opacity={i<(send?28*Math.sqrt(g):32*g)?.86:.12}/>)}
      </g>
    })
  }else if(type==='delay1'){
    const time=p('steps')*15/classicTempo(p('speed'),bpm)
    caption=p('mode')>=683?'Bouncing echoes':p('mode')>=342?'Inverted echoes':'Echoes'
    legend=ms(time*1000)
    out=Array.from({length:16},(_,i)=>{
      const h=112*p('input')/1024*(.99*p('feedback')/1024)**i
      return <rect key={i} x={18+37*i} y={139-h} width={13} height={h}
        rx={2} fill={(p('mode')>=683?i%2===0:p('mode')>=342)?right:left}/>
    })
  }else if(type==='bassboost'){
    const center=20+80*p('frequency')/1024,g=.5*(11**(p('amount')/1024)-1)
    caption='Bass response · 10–500 Hz'
    legend=hz(center)+' · '+db(1+g)
    const path=Array.from({length:301},(_,i)=>{
      const f=10*50**(i/300)/center,r=f*f
      const gain=Math.hypot(1+g*(1-r)/(1+r)**2,2*g*f/(1+r)**2)
      return (i?'L':'M')+i*2+' '+(114-105*Math.log(gain)/Math.log(6)).toFixed(2)
    }).join('')
    out=<><path d="M0 114H600" stroke="#9db6cd" strokeOpacity=".5" strokeDasharray="3 4"/>
      <path d={path+'V140H0Z'} fill={left} opacity=".14"/><path d={path} fill="none" stroke={left} strokeWidth="2.5"/></>
  }else if(type==='flphaser'||type==='frequencys'){
    const phase=type==='flphaser'
    const rate=phase?phaserRate(p('rate'),p('range')):shiftHz(p('frequency'),p('range'),bpm)
    caption=phase?'Stereo sweep':p('mode')===2?'Ring modulation':'Sidebands'
    legend=+rate.toFixed(3)+' Hz'
    out=[left,right].map((stroke,c)=>{
      const off=phase?c*p('stereo')/1024:(c*(p('phase')-5000)+p('offset')-5000)/10000
      const amount=phase?1:p(c&&!p('link')?'right':'left')/5000-1
      const path=Array.from({length:451},(_,i)=>{
        const s=Math.sin(2*Math.PI*(i/450*clamp(Math.abs(rate),1,16)+off))
        const u=phase?(p('low')+(p('high')-p('low'))*(s+1)/2)/1000:(1+amount*s)/2
        return (i?'L':'M')+(i*4/3).toFixed(2)+' '+(phase?132-105*u:76+58*c-48*u).toFixed(2)
      }).join('')
      return <path key={c} d={path} fill="none" stroke={stroke} strokeOpacity=".84" strokeWidth="2.3"/>
    })
  }else if(type==='flanger'||type==='vintagechorus'){
    const vintage=type==='vintagechorus'
    const locked=vintage&&p('mode')!==2
    const a=vintage?vintageDelay(locked?536:p('time1')):flangeTime(p('delay')/1024)
    const b=vintage?vintageDelay(locked?3081:p('time2')):a+flangeTime(p('depth')/5000)
    const offset=vintage?locked?.5:p('phase')/6000:p('phase')/360
    const shape=vintage?locked||!p('wave')?1:0:p('shape')/1024
    const rate=vintage?locked?vintageRate(p('mode')?60103:49095):
      p('sync')?bpm*384/(60*p('speed')):vintageRate(p('speed')):flangeRate(p('rate')/5000)
    caption='Delay sweep · '+ms(a*1000)+' – '+ms(b*1000)
    legend=rate.toFixed(3)+' Hz'
    out=[left,right].map((stroke,ch)=>{
      const path=Array.from({length:301},(_,i)=>{
        const s=Math.sin(2*Math.PI*(i/150+ch*offset))
        const wave=s+shape*(Math.asin(s)*2/Math.PI-s)
        const y=a+(b-a)*(1+wave)*.5
        return (i?'L':'M')+i*2+' '+(134-128*y/Math.max(.0001,a,b)).toFixed(1)
      }).join('')
      return <path key={ch} d={path} fill="none" stroke={stroke} strokeWidth="2.5" strokeOpacity=".85"/>
    })
  }else if(type==='splitter'){
    const three=p('three'),send=bank===1
    const low=splitHz(p('lowSplit')),high=Math.max(low,splitHz(p('highSplit')))
    const label=hz(low)+(three?' · '+hz(high):'')
    caption=send?'Send levels · '+label:'Main levels · '+label
    legend=p('linear')?'Linear · '+splitDelay(p('precision'))+' frames':'Natural phase'
    const response=(f:number,c:number,order:number)=>{
      const n=[1,2,3,4,6,8,12,16][order]!
      const v=f/c
      return n%2?1/Math.sqrt(1+v**(2*n)):1/(1+v**n)
    }
    out=['low','mid','high'].map((key,i)=>{
      if(!three&&i===1)return null
      const stroke=[left,'#f3c58c',right][i]
      const mute=p('flags')&(1<<(i+(send?0:3)))
      const gain=splitGain(p(key+(send?'Send':'Gain')))
      const path=Array.from({length:201},(_,j)=>{
        const f=30*(16000/30)**(j/200)
        const top=three?response(f,high,p('highSlope')):1
        const bass=response(f,low,p('lowSlope'))
        const amp=i===0?bass*top:i===1?(1-bass)*top:1-(three?top:bass)
        return (j?'L':'M')+j*3+' '+clamp(49-50*Math.log10(gain*amp),0,140).toFixed(1)
      }).join('')
      return <g key={key} opacity={mute?.24:1}>
        <path d={path+'V140H0Z'} fill={stroke} opacity=".16"/>
        <path d={path} fill="none" stroke={stroke} strokeWidth="2"/>
      </g>
    })
  }else if(type==='luxeverb'){
    const pre=p('preSync')?Math.min(2,p('preTime')*60/(192*bpm)):luxeTime(p('pre'))
    const time=luxeDecay(p('decay')),duration=(pre+time)*1.14
    caption='Pre delay '+ms(pre*1000)+'   ·   Decay '+ms(time*1000)
    legend=p('freeze')?'Hold':ms(duration*1000)
    out=<>
      <path d={'M'+(600*pre/duration)+' 0V140'} stroke="#f6ce85" strokeDasharray="3 2"/>
      {[left,right].map((stroke,n)=>{
        let path='M0 140'
        for(let i=0;i<=480;i++){
          const t=duration*i/480-pre
          const tail=p('freeze')?1:1-t/time*(n?1.85-.85*p('brightness')/1000:1)
          const diffuse=1-(.54-.004*p('diffusion'))*Math.abs(Math.sin(i*1024.47+n)*Math.cos(i*9.25))
          const level=t<0?0:Math.max(0,tail)*diffuse*(1-Math.exp(-t/(.003+p('size')*.0004)))
          path+='L'+(i*1.25)+' '+(140-128*level).toFixed(2)
        }
        return <path key={n} d={path+'V140Z'} fill={stroke} fillOpacity=".16" stroke={stroke} strokeWidth="1.2"/>
      })}
    </>
  }else if(type==='multicomp'){
    caption='20 Hz · Band levels'
    legend='20 kHz'
    out=['low','mid','high'].map((key,i)=>{
      const stroke=[left,'#f2c27e',right][i]
      const lower=i?compressorCutoff(p(i===1?'midLow':'highCut')):0
      const upper=i<2?compressorCutoff(p(i?'midHigh':'lowCut')):Infinity
      const amp=Math.max(.001,8**(p(key+'Gain')/65536)-1)
      let path=''
      for(let j=0;j<=200;j++){
        const freq=20*1000**(j/200)
        const magnitude=amp/Math.sqrt((1+(lower/freq)**8)*(1+(freq/upper)**8))
        path+=(j?'L':'M')+j*3+' '+clamp(53-50*Math.log10(magnitude),4,139).toFixed(2)
      }
      return <g key={key} opacity={p(key+'Mode')===1?.15:bank===i?1:.68}>
        <path d={path+'V140H0Z'} fill={stroke} opacity={bank===i?.22:.09}/>
        <path d={path} stroke={stroke} strokeWidth={bank===i?3:2} fill="none"/>
      </g>
    })
  }else if(type==='transient'||type==='blood'||type==='spreader'){
    // A reproducible preview signal makes the transfer visible before
    // transport starts. The preview and the worklet run the same DSP.
    const wide=type==='spreader',drums=type==='transient'
    const n=wide?1536:drums?4800:600
    const source=Float32Array.from({length:n},(_,i)=>{
      const phase=2*Math.PI*i
      return drums?.53*Math.exp(-i/1330)*Math.sin(phase/20):
        wide?.32*Math.sin(phase/28)+.18*Math.sin(phase/19):(i/n-.5)*2
    })
    const l=new Float32Array(n),r=new Float32Array(n)
    const run=wide?makeSpreader(44100,bypassHz):drums?makeTransient(44100):makeBlood(44100)
    run([source,source],[l,r],p,bpm,0)
    const line=(samples:Float32Array)=>{
      let path=''
      for(let i=0;i<n;i+=drums?4:1){
        const x=wide?300+230*(l[i]! - r[i]!):600*i/n
        const y=70-66*(wide?l[i]!+r[i]!:samples[i]!)
        path+=(i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1)
      }
      return path
    }
    caption=wide?'Stereo field · Mono test':drums?'Drum response':'Drive response'
    legend=wide?'Mid ↑     Side →':drums?'109 ms':'−1 to +1'
    out=<><path d="M0 70H600M300 0V140" stroke="#a2c4d56a"/>
      {!wide&&<path d={line(source)} fill="none" stroke={right} strokeWidth="2" opacity=".68"/>}
      <path d={line(l)} fill="none" stroke={left} strokeWidth={wide?1:2} opacity={wide?.45:1}/></>
  }else if(type==='filter'||type==='fastlp'){
    const run=makeStudioFilter(44100,type==='fastlp')
    const pulse=new Float32Array(1536),wave=new Float32Array(pulse.length)
    pulse[0]=.001
    run([pulse],[wave,new Float32Array(wave.length)],p,bpm,0)
    let path=''
    for(let i=0;i<=192;i++){
      const w=2*Math.PI*(20*1000**(i/192))/44100
      const cos=Math.cos(w),sin=Math.sin(w)
      let real=0,imag=0
      for(let j=wave.length-1;j>=0;j--){
        const next=real*cos-imag*sin+wave[j]!
        imag=real*sin+imag*cos
        real=next
      }
      const db=20*Math.log10(Math.max(1e-4,Math.hypot(real,imag)*1000))
      path+=(i?'L':'M')+i*600/192+' '+clamp(50-db*2,0,140).toFixed(2)
    }
    caption='20 Hz'
    legend='20 kHz'
    out=<><path d="M0 50H600" stroke="#a2c4d54d"/><path d={path+'V140H0Z'} fill={left} opacity=".11"/>
      <path d={path} fill="none" stroke={left} strokeWidth={2}/></>
  }else if(type==='stereoshaper'){
    const matrix=['ll','rl','lr','rr'].map(k=>Math.sign(p(k))*(3**(Math.abs(p(k))/12800)-1)*.5)
    caption='Input'
    legend='Output'
    out=<>{matrix.map((v,i)=>{
      const a=i%2?102:38,b=i>=2?102:38
      return <path key={i} d={'M36 '+a+' C286 '+a+' 314 '+b+' 564 '+b} fill="none"
        stroke={v<0?'#f19a9a':i%2?right:left} strokeWidth={v?1+Math.abs(v)*6:1}
        opacity={v?1:.32} strokeDasharray={v?undefined:'4 4'}/>
    })}{[17,583].map(x=>[38,102].map((y,i)=><g key={x+y}><circle cx={x} cy={y} r="12" fill={i?right:left}/>
      <text x={x} y={y+4} textAnchor="middle" fontSize="12" fontWeight="700" fill="#162533">{i?'R':'L'}</text></g>))}</>
  }else if(type==='delay3'&&bank===1){
    const scale=delay3Scale(),drive=scale.drive(p('level')),ceiling=scale.ceiling(p('level'))
    const sat=p('distortion'),knee=p('knee')/6000,asymmetry=p('asymmetry')/6000
    const resolution=p('bits')>=6000?0:2**scale.bits(p('bits'))
    caption=sat?'Saturation':'Limit · sustained level'
    legend=db(ceiling)+' ceiling'
    const path=Array.from({length:601},(_,i)=>{
      const x=i/300-1
      const y=sat?scale.saturate(x,drive,ceiling,knee,asymmetry):clamp(x,-ceiling,ceiling)
      const value=resolution?Math.trunc(y*resolution)/resolution:y
      return (i?'L':'M')+i+' '+(70-68*value).toFixed(2)
    }).join('')
    out=<><path d="M300 0V140M0 70H600M0 138L600 2" fill="none" stroke="#9ab9c569"/>
      <path d={path} stroke={left} fill="none" strokeWidth={2.5}/></>
  }else if(type==='delay3'&&bank===2){
    const scale=delay3Scale(),speed=scale.speed(p('rate'))
    const wow=(92.53/44.1)*(p('wow')/3000)**2/Math.sqrt(speed)
    const sweep=p('sweep')/12000
    const period=2/speed
    caption='Delay +'+ms(wow)+' to +'+ms(3*wow)
    legend='Cutoff +'+percent(sweep)+'   ·   '+ms(period*1000)
    out=[left,right].map((stroke,n)=>{
      const amp=n?sweep*2:Math.sqrt(wow/25)
      const path=Array.from({length:201},(_,i)=>{
        const v=amp*Math.sin(i*Math.PI/50)
        return (i?'L':'M')+i*3+' '+((n?104:36)-27*v).toFixed(2)
      }).join('')
      return <path key={n} d={path} stroke={stroke} strokeWidth={2.5} fill="none"/>
    })
  }else if(type==='flangus'){
    const curve=chorusGeometry(44100)
    const count=curve.tune(p)
    const duration=Math.min(44100*30,2/curve.deltas[0]!)
    const min=Math.min(...curve.offsets.slice(0,count),...curve.offsets.slice(9,9+count))
    const max=Math.max(...curve.offsets)+curve.widths[0]!
    caption='Left · Right   '+ms(min/44.1)+' – '+ms(max/44.1)
    legend=ms(duration/44.1)
    out=[left,right].map((stroke,n)=>Array.from({length:count},(_,i)=>{
      const k=9*n+i
      const path=Array.from({length:201},(_,j)=>{
        const v=curve.mod(j/200*duration*curve.deltas[k]!+curve.shifts[i]!)
        const x=curve.offsets[k]!+curve.widths[i]!*(n?1-v:v)
        return (j?'L':'M')+j*3+' '+(134-128*(x-min)/(max-min)).toFixed(2)
      }).join('')
      return <path key={i} d={path} opacity={1-.075*i} stroke={stroke} strokeWidth="1.6" fill="none"/>
    }))
  }else{
    const delay=type==='delay3'
    const levels=Array.from({length:delay?1:8},(_,i)=>{
      const prefix='bank'+i
      if(!delay&&!p(prefix+'on'))return null
      const time=delay?echoSeconds(p('time'),!!p('sync'),bpm):p(prefix+'time')*(p(prefix+'sync')?60/(1920*bpm):1/3840)
      const amount=delay?1.25*p('feedback')/6000:p(prefix+'fbLevel')/128
      return {time,amount,level:delay?p('wet')/6000:p(prefix+'out')/128*(p(prefix+'first')?1:amount)}
    })
    const duration=Math.max(240/bpm,...levels.map(v=>v?v.time*2:0))
    caption='Echoes'
    legend=ms(duration*1000)
    out=levels.map((v,i)=>v&&<g key={i} opacity={delay||i===bank?1:.55}>
      {Array.from({length:32},(_,j)=>{
        const x=600*(j+1)*v.time/duration
        const height=Math.min(130,Math.abs(v.level*v.amount**j)*113)
        return x<=600&&height>.5?<rect key={j} x={x} y={140-height} width={5} height={height} rx={1.5}
          fill={delay?p('model')===2&&j%2?right:left:i===bank?left:right}/>:null
      })}
    </g>)
  }
  return <div className="dw-studio-plot"><span>{caption}</span><span>{legend}</span>
    <svg viewBox="0 0 600 140" preserveAspectRatio="none" aria-hidden="true">{out}</svg></div>
}


export function StudioPanel({type,fx,parameter,patch,wet,bpm,...deck}:Props){
  const p=settings(fx)
  const specs:Record<string,Control>={...controls(type,fx.amount),mix:wet}
  const [bank,setBank]=useState(0)
  const [page,setPage]=useState(0)
  const [source,setSource]=useState(0)
  const [dest,setDest]=useState(0)
  const set=(values:Record<string,number>)=>patch({params:{...fx.params,...values}})
  const row=(keys:string,prefix='',extra='')=><div className="dw-fxp-row">
    {keys.split(' ').map(k=>prefix+k).concat(extra?extra.split(' '):[]).map(k=>parameter(k,unit(type,k,specs[k]!,p,bpm)))}
  </div>
  const plot=<StudioPlot type={type} bank={type==='splitter'||type==='delay3'?page:bank} p={p} bpm={bpm}/>
  const tabs=(names:string[])=> <Tabs names={names} active={page} set={setPage}/>
  const selectBank=(enable:string)=> <Tabs names={Array.from({length:8},(_,i)=>String(i+1))}
    active={bank} set={setBank} on={i=>!!p((type==='delaybank'?'bank':'b')+i+enable)}/>
  const map=(name:string,describe:(x:number,y:number)=>string)=>
    <WaveMap key={name} describe={describe} fx={{...fx,type:'waveshaper',params:{bipolar:0},curve:fx.maps?.[name]??defaultMap(type,name)}}
      patch={({curve},group)=>{if(curve)patch({maps:{...fx.maps,[name]:curve}},group)}}/>
  const clear=(name:string)=><button type="button" className="dw-studio-action"
    disabled={!fx.maps?.[name]} onClick={()=>{const maps={...fx.maps};delete maps[name];patch({maps})}}>Clear curve</button>
  switch(type){
    case 'scratcher':return <>
      <RecordDeck {...deck} fx={fx} patch={patch}/>
      {row('active hold mute position speed accel sensitivity pan level')}
      {row('smooth1 smooth2 smooth3 smooth4 trim mix')}
    </>
    case 'emphasizer':return <>
      <LoopDisplay fx={fx} patch={patch}/>
      {row('input intensity soft match bypass trim mix')}
    </>
    case 'transporter':return <>
      <LoopDisplay fx={fx} patch={patch}/>
      {tabs(['Loop','Bias','Routing'])}
      {page===0?row('mode minimum ratio trigger sensitivity spread bounce'):
       page===1?row('reverse shift up ignore deterministic skip'):
       row('sidechain sendOut source stereo clear look')}
      {row('dry loopA loopB bypass flush trim mix')}
    </>
    case 'hardcore':{
      const move=(i:number,j:number)=>{
        const values:Record<string,number>={}
        for(const key of ['Kind','On','A','B','C','D']){
          values['p'+i+key]=p('p'+j+key);values['p'+j+key]=p('p'+i+key)
        }
        set(values)
      }
      return <>
        {row('input eqOn eq0 eq1 eq2 eq3 eq4 eq5 eq6 eq7 output')}
        <div className="dw-pedalboard">{Array.from({length:5},(_,i)=>{
          const id='p'+i,k=p(id+'Kind'),enabled=p(id+'On')
          const label=pedalNames[k]!
          return <div key={id} className="dw-pedal" data-kind={k} data-active={!!enabled&&!!k}>
            <div className="dw-pedal-rail">
              <button aria-label={'Move pedal '+(i+1)+' left'} disabled={!i} onClick={()=>move(i,i-1)}>‹</button>
              {parameter(id+'Kind',specs[id+'Kind']!)}
              <button aria-label={'Move pedal '+(i+1)+' right'} disabled={i===4} onClick={()=>move(i,i+1)}>›</button>
            </div>
            {k?<div className="dw-pedal-dials">{pedalLabels[k]!.map((name,j)=>{
              const key=id+'ABCD'[j]
              return parameter(key,{...unit(type,key,specs[key]!,p,bpm),name})
            })}</div>:<span className="dw-pedal-empty">{i+1}</span>}
            <div className="dw-pedal-foot">
              <i aria-hidden="true"/>
              {k?parameter(id+'On',{...specs[id+'On']!,name:label+' '+(i+1),choices:['Bypassed','Active']}):<span>Empty</span>}
            </div>
          </div>
        })}</div>
        {row('cabinet trim mix')}
      </>
    }
    case 'vintagephaser':return <>
      {plot}
      {tabs(['Phaser','Echo','Advanced'])}
      {page===0?<>{row((p('manual')?'frequency':'min max')+' manual feedback hq')}
        {row('speed sync shape phase stereo tension')}</>:page===1?<>
        {row('echo echoMix pan time echoSync keep')}
        {row('decay hp lp')}</>:<>
        {row('engine drive invert color shelf inputHP feedbackHP')}
        {row('lowRate highRate scale pull')}</>}
      {row('mono noise gate blend trim mix')}
    </>
    case 'distructor':{
      const order=Array.from(new Set([0,1,2,3].map(i=>Math.round(p('order'+i))).concat([0,1,2,3])))
      const id='d'+order[bank],kind=p(id+'Kind'),drive=p(id+'Drive')
      const move=(i:number)=>{
        const next=order.slice()
        next[bank]=order[i]!;next[i]=order[bank]!
        set(Object.fromEntries(next.map((n,j)=>['order'+j,n])))
        setBank(i)
      }
      return <>
        <div className="dw-studio-bar">
          <Tabs names={order.map((key,i)=>(i+1)+' · '+chainTypes[p('d'+key+'Kind')])}
            active={bank} set={setBank} on={i=>!!p('d'+order[i]+'On')}/>
          <button className="dw-studio-action" disabled={!bank} onClick={()=>move(bank-1)}>Move left</button>
          <button className="dw-studio-action" disabled={bank===3} onClick={()=>move(bank+1)}>Move right</button>
        </div>
        {row('On Kind'+(kind===0?' Drive HQ Center':kind===1?' Filter HQ':''),id)}
        {row(chainRow(kind,drive),id)}
        {row('Input Blend Output',id,'clip trim mix')}
      </>
    }
    case 'squeeze':return <>
      {plot}
      {row('bits preserve impact link punch')}
      {row('filterOn filter cut res pre gain blend mix')}
    </>
    case 'lowlifter':return <>
      {plot}
      {row('active pre slope invert lookahead multiband diffuse depth')}
      {row('lowOn low cut high highOn lowcut blend mix')}
    </>
    case 'emphasis':return <>
      {plot}
      {row('mode character intensity envelope quality bypass')}
      {row('input ceiling link ms truePeak dc mix')}
    </>
    case 'pitchshift':{
      const music=!!p('algorithm')
      const second=music?'duration':'formant'
      const unit=music?13000:2400,low=music?2000:-1200
      return <>
        <div className="dw-studio-bar">
          <Tabs names={['Voice','Music']} active={p('algorithm')} set={algorithm=>set({algorithm})}/>
          <span>{music?'Overlap and scatter stereo grains':'Track a single voice and shift its formants'}</span>
        </div>
        <div className="dw-performance dw-hyper">
          <div className="dw-xy" aria-label={'Pitch · '+specs[second]!.name} onPointerDown={e=>{
            if(e.button!==0)return
            const area=e.currentTarget.getBoundingClientRect(),group=uid()
            const move=(dx:number,dy:number)=>{
              let pitch=Math.round(2400*clamp((e.clientX+dx-area.left)/area.width,0,1)-1200)
              if(e.shiftKey)pitch=100*Math.round(pitch/100)
              const y=low+Math.round(unit*clamp(1-(e.clientY+dy-area.top)/area.height,0,1))
              patch({params:{...fx.params,pitch,[second]:y}},group)
            }
            move(0,0);drag(e,move)
          }}>
            <span>Pitch · {specs[second]!.name}   (Shift to snap)</span>
            <svg viewBox="0 0 600 160" preserveAspectRatio="none">
              <path d="M300 0V160 M0 80H600" stroke="currentColor" opacity=".6" strokeDasharray="4 4"/>
              {Array.from({length:25},(_,j)=><path key={j} d={'M'+25*j+' 160v'+(j%12?'-7':'-18')} stroke="currentColor"/>)}
            </svg>
            <i style={{left:percent((p('pitch')+1200)/2400),top:percent(1-(p(second)-low)/unit)}}/>
          </div>
        </div>
        {music?row('pitch duration density jitter random'):row('pitch formant correction absolute analysis accurate')}
        {row('delayMode sync delay feedback blend trim mix')}
      </>
    }
    case 'dbmeter':return <DbMeter fx={fx}/>
    case 'spectroman':case 'wavecandy':return <>
      <div className="dw-studio-bar">
        <Tabs names={specs.view!.choices!} active={p('view')} set={view=>set({view})}/>
        <span>Signal at this slot</span>
      </div>
      <Analyzer fx={fx}/>
      {type==='spectroman'?row('amp scale uiSpeed stereo peaks windowing'):
        p('view')===1?row('amp scale stereo peaks windowing'):p('view')===0?row('amp scale stereo'):
          p('view')===2?row('amp stereo'):row('amp')}
    </>
    case 'bassboost':return <>{plot}{row('frequency amount trim mix')}</>
    case 'mute2':return <>
      {plot}
      <div className="dw-studio-bar">
        <Tabs names={['Left','Both','Right']} active={Math.min(2,Math.floor(p('channel')/341.5))}
          set={i=>set({channel:i*512})}/>
        <Tabs names={['Open','Muted']} active={p('mute')<512?1:0} set={i=>set({mute:i?0:1024})}/>
      </div>
      {row('mute channel trim mix')}
    </>
    case 'flsend':return <>
      {plot}
      <div className="dw-studio-bar"><span>Use a zero-level send to connect a destination insert.</span></div>
      {row('sendBus pan volume dry trim mix')}
    </>
    case 'delay1':return <>{plot}{row('input feedback cutoff speed steps mode trim mix')}</>
    case 'flphaser':return <>{plot}{row('rate range low high stereo stages')}{row('feedback blend gain trim mix')}</>
    case 'frequencys':return <>
      <div className="dw-studio-bar">
        <Tabs names={['Shift','HQ','Ring mod']} active={p('mode')} set={mode=>set({mode})}/>
        <Tabs names={['20 kHz','200 Hz','Tempo']} active={p('range')} set={range=>set({range})}/>
      </div>
      {plot}
      {p('mode')===2?row('frequency sidechain offset phase'):row('frequency left right link offset phase')}
      {row('feedback stereo blend trim mix')}
    </>
    case 'flanger':return <>
      {plot}{row('delay depth rate phase damp shape feed')}
      {row('invertFeed invertWet dry wet cross trim mix')}
    </>
    case 'vintagechorus':{
      const edit=p('mode')===2
      return <>
        <div className="dw-studio-bar">
          <Tabs names={['I','II','Edit']} active={p('mode')} set={mode=>{
            if(mode!==2){set({mode});return}
            if(!edit&&!p('time1'))set({mode,time1:536,time2:3081,speed:p('mode')?60103:49095})
            else if(!edit&&p('time1')===60&&p('speed')===80)set({mode,time1:536,time2:3081,speed:p('mode')?60103:49095})
            else set({mode})
          }}/>
          <span>{edit?'Custom delay and modulation':'Fixed chorus · Edit to adjust delays and LFO'}</span>
        </div>
        {plot}
        {edit&&row('time1 time2 feedback highpass wave speed sync phase start')}
        {row('mono invert noise gate gain blend trim mix')}
      </>
    }
    case 'hyperchorus':return <>
      <div className="dw-performance dw-hyper">
        {[['delay','feedback'],['mod','rate'],['pan','panRate']].map(([a,b])=>{
          const key=a!,second=b!
          const label=specs[key]!.name+' · '+specs[second]!.name
          return <div key={key} className="dw-xy" aria-label={label} onPointerDown={e=>{
            if(e.button!==0)return
            const box=e.currentTarget.getBoundingClientRect(),group=uid()
            const move=(dx:number,dy:number)=>patch({params:{...fx.params,
              [key]:Math.round(1000*clamp((e.clientX+dx-box.left)/box.width,0,1)),
              [second]:Math.round(1000*clamp(1-(e.clientY+dy-box.top)/box.height,0,1))}},group)
            move(0,0);drag(e,move)
          }}>
            <span>{label}</span>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={'M'+p(key)/10+' 0V100M0 '+(100-p(second)/10)+'H100'} stroke="currentColor" strokeWidth=".5"/>
            </svg>
            <i style={{left:p(key)/10+'%',top:100-p(second)/10+'%'}}/>
          </div>
        })}
      </div>
      {row('delay feedback mod rate pan panRate')}
      {row('lines low high phase blend trim mix')}
    </>
    case 'splitter':{
      const flags=p('flags'),three=p('three')
      const mute=(bits:number)=>set({flags:flags^bits})
      return <>
        <div className="dw-studio-bar">
          {tabs(['Main','Sends'])}
          <span>{page?'Outputs follow zero-level sends in track order':'Click to mute · Right-click to solo'}</span>
          <div className="dw-studio-tabs">
            {['Low','Mid','High'].map((name,i)=>{
              const bit=1<<(i+(page?0:3))
              const others=(page?7:56)^bit
              return <button type="button" key={i} aria-pressed={!(flags&bit)} disabled={i===1&&!three}
                onClick={()=>mute(bit)} onContextMenu={e=>{
                  e.preventDefault()
                  const mask=page?7:56
                  set({flags:(flags&~mask)|((flags&mask)===others?0:others)})
                }}><i className={flags&bit?'':'on'}/>{name}</button>
            })}
          </div>
        </div>
        {plot}
        {row(three?'three lowSplit lowSlope highSplit highSlope linear precision speed':'three lowSplit lowSlope linear precision speed')}
        {page?row(three?'lowSend lowOut midSend midOut highSend highOut trim mix':'lowSend lowOut highSend highOut trim mix'):
          row(three?'lowGain midGain highGain trim mix':'lowGain highGain trim mix')}
      </>
    }
    case 'luxeverb':{
      const pitch=p('pitchMode')
      return <>
        <div className="dw-studio-bar">{tabs(['Room','Modulation','Pitch','Envelope','EQ'])}
          <span>{hz(p('low'))} – {hz(p('high'))} · Width {p('width')}%</span></div>
        {plot}
        {page===0?row('low high preSync '+(p('preSync')?'preTime':'pre')+' decay size diffusion brightness character'):
          page===1?row('rate modDepth freeze hq size decay width'):
          page===2?pitch?row('pitchMode direct pitch1 amp1 sync1 '+(p('sync1')?'time1':'delay1')+' pitch2 amp2 sync2 '+(p('sync2')?'time2':'delay2')):
            row('pitchMode shift feedback feedbackSync '+(p('feedbackSync')?'feedbackTime':'delay')+' feedbackLow feedbackHigh feedbackMix'):
          page===3?row('detector threshold scale attack release offset smooth useKey sidechain detectorLow'):
            row('peakFreq peakGain peakQ width limiter')}
        {row('input dry wet trim mix')}
      </>
    }
    case 'equo':{
      const selected=bank===0?Math.round(p('morph')/1000)+1:bank-1
      const key=graphicKey(selected,dest),flag='state'+dest
      const states=fx.maps?.[flag]??graphicMap(()=>0),bars=fx.maps?.[key]??graphicMap(()=>1)
      const title=(i:number)=>hz(bandHz(i))
      const change=(i:number,y:number)=>patch({maps:{...fx.maps,[key]:bars.map((v,j)=>i===j?{...v,y:clamp(y,0,1)}:v)}})
      return <>
        <div className="dw-studio-bar">
          <Tabs names={['Follow','M','1','2','3','4','5','6','7','8']} active={bank} set={i=>{
            setBank(i)
            if(i>1)set({morph:(i-2)*1000})
          }}/>
          <Tabs names={graphicModes} active={dest} set={setDest}/>
          {clear(key)}
        </div>
        <div className="dw-graphic-wrap">
          <div className="dw-graphic" data-dest={dest} aria-label="31 frequency bands"
            onContextMenu={e=>{e.preventDefault();const rect=e.currentTarget.getBoundingClientRect()
              change(clamp(Math.floor((e.clientX-rect.left)*31/rect.width),0,30),.5)
            }}
            onPointerDown={e=>{
              if(e.button!==0)return
              const rect=e.currentTarget.getBoundingClientRect(),group=uid()
              let origin=-1,y0=0,points=bars
              const move=(dx:number,dy:number)=>{
                const i=clamp(Math.floor((e.clientX+dx-rect.left)*31/rect.width),0,30)
                const y=clamp(1-(e.clientY+dy-rect.top)/rect.height,0,1)
                if(origin<0){origin=i;y0=y}
                points=(e.shiftKey?bars:points).map((v,j)=>j<Math.min(origin,i)||j>Math.max(origin,i)?v:
                  {...v,y:clamp(origin===i?y:y0+(y-y0)*(j-origin)/(i-origin),0,1)})
                if(!e.shiftKey){origin=i;y0=y}
                patch({maps:{...fx.maps,[key]:points}},group)
              }
              move(0,0);drag(e,move)
            }}>
            {bars.map(({y},i)=><div key={i} role="slider" tabIndex={0} aria-label={title(i)} aria-valuenow={Math.round(y*100)}
              title={title(i)+' · '+(dest===1?percent(y*2-1):db((3**(2*y)-1)*.5))} data-state={states[i]!.y}
              onKeyDown={e=>{
                if(e.key==='ArrowUp'||e.key==='ArrowDown'||e.key==='Home'){
                  e.preventDefault();change(i,e.key==='Home'?.5:y+(e.key==='ArrowUp'?.01:-.01))
                }
              }}>
              <i style={{bottom:100*Math.min(y,.5)+'%',height:100*Math.abs(.5-y)+'%'}}/>
              <b style={{bottom:100*y+'%'}}/>
            </div>)}
          </div>
          <div className="dw-graphic-flags">
            {states.map(({y},i)=><button type="button" key={i} title={title(i)+' · '+['Normal','Off','Lock'][y*2]}
              data-state={y} onClick={()=>patch({maps:{...fx.maps,[flag]:states.map((v,j)=>i!==j?v:{...v,y:y>=1?0:y+.5})}})}>
              <i/>{i%3===0?<span>{+bandHz(i).toPrecision(2)}</span>:null}
            </button>)}
          </div>
        </div>
        <div className="dw-studio-bar"><span>{selected?'Bank '+selected:'Master'} · Shift-drag a line · Right-click to reset</span>
          <span>Send follows zero-level mixer sends in track order</span></div>
        {row('shift blend morph smooth width oversample add volume')}
        {row('sendBus sendOnly trim mix')}
      </>
    }
    case 'effector':{
      const index=Math.round(p('mode'))
      const labels=['Drive · Tone','Rate · Bits','Depth · Feedback','Depth · Feedback','Cutoff · Resonance',
        'Feedback · Tone','Decay · Reflections','Pan · Distance','Release · Floor','Cycle sets grain size',
        'Vowel · Throat size','Modulation frequency']
      const x=p('x'),y=p('y')
      const path=Array.from({length:81},(_,i)=>{
        const s=i/80
        const wave=p('shape')===1?2*s-1:p('shape')===2?(s>=.5?1:-1):Math.sin(2*Math.PI*s)
        return 100*s+','+(50-wave*44)
      }).join(' ')
      return <>
        <div className="dw-studio-bar">
          <Tabs names={padModes} active={index} set={mode=>set({mode})}/>
        </div>
        <div className="dw-performance">
          <div className="dw-xy" aria-label="XY performance pad" onPointerDown={e=>{
            if(e.button!==0)return
            const rect=e.currentTarget.getBoundingClientRect(),group=uid()
            let params={...fx.params}
            const move=(dx:number,dy:number)=>{
              params={...params,bypass:0,x:clamp((e.clientX+dx-rect.left)/rect.width,0,1),
                y:clamp(1-(e.clientY+dy-rect.top)/rect.height,0,1)}
              patch({params},group)
            }
            move(0,0)
            drag(e,move,()=>{if(p('bypass'))patch({params:{...params,bypass:1}},group)})
          }}>
            <span>{labels[index]}</span>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path d={'M'+100*x+' 0v100M0 '+100*(1-y)+'h100'} stroke="currentColor" strokeWidth=".3"/>
              <path d={'M'+(100*(x-p('xDepth')*2+1))+' '+(100*(1-y+p('yDepth')*2-1))+
                ' L'+(100*(x+p('xDepth')*2-1))+' '+(100*(1-y-p('yDepth')*2+1))}
                stroke="#96ccf6" strokeDasharray="1.2 1" strokeWidth=".7"/>
            </svg>
            <i style={{left:x*100+'%',top:(1-y)*100+'%'}}/>
          </div>
          <div className="dw-modulation">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polyline points={path} stroke="currentColor" fill="none" strokeWidth="2"/>
            </svg>
            {row('sync speed shape')}
            {row('xDepth yDepth')}
          </div>
        </div>
        {row('x y input output bypass blend trim mix')}
      </>
    }
    case 'vocoder':
    case 'vocodex':{
      const modern=type==='vocodex'
      const id=modern?voiceMaps[dest]!:'bandGain'
      const internal=p('carrierBus')<0
      return <>
        <div className="dw-studio-bar">
          {modern?<select aria-label="Band mapping" value={dest} onChange={e=>setDest(Number(e.target.value))}>
            {voiceLabels.map((label,i)=><option key={i} value={i}>{label}</option>)}</select>:<span>Band levels</span>}
          {clear(id)}
          {modern&&p('interlace')?<span>Left → Right</span>:
            <span>{p('modBus')>0?'Mod send '+p('modBus'):'Mod in'} → {internal?'Synth':p('carrierBus')>0?'Carrier send '+p('carrierBus'):'Carrier in'}</span>}
          {tabs(modern?['Bands','Envelope','Inputs']:['Bands','Inputs'])}
        </div>
        {modern?<div className="dw-studio-main">
          <VoiceInputs fx={fx} patch={patch} project={deck.mixer?.project} insert={deck.insert}/>
          {map(id,(x,y)=>id==='distribution'?'Band '+(1+Math.round(x*(p('bands')-1)))+' · '+hz(voiceHz(y)):
            id==='saturation'?percent(x)+' → '+percent(y):hz(voiceHz(x))+' · '+(
            id==='bandGain'||id==='bandPass'?db((9**y-1)*(id==='bandPass'?.0625:.5)):
            id==='pitchMap'?Math.round(2400*(y-.5))+' ct':
            id==='bandWidth'?'×'+(2**(4*(y-.5))).toFixed(2):
            ['bandHold','bandAttack','bandRelease'].includes(id)?'×'+(2**(6*(y-.5))).toFixed(2):percent(y)))}
        </div>:map(id,(x,y)=>'Band '+Math.max(1,Math.ceil(x*p('bands')))+' · '+percent(y))}
        {modern?page===0?row('bands width flat order stretch shift unison detune spread'):
          page===1?row('rms minTime freeze holdTime attack attackShape release releaseShape'):
          row('modCut carCut noise noiseCut uiOption3 uiOption4 contour uiOption2'):
          page===0?row('bands width minimum maximum invert scale shift attack release freeze'):
          row('modBus carrierBus swap analysis synthesis active')}
        {row(modern?'modDry carDry enhance wet trim mix':'modDry carDry wet trim mix')}
        {modern&&<VoiceKeyboard fx={fx} patch={patch}/>}
      </>
    }
    case 'transient':return <>{plot}{row('attack attackShape release releaseShape drive')}
      {row('split balance gain on trim mix')}</>
    case 'blood':return <>{plot}{row('preBand color preAmp x100 postFilter postGain trim mix')}</>
    case 'spreader':return <>{plot}{row('spread separation lowBypass trim mix')}</>
    case 'multicomp':return <CompPanel fx={fx} set={set} row={row} plot={plot}/>
    case 'maximus':{
      const key=maxBands[bank]!
      const level=(v:number)=>db((3**(2*v)-1)*.5)
      return <>
        <div className="dw-studio-bar">
          <Tabs names={['Low','Mid','High','Master']} active={bank} set={setBank} on={i=>p(maxBands[i]+'Mode')<2}/>
          <DynamicsBanks fx={fx} patch={patch}/>
          {clear(key)}
          {tabs(['Dynamics','Crossovers'])}
        </div>
        <div className="dw-dyn-main multi">
          {map(key,(x,y)=>level(x)+' → '+level(y))}
          <DynamicsScope band={bank} fx={fx}/>
        </div>
        {row('Mode Pre Post Width Saturation Ceiling',key,'solo blend trim mix')}
        {page?row('lowSplit lowSlope highSplit highSlope lowCut ahead safety'):
          row('Attack AttackCurve Sustain Release ReleaseCurve Release2 Detector',key,'ahead safety')}
      </>
    }
    case 'grossbeat':return <>
      <GrossPanel {...deck} fx={fx} patch={patch}/>
      {row('timeSlot timeMix volumeSlot volumeMix attack release tension trim mix')}
    </>
    case 'lovephilter':{
      const key='b'+bank,pattern=Math.round(p('pattern'))
      const filter=p(key+'Type')
      const bassLabel=filter===11?'Drive':filter>=8?'Gain':'Low'
      const targets=['Cutoff','Resonance','Pan','Volume',bassLabel,'Band','High','WS mix']
      const target=key+['Cutoff','Res','Pan','Volume','P4','P5','P6','P7'][dest]
      const shape=source===5,lf=source===4
      const name=shape?key+'Shape':target+[pattern,'X','Y','Input','LFO'][source]
      const length=target+(lf?'Period':'Length'+pattern)
      const axis=(x:number)=>source&&!lf?percent(shape&&p(key+'Bipolar')?x*2-1:x):
        +(x*Math.max(1/16,p(length))).toFixed(3)+' beats'
      return <>
        <div className="dw-studio-bar">{selectBank('Enabled')}
          <Tabs names={['Pattern','X','Y','IEF','LFO','WS']} active={source} set={setSource}/>
          {shape?<span>Waveshaper</span>:<label>Target <select aria-label="Modulation target" value={dest}
            onChange={e=>setDest(Number(e.target.value))}>
            {targets.map((label,i)=><option key={i} value={i}>{label}</option>)}
          </select></label>}{clear(name)}
        </div>
        {map(name,(x,y)=>axis(x)+' · '+percent((shape?!p(key+'Bipolar'):!lf&&dest>=3)?y:y*2-1))}
        {row('Enabled Mode Type Cutoff Res Pan Volume',key,'level trim mix')}
        <div className="dw-studio-bottom">
          {shape?row('Shape Bipolar Amp Mix Input Send',key,'sampling'):
            lf?row('Period Speed Tension Skew Phase',target,'lfoAmount sampling'):
            source===3?row('follower followerAttack followerRelease '+key+'Env '+key+'Input sampling'):
            <>
              {tabs(['Motion','Filter','Routing'])}
              {page===0?row('pattern '+length+' localX localY '+key+'Env sampling'):
                page===1?<div className="dw-fxp-row">
                  {['Low','Band','High','Alt','Shape','Amp','Mix'].map((name,i)=>{
                    const k=key+name
                    const spec=unit(type,k,specs[k]!,p,bpm)
                    return parameter(k,i?spec:{...spec,name:bassLabel},i===0?filter>0&&filter<8:i<3&&filter!==0)
                  })}
                </div>:row('Input Send Pan Volume',key,'sampling')}
            </>}
        </div>
      </>
    }
    case 'pitcher':return <>
      <PitchPanel fx={fx} project={deck.mixer?.project} patch={patch}/>
      {p('harmonize')>=.5?<div className="dw-fxp-row">
        {['pan0','pan1','pan2','pan3','stereo','amount','velocity'].map(k=>
          parameter(k,k==='velocity'?{...specs[k]!,choices:['Off','On']}:unit(type,k,specs[k]!,p,bpm)))}
      </div>:null}
      <div className="dw-fxp-row">{['minimum','bypassAll','speed','fine','hertz','formant','gender','trim','mix'].map(k=>
        parameter(k,k==='formant'?{...specs[k]!,choices:['Off','On']}:unit(type,k,specs[k]!,p,bpm),k==='gender'&&p('formant')<.5))}</div>
    </>
    case 'delaybank':{
      const prefix='bank'+bank
      return <>
        <div className="dw-studio-bar">{selectBank('on')}{tabs(['Input','Feedback','Output'])}</div>
        {plot}
        {row('on mode first sync time offset fbLevel separation',prefix)}
        {page===0?row('pan level type slope cut q gain',prefix):
          page===1?row('fbPan fbType fbSlope fbCut fbQ fbGain post',prefix):row('outPan out send grain shape',prefix)}
        {row('input feedback oversample dry wet trim mix')}
      </>
    }
    case 'delay3':return <>{plot}{row('model input sync keep time offset smooth stereo feedback')}
      <div className="dw-studio-bottom">{tabs(['Tone','Color','Motion'])}
        {page===0?row('filter cutoff resonance diffusion spread tone'):
          page===1?row('distortion level knee asymmetry sampleRate bits'):row('rate wow sweep diffusion spread')}
      </div>
      {row('wet dry trim mix')}</>
    case 'stereoshaper':{
      const inserts=deck.mixer?.project?.inserts
      const current=deck.insert===undefined?undefined:inserts?.[deck.insert]
      const outputs=current&&deck.insert!==0?differenceOutputs(current):[]
      const selected=Math.round(p('diff'))
      const label=(i:number)=>i===0?'Master':i+' · '+inserts?.[i]?.name
      const fallback=outputs.at(-1)
      return <>{plot}
        <div className="dw-studio-bar dw-difference">
          <label>Difference output {current?<select aria-label="Difference output" value={selected}
            onChange={e=>set({diff:Number(e.target.value)})}>
            <option value={0}>Off</option>
            {outputs.map((i,n)=><option key={i} value={n+1}>{label(i)}</option>)}
            {selected>outputs.length&&<option value={selected}>{selected} → {fallback===undefined?'Disconnected':label(fallback)}</option>}
          </select>:<input aria-label="Difference output" type="number" min={0} max={500} value={selected}
            onChange={e=>set({diff:clamp(Math.round(Number(e.target.value)),0,500)})}/>}</label>
          <span>{deck.insert===0&&current?'Master has no sends.':'Use a zero-level send to isolate the removed signal.'}</span>
        </div>
        {row('ll rl lr rr phase delay post trim mix')}
      </>
    }
    case 'flangus':return <>{plot}{row('order delay depth speed spread cross dry wet trim mix')}</>
    case 'filter':return <>{plot}{row('cutoff reso low band high double center trim mix')}</>
    case 'center':return row('remove trim mix')
    case 'fastlp':return <>{plot}{row('cutoff reso trim mix')}</>
  }
}
