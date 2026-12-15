import { Reader } from './formatsBinary'
import type { Effect } from './model'
import { encodeRich, richText } from './bookRichText'
import { bookLimit, isNoteBook, newBook, pageLimit, validBook, type NoteBookType } from './notebook'

// Preserve even isolated surrogate units found in legacy NoteBook 2
// pages. A Unicode decoder would replace them in an otherwise intact FST.
function utf16(bytes:Uint8Array){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let out=''
  for(let at=0;at<bytes.length;at+=2)out+=String.fromCharCode(view.getUint16(at,true))
  return out
}
function length(r:Reader){
  const byte=r.byte()
  return byte<255?byte:r.dword(true)
}
function latin(bytes:Uint8Array){
  let out=''
  for(let i=0;i<bytes.length;i+=16384)out+=String.fromCharCode(...bytes.subarray(i,i+16384))
  return out
}
export function readBook(type:NoteBookType,view:DataView):Effect|undefined{
  if(view.byteLength>3*bookLimit)return
  try{
    const r=new Reader(new Uint8Array(view.buffer,view.byteOffset,view.byteLength))
    const book=newBook(type)
    const fx:Effect={type,mix:1,amount:.5,enabled:true,book}
    book.version=r.dword(true)
    if(type==='htmlnote'){
      const n=length(r)
      if(n>8192)return
      book.address=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(r.take(n))
    }else{
      const page=r.dword(true)
      if(page<1||page>100)return
      fx.params={page}
      while(r.remaining>=4){
        const index=r.dword(true)
        if(index===0xffffffff)break
        if(index<1||index>100||book.pages.length>=100)return
        if(type==='notebook'){
          const size=r.dword(true)
          if(size>bookLimit)return
          const rtf=latin(r.take(size))
          if(!rtf.startsWith('{\\rtf'))return
          book.pages.push({index,rtf,text:richText(rtf).text})
        }else{
          const size=length(r)
          if(size>pageLimit)return
          book.pages.push({index,text:utf16(r.take(2*size))})
        }
      }
      const edit=r.byte()
      if(edit>1)return
      book.editable=!!edit
      if(book.version===1)book.size=r.dword(true)
    }
    if(r.remaining||!validBook(type,book))return
    return fx
  }catch{return}
}

export function writeBook(fx:Effect){
  if(!isNoteBook(fx.type))throw new Error('Select a notebook.')
  const b=fx.book??newBook(fx.type)
  if(!validBook(fx.type,b))throw new Error('Invalid notebook pages.')
  const parts:Uint8Array[]=[]
  function word(n:number){
    const d=new Uint8Array(4)
    new DataView(d.buffer).setUint32(0,n,true)
    parts.push(d)
  }
  function count(n:number){
    parts.push(Uint8Array.of(Math.min(255,n)))
    if(n>=255)word(n)
  }
  word(b.version)
  if(fx.type==='htmlnote'){
    const raw=new TextEncoder().encode(b.address??'')
    if(raw.length>8192)throw new Error('The HTML notebook address is too long.')
    count(raw.length)
    parts.push(raw)
  }else{
    word(Math.round(fx.params?.page??1))
    for(const p of b.pages){
      word(p.index)
      if(fx.type==='notebook'){
        const rtf=p.rtf&&richText(p.rtf).text===p.text?p.rtf:encodeRich(p.text)
        if(rtf.length>bookLimit)throw new Error('The formatted page is too large to export.')
        word(rtf.length)
        const d=new Uint8Array(rtf.length)
        for(let i=0;i<rtf.length;i++)d[i]=rtf.charCodeAt(i)
        parts.push(d)
      }else{
        // The prefix counts UTF-16 code units, not bytes or graphemes.
        count(p.text.length)
        const d=new Uint8Array(2*p.text.length),v=new DataView(d.buffer)
        for(let i=0;i<p.text.length;i++)v.setUint16(2*i,p.text.charCodeAt(i),true)
        parts.push(d)
      }
    }
    word(0xffffffff)
    parts.push(Uint8Array.of(+b.editable))
    if(b.version===1)word(b.size)
  }
  const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0))
  let at=0
  for(const p of parts){out.set(p,at);at+=p.length}
  return out
}
