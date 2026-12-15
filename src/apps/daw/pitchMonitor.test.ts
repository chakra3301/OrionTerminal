import { expect, it } from 'vitest'
import { checkMonitor, makeMonitor, monitorRecorder, monitorDefaults, type MonitorSettings } from './pitchMonitor'

function rendered(f:number,rate=48000,options:Partial<MonitorSettings>={}){
  const proc=makeMonitor(rate,{...monitorDefaults,mask:4095,...options})
  const length=rate
  let crossings=0,start=-1,end=-1,last=0,error=0,energy=0
  for(let i=0;i<length;i++){
    const v=.31*Math.sin(2*Math.PI*f*i/rate)
    proc.tick(v,-v*.5)
    if(i<length*.4)continue
    if(last<0&&proc.l>=0){
      const position=i-proc.l/(proc.l-last)
      if(start<0)start=position
      else crossings++
      end=position
    }
    last=proc.l
    energy+=proc.l**2
    error=Math.max(error,Math.abs(proc.r+proc.l*.5))
  }
  return {f:crossings*rate/(end-start),input:proc.hz,target:proc.aim,error,energy:Math.sqrt(energy/(rate*.6))}
}

it('does not restore monitoring or allow excessive gain / invalid correction',()=>{
  expect(monitorDefaults.level).toBe(0)
  expect(()=>checkMonitor(undefined)).not.toThrow()
  expect(()=>checkMonitor({...monitorDefaults,level:51})).toThrow()
  expect(()=>checkMonitor({...monitorDefaults,print:true})).toThrow()
  expect(()=>checkMonitor({...monitorDefaults,mask:4095,print:true,level:0})).not.toThrow()
})

it('corrects sharp and flat voices without narrowing stereo or accumulating alignment error',()=>{
  for(const rate of [8000,44100,48000,96000,192000])
    for(const [f,goal] of [[107.8,110],[224,220],[431,440],[456,466.16376]] as const){
      const value=rendered(f,rate)
      expect(Math.abs(value.input-f)).toBeLessThan(.6)
      expect(value.target).toBeCloseTo(goal,2)
      expect(Math.abs(value.f-goal)).toBeLessThan(.25)
      expect(value.error).toBeLessThan(1e-6)
      expect(value.energy).toBeGreaterThan(.19)
      expect(value.energy).toBeLessThan(.23)
    }
})
it('honors reference, pitch class mask, strength and detector floor',()=>{
  expect(rendered(445,44100,{reference:442}).f).toBeCloseTo(442,1)
  expect(rendered(448,44100,{mask:1<<11}).f).toBeCloseTo(493.883,1)
  expect(rendered(448,44100,{strength:50}).f).toBeCloseTo(Math.sqrt(448*440),1)
  expect(rendered(86,44100,{minimum:150}).target).toBe(0)
})
it('passes unvoiced audio through a single bounded delay',()=>{
  const run=makeMonitor(44100,{...monitorDefaults,mask:4095})
  let hits=0
  for(let i=0;i<44100;i++){
    run.tick(i===0?.25:0,0)
    if(run.l){expect(i).toBe(run.delay);hits++}
    expect(run.aim).toBe(0)
  }
  expect(hits).toBe(1)
})

it('records the original or corrected signal with identical frame boundaries and silence on the default output',()=>{
  for(const print of [true,false])for(const level of [8,0]){
    const start=5321,count=13939
    const raw=new Float32Array(count),out=new Float32Array(count),recorded=new Float32Array(count)
    for(let i=0;i<count;i++)raw[i]=.27*Math.sin(i*431*2*Math.PI/44100)
    let used=0
    const settings={...monitorDefaults,mask:4095,speed:8,print,level}
    const rec=monitorRecorder(44100,settings,(frame,l,r)=>{
      expect(frame).toBe(start+used)
      expect(l).toEqual(r)
      recorded.set(l,used);used+=l.length
    })
    for(let i=0;i<count;i+=128)
      rec.block(i+start,raw.subarray(i,i+128),undefined,out.subarray(i,i+128))
    rec.finish();rec.finish()
    expect(used).toBe(count)
    if(print)expect(recorded).not.toEqual(raw)
    else expect(recorded).toEqual(raw)
    if(!level)expect(out.every(v=>v===0)).toBe(true)
    else{
      const delay=makeMonitor(44100,settings).delay
      expect(out[delay+1]).toEqual(raw[1])
      if(print)expect(out.subarray(delay)).toEqual(recorded.subarray(0,count-delay))
    }
  }
})
