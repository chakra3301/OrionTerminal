import { same, type Field, type FlChanges } from './formatsFlLayout'
import { hasModPanel, modFor, oscDials, oscTimeScale, oscTimeValue, validModulation } from './oscControls'
import type { Channel } from './model'

type Controls={init:(address:number,param:number,value:number)=>void}

// Patch only words whose old values we have verified. Record order,
// unexposed switches, duplicate values and unknown trailing bytes matter.
export function modulationEdit(plan:FlChanges,a:Channel,b:Channel,bpm:number,channelNumber:number,
  levels:Field|undefined,controls:Controls){
  if(!a.modulation&&!b.modulation)return false
  if(!b.modulation||!hasModPanel(a)||!hasModPanel(b)||!validModulation(b.modulation)){
    plan.block('Keep the original instrument and modulation records.')
    return true
  }
  const before=modFor(a),next=b.modulation.slice()
  const rows=plan.layout.volumeEnvelopes.get(a.id)
  const preset=plan.layout.generators.get(a.id)?.get(213)
  const embedded=a.voice==='osc3'&&preset?.size===460&&plan.data(preset)[0]===14
  // A host edit to a legacy ADSR field can coexist with unrelated
  // changes in the advanced panel.
  if(next[18]===before[18]&&next[17]===before[17]){
    const pa=a.sampler,pb=b.sampler
    const times=[
      [20,a.attack,b.attack],[21,pa?.hold,pb?.hold],[22,pa?.decay,pb?.decay],
      [23,pa?.sustain,pb?.sustain],[24,a.release,b.release],
    ] as const
    for(const [i,x,y] of times){
      if(x===y||next[i]!==before[i])continue
      if(!next[18]||y===undefined){
        plan.block('The source volume envelope must stay active for ADSR edits.')
        return true
      }
      next[i]=i===23?Math.round(y*128):oscTimeValue(y/oscTimeScale(next[17]!,bpm))
    }
  }
  if(same(before,next))return true
  if(embedded&&plan.layout.ambiguous.has(a.id)||!embedded&&(rows?.length??0)>5){
    plan.block('The source has ambiguous modulation blocks.')
    return true
  }
  for(let i=0;i<next.length;i++){
    const old=before[i]!,value=next[i]!
    if(old===value)continue
    const filter=i>=85
    const switchMask=!filter&&i%17===0
    if(switchMask?((old^value)&~35)!==0:!oscDials.has(i+23)){
      plan.block('Only known envelope, LFO and filter dials can be updated.')
      continue
    }
    const field=embedded?preset:filter?levels:rows?.[Math.floor(i/17)]
    const at=embedded?96+4*i:filter?i===90?20:12+(i-87)*4:4*(i%17)
    if(!field||at<0||field.size<at+4||plan.edit(field).getInt32(at,true)!==old){
      plan.block('The modulation dial has no unambiguous matching field in this source.')
      continue
    }
    plan.edit(field).setInt32(at,value,true)
    if(embedded)plan.generatorEdits.add(channelNumber)
    else if(filter)controls.init(channelNumber,i===87?2:i===88?3:5,value)
  }
  plan.support('Instrument envelopes, LFOs and filters')
  return true
}
