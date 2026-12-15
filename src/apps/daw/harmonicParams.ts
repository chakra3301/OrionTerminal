import { clamp, type AdditiveOrigin } from './model'

export type HarmonicKey=`hm${number}`
export type HarmonicGroup='Tone'|'EQ'|'Mask'|'Volume'|'Pitch'|'Unison'|'Filter 1'|'Filter 2'|'Prism'|'Phaser'|'Motion'|'Image'|'Main'|'Effects'
type Entry=[tag:number,label:string,min?:number,max?:number,initial?:number]
export type HarmonicSpec={
  tag:number;key:HarmonicKey;label:string;group:HarmonicGroup;slot:-1|0|1;min:number;max:number;initial:number
}

export const harmonicKey=(tag:number):HarmonicKey=>'hm'+tag as HarmonicKey
export const harmonicId=(key:HarmonicKey)=>Number(key.slice(2))
const harmor=new Map<number,HarmonicSpec>(),harmless=new Map<number,HarmonicSpec>()
function controls(bank:Map<number,HarmonicSpec>,slot:-1|0|1,group:HarmonicGroup,entries:Entry[]){
  for(const [n,label,min=0,max=1000,initial=0] of entries) {
    const tag=n+(slot===1?386:0)
    bank.set(tag,{tag,key:harmonicKey(tag),label,group,slot,min,max,initial})
  }
}
for(const part of [0,1] as const){
  const add=(group:HarmonicGroup,...entries:Entry[])=>controls(harmor,part,group,entries)
  add('Tone',[4,'Timbre mix'],[1,'Random phase',-1000],[5,'Sub 1',0,2048],[6,'Sub 3',0,2048],
    [7,'Sub 4',0,2048],[8,'Protection',0,1024,256],[9,'Clipping',0,1024,1024])
  add('Volume',[0,'Pan',0,1000,500],[11,'Volume',-2000,2000,1000],[12,'Env level',0,2000,1000],
    [17,'Tremolo'],[18,'Speed',0,8000,4000],[19,'Stereo gap',0,1000,500],
    [103,'Attack',0,256,128],[104,'Decay',0,256,128],[105,'Sustain',-128,128],[106,'Release',0,256,128])
  add('Pitch',[40,'Frequency ×',10000,80000,10000],[41,'Frequency ÷',1,9,1],
    [42,'Harmonics ×',10000,80000,10000],[43,'Harmonics ÷',1,9,1],[44,'Pitch env',-6000,6000,6000],
    [45,'Vibrato'],[46,'Rate',0,1000,500])
  add('Unison',[34,'Order',1,9,1],[35,'Distribution',0,4,1],[36,'Alternate',0,1],
    [37,'Pan spread',0,256,192],[38,'Detune',0,256,128],[39,'Phase',-1000,1000,500])
  add('Prism',[26,'Prism',-1000],[27,'Harmonizer'],[28,'Width',0,1000,500],[29,'Strength',0,1024,256],
    [30,'Pattern 1',-9,9,-1],[31,'Pattern 2',-9,9,-1],[32,'Pattern 3',-9,9],[33,'Pattern 4',-9,9,-1])
  for(const i of [0,12])add(i?'Filter 2':'Filter 1',[52+i,'Frequency',0,8192,8192],
    [54+i,'Width',0,1000,500],[55+i,'Key track',-2000,2000],[56+i,'Envelope',-1000,1000,1000],
    [57+i,'Resonance'],[59+i,'Res width',0,1000,500],[60+i,'Res offset',-2400,2400,600])
  add('Filter 1',[62,'Oscillator',0,1000],[74,'Filter mix',-1000,1000,1000],[75,'Pluck',0,1000,1000])
  add('Phaser',[76,'Amount'],[77,'Mode',0,2],[78,'Width',0,10000,5000],
    [79,'Offset',0,1000,500],[80,'Motion',-8000,8000,3000],[81,'Key track',-2000,2000])
  add('Image',[82,'Smoothing',0,1000,500],[83,'Position',0,1048576],[84,'Speed',-20000,20000,10000],
    [85,'Coarse',-80000,80000],[86,'Sharpness',-1000,1000,750],[87,'Gain curve',0,6,4],
    [88,'Gain',0,1000,500],[89,'Gain mix',0,1000,1000],[90,'Mode',0,3],[91,'Pitch curve',0,6,4],
    [92,'Pitch scale',-2000,2000,1000],[93,'Formant',-4800,4800],[94,'Formant mix'])
}
controls(harmor,-1,'Main',[[772,'Mod X',0,512,256],[773,'Mod Y',0,512,256],[774,'Mod Z',0,512,256],
  [782,'A / B',0,1000,500],[783,'Pre volume',0,2000,1000],[784,'Post volume',0,2000,1000],
  [786,'Pitch',-2400,2400],[787,'LFO',0,1000,1000]])
controls(harmor,-1,'Effects',[
  [789,'Drive',0,1000,500],[790,'Asymmetry',-1000],[791,'Dist wet',0,1000,1000],[793,'Dist filter',0,1100,950],
  [794,'Reverb',0,1],[795,'Reverb wet',0,1000,220],[796,'High cut',0,1050,796],[797,'Stereo width',-256,256],[799,'Diffusion',0,100,100],[801,'Damping',0,1050,796],
  [802,'Color',0,4,2],[798,'Room size',1,100,40],[800,'Decay',0,1000,390],
  [804,'Chorus voices',0,9],[805,'Depth',0,1024,512],[806,'Speed',0,1024,768],[807,'Delay',0,128,8],[808,'Spread',0,128,128],[809,'Cross',-128,128,-32],
  [810,'Chorus mix',-1000,1000,500],[811,'Delay enabled',0,1],[812,'Delay mode',0,2,2],[813,'Delay vol',0,1000,300],
  [814,'Time',-384,384,144],[815,'Stereo',-512,512,128],[816,'Feedback',0,1000,500],[821,'Comp mix',0,1000,500],
  [822,'Low',0,2000,1000],[823,'Mid',0,2000,1000],[824,'High',0,2000,1000],
])
const light=(group:HarmonicGroup,...entries:Entry[])=>controls(harmless,0,group,entries)
light('Tone',[104,'Timbre',0,10],[0,'Random phase',-1000],[2,'Sub 1',0,2048],[3,'Sub 3',0,2048],[4,'Sub 4',0,2048])
for(let i=0;i<6;i++)light('EQ',[5+i,'Band '+(i+1),-1024,1024])
for(let i=0;i<12;i++)light('Mask',[11+i,'Harmonic '+(i+1),0,1000,i%2?0:1000])
light('Mask',[23,'Mix'],[24,'LFO',-1000],[1,'Protection',0,1024,256])
light('Volume',[25,'Tremolo'],[36,'Master',0,2000,1000],[26,'Attack'],[27,'Decay',0,1000,1000],
  [28,'Release',0,1000,250],[29,'Attack velocity',0,1],[30,'Release velocity',0,1],[31,'Pluck',0,1000,1000],
  [32,'Pluck velocity',0,1],[35,'Pluck on release',0,1],[37,'Amp velocity',0,1,1])
light('Pitch',[38,'Pitch',-2400,2400],[39,'Spacing',-2400,2400],[40,'Grit',-1000],[41,'Vibrato'],[42,'Pitch LFO',-1000])
light('Motion',[86,'Source',0,13],[87,'Global',0,1,1],[88,'Fade in'],[89,'Speed',-8000,8000,3000])
light('Filter 1',[54,'Frequency',0,8192,8192],[56,'Width',0,1000,500],[57,'Key track',-2000,2000],
  [47,'Adaptive',0,1,1],[50,'Attack slope',-1000],[51,'Decay slope',-1000,1000,-300],
  [52,'Envelope',-1000],[53,'Velocity',0,1],[55,'Scale',0,1],[58,'Filter LFO',-1000],[48,'Attack'],[49,'Decay',0,1000,500],[59,'Resonance'],
  [60,'Res scale',0,1],[61,'Res offset',-2400,2400],[62,'Res level',0,2048],[63,'Adaptive resonance',0,1],[64,'Motion tracking',0,1],[100,'Shape',0,16],[101,'Res type',0,8])
light('Unison',[65,'Order',1,9,1],[66,'Pan spread',0,128,128],[67,'Detune',0,256,128],[68,'Phase',0,128,64],[69,'Variation',0,128],[70,'Distribution',0,2])
light('Phaser',[102,'Shape',0,9],[71,'Amount'],[72,'Mode',0,2],[73,'Width',0,10000,5000],
  [74,'Width LFO',-1000],[75,'Offset',0,1000,500],[76,'Offset LFO',-1000],[77,'Motion',-8000,8000,3000],[78,'Key track',-2000,2000])
light('Prism',[79,'Harmonizer'],[80,'Width',0,1000,500],[81,'LFO',-1000],[82,'Width velocity',0,1],[83,'Strength',0,1024,256],[84,'Pattern',0,4],[85,'Position',0,3])
light('Effects',[90,'Chorus type',0,9],[91,'Chorus mix',0,1000,500],
  [92,'Delay type',0,3],[93,'Delay volume',0,1000,500],[94,'Feedback',0,900,300],[95,'Time',0,384,144],
  [96,'Room',0,6],[97,'Reverb wet',0,1000,500],[103,'Compressor',0,4],[98,'Comp mix',0,1000,500])

export const harmonicSpecs=(kind:AdditiveOrigin['kind']):ReadonlyMap<number,HarmonicSpec>=>kind==='Harmor'?harmor:harmless
export function isHarmonicKey(v:string):v is HarmonicKey {
  if(!/^hm(?:0|[1-9]\d{0,2})$/.test(v))return false
  const tag=Number(v.slice(2))
  return harmor.has(tag)||harmless.has(tag)
}
export const harmonicUnit=({min,max}:HarmonicSpec,value:number)=>clamp((value-min)/(max-min),0,1)
export const harmonicRaw=({min,max}:HarmonicSpec,amount:number)=>Math.round(min+(max-min)*clamp(amount,0,1))
export const harmonicCaption=(kind:AdditiveOrigin['kind'],s:HarmonicSpec)=>
  (kind==='Harmor'&&s.slot!==-1?s.slot===0?'A · ':'B · ':'')+s.group+' · '+s.label
export const maxHarmonicState=16*1024*1024
export function validHarmonicOrigin(s:AdditiveOrigin){
  if(!s||!['Harmor','Harmless'].includes(s.kind)||!Number.isFinite(s.bpm)||s.bpm<10||s.bpm>522||
    typeof s.state!=='string'||s.state.length<12||s.state.length>Math.ceil(maxHarmonicState/3)*4||
    s.state.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(s.state))return false
  if(s.edits===undefined)return true
  return !!s.edits&&typeof s.edits==='object'&&!Array.isArray(s.edits)&&Object.entries(s.edits).every(([key,value])=>{
    const p=isHarmonicKey(key)&&harmonicSpecs(s.kind).get(harmonicId(key))
    return !!p&&Number.isInteger(value)&&value>=p.min&&value<=(s.kind==='Harmless'&&p.tag===104?11:p.max)
  })
}
