import {describe,expect,it} from 'vitest'
import {fontChannel,fontMatches,parseFont,validateFont} from './font'
import {emptyProject,makeChannel} from './model'
import {parseProject} from './persistence'

const word=(x:number)=>[x&255,x>>>8&255]
const dword=(x:number)=>[...word(x),...word(x>>>16)]
const text=(value:string)=>Array.from(new TextEncoder().encode(value))
const name=(s:string)=>[...text(s),...Array(20-s.length).fill(0)]
const chunk=(key:string,bytes:number[])=>[...text(key),...dword(bytes.length),...bytes,...(bytes.length%2?[0]:[])]
const list=(key:string,...parts:number[][])=>chunk('LIST',[...text(key),...parts.flat()])
const gen=(op:number,value:number)=>[...word(op),...word(value)]
function fixture(options:{wide?:boolean;sampleID?:number;invalidIndex?:boolean;rom?:boolean}={}) {
  const phdr=[...name('Reed'),...word(34),...word(2),...word(0),...Array(12).fill(0),
    ...name('EOP'),...word(0),...word(0),...word(options.invalidIndex?100:1),...Array(12).fill(0)]
  const inst=[...name('Synth'),...word(0),...name('EOI'),...word(3)]
  const sample=[...name('Pulse'),...dword(0),...dword(48),...dword(4),...dword(32),...dword(8000),
    60,0xfb,...word(0),...word(options.rom?0x8001:1),...Array(46).fill(0)]
  const global=[...gen(34,-2400),...gen(37,200),...gen(38,-1200),...gen(54,1),...gen(58,63)]
  const first=[...gen(43,0x4040),...gen(44,0x5001),...gen(51,2),...gen(53,options.sampleID ?? 0)]
  const second=[...gen(43,0x6040),...gen(44,0x7f51),...gen(52,25),...gen(17,250),...gen(53,0)]
  const pdta=list('pdta',
    chunk('phdr',phdr),chunk('pbag',[...gen(0,0),...gen(3,0)]),chunk('pmod',Array(10).fill(0)),
    chunk('pgen',[...gen(43,0x5540),...gen(51,3),...gen(41,0),...gen(0,0)]),
    chunk('inst',inst),chunk('ibag',[...gen(0,0),...gen(5,0),...gen(9,0),...gen(14,0)]),
    chunk('imod',Array(10).fill(0)),chunk('igen',[...global,...first,...second,...gen(0,0)]),chunk('shdr',sample))
  const pcm=Array.from({length:48},(_,i)=>i%2?0x7fff:-0x7fff).flatMap(word)
  const sm24=options.wide ? chunk('sm24',Array(48).fill(77)) : []
  return Uint8Array.from(chunk('RIFF',[
    ...text('sfbk'),...list('INFO',chunk('ifil',[2,0,4,0]),chunk('INAM',text('Odd'))),
    ...list('sdta',chunk('smpl',pcm),sm24),...pdta,
  ]))
}

describe('SoundFont 2 import',()=>{
  it('combines preset, instrument and global generators with key and velocity splits',()=>{
    const bank=parseFont(fixture())
    expect(bank.name).toBe('Odd')
    expect(bank.presets).toEqual([{id:0,name:'Reed',program:34,bank:2}])
    const patch=bank.patch(0)
    expect(patch.samples).toHaveLength(1)
    expect(patch.samples[0]).toMatchObject({root:63,tune:-.05,duration:48/8000,loopStart:4/8000,loopEnd:32/8000})
    expect(patch.zones).toMatchObject([
      {low:64,high:64,velMin:1,velMax:80,tune:5,attack:.25,sustain:.1,release:.5},
      {low:64,high:85,velMin:81,velMax:127,tune:3.25,pan:.5},
    ])
    expect(validateFont(patch)).toBe(patch.samples[0]!.sample.length)
  })
  it.each([false,true])('writes standalone PCM WAV data from the sample pool with sm24=%s',wide=>{
    const patch=parseFont(fixture({wide})).patch(0)
    const wave=Uint8Array.from(atob(patch.samples[0]!.sample.split(',')[1]!),ch=>ch.charCodeAt(0))
    const view=new DataView(wave.buffer)
    expect(view.getUint32(24,true)).toBe(8000)
    expect(view.getUint16(34,true)).toBe(wide?24:16)
    expect(view.getUint32(40,true)).toBe(48*(wide?3:2))
    expect([...wave.slice(44,wide?47:46)]).toEqual(wide?[77,1,128]:[1,128])
  })
  it('matches both program and bank, and persists embedded audio without the input bank',()=>{
    const font=parseFont(fixture())
    const p=emptyProject()
    const a=makeChannel('keys','A',1), b=makeChannel('keys','B',2)
    a.midiProgram=b.midiProgram=34
    a.midiBank=2
    p.channels.push(a,b)
    const matches=fontMatches(font,p.channels)
    expect([...matches.keys()]).toEqual([a.id])
    Object.assign(a,fontChannel(font.patch(matches.get(a.id)!.id),'test.sf2'))
    expect(parseProject(JSON.parse(JSON.stringify(p))).channels[0]?.font?.zones).toHaveLength(2)
    a.font!.zones[0]!.source=10
    expect(()=>parseProject(p)).toThrow(/SoundFont zone/)
  })
  it('rejects malformed headers, tables, bad indices, ROM samples and invalid stored patches',()=>{
    expect(()=>parseFont(fixture().slice(0,-1))).toThrow(/length/)
    expect(()=>parseFont(new Uint8Array(0))).toThrow(/signature/)
    expect(()=>parseFont(fixture({invalidIndex:true}))).toThrow(/zone index/)
    expect(()=>parseFont(fixture({sampleID:2})).patch(0)).toThrow(/sample index/)
    expect(()=>parseFont(fixture({rom:true})).patch(0)).toThrow(/ROM/)
    const patch=parseFont(fixture()).patch(0)
    patch.samples[0]!.loopEnd=10
    expect(()=>validateFont(patch)).toThrow(/loop/)
  })
})
