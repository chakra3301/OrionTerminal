import type { FmSettings } from './fm'
import { fmTarget, fmLfoRate } from './fmMotion'
import { cutoffPosition, sytrusCutoff } from './fmMod'
import { faderGain } from './levels'

export type FmParameter=`sy${number}`
type Kind='volume'|'level'|'phase'|'lfo'|'shape'|'skew'|'pulse'|'cutoff'|'resonance'|'local'|'global'|'unison'|'width'|'detune'|'balance'|'spread'
type Spec={kind:Kind;name:string;slot:number;dest:number;index:number;min:number;max:number;reset:number}
export const fmKnobs=new Map<number,Spec>()
export const fmKey=(id:number):FmParameter=>'sy'+id as FmParameter
export const fmIndex=(key:FmParameter)=>Number(key.slice(2))
export function isFmParameter(key:string):key is FmParameter{
  return /^sy(0|[1-9]\d{0,2})$/.test(key)&&fmKnobs.has(Number(key.slice(2)))
}
const names=['Attack','Decay','Sustain','Release']
export const fmStart=(slot:number)=>slot<6?20+51*slot:326+74*(slot-6)
export const fmArtStart=(slot:number,dest:number)=>fmStart(slot)+(slot<6?3:10)+dest*8
function setup(){
  const add=(id:number,kind:Kind,name:string,min:number,max:number,reset=0,slot=-1,dest=-1,index=-1)=>
    fmKnobs.set(id,{kind,name,min,max,reset,slot,dest,index})
  add(0,'volume','Main volume',0,160,.8)
  for(let i=0;i<8;i++)add(3+i,'global',(i<4?'Operator ':'Filter ')+names[i%4],i%4===2?-128:0,i%4===2?128:256,.5,-1,-1,i)
  add(11,'unison','Unison voices',1,9)
  add(12,'width','Unison stereo width',0,128,1)
  add(13,'balance','Unison volume',16,128,84/112)
  add(14,'detune','Unison pitch',0,256)
  add(16,'spread','Unison phase',0,128)
  for(let slot=0;slot<9;slot++){
    const op=slot<6,id=fmStart(slot),label=(op?'Op '+(slot+1):'Filter '+(slot-5))+' · '
    if(op){
      add(id,'phase',label+'Phase',0,256,0,slot)
      add(id+1,'level',label+'Level',-256,256,1,slot)
    }else{
      add(id+2,'cutoff',label+'Cutoff',0,256,1,slot)
      add(id+3,'resonance',label+'Resonance',0,256,0,slot)
    }
    const arts=op?['Pan','Volume','Modulation','Pitch']:['Pan','Volume','Cutoff','Resonance']
    arts.forEach((target,dest)=>{
      const start=fmArtStart(slot,dest)
      const section=label+target+' '
      names.forEach((name,i)=>add(start+i,'local',section+name,i===2?-128:0,i===2?128:256,.5,slot,dest,i))
      add(start+4,'lfo',section+'LFO rate',0,65536,32000/65536,slot,dest)
      add(start+5,'shape',section+'LFO tension',-128,128,.5,slot,dest)
      add(start+6,'skew',section+'LFO skew',-128,128,.5,slot,dest)
      add(start+7,'pulse',section+'LFO pulse width',-112,112,.5,slot,dest)
    })
  }
}
setup()
const limit=(x:number)=>Math.min(1,Math.max(0,x))
const inv=(x:number)=>limit(Math.log1p(10*x)/Math.log(11))
const source=(s:FmSettings,i:number)=>i<6?s.operators[i]:s.routing?.filters[i-6]
export function fmAvailable(s:FmSettings,d:Spec) {
  if(d.slot>=6&&!s.routing&&(d.slot!==6||s.filter==='off'))return false
  const owner=source(s,d.slot)
  if(d.kind==='lfo'||d.kind==='shape'||d.kind==='skew'||d.kind==='pulse')return !!owner?.maps?.[d.dest]?.lfo
  if(d.kind==='local')return !!owner&&!!fmTarget(owner,d.dest)
  if(d.kind==='global')return !!s.native||s.operators.some(o=>o.volumeEnv)
  return d.kind!=='balance'&&d.kind!=='spread'||s.native
}
export function fmPosition(s:FmSettings|undefined,id:number){
  const d=fmKnobs.get(id)!
  if(!s)return d.reset
  const i=d.slot,op=s.operators[i],filter=!s.routing||s.routing.primary===i-6?s:s.routing.filters[i-6]
  switch(d.kind){
    case 'volume':return limit(Math.log1p(10*s.volume)/Math.log(11)/1.25)
    case 'global':return s.stages?.[d.index]??.5
    case 'balance':return limit(((s.unisonLevel??100/128)*128-16)/112)
    case 'detune':return inv(s.detune/43.85)
    case 'spread':return s.unisonPhase??0
    case 'width':return s.width
    case 'unison':return (s.unison-1)/8
    case 'phase':return (op!.phase/360+1)%1
    case 'level':return .5+(op!.inverted?-.5:.5)*op!.level
    case 'cutoff':return filter?cutoffPosition(filter.cutoff):1
    case 'resonance':return filter?limit(Math.sqrt(Math.max(0,(filter.resonance-1)/2.5))):0
    case 'lfo':return source(s,i)?.maps?.[d.dest]?.lfo?.speed??d.reset
    case 'shape':case 'skew':case 'pulse':
      return limit(.5+64*(source(s,i)?.maps?.[d.dest]?.lfo?.[d.kind]??0)/d.max)
    case 'local':{
      const owner=source(s,i)
      return owner?fmTarget(owner,d.dest)?.knobs?.[d.index]??.5:.5
    }
  }
}
export function setFmPosition(s:FmSettings,id:number,value:number){
  const v=limit(value),d=fmKnobs.get(id)!
  const op=s.operators[d.slot],filter=!s.routing||s.routing.primary===d.slot-6?s:s.routing.filters[d.slot-6]
  switch(d.kind){
    case 'volume':s.volume=Math.min(s.native?1.905:1,faderGain(v*1.25));break
    case 'global':(s.stages??=Array<number>(8).fill(.5))[d.index]=v;break
    case 'balance':s.unisonLevel=.125+.875*v;break
    case 'detune':s.detune=43.85*faderGain(v);break
    case 'spread':s.unisonPhase=v;break
    case 'width':s.width=v;break
    case 'unison':s.unison=Math.min(s.native?9:3,1+Math.floor(8*v+.49999));break
    case 'phase':op!.phase=360*(v-Math.round(v));break
    case 'level':op!.level=Math.abs(2*v-1);op!.inverted=v<.5||undefined;break
    case 'cutoff':if(filter)filter.cutoff=sytrusCutoff(v*256);break
    case 'resonance':if(filter)filter.resonance=1+2.5*v*v;break
    case 'lfo':case 'shape':case 'skew':case 'pulse':{
      const lfo=source(s,d.slot)?.maps?.[d.dest]?.lfo
      if(lfo){
        if(d.kind==='lfo')lfo.speed=v
        else lfo[d.kind]=(v-.5)*d.max/64
      }
      break
    }
    case 'local':{
      const owner=source(s,d.slot)
      const env=owner&&fmTarget(owner,d.dest)
      if(env)(env.knobs??=Array<number>(4).fill(.5))[d.index]=v
      break
    }
  }
}
export function fmLive(kind:Kind){
  if(kind==='volume')return (v:number)=>faderGain(v*1.25)
  if(kind==='level')return (v:number)=>2*v-1
  if(kind==='balance')return (v:number)=>(1-v)*.875
  if(kind==='width')return (v:number)=>v
  if(kind==='lfo')return fmLfoRate
  if(kind==='shape'||kind==='skew')return (v:number)=>2*v-1
  if(kind==='pulse')return (v:number)=>(2*v-1)*.875
  if(kind==='cutoff'||kind==='resonance')return (v:number)=>v
}
