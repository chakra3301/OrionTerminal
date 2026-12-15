import { readVisual, writeVisual } from './formatsVisualizer'
import { noteBookNames } from './notebook'
import { readBook, writeBook } from './formatsNotebook'
import { readEdison, writeEdison } from './formatsEdison'
import { wrapperWarning } from './unitWrapper'
import { legacyWrapperEffect, legacyWrapped } from './formatsFlLegacyWrapper'
import { spaceKeys,spaceSpecs } from './fxSpace'
import { bandsOf, delaySeconds, eqWidth, eqShape, eqShapes, settings, type EqBand } from './fx'
import { isEffectSlot } from './slotCount'
import { maxActiveEffects, roomBudget, roomCost } from './fxCapacity'
import { clamp, makeInsert, type Effect, type EffectType, type Project } from './model'
import { mixerAddress } from './formatsFlAutomation'
import { readSurface, writeSurface } from './formatsSurface'
import { padNames } from './controllerPad'
import { readPad, writePad } from './formatsPad'
import { readController, writeController } from './formatsController'
import { readEffect as readDynamics, writeEffect as writeDynamics } from './formatsDynamics'
import { faderGain } from './levels'
import { readWaveShaper, writeWaveShaper } from './formatsWaveShaper'
import { readEffect as readStudio, writeEffect as writeStudio } from './formatsFlStudioFx'
import { studioNames } from './fxStudio'
import { readGrossBeat, writeGrossBeat, readPitcher, writePitcher } from './formatsFlModifiers'
import { readLovePhilter, writeLovePhilter } from './formatsLove'
import { legacyNames, readLegacy, writeLegacy, readCompressor } from './formatsLegacyEffects'

type NativeEffect={name:string; state:Uint8Array}
const eqLengths = new Map([[2,305],[3,309],[6,350],[7,354],[8,354]])
const knees=[0,6,7,15]
const pluginNames:Partial<Record<EffectType,string>>={
  visualizer:'ZGameEditor Visualizer',...noteBookNames,edison:'Edison',surface:'Control Surface',...studioNames,...padNames,
  peak:'Fruity Peak Controller',formula:'Fruity Formula Controller',
  convolver:'Fruity Convolver',
  chorus:'Fruity Chorus',lowpass:'Fruity Free Filter',highpass:'Fruity Free Filter',
  balance:'Fruity Balance',eq:'Fruity Parametric EQ 2',compressor:'Fruity Compressor',
  delay:'Fruity Delay 2',reverb:'Fruity Reeverb 2',
  clipper:'Fruity Soft Clipper',stereo:'Fruity Stereo Enhancer',
  limiter:'Fruity Limiter',panomatic:'Fruity PanOMatic',
  soundgoodizer:'Soundgoodizer',fastdist:'Fruity Fast Dist',waveshaper:'Fruity WaveShaper',
}
const fromTrim=(db:number)=>db<=-60?0:clamp(Math.log1p(10*10**(db/20))/Math.log(11),0,1.25)
const toTrim=(n:number)=>Math.max(-60,20*Math.log10(faderGain(n)))
const toPhase=(ms:number)=>Math.sign(ms)*512*Math.log1p(2*Math.abs(ms))/Math.log(1001)
const fromPhase=(n:number)=>Math.sign(n)*.5*(1001**(Math.abs(n)/512)-1)
export function canExportMixerPreset(type:EffectType) {return Object.hasOwn(pluginNames,type)}
export function nativeEffectName(type:EffectType) {return pluginNames[type]}
export function isEffectPath(path:string) {
  // Vocodex's carrier bank holds Sytrus generator presets.
  if(/(?:^|[\\/])(?:FL Studio Mobile Rack FX|Vocodex[\\/]Synthesizer)[\\/]/i.test(path))return false
  const keys=[...Object.values(pluginNames),...legacyNames].map(n=>n.toLowerCase())
  return /\.fst$/i.test(path)&&path.replace(/\.fst$/i,'').toLowerCase().split(/[\\/]/).some(n=>keys.includes(n))
}
const words=(...values:number[])=>{
  const bytes=new Uint8Array(values.length*4)
  const view=new DataView(bytes.buffer)
  values.forEach((v,i)=>view.setInt32(i*4,Math.round(v),true))
  return bytes
}

export function readEffect(name:string,view:DataView,bpm:number):Effect|undefined {
  const size=view.byteLength
  const raw=(i:number)=>view.getInt32(i*4,true)
  const apply=(type:Effect['type'],params:Record<string,number>,mix=1):Effect=>({type,params,mix,amount:.5,enabled:true})
  switch(name.toLowerCase()) {
    case 'zgameeditor visualizer':return readVisual(view)
    case 'fruity notebook':return readBook('notebook',view)
    case 'fruity notebook 2':return readBook('notebook2',view)
    case 'fruity html notebook':return readBook('htmlnote',view)
    case 'edison':return readEdison(view)
    case 'fruity wrapper':return legacyWrapperEffect(view)
    case 'control surface':return readSurface(view)
    case 'fruity x-y controller':return readPad('xyctrl',view)
    case 'fruity x-y-z controller':return readPad('xyzctrl',view)
    case 'fruity peak controller':return readController('peak',view)
    case 'fruity formula controller':return readController('formula',view)
    case 'fruity free filter':
    case 'fruity parametric eq':
    case 'fruity chorus':
    case 'fruity reeverb':
    case 'fruity 7 band eq':return readLegacy(name,view)
    case 'gross beat':return readGrossBeat(view)
    case 'fruity love philter':return readLovePhilter(view)
    case 'pitcher':return readPitcher(view)
    case 'fruity waveshaper':return readWaveShaper(view)
    case 'fruity fast lp':
      if(size===12&&raw(0)===1&&[1,2].every(i=>raw(i)>=0&&raw(i)<=1024))
        return apply('fastlp',{cutoff:raw(1),reso:raw(2)})
      break
    case 'fruity filter':
      if(((size===28&&raw(0)===1)||(size===29&&raw(0)===2&&view.getUint8(28)<=1))&&
        [1,2,3,4,5].every(i=>raw(i)>=0&&raw(i)<=1024)&&raw(6)>=0&&raw(6)<=1)
        return apply('filter',{cutoff:raw(1),reso:raw(2),low:raw(3),band:raw(4),high:raw(5),double:raw(6),
          center:size===29?view.getUint8(28):0})
      break
    case 'fruity fast dist':
      if(size===20&&raw(0)>=64&&raw(0)<=192&&raw(1)>=1&&raw(1)<=10&&raw(2)>=0&&raw(2)<=1&&
        raw(3)>=0&&raw(3)<=128&&raw(4)>=0&&raw(4)<=128)
        return apply('fastdist',{pre:raw(0),threshold:raw(1),mode:raw(2),blend:raw(3),post:raw(4)})
      break
    case 'soundgoodizer':
      if(size===12&&raw(0)===3&&raw(1)>=0&&raw(1)<=3&&raw(2)>=0&&raw(2)<=1000)
        return apply('soundgoodizer',{mode:raw(1),amount:raw(2)})
      break
    case 'fruity limiter':
    case 'fruity panomatic':return readDynamics(name,view,bpm)
    case 'fruity balance':
      // Pan and absolute control position, as in balance_model.py.
      if(size===8&&Math.abs(raw(0))<=128&&raw(1)>=0&&raw(1)<=320)
        return apply('balance',{pan:raw(0)/128,volume:raw(1)/256})
      break
    case 'fruity soft clipper':
      if(size===8&&raw(0)>=1&&raw(0)<=127&&raw(1)>=0&&raw(1)<=160)
        return apply('clipper',{native:1,threshold:20*Math.log10(raw(0)/128),trim:toTrim(raw(1)/128)})
      break
    case 'fruity stereo enhancer':
      if(size===24&&Math.abs(raw(0))<=128&&raw(1)>=0&&raw(1)<=320&&Math.abs(raw(2))<=96
        && Math.abs(raw(3))<=512&&raw(4)>=0&&raw(4)<=1&&raw(5)>=0&&raw(5)<=2) {
        return apply('stereo',{native:1,pan:raw(0)/128,trim:toTrim(raw(1)/256),width:1-raw(2)/128,
          delay:fromPhase(raw(3)),pre:1-raw(4),polarity:raw(5)})
      }
      break
    case 'fruity parametric eq 2': {
      if(size<148||eqLengths.get(raw(0))!==size)return
      const bank=(base:number)=>{
        const bands:EqBand[]=[]
        for(let i=base;i<base+7;i++) {
          const type=eqShapes[raw(i+22)],order=raw(i+29)
          if(!type||Math.abs(order)>3||raw(i+8)<0||raw(i+8)>65536||raw(i+15)<0||raw(i+15)>65536)return
          bands.push({
            type,order,enabled:raw(i+22)!==0,gain:clamp(raw(i+1)/100,-18,18),
            frequency:20*1000**(raw(i+8)/65536),q:clamp(eqWidth(type).toQ(raw(i+15)),.1,18),
          })
        }
        return {bands,trim:clamp(raw(base+36)/100,-24,12)}
      }
      const a=bank(0),b=bank(36)
      if(!a)return
      return {...apply('eq',{trim:a.trim}),bands:a.bands,eqQuality:(raw(73)&3) as 0|1|2|3,eqCompare:b&&{...b,active:'a'}}
    }
    case 'fruity compressor':return readCompressor(view)
    case 'fruity delay 2': {
      if(size!==32||raw(4)<1||raw(4)>768||raw(1)<0||raw(2)<0||raw(3)<0||raw(6)<0||raw(6)>2)return
      const sync=[0,48,64,96,144,192,288,384].indexOf(raw(4))
      const wet=raw(1), dry=raw(2)
      if(wet>160||dry>160)return
      return apply('delay',{
        native:1,dPan:clamp(raw(0),-128,128),dTime:raw(4),dMode:raw(6),
        dFeedback:clamp(raw(3),0,128),dOffset:clamp(raw(5),-512,512),dCut:clamp(raw(7),0,128),
        time:clamp(raw(4)*60000/(192*bpm),1,4000),sync:Math.max(0,sync),
        feedback:clamp(raw(3)/128,0,.93),spread:clamp(raw(5)/2048,-.48,.48),
        ping:raw(6)===2?1:0,highCut:clamp(20000*(raw(7)/128)**2,450,20000),
        dryLevel:dry,wetLevel:wet,
      })
    }
    case 'fruity reeverb 2': {
      const legacy=size===53
      if(!legacy&&!((size===58&&raw(0)===10000)||(size===66&&raw(0)===10001)))return
      const at=(i:number)=>raw(i-(legacy?1:0))
      const dry=at(11), wet=at(13)
      if(dry<0||dry>160||wet<0||wet>160||at(4)<0||at(4)>100)return
      const room:Record<string,number>={native:1}
      for(const [i,key] of spaceKeys.reverb.entries()){
        const spec=spaceSpecs.reverb[key]
        if(!spec)continue
        const n=i<13?at(i+1):i<15?size===66?at(i+1):spec.initial:
          i===15?view.getUint8(legacy?52:size-2):legacy?0:view.getUint8(size-1)
        room[key]=clamp(n,spec.min,spec.max)
      }
      return apply('reverb',{
        ...room,
        lowCut:clamp(at(1),20,2000),size:clamp(at(4)/100,0,1),diffusion:clamp(at(5)/100,.05,1),
        pre:clamp(at(3)*500/192,0,240),decay:clamp(at(6)/10,.18,4.5),highCut:clamp(Math.min(at(2),at(7))*100,450,20000),
        dryLevel:dry,wetLevel:wet,
      })
    }
    default:return readStudio(name,view,bpm)
  }
}

export function writeEffect(effect:Effect,bpm=120,preset=false):NativeEffect|undefined {
  const name=pluginNames[effect.type]
  if(!name)return
  if((effect.type==='pitcher'||effect.type==='grossbeat')&&(effect.params?.midiPort??-1)>=0)
    throw new Error(name+' uses an internal MIDI port. Save an Orion project to keep this connection or set MIDI port to Off for FL export.')
  const get=settings(effect)
  // Keep plugin levels independent from mixer slot mix. A standalone FST
  // has no slot, so fold its blend into the two independent gain tapers.
  const levels=(room=false)=>{
    const dry=get('dryLevel'),wet=get('wetLevel')
    if(!preset||effect.mix===1)return {dry,wet}
    const apply=(position:number,max:number,base:number)=>{
      const gain=faderGain(position/max)*effect.mix+base*(1-effect.mix)
      return clamp(max*Math.log1p(gain*10)/Math.log(11),0,160)
    }
    return {dry:apply(dry,128,1),wet:apply(wet,room?256:128,0)}
  }
  switch(effect.type) {
    case 'visualizer':return {name,state:writeVisual(effect)}
    case 'notebook':case 'notebook2':case 'htmlnote':return {name,state:writeBook(effect)}
    case 'edison':return {name,state:writeEdison(effect)}
    case 'surface':return {name,state:writeSurface(effect)}
    case 'xyctrl':case 'xyzctrl':return {name,state:writePad(effect)}
    case 'peak':case 'formula':return {name,state:writeController(effect)}
    case 'lowpass':case 'highpass':case 'chorus':return {name,state:writeLegacy(effect,preset)}
    case 'grossbeat':return {name,state:writeGrossBeat(effect)}
    case 'lovephilter':return {name,state:writeLovePhilter(effect)}
    case 'pitcher':return {name,state:writePitcher(effect)}
    case 'waveshaper':return {name,state:writeWaveShaper(effect)}
    case 'fastlp':return {name,state:words(1,get('cutoff'),get('reso'))}
    case 'filter': {
      const state=new Uint8Array(29)
      state.set(words(2,get('cutoff'),get('reso'),get('low'),get('band'),get('high'),get('double')))
      state[28]=Math.round(get('center'))
      return {name,state}
    }
    case 'fastdist':return {name,state:words(get('pre'),get('threshold'),get('mode'),get('blend'),get('post'))}
    case 'soundgoodizer':return {name,state:words(3,get('mode'),get('amount'))}
    case 'limiter':
    case 'panomatic':return writeDynamics(effect,bpm,preset)
    case 'balance':return {name,state:words(get('pan')*128,get('volume')*256)}
    case 'clipper':return {name,state:words(clamp(128*10**(get('threshold')/20),1,127),128*fromTrim(get('trim')))}
    case 'stereo': {
      // Match the side-to-mid ratio for Orion's standard width control.
      const width=get('width')
      const separation=effect.params?.native?1-width:(1-width)/(1+width)
      return {name,state:words(get('pan')*128,fromTrim(get('trim'))*256,clamp(separation*128,-96,96),
        toPhase(get('delay')),get('pre')?0:1,get('polarity')===3?0:get('polarity'))}
    }
    case 'eq': {
      const params=(bands:EqBand[],trim:number)=>[
        ...bands.map(b=>b.gain*100),...bands.map(b=>Math.log(b.frequency/20)/Math.log(1000)*65536),
        ...bands.map(b=>eqWidth(b.type).fromQ(b.q)),...bands.map(eqShape),
        ...bands.map(b=>b.order??0),clamp(trim,-18,18)*100,
      ]
      const current=params(bandsOf(effect),get('trim'))
      if(effect.params?.legacyVolume!==undefined)return {
        name:'Fruity Parametric EQ',state:words(...current.slice(0,28),get('legacyVolume')),
      }
      const compare=effect.eqCompare
      const state=new Uint8Array(309)
      state.set(words(3,...current,...(compare?params(compare.bands,compare.trim):current),effect.eqQuality??1))
      return {name,state}
    }
    case 'compressor': {
      if(effect.params?.native){
        const v=Math.round(get('uiRevision'))
        return {name,state:words(v,...spaceKeys.compressor.map(get),...[get('uiMeter'),get('uiMode')].slice(0,v-1))}
      }
      const knee=knees.reduce((a,b)=>Math.abs(b-get('knee'))<Math.abs(a-get('knee'))?b:a)
      return {name,state:words(2,get('threshold')*10,get('ratio')*10,get('trim')*10,get('attack')*10,get('release'),knees.indexOf(knee),1)}
    }
    case 'delay': {
      const {wet,dry}=levels()
      if(get('native'))return {name,state:words(get('dPan'),wet,dry,get('dFeedback'),get('dTime'),get('dOffset'),get('dMode'),get('dCut'))}
      const time=delaySeconds(get('sync'),get('time'),bpm)
      const ticks=clamp(time*bpm*192/60,1,768)
      return {name,state:words(0,wet,dry,get('feedback')*128,ticks,clamp(get('spread')*2048,-512,512),
        get('ping')?2:0,Math.sqrt(get('highCut')/20000)*128)}
    }
    case 'reverb': {
      const {wet,dry}=levels(true)
      if(get('native')){
        const state=new Uint8Array(66)
        const early=get('earlyLevel')
        const position=preset?256*Math.log1p(faderGain(early/256)*effect.mix*10)/Math.log(11):early
        state.set(words(10001,...spaceKeys.reverb.slice(0,15).map(key=>key==='dryLevel'?dry:key==='wetLevel'?wet:key==='earlyLevel'?position:get(key))))
        state[64]=Math.round(get('rSync'))
        state[65]=Math.round(get('rInput'))
        return {name,state}
      }
      const state=new Uint8Array(58)
      state.set(words(10000,get('lowCut'),221,get('pre')*192/500,get('size')*100,get('diffusion')*100,
        get('decay')*10,clamp(get('highCut')/100,5,221),100,500,0,dry,wet*.5,wet))
      return {name,state}
    }
    default:return writeStudio(effect,bpm,preset)
  }
}

// A slot ends at event 98. Its preceding plugin events belong to that slot,
// even if a name, icon or wrapper is omitted. Never use an untrusted plugin
// name to load executable code.
export class MixerEffects {
  constructor(private audit?:import('./formatsFlLayout').FlAudit['effect']){}
  private wrappers=new Set<string>()
  readonly patches=new Map<number,{bytes:Uint8Array;mix:number;enabled:boolean}>()
  private patch?:Uint8Array
  // A skipped or malformed wrapper is never proof of an empty slot.
  readonly vacant=new Set<number>()
  private seen=new Set<number>()
  private occupied=false
  private slots=new Map<number,Effect>()
  private mixes=new Map<Effect,number>()
  private name=''
  private current:Effect|undefined
  private alias=''
  private tint=''
  private skipped=false
  private filterCount=0
  private mapPoints=0

  wrapper(){this.occupied=true}
  begin(plugin?:string) {
    this.occupied=plugin!==undefined
    const name=plugin??''
    this.name=name
    this.alias=''
    this.tint=''
    // This meter stores only the wrapper and identity, no E213 state.
    this.current=/^fruity dB meter$/i.test(name)?readEffect(name,new DataView(new ArrayBuffer(0)),120):undefined
    this.patch=undefined
  }
  label(text:string){this.occupied=true;this.alias=text}
  color(hex:string){this.occupied=true;this.tint=hex.toLowerCase()==='#485156'?'':hex}
  state(view:DataView,bpm:number) {
    this.occupied=true
    if(/^Fruity Wrapper$/i.test(this.name)) {
      this.current=legacyWrapperEffect(view)
      if(!this.current&&this.wrappers.size<32)this.wrappers.add(wrapperWarning(view))
      return
    }
    if(/^Patcher$/i.test(this.name)) {
      this.patch=new Uint8Array(view.buffer,view.byteOffset,view.byteLength)
      return
    }
    if(/^Fruity Love Philter$/i.test(this.name)&&++this.filterCount>512)throw new Error('Too many compressed filter presets.')
    this.current=readEffect(this.name,view,clamp(bpm,10,522))
    for(const map of Object.values(this.current?.maps??{}))this.mapPoints+=map.length
    if(this.mapPoints>1_000_000)throw new Error('Too many mixer envelope points.')
  }
  finish(insert:number,slot:number) {
    if(insert>=0&&insert<=500&&isEffectSlot(slot)){
      const key=insert*64+slot
      if(this.occupied||this.seen.has(key))this.vacant.delete(key)
      else this.vacant.add(key)
      this.seen.add(key)
    }
    if(this.current&&this.alias)this.current.name=this.alias
    if(this.current&&this.tint)this.current.color=this.tint
    if(this.name)this.audit?.(insert,slot,this.name,this.current?.type)
    if(this.patch&&insert>=0&&insert<=500&&isEffectSlot(slot)&&this.patches.size<128)
      this.patches.set(insert*64+slot,{bytes:this.patch,mix:1,enabled:true})
    else if(this.current&&insert>=0&&insert<=500&&isEffectSlot(slot))this.slots.set(insert*64+slot,this.current)
    else if(this.name)this.skipped=true
    this.begin()
  }
  control(address:number,param:number,value:number) {
    const index=mixerAddress(address&0xffc0)
    if(index<0)return
    const patch=this.patches.get(index*64+(address&63))
    if(patch) {
      if(param===0x1f00)patch.enabled=!!value
      if(param===0x1f01)patch.mix=clamp(value/12800,0,1)
    }
    const effect=this.slots.get(index*64+(address&63))
    if(!effect)return
    if(param===0x1f00)effect.enabled=!!value
    if(param===0x1f01)this.mixes.set(effect,clamp(value/12800,0,1))
    if(effect.type==='balance'&&!legacyWrapped.has(effect)) {
      if(param===0x8000&&Math.abs(value)<=128)effect.params!.pan=value/128
      if(param===0x8001&&value>=0&&value<=320)effect.params!.volume=value/256
    }
  }
  apply(project:Project,max:number,warnings:Set<string>) {
    let active=0,rooms=0
    for(const key of this.vacant)if((key>>6)>max)this.vacant.delete(key)
    for(const key of this.patches.keys()) {
      const index=key>>6
      if(index>max)this.patches.delete(key)
      else while(project.inserts.length<=index)project.inserts.push(makeInsert(project.inserts.length))
    }
    for(const [key,effect] of this.slots) {
      const insert=key>>6
      if(insert>max)continue
      if(legacyWrapped.has(effect))warnings.add('Legacy Fruity Wrapper effects were converted to editable Orion effects. No external plugins were loaded.')
      effect.mix*=this.mixes.get(effect)??1
      if(effect.enabled) {
        const cost=roomCost(effect)
        if(active>=maxActiveEffects||rooms+cost>roomBudget){
          effect.enabled=false
          warnings.add('Excess mixer effects were imported bypassed.')
        }else{
          active++
          rooms+=cost
        }
      }
      while(project.inserts.length<=insert)project.inserts.push(makeInsert(project.inserts.length))
      project.inserts[insert]!.effects[key&63]=effect
    }
    for(const label of this.wrappers)warnings.add(label)
    if(this.skipped)warnings.add('Unsupported mixer plugins were omitted.')
    if(this.slots.size)warnings.add('Supported mixer effects use Orion processors. EQ width, timing, wet levels and dynamics are approximate.')
  }
}
