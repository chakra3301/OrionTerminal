// Physical-domain fits to level steps, stereo impulses and recovery sweeps.
// Convert once to our dynamics engine's control law, outside the audio thread.
type Curve = [knee:number,limit:number,below:number,above:number]
type Band = {
  pre?:number; post?:number; width?:number; hold?:number; release?:number
  recovery?:number; stages?:number; clip?:number; power?:number; curve?:Curve
}
type Profile = {
  split?:number; ahead:number; static?:boolean
  low?:Band; mid:Band; high?:Band; master:Band
}

const forward:Curve=[.704,1.369,0,2.625]
const profiles:Profile[]=[
  {
    split:3000,ahead:1.48,
    low:{pre:1.787,post:2.447,width:0,clip:2.37,curve:[1,1,.987,0],release:68.74},
    mid:{pre:2.094,width:1.384,curve:forward,hold:3.31},
    high:{pre:2.251,post:1.843,clip:1.308,curve:[1,1,1.884,0],hold:2.18},
    master:{clip:1,power:8.73,curve:[1,1.369,0,1.174],hold:3.2,recovery:30.08},
  },{
    split:3000,ahead:0,static:true,
    low:{post:2.386,width:.63,clip:.912},
    mid:{post:3.324,width:1.228,clip:2.308,power:6.61},
    high:{post:2.271,clip:2.57},
    master:{clip:1,power:7.62,curve:[.579,1.369,0,2.141],recovery:30.08},
  },{
    split:1905.77,ahead:1.48,
    low:{pre:2.659,post:1.713,width:.411,clip:1.856,curve:[1,1,.487,0],release:68.74},
    mid:{pre:4.337,post:1.371,width:1.348,curve:forward,hold:3.31},
    high:{pre:3.675,post:1.4,curve:[1,1,.622,0],hold:2.18},
    master:{curve:[.704,1,0,4.974],recovery:30.08},
  },{
    ahead:2,
    mid:{pre:5.074,stages:4,curve:[1,1.369,0,3.66],hold:5,recovery:13.52},
    master:{curve:[1,1,0,0],recovery:48.19},
  },
]

const gain=(x=1)=>1000*Math.log1p(6*x)/Math.log(7)
const time=(ms:number)=>10000*Math.log1p(ms/2)/Math.log(501)
const split=(hz:number)=>65536*Math.log(hz/30)/Math.log(16000/30)
const axis=(value:number)=>.5*Math.log1p(2*value)/Math.log(3)
const rise=(t:number,r:number)=>r?Math.expm1(-r*t)/Math.expm1(-r):t
function response([knee,limit,below,above]:Curve){
  const a=axis(knee),b=axis(limit)
  const table=new Float32Array(4097)
  for(let i=0;i<table.length;i++){
    const x=i/4096
    const y=x<a?a*rise(x/a,below):a+(b-a)*rise((x-a)/(1-a),above)
    table[i]=(3**(2*y)-1)/2
  }
  return table
}

export const enhancerProfiles=profiles.map(profile=>{
  const values:Record<string,number>={
    ahead:time(profile.ahead),lowCut:32768,lowSplit:split(200),highSplit:split(profile.split??3000),
    lowSlope:1,highSlope:profile.split===1905.77?0:1,safety:1,
  }
  const tables:Record<string,Float32Array>={}
  for(const band of ['low','mid','high','master'] as const){
    const data=profile[band]
    if(!data){values[band+'Mode']=3;continue}
    if(profile.static&&band!=='master')values[band+'Mode']=1
    if(data.curve)tables[band]=response(data.curve)
    const width=data.width??1
    values[band+'Width']=1000*(width>1?1-width:Math.log1p(4*(1-width))/Math.log(5))
    values[band+'Pre']=gain(data.pre)
    values[band+'Post']=gain(data.post)
    values[band+'AttackCurve']=2
    values[band+'ReleaseCurve']=data.stages??3
    values[band+'Attack']=time(2)
    values[band+'Release']=time(data.release??42.77)
    values[band+'Release2']=time(data.recovery??0)
    values[band+'Sustain']=time(data.hold??10)
    if(data.clip){
      values[band+'Ceiling']=gain(data.clip)
      values[band+'Saturation']=1000*(.01-1.01/101**(((data.power??1)-1)/19))
    }
  }
  const latency=(rate:number)=>Math.round(rate*profile.ahead/1000)+Math.round(rate*.002)
  return {delay:latency(44100),ahead:profile.ahead,values,tables}
})

export function enhancementFrames(mode:number,rate:number){
  const first=enhancerProfiles[mode]?.ahead??1.48
  return Math.round(rate*first/1000)+Math.round(rate*.002)
}
