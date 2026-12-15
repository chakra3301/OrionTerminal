import type { Effect } from './model'
import { limiterMs } from './fxDynamics'
import { enhancementFrames } from './fxEnhance'
import { studioReady } from './fxStudioAudio'
import { spaceReady } from './fxSpaceAudio'
import { splitDelay } from './fxStudioSplit'
import { chainLatency } from './fxStudioChain'
import { emphasisDelay } from './fxStudioMaster'

// Report only processing time, never musical delays, predelay, synchronized
// echoes or the frequency-dependent phase response of an IIR filter.
export function processorFrames(fx:Effect|null,rate:number,ctx?:BaseAudioContext):number {
  if(!fx?.enabled)return 0
  const params=fx.params
  if(fx.type==='convolver')return fx.impulsePath?0:Math.round((params?.irPdc??0)*rate/44100)
  if(fx.type==='limiter'&&params?.native===1)return Math.round((params.limitAttack??limiterMs(1115))*rate/1000)
  if(fx.type==='compressor'&&params?.native===1&&(!ctx||spaceReady.has(ctx)))return 64
  if(fx.type==='compressor'||fx.type==='limiter')return Math.floor(rate*.006)
  if(ctx&&!studioReady.has(ctx))return fx.type==='soundgoodizer'?Math.round(rate*.006):0
  switch(fx.type){
    case 'lovephilter':return params?.sampling===2?5:params?.sampling===1?4:0
    case 'delaybank':return params?.oversample===1?3:0
    case 'distructor':return chainLatency(params)
    case 'vintagephaser':return Math.round(rate*.001)+(params?.hq===0?0:4)
    case 'emphasizer':return Math.round(rate*.002)
    case 'transporter':return params?.look===0?0:Math.floor(rate*.005)
    case 'lowlifter':return params?.lookahead===0?0:Math.round(rate*.01)
    case 'emphasis':return emphasisDelay(rate,params?.quality??2,params?.truePeak)
    case 'splitter':return params?.linear?splitDelay(params.precision??2):0
    case 'pitchshift':return 4
    case 'grossbeat':return 15
    case 'multicomp':return params?.fir?52:0
    case 'maximus':return Math.round(rate*.001*limiterMs(params?.ahead??1115))
      +Math.round(rate*.001*limiterMs(params?.masterAttack??1115))
    case 'soundgoodizer':return enhancementFrames(params?.mode??0,rate)
    case 'vocodex':return (params?.enhance??150)>=.5?enhancementFrames(0,rate):0
    default:return 0
  }
}
