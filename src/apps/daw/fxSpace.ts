import type { Control } from './fx'
import type { Effect } from './model'

export type Space='delay'|'reverb'|'chorus'|'compressor'|'clipper'
const dial=(name:string,min:number,max:number,initial:number,display:(v:number)=>string):Control=>({
  name,min,max,initial,display,step:1,unit:'',
})
const choice=(name:string,choices:string[]):Control=>({name,min:0,max:choices.length-1,initial:0,choices,unit:''})
const percent=(v:number)=>Math.round(v)+'%'
const scale=(full:number)=>(v:number)=>percent(100*v/full)
const hz=(v:number)=>v>=1000?+(v/1000).toFixed(2)+' kHz':+(v<10?v.toFixed(3):Math.round(v))+' Hz'
const cut=(v:number)=>v===221?'Off':hz(v*100)
const ticks=(v:number)=>Math.floor(v/48)+':'+String(Math.round(v%48)).padStart(2,'0')
export const offsetMilliseconds=(v:number)=>.5*Math.sign(v)*(1001**(Math.abs(v)/512)-1)
const oscillator=(i:number)=>dial('LFO '+i,0,5000,500+1000*i,v=>hz(5*(v/5000)**2))
const waveform=(i:number)=>dial('Wave '+i,0,1024,0,v=>v<342?'Sine':v<683?'Sine³':v<1024?'Multi':'Multi³')
const tenth=(unit:string)=>(v:number)=>(v/10).toFixed(1)+unit
export const spaceSpecs:Record<Space,Record<string,Control>>={
  clipper:{
    threshold:{name:'Threshold',min:-43,max:0,initial:-6,unit:'dB'},
  },
  compressor:{
    cThreshold:dial('Threshold',-600,0,-180,tenth(' dB')),
    cRatio:dial('Ratio',4,300,40,tenth(':1')),
    cGain:dial('Gain',-300,300,0,tenth(' dB')),
    cAttack:dial('Attack',0,4000,150,tenth(' ms')),
    cRelease:dial('Release',1,4000,200,v=>Math.round(v)+' ms'),
    cStyle:choice('Type',['Hard','Medium','Vintage','Soft','Hard /R','Medium /R','Vintage /R','Soft /R']),
    uiRevision:dial('Version',1,3,3,String),uiMeter:choice('Meter',['Off','On']),
    uiMode:choice('Variant',['A','B']),
  },
  chorus:{
    hDelay:dial('Delay',0,1024,512,v=>(.05+29.95*v/1024).toFixed(2)+' ms'),
    hDepth:dial('Depth',0,5000,2250,v=>(v/1000).toFixed(2)+' ms'),
    hStereo:dial('Stereo',0,1024,341,v=>Math.round(180*v/1024)+'°'),
    hRate1:oscillator(1),hRate2:oscillator(2),hRate3:oscillator(3),
    hWave1:waveform(1),hWave2:waveform(2),hWave3:waveform(3),
    hBand:dial('Filter',0,1024,0,v=>v>=512?'Low pass':'High pass'),
    hCut:dial('Crossover',0,5000,2500,v=>hz(8.1757989156*2**(127*v/60000))),
    hWet:dial('Wet only',0,1024,0,v=>v>=512?'Yes':'No'),
  },
  delay:{
    dPan:dial('Input pan',-128,128,0,scale(128)),
    dMode:choice('Feedback',['Normal','Inverted','Ping pong']),
    dFeedback:dial('Repeats',0,128,64,scale(128)),
    dCut:dial('Cutoff',0,128,128,scale(128)),
    dTime:dial('Time',1,768,144,ticks),
    dOffset:dial('Offset',-512,512,0,v=>+offsetMilliseconds(v).toFixed(1)+' ms'),
  },
  reverb:{
    rInput:choice('Input',['Mid','Side']),
    rLow:dial('Low cut',19,3000,75,v=>v===19?'Off':hz(v)),
    rHigh:dial('High cut',5,221,40,cut),
    rPre:dial('Pre-delay',0,192,0,ticks),
    rSync:choice('Clock',['Fixed','Tempo']),
    rSize:dial('Size',1,100,50,percent),
    rDiffusion:dial('Diffusion',0,100,100,percent),
    rSpeed:dial('Speed',0,2048,684,scale(2048)),
    rMod:dial('Mod',0,2048,0,scale(2048)),
    rBass:dial('Bass',20,300,100,percent),
    rCross:dial('Crossover',25,2000,500,hz),
    rDecay:dial('Decay',1,200,15,v=>(v*.1).toFixed(1)+' s'),
    rDamp:dial('Damping',5,221,40,cut),
    rWidth:dial('Separation',-64,64,0,scale(64)),
    earlyLevel:dial('Early',0,160,64,scale(128)),
  },
}
export const spaceKeys:Record<Space,string[]>={
  clipper:['threshold'],
  compressor:['cThreshold','cRatio','cGain','cAttack','cRelease','cStyle'],
  chorus:Object.keys(spaceSpecs.chorus),
  delay:['dPan','wetLevel','dryLevel','dFeedback','dTime','dOffset','dMode','dCut'],
  reverb:['rLow','rHigh','rPre','rSize','rDiffusion','rDecay','rDamp','rBass','rCross','rWidth','dryLevel','earlyLevel','wetLevel','rSpeed','rMod','rSync','rInput'],
}
export const usesSpace=(fx:Effect)=>!!fx.params?.native&&Object.hasOwn(spaceSpecs,fx.type)

export function spaceModeKey(type:Space,key:string){
  return Object.hasOwn(spaceSpecs[type],key)
}
export function showSpaceParam(type:Space,native:boolean,key:string){
  if(key.startsWith('ui'))return false
  if(type==='compressor'&&key==='trim'&&native)return false
  return ['native','dryLevel','wetLevel','trim','mix','enabled'].includes(key)||native===spaceModeKey(type,key)
}

export const spacePrograms={
  delay:[
    ['Stereo return',{dOffset:235,dCut:113,dTime:96},.32],
    ['Bouncing eighths',{dMode:2,dPan:-128,dFeedback:79,dTime:96,dCut:110},.32],
    ['Short reverse pan',{dMode:1,dPan:79,dFeedback:32,dTime:42,dOffset:-56},.21],
  ],
  reverb:[
    ['Small chamber',{rSize:17,rDecay:6,rDiffusion:90,rPre:7,earlyLevel:109},.29],
    ['Wide studio',{rSize:40,rDecay:13,rPre:4,rWidth:-25,rMod:256,rDamp:62},.34],
    ['Open hall',{rSize:84,rDecay:44,rPre:17,rDamp:70,rHigh:109,rMod:370,rBass:122,rCross:345},.33],
    ['Side ambience',{rInput:1,rPre:24,rSync:1,rSize:62,rWidth:-37,rDecay:20,rMod:603,rLow:310},.28],
  ],
} as const
