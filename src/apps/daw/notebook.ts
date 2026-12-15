export type NoteBookType='notebook'|'notebook2'|'htmlnote'
export const isNoteBook=(type:string):type is NoteBookType=>type==='notebook'||type==='notebook2'||type==='htmlnote'
export const noteBookNames={
  notebook:'Fruity NoteBook',notebook2:'Fruity NoteBook 2',htmlnote:'Fruity HTML NoteBook',
}
export type BookPage={index:number;text:string;rtf?:string}
export type BookState={
  version:number
  editable:boolean
  size:number
  pages:BookPage[]
  address?:string
}
export const pageLimit=131072
export const bookLimit=1048576
export function newBook(type:NoteBookType):BookState{
  return {version:type==='notebook'?1000:1,editable:true,size:12,pages:[]}
}
export const cloneBook=(book:BookState):BookState=>({...book,pages:book.pages.map(p=>({...p}))})
export function bookSize(book:BookState){
  return book.pages.reduce((n,p)=>n+p.text.length+(p.rtf?.length??0),0)
}
export function validBook(type:string,b:BookState){
  if(!isNoteBook(type)||!b||typeof b.editable!=='boolean'||!Number.isInteger(b.size)||b.size<6||b.size>96||
     !Array.isArray(b.pages)||b.pages.length>100||!Number.isInteger(b.version))return false
  if(type==='htmlnote')return (b.address===undefined||typeof b.address==='string'&&b.address.length<=8192)&&
    !b.pages.length&&b.version===1
  if(b.address!==undefined||!(type==='notebook'?b.version===1000:b.version===0||b.version===1))return false
  const seen=new Set<number>()
  for(const p of b.pages){
    if(!p||!Number.isInteger(p.index)||p.index<1||p.index>100||seen.has(p.index)||
      typeof p.text!=='string'||p.text.length>pageLimit||p.rtf!==undefined&&
      (type!=='notebook'||typeof p.rtf!=='string'||p.rtf.length>bookLimit||/[^\x00-\xff]/.test(p.rtf)))return false
    seen.add(p.index)
  }
  return bookSize(b)<=bookLimit
}
export function setPageText(b:BookState,index:number,text:string,rtf?:string){
  const page=b.pages.find(p=>p.index===index)
  const left=bookLimit-bookSize(b)+(page?.text.length??0)+(page?.rtf?.length??0)
  const str=text.slice(0,Math.min(pageLimit,left))
  const pages=b.pages.filter(p=>p.index!==index)
  if(str)pages.push({index,text:str,...(rtf&&str===text&&rtf.length+str.length<=left?{rtf}:{})})
  pages.sort((a,b)=>a.index-b.index)
  return {...b,pages}
}
