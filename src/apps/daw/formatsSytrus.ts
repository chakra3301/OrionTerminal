import { readSytrusFx } from './formatsSytrusFx'
import { sytrusCutoff } from './fmMod'
export { sytrusCutoff } from './fmMod'
import { inflatePatch, patchLimit as limit } from './formatsInflate'
import { fmOperator, fmPatch, isFmSettings, type FmOperator, type FmWave, type FmSettings } from './fm'
import { emptyPartials, partialCycle } from './fmPartials'
import { curve } from './formatsCurve'
import { faderGain } from './levels'
import { clamp } from './model'
import { fmArtRelease, validEnvelope, type FmEnvelope } from './fmArt'
import { fmNeutral, scaledFm, type FmMap } from './fmMotion'
import type { FmBus } from './fmRouting'

export type SytrusTable={start:number;end:number;rev:number;size:number}
export type SytrusSection={base:number;tables:SytrusTable[][]}
export type SytrusTrace={revision?:number;parts:SytrusSection[]}
function encodeState(bytes:Uint8Array) {
  let raw=''
  for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return btoa(raw)
}

// Old patches carry an ANSI text length immediately before their comment.
// Later revisions store a short or extended length in UTF-16 code units.
const textOffsets:Record<number,number>={
  5:1075,6:1076,7:1077,12:1115,13:1116,14:1129,15:1133,17:1133,18:1136,19:1137,22:1137,
}
function operatorStart(v:number,data:DataView) {
  if(v>=23) {
    const n=data.getUint8(1137)
    return n===255?1180+2*data.getUint16(1138,true):1178+2*n
  }
  const pos=textOffsets[v]!
  return pos+44+data.getUint32(pos,true)
}

// The shape knob interpolates continuously. Use nearby named waves for
// standard shapes and synthesize a new single cycle from custom partials.
// Preserve the entire up-to-256-bin spectrum independently of the preview.
const waves:FmWave[]=['Sine','Triangle','Saw','Square','Pulse']
function timbre(data:DataView,v:number,ratioAt:number,envAt:number):Pick<FmOperator,'wave'|'points'|'shape'|'partials'> {
  const shape=envAt-(v>=12?44:47)
  const start=ratioAt+(v>=12?12:8)
  const phase=start+(shape-start)/2
  const p=emptyPartials()
  let custom=false
  for(let h=0;start+4*h<phase;h++){
    const amp=data.getFloat32(start+4*h,true),turn=data.getFloat32(phase+4*h,true)
    if(!(amp>=0&&amp<=1&&turn>=0&&turn<=1))continue
    p.levels[h]=amp;p.phases[h]=turn
    custom||=turn>0||amp>0&&(!!h||amp!==1)
  }
  const amount=clamp(data.getInt32(shape,true),0,512)
  if(custom||v>=17&&!p.levels.some(Boolean))return {wave:'Draw',points:partialCycle(p,64,amount),shape:amount||undefined,partials:p}
  return {wave:waves[Math.round(amount/128)]!,shape:amount}
}

// Articulator X/Y maps share the incoming curve convention of automation
// clips. Resample onto a fixed grid so a control lookup stays constant time.
function controller(data:DataView,pos:number,stride:number,count:number,neutral:number) {
  let x=0,active=false
  const points:{x:number;y:number;tension:number;shape:number}[]=[]
  for(let i=0;i<count;i++) {
    const at=pos+12+i*stride
    const delta=stride===24?data.getFloat64(at,true):data.getFloat32(at,true)
    const y=stride===24?data.getFloat64(at+8,true):data.getFloat32(at+4,true)
    const tension=data.getFloat32(at+(stride===24?16:8),true)
    const shape=stride===12?0:data.getUint8(at+stride-4)
    x+=delta
    if(delta<0||x>1.00001||![x,y,tension].every(Number.isFinite))return
    points.push({x,y:clamp(y,0,1),tension:clamp(tension,-1,1),shape})
    if(y!==neutral)active=true
  }
  if(!active)return
  let right=0
  return Array.from({length:65},(_,i)=>{
    const t=i/64
    while(right<count&&points[right]!.x<=t)right++
    if(!right)return points[0]!.y
    const a=points[right-1]!,b=points[right]
    if(!b||b.shape===2)return a.y
    return clamp(a.y+(b.y-a.y)*curve(b.shape,b.tension,(t-a.x)/(b.x-a.x)),0,1)
  })
}

// Time controls scale segment durations. Keep incoming shape/tension,
// sustain and loop indices as well as the editor's ADSR landmarks.
function articulation(data:DataView,start:number,bpm:number,targets=6,trace?:SytrusTrace,base=0) {
  const section:SytrusSection={base,tables:[]}
  trace?.parts.push(section)
  const read=(at:number)=>data.getInt32(at,true)
  let pos=start
  const motion:FmMap[]=Array.from({length:4},()=>({}))
  const maps:(number[]|undefined)[][]=Array.from({length:targets},()=>[])
  const curves:(FmEnvelope|undefined)[]=[]
  let amp=1,attack=.001,decay=.45,sustain=1,release=.02
  for(let target=0;target<targets;target++) {
    for(const [table,kind] of [1,2,3,3,3,3,3,3].entries()) {
      const rev=read(pos+4), count=read(pos+8)
      if(read(pos)!==kind||rev<0||rev>3||count<0||count>4096)return
      const stride=[12,16,24,24][rev]!
      const end=pos+12+count*stride
      const size=stride*count+(kind===3?32:kind===2&&rev===3?52:48)
      if(trace)(section.tables[target]??=[]).push({start:pos,end,rev,size})
      if(target<4&&table>=2&&(table<=5||table===7)&&count&&read(end+4)===-1){
        const m=controller(data,pos,stride,count,fmNeutral(targets!==6,target))
        if(m) {
          if(table===7)motion[target]!.unison=m
          else if(table>=4&&(targets===6?target===1||target===2:target===2||target===3))maps[target]![table-4]=m
          else motion[target]![(['key','velocity','x','y'] as const)[table-2]!]=m
        }
      }
      if(target<=3&&kind<=2&&count>0&&read(end+4)===-1) {
        const seconds=read(end)&1?60/bpm:.5
        const hold=read(end+16)
        const held=hold<0?count-1:Math.min(count-1,hold)
        const loop=read(end+12)
        const envelope:FmEnvelope={points:[],hold:hold<0?-1:held,loop:loop>=0&&loop<hold?loop:-1,
          bpm:read(end)&1?bpm:undefined}
        const global=targets===6?660:676
        const time=(n:number)=>clamp(read(end+20+4*n)/128,0,2)*clamp(read(global+4*n)/128,0,2)
        if(kind===1) {
          const knobs=readStages(data,end+20,4)
          if(knobs)envelope.knobs=knobs
          if(read(end+8)!==Math.min(1,count-1))envelope.attack=clamp(read(end+8),-1,count-1)
        }
        let elapsed=0,source=0,peak=0,peakAt=0,heldAt=0,level=0
        for(let i=0;i<count;i++) {
          const at=pos+12+i*stride
          const delta=rev>=2?data.getFloat64(at,true):data.getFloat32(at,true)
          const y=rev>=2?data.getFloat64(at+8,true):data.getFloat32(at+4,true)
          if(!Number.isFinite(delta)||!Number.isFinite(y))return
          const scale=i>held?3:i<=read(end+8)?0:1
          elapsed+=clamp(delta*seconds*time(scale),0,30)
          source+=clamp(delta*seconds,0,240)
          if(count<=128)envelope.points.push({time:source,level:y,
            tension:data.getFloat32(at+(rev>=2?16:8),true),shape:rev===0?0:data.getUint8(at+stride-4)})
          if(i<=held&&y>peak){peak=y;peakAt=elapsed}
          if(i===held){level=y;heldAt=elapsed}
        }
        if(validEnvelope(envelope)){
          if(kind===1)curves[target]=envelope
          else motion[target]!.lfo={amount:envelope,speed:clamp(read(end+20)/65536,0,1),
            sync:!!(read(end)&1),song:!!(read(end)&2),
            shape:clamp(read(end+24)/128,-1,1)||undefined,
            skew:clamp(read(end+28)/128,-1,1)||undefined,
            pulse:clamp(read(end+32)/128,-1,1)||undefined}
        }
        if(kind===1&&target===1&&peak>0) {
          amp=curves[target]?1:clamp(peak,0,1)
          attack=clamp(peakAt,0,8)
          decay=clamp(heldAt-peakAt,.001,12)
          sustain=clamp(level/peak,0,1)
          if(held<count-1)release=clamp(elapsed-heldAt,.001,8)
        }
      }
      pos+=size
    }
    pos+=16
  }
  if(pos>data.byteLength)return
  const extra=motion.some(m=>Object.keys(m).length)?motion:undefined
  return {next:pos+24,amp,maps,curves,extra,env:{attack,decay,sustain,release}}
}

function readStages(data:DataView,at:number,count:number) {
  const values=Array.from({length:count},(_,i)=>clamp(data.getInt32(at+4*i,true)/256+(i%4===2?.5:0),0,1))
  return values.some(v=>v!==.5)?values:undefined
}

function readFilters(data:DataView,v:number,start:number,bpm:number,fm:FmSettings,trace?:SytrusTrace) {
  const raw=(at:number)=>data.getInt32(at,true)
  const filters:FmBus[]=[]
  const gain=(v:number)=>Math.sign(v)*faderGain(clamp(Math.abs(v)/256,0,1))
  const route=(row:number,col:number)=>gain(raw(12+4*(row*9+col)))
  const bus=(i:number)=>route(i,8)
  let pos=start
  for(let i=0;i<3;i++) {
    const map=pos+40+(v>=9?48:41)
    const stride=[12,16,24,24][raw(map+4)]
    const count=raw(map+8)
    if(!stride||count<0||count>4096||raw(map)!==3)return
    const art=articulation(data,map+48+stride*count+(v>=12?1:0),bpm,8,trace,pos)
    if(!art)return
    const low=raw(pos+16),band=raw(pos+20),high=raw(pos+24)
    const mode=band>low&&band>high?'bandpass':high>low?'highpass':low&&high?'notch':'lowpass'
    filters.push({filter:raw(pos)===0?'off':mode,cutoff:sytrusCutoff(raw(pos+8)),resonance:clamp(1+2.5*(raw(pos+12)/256)**2,.35,15),
      bands:[low,band,high].map(n=>faderGain(clamp(n/128,0,1))),
      cutoffX:art.maps[2]![0],cutoffY:art.maps[2]![1],resonanceX:art.maps[3]![0],resonanceY:art.maps[3]![1],
      maps:art.extra,panEnv:art.curves[0],volumeEnv:art.curves[1],cutoffEnv:art.curves[2],resonanceEnv:art.curves[3],
      input:fm.operators.map((_,k)=>route(6+i,k)),output:bus(6+i),aux:route(6+i,7),stages:clamp(raw(pos),0,5),
      next:i<2?gain(raw(pos+36)):0})
    pos=art.next-40
  }
  const direct=fm.operators.map((_,k)=>bus(k))
  const aux=fm.operators.map((_,k)=>route(k,7))
  let primary=0,weight=0
  const routed=filters.some(f=>f.input.some(Boolean))
  for(let i=0;i<6;i++) {
    const op=fm.operators[i]!
    const level=Math.max(Math.abs(direct[i]!),Math.abs(aux[i]!),...filters.map(f=>Math.abs(f.input[i]!)))
    op.output=level
    if(!level)continue
    direct[i]=direct[i]!/level
    aux[i]=aux[i]!/level
    let chain=0
    for(let j=0;j<3;j++) {
      const filter=filters[j]!
      const input=filter.input[i]!+chain
      filter.input[i]=filter.input[i]!/level
      const strength=Math.abs(input)*Math.max(Math.abs(filter.output),Math.abs(filter.aux??0))
      chain=input*filter.next
      if(strength>weight){weight=strength;primary=j}
    }
  }
  if(routed||direct.some(n=>n<0)||aux.some(Boolean)||filters.some(f=>f.aux))fm.routing={direct,aux,filters,primary}
  if(routed) {
    const selected=filters[primary]!
    fm.filter=selected.filter
    fm.cutoff=selected.cutoff
    fm.resonance=selected.resonance
    fm.cutoffX=selected.cutoffX?.slice();fm.cutoffY=selected.cutoffY?.slice()
    fm.resonanceX=selected.resonanceX?.slice();fm.resonanceY=selected.resonanceY?.slice()
  }
  return true
}

// The compressed data stays passive. Source edits validate it again and
// patch recognized controls only. The synth uses the decoded model below.
export function readSytrus(payload:Uint8Array,bpm:number,trace?:SytrusTrace) {
  if(payload.length<12||payload.length>limit)return
  try {
    const header=new DataView(payload.buffer,payload.byteOffset,4)
    const group=header.getUint16(0,true),revision=header.getUint16(2,true)
    const v=revision||group
    if(trace)trace.revision=v
    if(revision&&group!==3)return
    if(!textOffsets[v]&&!(v>=23&&v<=25))return
    const data=inflatePatch(payload)
    if(!data)return
    const raw=(at:number)=>data.getInt32(at,true)
    const route=(to:number,from:number)=>clamp(raw(12+4*(9*to+from))/256,-1,1)
    let r=operatorStart(v,data)
    const fm=fmPatch([],[],{
      stages:readStages(data,660,8),fx:readSytrusFx(v,data),
      unison:clamp(raw(692),1,9),width:clamp(raw(696)/128,0,1),
      unisonLevel:clamp(raw(700)/128,0,1),unisonPhase:clamp(raw(712)/128,0,1),
      native:true,detune:43.85*faderGain(clamp(raw(704)/256,0,1)),volume:faderGain(clamp(raw(0)/128,0,1.25)),
    })
    for(let i=0;i<6;i++) {
      const envAt=r+(v>=17?2104:v>=12?1080:247)
      const art=articulation(data,envAt,clamp(bpm,10,522),6,trace,r-40)
      if(!art)return
      const multiple=raw(r)/10000,offset=raw(r+4)/100
      const level=raw(r-36)/256
      const phase=clamp(raw(r-40)/256,0,1)
      fm.operators[i]=fmOperator(clamp(multiple,.0001,64),0,{
        ...timbre(data,v,r,envAt),...art.env,fixed:multiple===0,frequency:clamp(Math.abs(offset),.1,16000),
        offsetHz:multiple&&offset?clamp(offset,-9999.99,9999.99):undefined,
        phase:360*(phase-Math.round(phase)),pitchRange:clamp(raw(r-32),0,4800),
        maps:art.extra,inverted:level<0||undefined,panEnv:art.curves[0],volumeEnv:art.curves[1],modEnv:art.curves[2],pitchEnv:art.curves[3],
        level:clamp(art.amp*Math.abs(level),0,1),pan:route(i,6),
        levelX:art.maps[1]![0],levelY:art.maps[1]![1],modX:art.maps[2]![0],modY:art.maps[2]![1],
      })
      for(let j=0;j<6;j++)fm.matrix[i]![j]=route(j,i)
      r=art.next
    }
    const ring=fm.operators.map((_,i)=>fm.operators.map((_,j)=>route(j+9,i)))
    if(ring.some(row=>row.some(Boolean)))fm.ring=ring
    if(!readFilters(data,v,r-40,clamp(bpm,10,522),fm,trace))return
    if(!isFmSettings(fm))return
    if(!trace)fm.origin={state:encodeState(payload),bpm:clamp(bpm,10,522)}
    const releases=fm.routing?.filters.map(f=>f.volumeEnv?fmArtRelease(scaledFm(f.volumeEnv,fm,true,bpm)):0)??[]
    const release=Math.min(8,Math.max(.01,...fm.operators.filter(o=>o.output).map(o=>o.release),...releases))
    return {fm,release,shift:clamp(raw(8),-48,48),modX:clamp(raw(760)/512,0,1),modY:clamp(raw(764)/512,0,1)}
  } catch {
    // Decline corrupt payloads, truncated tables and unsupported revisions.
    return
  }
}
