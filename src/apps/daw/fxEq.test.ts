// @vitest-environment node
import { describe,expect,it } from 'vitest'
import type { Effect } from './model'
import { cloneEffect,eqWidth,filterNames,initialBands,isValidEffect,type EqBand } from './fx'
import { response } from './fxMath'
import { eqSections } from './fxEq'
import { compareEq } from './fxEqAudio'
import { createEqProcessor } from './fxEqDsp'
import { exportMixerPreset,importMixerPreset } from './formats'

const band=(type:EqBand['type'],order=0,width=25412):EqBand=>({
  type,gain:12,enabled:true,frequency:20*1000**(37114/65536),q:eqWidth(type).toQ(width),order,
})

describe('parametric EQ',()=>{
  it('matches measured corner gains for seven low-pass orders and the neutral cutoff',()=>{
    for(const [i,db] of [4.38,4.42,4.92,4.49,1.48,-1.53,-4.54].entries()){
      const point=band('lowpass',i-3)
      expect(Math.abs(response([point],44100,1)(point.frequency)-db)).toBeLessThan(.03)
    }
    expect(response([band('lowpass',0,36068)],44100,1)(1000)).toBeCloseTo(-3.01,1)
  })
  it('keeps sharp peaks reciprocal for cuts and plots the effect of shelf bandwidth',()=>{
    const row=band('peaking',-3)
    const up=response([row],44100,1),down=response([{...row,gain:-12}],44100,1)
    for(const f of [50,320,440,890,1000,1320,1500,3000,8000])expect(up(f)+down(f)).toBeCloseTo(0,8)
    expect(up(1000)).toBeCloseTo(12,3)
    expect(Math.abs(up(500)-2.2)).toBeLessThan(.35)
    expect(response([band('lowshelf',0,40124)],44100,1)(500)).toBeCloseTo(11.10,1)
    expect(response([band('lowshelf',0,0)],44100,1)(500)).toBeCloseTo(13.47,1)
  })
  it('keeps the secondary bank independent, validated and portable in mixer presets',()=>{
    const fx:Effect={enabled:true,amount:.5,mix:1,type:'eq',eqQuality:1,bands:initialBands(),params:{trim:-6}}
    fx.bands![1]=band('highpass',-3)
    Object.assign(fx,compareEq(fx,'copy'))
    fx.bands![1]!.type='bandpass'
    fx.params!.trim=-1
    Object.assign(fx,compareEq(fx,'swap'))
    expect(fx.eqCompare?.active).toBe('b')
    expect(fx.bands![1]!.type).toBe('highpass')
    expect(fx.params!.trim).toBe(-6)
    const back=importMixerPreset(exportMixerPreset(fx))!.effect
    expect(isValidEffect(back)).toBe(true)
    expect(back.bands![1]).toMatchObject({order:-3,type:'highpass'})
    expect(back.eqQuality).toBe(1)
    expect(back.eqCompare?.trim).toBe(-1)
    expect(back.eqCompare?.bands[1]?.type).toBe('bandpass')
    const copy=cloneEffect(back)
    copy.eqCompare!.bands[1]!.order=1.5
    expect(isValidEffect(copy)).toBe(false)
    expect(back.eqCompare?.bands[1]?.order).toBe(-3)
    expect(isValidEffect({...back,eqQuality:4})).toBe(false)
    expect(isValidEffect({...back,eqCompare:{bands:null,active:'a',trim:0}})).toBe(false)
  })
  it('remains stable under stereo impulse and width, frequency and gain sweeps',()=>{
    const processor=createEqProcessor(44100,eqSections)
    const input=[new Float32Array(128),new Float32Array(128)]
    const output=[new Float32Array(128),new Float32Array(128)]
    for(const type of Object.keys(filterNames) as EqBand['type'][]){
      for(const order of [-3,0,3]){
        processor.setup({double:order!==0,bands:[{type,order}]})
        for(let i=0;i<=32;i++){
          const v=i/32
          input[0]![0]=i===0?.05:0
          processor.run(input,output,{frequency0:Float32Array.of(20*1000**v),gain0:Float32Array.of(36*v-18),width0:Float32Array.of(v)})
          expect(output[0]!.every(v=>Number.isFinite(v)&&Math.abs(v)<128)).toBe(true)
          expect(output[1]!.every(v=>v===0)).toBe(true)
        }
      }
    }
  })
})
