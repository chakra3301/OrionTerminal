import { describe, expect, it } from 'vitest'
import { zlibSync } from 'fflate'
import { composeScene, wizardEntries, type SceneSource } from './sceneWizard'
import { readVisual, readVisualTemplate, writeVisual } from './formatsVisualizer'
import { localPictureType } from './visualArt'
import { makeVisual, validVisual } from './visualizer'

const view=(a:Uint8Array)=>new DataView(a.buffer,a.byteOffset,a.byteLength)
const base=(i:number):SceneSource=>({label:'Bright, blue sky',part:'Presets',effect:{
  type:'visualizer',mix:1,enabled:true,amount:.5,visual:makeVisual(i)}})
const hex=(bytes:Uint8Array)=>Array.from(zlibSync(bytes),n=>n.toString(16).padStart(2,'0')).join('')
describe('Visualizer wizard',()=>{
  it('keeps a layered scene editable and resolves text macros after a project transfer',()=>{
    const bg=base(0),fg=base(4),id=base(3)
    id.effect.visual!.text=['[title]','[author]','[comment]']
    const words=['Key change','Jay','Side A']
    const effect=composeScene({base:bg,front:fg,caption:id},words,7,{...makeVisual(),aspect:'9:16'},true)
    expect(effect.visual.layers.every(l=>l.input===7)).toBe(true)
    expect(effect.visual.aspect).toBe('9:16')
    expect(effect.visual.media.length).toBe(2)
    expect(bg.effect.visual!.media.length).toBe(0)
    const bytes=writeVisual(effect)
    const project=readVisual(view(bytes))!
    expect(writeVisual(project)).toEqual(bytes)
    const p=project.visual!
    expect(p.media.map(x=>x.name)).toEqual(['Bright, blue sky.fst','Bright, blue sky.fst'])
    expect(readVisualTemplate(p.media[1]!,p.text)?.text).toEqual(words)
    expect(readVisualTemplate(p.media[1]!,['Other','Artist',''])?.text).toEqual(['Other','Artist',''])
  })
  it('rejects malformed, nested, and excessive compressed layers',()=>{
    const v=base(0).effect
    const m={name:'nested.fst',embedded:hex(writeVisual(v).slice(4))}
    v.visual!.media=[m]
    const nested=hex(writeVisual(v).slice(4))
    expect(readVisualTemplate({...m,embedded:nested},[])).toBeUndefined()
    expect(readVisualTemplate({...m,embedded:hex(new Uint8Array(300000))},[])).toBeUndefined()
    expect(readVisualTemplate({...m,embedded:'00'},[])).toBeUndefined()
    expect(validVisual({...v.visual!,media:[{...m,embedded:'0f_0'}]})).toBe(false)
    expect(validVisual({...v.visual!,media:Array(9).fill(m)})).toBe(false)
  })
  it('retains a local asset reference and refuses embedded external code or data',()=>{
    const v=base(1).effect
    const name='Sample.png'
    v.visual!.media=[{name,factory:'[plugpath]Content/Bitmaps/'+name}]
    expect(readVisual(view(writeVisual(v)))?.visual?.media).toEqual(v.visual!.media)
    expect(validVisual({...v.visual!,media:[{name,factory:'[plugpath]Content/Bitmaps/../Sample.png'}]})).toBe(false)
    const svg=(s:string)=>localPictureType('img.svg',new TextEncoder().encode('<svg>'+s+'</svg>'))
    expect(svg('<path d="M0 0h7v7Z"/>')).toBe('image/svg+xml')
    expect(svg('<image href="https://example.org/file"/>')).toBeUndefined()
    expect(svg('<script>alert(1)</script>')).toBeUndefined()
    expect(svg('<path onclick="run()"/>')).toBeUndefined()
    expect(svg('<style>@import url(https://example.org);</style>')).toBeUndefined()
  })
  it('limits the native preset chooser to visualizer folders',()=>{
    const files=['ZGameEditor Visualizer/ComboWizard/Foreground/Glitch.fst','ZGameEditor Visualizer/Test.FST',
      '3x Osc/Test.fst','Other/Glitch.fst','ZGameEditor Visualizer/Scene.png']
    const list=wizardEntries({name:'Files',truncated:false,entries:files.map(relative=>({
      name:relative.split('/').at(-1)!,relative,file:async()=>new File([],relative),
    }))})
    expect(list.map(i=>[i.label,i.part])).toEqual([['Glitch','Foreground'],['Test','Presets']])
  })
})
