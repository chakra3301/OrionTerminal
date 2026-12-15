import { clamp, uid, type Note } from './model'
import type { PianoField } from './editorsPyScore'

// Only these complete, unmodified factory revisions use an adapter. Never
// select behavior by filename, by the presence of a command or by executing
// source text. A saved preset retains our adapter ID and parameter values.
const factory=new Map([
  ['46ad31a5e30764550ac739bce67ae16914f9629ef189d2032abd8c26b5767847','Arpeggiator'],
  ['c8ed910701269b8b077bc9fc81a0d473a25db87e607c4c0b3f250889f79040a7','Humanize'],
])
export const humanizeSource='# Orion translation v1 · Humanize'
export const arpSource='# Orion translation v1 · Arpeggiator'
export async function adaptedScore(text:string) {
  if(!globalThis.crypto?.subtle)return text
  const input=new TextEncoder().encode(text.trim().replaceAll('\r\n','\n'))
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',input))
  const id=Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
  switch(factory.get(id)){
    case 'Humanize':return humanizeSource
    case 'Arpeggiator':return arpSource
    default:return text
  }
}

export function translatedScore(source:string,original:Note[],ticks:number,settings:ReadonlyMap<string,number>,variation:number){
  if(source!==arpSource&&source!==humanizeSource)return
  const fields:PianoField[]=[]
  function control(name:string,initial:number,min=0,max=1,choices?:string[]){
    const input=settings.get(name)??initial
    const value=clamp(choices?Math.round(input):input,min,max)
    fields.push({name,value,min,max,integer:!!choices,choices})
    return value
  }
  const menu=(name:string,value:number,choices:string[])=>control(name,value,0,choices.length-1,choices)
  const seed=()=>{
    const n=menu('Seed',0,['Variation',...Array.from({length:11},(_,i)=>String(i))])
    return n?n-1:variation
  }
  if(source===humanizeSource){
    const start=control('Start time range',.1)
    const shift=control('Start time offset',0,-1)
    const duration=control('Duration range',.1)
    const stretch=control('Duration offset',0,-1)
    const strength=control('Velocity range',.2)
    const gain=control('Velocity offset',0,-.5,.5)
    const distribution=menu('Distribution',2,['Uniform','Triangular','Quasi-normal'])
    const unit=ticks/(2<<menu('Start time reference',1,['1/32','1/64','1/128']))
    let rng=seed()
    function draw(){
      rng=(Math.imul(1103515245,rng)+12345)&0x7fffffff
      let x=rng/0x80000000
      if(distribution===1)x=x<=.5?Math.sqrt(.5*x):1-Math.sqrt(.5*(1-x))
      if(distribution===2)for(let i=0;i<3;i++)x=Math.acos(1-2*x)/Math.PI
      return x*2-1
    }
    const next=original.map(item=>{
      const note={...item}
      delete note.rackStep
      const offset=Math.round(note.start*ticks)+shift*unit
      note.start=Math.max(0,Math.trunc(offset+start*unit*draw()))/ticks
      note.length=Math.max(1,Math.trunc(Math.round(note.length*ticks)*(1+stretch)*(1+duration*draw())))/ticks
      note.velocity=clamp(note.velocity*(1+gain)*(1+strength*draw()),0,1)
      return note
    })
    return {name:'Humanize',fields,next,description:'Vary note starts, durations and velocities using the selected distribution.',
      translation:'Each note gets three independent values. The time reference sets the maximum shift. Duration and velocity vary proportionally. Starts stay at or after zero and lengths stay at least one project tick.'}
  }

  const step=ticks*.5*2**menu('Step length',1,['1/32','1/16','1/8'])
  const gate=control('Note length',1,.1,2)
  const mode=menu('Mode',1,['Random','Increasing','Decreasing'])
  const chance=control('Note probability',.85)
  const color=menu('Color',0,['All',...Array.from({length:16},(_,i)=>String(i+1))])-1
  let rng=seed()%65537
  const draw=()=>rng=(75*rng+74)%65537
  const match=(n:Note)=>color<0||(n.color??0)===color
  const next=original.filter(n=>!match(n))
  const input=original.filter(match).map(n=>({note:n,at:Math.round(n.start*ticks),length:Math.max(1,Math.round(n.length*ticks))}))
    .sort((a,b)=>a.at-b.at||a.note.pitch-b.note.pitch)
  let budget=1_600_000
  let alive:typeof input=[],cursor=0,index=0
  let at=Math.floor((input[0]?.at??0)/step)*step
  let last:Note|undefined
  while(index<input.length||alive.length) {
    budget-=alive.length+1
    if(budget<0||next.length>40000)throw Error('Use a shorter passage or longer arpeggiator steps.')
    alive=alive.filter(row=>row.at+row.length>at)
    if(!alive.length&&input[index]&&input[index]!.at>=at+step)at=Math.floor(input[index]!.at/step)*step
    while(input[index]&&input[index]!.at<at+step)alive.push(input[index++]!)
    if(alive.length){
      if(!mode)cursor=draw()%alive.length
      else if(cursor>=alive.length||cursor< -alive.length)cursor=mode===1?0:alive.length-1
      const chosen=alive.at(cursor)!.note
      if(draw()%10000<chance*10000){
        const start=Math.trunc(at)/ticks
        if(gate>1&&last?.pitch===chosen.pitch)last.length=Math.min(last.length,Math.max(1/ticks,start-last.start))
        last={id:uid(),channel:chosen.channel,pitch:chosen.pitch,color:chosen.color??0,velocity:chosen.velocity,
          start,length:Math.max(1,Math.trunc(step*gate))/ticks}
        next.push(last)
      }
      cursor+=mode===1?1:-1
    }
    at+=step
  }
  if(next.length>40000)throw Error('The result exceeds 40,000 notes.')
  return {name:'Arpeggiator',fields,next,description:'Step through the notes sounding in each interval.',
    translation:'Pitches follow note entry time, then low to high for chords. New notes keep the source color and velocity. Length and probability shape the rhythm. Other colors keep their original notes.'}
}
