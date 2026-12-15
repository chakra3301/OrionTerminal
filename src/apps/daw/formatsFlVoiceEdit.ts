import { exportNativeHarmonic } from './formatsHarmonicEdit'
import { modulationEdit } from './formatsModEdit'
import { editPre, preFields } from './formatsFlPre'
import { except, type Field, type FlChanges } from './formatsFlLayout'
import { clamp, type Channel } from './model'

export const voiceFields:(keyof Channel)[]=[
  'tune','reverse','normalize','sampleStart','sampleEnd','attack','release','sampler','modulation',
]

function volume(plan:FlChanges,a:Channel,b:Channel,bpm:number){
  const pa=a.sampler,pb=b.sampler
  const times=[
    [12,a.attack,b.attack],[16,pa?.hold,pb?.hold],[20,pa?.decay,pb?.decay],[28,a.release,b.release],
  ] satisfies [number,number|undefined,number|undefined][]
  if(a.additive?.origin&&b.additive?.origin&&a.release!==b.release&&
    exportNativeHarmonic(a.additive)?.release===a.release&&exportNativeHarmonic(b.additive)?.release===b.release)times.pop()
  if(!times.some(([,x,y])=>x!==y)&&pa?.sustain===pb?.sustain)return
  const records=plan.layout.volumeEnvelopes.get(a.id)
  // FL stores pan before volume. A state embedded within a generator is
  // intentionally excluded, as are malformed or disabled envelopes.
  const field=records?.[1]
  if(!field||records!.length>5||field.size<32||!plan.edit(field).getInt32(4,true)){
    plan.block('The original channel needs an enabled volume envelope for this edit.')
    return
  }
  const view=plan.edit(field)
  const rate=view.getUint8(0)&1?bpm/120:1
  for(const [at,x,y] of times){
    if(x===y)continue
    if(y===undefined||rate*y>64||y>0&&y<.007){
      plan.block('The requested envelope time is outside its native range.')
      continue
    }
    const n=y===0?100:clamp(Math.round(65536*Math.log1p(y*rate/.064)/Math.log(1001)),101,65536)
    view.setInt32(at,n,true)
  }
  if(pa?.sustain!==pb?.sustain){
    if(pb?.sustain===undefined)plan.block('An existing sustain control cannot be removed.')
    else view.setInt32(24,Math.round(pb.sustain*128),true)
  }
  plan.support('Volume envelope times and sustain')
}

type Controls={init:(address:number,param:number,value:number)=>void}
export function editVoice(plan:FlChanges,a:Channel,b:Channel,fields:Map<number,Field>,number:number,bpm:number,controls:Controls){
  const duplicates=plan.layout.duplicateChannelFields.get(a.id)
  const get=(id:number)=>duplicates?.has(id)?undefined:fields.get(id)
  const pa=a.sampler??{},pb=b.sampler??{}
  if(!except(pa,pb,['root','cut','cutBy','hold','decay','sustain','time','sourceBpm','beats',...preFields]))
    plan.block('The original sampler cannot represent this mode or modulation change.')
  editPre(plan,a,b,get)
  if(a.tune!==b.tune){
    const field=get(219)
    // The pitch wheel can be replaced by automation. Additional tuning
    // from a generator or a stretched file is not the same dial.
    const cents=Math.round(b.tune*100)
    if(!field||field.size<12||a.bend!==undefined||pa.mode==='stretch'||Math.abs(cents)>4800||
      Math.abs(plan.edit(field).getInt32(8,true)-100*a.tune)>.0001)
      plan.block('The channel pitch includes a generator, stretched sample or automated offset.')
    else{
      plan.edit(field).setInt32(8,cents,true)
      controls.init(number,4,cents)
      plan.support('Static channel pitch')
    }
  }
  if((pa.root??60)!==(pb.root??60)){
    const field=get(135)
    if(!field||plan.edit(field).getUint32(0,true)>127)plan.block('The original root note is absent or out of range.')
    else {
      plan.numeric(field,pb.root??60)
      plan.support('Channel root notes')
    }
  }
  for(const [key,at] of [['cut',0],['cutBy',2]] as const){
    if((pa[key]??0)===(pb[key]??0))continue
    const field=get(132)
    if(!field||plan.edit(field).getUint16(at,true)>99)plan.block('The channel lacks the matching cut group field.')
    else {
      plan.edit(field).setUint16(at,pb[key]??0,true)
      plan.support('Channel cut groups')
    }
  }
  if(!modulationEdit(plan,a,b,bpm,number,get(219),controls))volume(plan,a,b,bpm)
  const trim=(a.sampleStart??0)!==(b.sampleStart??0)||(a.sampleEnd??1)!==(b.sampleEnd??1)
  if(!trim&&!!a.normalize===!!b.normalize&&a.reverse===b.reverse)return
  const type=get(21)
  if(!type||![0,4].includes(plan.data(type)[0]!)){
    plan.block('Sample trim, normalization and reverse require an original sampler or audio clip.')
    return
  }
  if(a.reverse!==b.reverse){
    const field=get(70)
    if(!field)plan.block('The sample reverse flag is unavailable.')
    else {
      const v=plan.edit(field)
      v.setUint16(0,(v.getUint16(0,true)&~2)|(b.reverse?2:0),true)
      plan.support('Sample reverse')
    }
  }
  const field=get(215)
  if(!!a.normalize!==!!b.normalize){
    if(!field||field.size<81||plan.data(field)[80]!>1)plan.block('The sample normalization flag is unavailable.')
    else {
      plan.edit(field).setUint8(80,b.normalize?1:0)
      plan.support('Sample normalization')
    }
  }
  if(trim){
    const from=b.sampleStart??0,to=b.sampleEnd??1
    if(!field||field.size<144||a.sampleStart===undefined||a.sampleEnd===undefined||from>=to)
      plan.block('The sample lacks an unambiguous start and length record.')
    else {
      const v=plan.edit(field)
      v.setFloat64(128,from,true)
      v.setFloat64(136,(to-from)/(1-from),true)
      plan.support('Sample start and end')
    }
  }
}
