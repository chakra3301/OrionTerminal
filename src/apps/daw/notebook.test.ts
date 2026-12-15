import { describe, expect, it } from 'vitest'
import { cloneEffect, isValidEffect } from './fx'
import { importMixerPreset, exportMixerPreset, exportFlp, importSequence, openFlSource, exportFlEdits } from './formats'
import { readBook, writeBook } from './formatsNotebook'
import { boldStyle, editRich, encodeRich, italicStyle, richText, toggleStyle } from './bookRichText'
import { newBook, pageLimit, setPageText, type NoteBookType } from './notebook'
import { emptyProject, makeChannel, type Effect } from './model'
import { stepNote } from './project'
import { changeMixer, fxTarget, targetValue } from './automation'
import { parseProject } from './persistence'

function notes(type:NoteBookType):Effect{
  const book=newBook(type)
  if(type==='htmlnote')book.address='https://example.invalid/test'
  else{
    for(const index of [1,25,100]){
      const text='♭🎹 Chord '+index+'\n'+'x'.repeat(index*3)
      book.pages.push({index,text,...(type==='notebook'?{rtf:encodeRich(text)}:{})})
    }
  }
  return {type,amount:.5,enabled:true,mix:1,book,...(type!=='htmlnote'?{params:{page:25}}:{})}
}

describe('notebook inserts',()=>{
  it.each(['notebook','notebook2','htmlnote'] as const)('round-trips %s without any readers for external content',type=>{
    const fx=notes(type),encoded=writeBook(fx)
    const loaded=readBook(type,new DataView(encoded.buffer))!
    expect(loaded).toEqual(fx)
    expect(isValidEffect(loaded)).toBe(true)
    expect(importMixerPreset(exportMixerPreset(fx))?.effect).toEqual(fx)
    expect(writeBook(loaded)).toEqual(encoded)
    expect(readBook(type,new DataView(encoded.buffer,0,encoded.length-1))).toBeUndefined()
  })
  it('preserves short, extended and ill-formed UTF-16 sequences in v0 and v1',()=>{
    const fx=notes('notebook2')
    for(const version of [0,1]){
      fx.book!.version=version
      fx.book!.editable=!!version
      for(const length of [254,255,256]){
        fx.book!.pages=[{index:1,text:'\ud800'+'景'.repeat(length-1)}]
        const bytes=writeBook(fx)
        expect(bytes[12]).toBe(Math.min(255,length))
        expect(readBook('notebook2',new DataView(bytes.buffer))).toEqual(fx)
      }
    }
  })
  it('preserves rich text styles across edits, treats control words as data and ignores embedded objects',()=>{
    const text='[4] 𝄞 \\\\ {voicing}\n\tA♭7'
    const first=toggleStyle(undefined,text,0,3,boldStyle)
    const second=toggleStyle(first,text,0,3,italicStyle)
    const last=editRich(second,text,text+'add9')
    expect(richText(last).text).toBe(text+'add9')
    expect(richText(last).runs[0]).toEqual({style:3,text:'[4]'})
    expect(richText('{\\rtf1 {\\object embedded}{\\*\\fldinst click}\\uc1\\u233?\\par }').text).toBe('é')
  })
  it('rejects duplicate and oversized pages, missing page data and unexpected versions',()=>{
    const fx=notes('notebook2')
    fx.book!.pages[0]!.index=25
    expect(isValidEffect(fx)).toBe(false)
    fx.book!.pages=[{index:100,text:'a'.repeat(pageLimit+1)}]
    expect(isValidEffect(fx)).toBe(false)
    fx.book!.pages=[]
    fx.book!.version=2
    expect(isValidEffect(fx)).toBe(false)
    expect(readBook('notebook2',new DataView(Uint8Array.from([1,0,0,0,1,0,0,0,2,0,0,0,255,0,0,0,64]).buffer))).toBeUndefined()
  })
  it('keeps page edits independent and restores page automation in score and source exchange',()=>{
    const p=emptyProject(),c=makeChannel('osc3','Tone',1)
    p.channels.push(c)
    p.patterns[0]!.notes=[stepNote(c.id,0,60,4,.8)]
    p.clips.push({id:'clip',track:0,start:0,length:16,pattern:p.patterns[0]!.id})
    const original=notes('notebook2')
    p.inserts[0]!.effects[1]=cloneEffect(original)
    const target={insert:0,target:fxTarget(1,'notebook2','page')}
    changeMixer(p,target,14)
    expect(targetValue(p,target)).toBe(14)
    p.automation.push({id:'pages',...target,points:[{step:0,value:0},{step:8,value:1}]})
    const {project,source}=openFlSource(exportFlp(p),'source.flp')
    const fx=project.inserts[0]!.effects[1]!
    expect(fx.params?.page).toBe(14)
    fx.book=setPageText(fx.book!,14,'Longer page\nPage follow')
    expect(original.book!.pages.length).toBe(3)
    changeMixer(project,target,100)
    expect(project.automation[0]?.target).toBe(target.target)
    const read=parseProject(importSequence(exportFlEdits(source,project),'edited.flp').project)
    expect(read.inserts[0]!.effects[1]!.book).toEqual(fx.book)
    expect(targetValue(read,target)).toBe(100)
    expect(read.automation[0]?.points.at(-1)?.value).toBeCloseTo(1)
  })
})
