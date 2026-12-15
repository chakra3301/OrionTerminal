import { describe, expect, it } from 'vitest'
import { chTarget, fxTarget } from './automation'
import { exportFlp,exportFsc,exportMixerPreset,importMixerPreset,importSequence } from './formats'
import { readEffect,writeEffect } from './formatsFlEffects'
import { isValidEffect } from './fx'
import { defaultMini } from './mini'
import { emptyProject,makeChannel,type Effect } from './model'
import { parseProject } from './persistence'
import { stepNote } from './project'

const gate=[
  {x:0,y:1,shape:2,tension:0},{x:.25,y:0,shape:2,tension:0},
  {x:.25,y:1,shape:2,tension:0},{x:1,y:0,shape:0,tension:-.25},
]
const rise=[{x:0,y:0,shape:0,tension:0},{x:1,y:1,shape:0,tension:.5}]
function effects():Effect[] {
  return [
    {type:'lovephilter',params:{b0Type:4,b0Mode:3,b0VolumeLength2:8,localX:712,localY:114,pattern:2,
      b0VolumeSpeed:55674,b0VolumeTension:43,b0VolumePhase:21,b0VolumeSkew:-64,b0VolumePeriod:2,
      b3P5Speed:33028,b3P5Tension:-32,b3P5Period:2,b1P7Length3:8,
      follower:122,followerAttack:4196,followerRelease:7040,b6Bipolar:1,sampling:1},
      maps:{b0Volume2:gate,b0CutoffX:rise,b0PanInput:rise,b0VolumeLFO:gate,b6Shape:rise,b3P5LFO:gate,b1P73:rise},enabled:true,mix:1,amount:.5},
    {type:'grossbeat',params:{timeSlot:35,volumeSlot:2,timeMix:77,attack:0,release:1250,clicks:0,advance:1,dc:1},
      grossSlots:{time35:{trigger:3,position:5,oneShot:false,hold:1,linked:true,keyHeld:false},
        volume2:{trigger:1,position:0,oneShot:true,hold:0,linked:false,keyHeld:true}},
      maps:{time35:rise,volume2:gate},mapNames:{volume2:'Trémolo'},enabled:true,mix:1,amount:.5},
    {type:'pitcher',params:{gender:.25,speed:.75,fine:.625,key1:0,key3:0,key6:0,minimum:3,bypass9:1},
      enabled:true,mix:1,amount:.5},
    {type:'filter',params:{cutoff:491,reso:80,low:846,high:154,band:751,double:1,center:1},
      enabled:true,mix:1,amount:.5},
    {type:'fastlp',params:{cutoff:330,reso:572},enabled:true,mix:1,amount:.5},
  ]
}

describe('Native effects and generator links',()=>{
  it('keeps filter controls, Pitcher note switches and independent Gross Beat and Love Philter slot maps',()=>{
    for(const fx of effects()) {
      const back=importMixerPreset(exportMixerPreset(fx))!.effect
      expect(isValidEffect(back)).toBe(true)
      expect(back).toMatchObject(fx)
      if(fx.type==='grossbeat')expect(Object.keys(back.maps!)).toHaveLength(72)
      if(fx.type==='pitcher')expect(back.params).toMatchObject({key0:1,key7:1,bypass0:0})
      const {name,state}=writeEffect(fx)!
      expect(readEffect(name,new DataView(state.buffer,0,state.length-2),120)).toBeUndefined()
      state.fill(255)
      expect(readEffect(name,new DataView(state.buffer),120)).toBeUndefined()
    }
  })
  it('round trips the native PPQ, bank and slot selectors and MiniSynth controls without misrouting the wheel',()=>{
    const p=emptyProject()
    p.ppq=192
    p.bpm=115
    const c=makeChannel('mini','Motion',1)
    c.mini=defaultMini.slice()
    p.channels.push(c)
    const pat=p.patterns[0]!
    pat.notes=[stepNote(c.id,1/48,65,5/48,.8)]
    p.clips=[{id:'a',pattern:pat.id,track:0,start:0,length:16}]
    p.inserts[1]!.effects=effects()
    const keys=[chTarget(c.id,'mini18'),chTarget(c.id,'mini42'),fxTarget(0,'lovephilter','localX'),
      fxTarget(0,'lovephilter','b0Cutoff'),fxTarget(0,'lovephilter','pattern'),
      fxTarget(0,'lovephilter','b0VolumeSpeed'),fxTarget(0,'lovephilter','b6VolumeTension'),
      fxTarget(0,'lovephilter','b7P7Phase'),
      fxTarget(1,'grossbeat','timeSlot'),fxTarget(1,'grossbeat','volumeMix'),fxTarget(2,'pitcher','gender'),
      fxTarget(3,'filter','cutoff'),fxTarget(4,'fastlp','reso')]
    p.automation=[...keys,chTarget(c.id,'wheel')].map((target,i)=>({
      id:String(i),target,insert:1,points:[{step:0,value:.25},{step:16,value:.75}],
    }))
    const out=parseProject(importSequence(exportFlp(p),'fx.flp').project)
    const fresh=out.channels[0]!.id
    expect(out.ppq).toBe(192)
    expect(out.patterns[0]!.notes[0]).toMatchObject({start:1/48,length:5/48})
    expect(out.automation.map(a=>a.target.replace(fresh,c.id)).sort()).toEqual(keys.sort())
    expect(out.automation.every(a=>a.points[1]!.value===.75)).toBe(true)
    const score=importSequence(exportFsc(p,pat.id,c.id),'score.fsc').project
    expect(score.ppq).toBe(192)
    expect(score.patterns[0]!.notes[0]).toMatchObject({start:1/48,length:5/48})
  })
})
