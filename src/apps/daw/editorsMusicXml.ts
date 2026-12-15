import { divisions, spelled, type Notation } from './editorsNotation'
import type { Signature } from './editorsMeter'
import { clamp, makePattern, uid, type Note, type Project, type TimeMarker } from './model'
import { resizePattern } from './project'

const escape=(s:string)=>s.replace(/[\x00-\x1f]/g,' ').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const types=['whole','half','quarter','eighth','16th','32nd','64th']
export function musicXml(score:Notation,title:string,channel:string){
  return musicXmlParts([{score,name:channel}],title)
}

export function musicXmlParts(parts:{score:Notation;name:string}[],title:string){
  const names=parts.map(({name},i)=>'<score-part id="P'+(i+1)+'"><part-name>'+escape(name)+'</part-name></score-part>')

  const out=['<?xml version="1.0" encoding="UTF-8"?>','<score-partwise version="4.0">',
    '<work><work-title>'+escape(title)+'</work-title></work>',
    '<part-list>'+names.join('')+'</part-list>']
  let length=0
  for(const [i,part] of parts.entries()){
    const xml=partMusic(part.score,i+1)
    length+=xml.length
    if(length>musicXmlLimit-65536)throw Error('Select a shorter passage for MusicXML export.')
    out.push(xml)
  }
  out.push('</score-partwise>')
  const text=out.join('\n')
  if(new TextEncoder().encode(text).length>musicXmlLimit)throw Error('Select a shorter passage for MusicXML export.')
  return text
}

function partMusic(score:Notation,index:number){
  const out=['<part id="P'+index+'">']
  for(const [i,bar] of score.bars.entries()){
    const {numerator:n,denominator:d}=bar.signature
    out.push('<measure number="'+bar.number+'"'+(bar.partial?' implicit="yes"':'')+'>')
    const previous=score.bars[i-1]?.signature
    if(!previous||previous.numerator!==n||previous.denominator!==d){
      out.push('<attributes>')
      if(!i)out.push('<divisions>'+divisions+'</divisions>')
      out.push('<time><beats>'+n+'</beats><beat-type>'+d+'</beat-type></time>')
      if(!i){
        out.push('<staves>'+score.clefs.length+'</staves>')
        for(const [s,clef] of score.clefs.entries())out.push('<clef number="'+(s+1)+'"><sign>'+clef+
          '</sign><line>'+(clef==='G'?2:4)+'</line></clef>')
      }
      out.push('</attributes>')
    }
    if(!i&&index===1)out.push('<sound tempo="'+score.bpm+'"/>')
    for(const [s,tokens] of bar.staff.entries()){
      if(s)out.push('<backup><duration>'+bar.duration+'</duration></backup>')
      for(const token of tokens)for(let h=0;h<Math.max(1,token.heads.length);h++){
        const note=token.heads[h]
        out.push('<note'+(note?' dynamics="'+(note.velocity*127/90*100).toFixed(3)+'"':'')+'>')
        if(h)out.push('<chord/>')
        if(!note)out.push('<rest/>')
        else{
          const pitch=spelled(note.midi,score.flats)
          out.push('<pitch><step>'+pitch.letter+'</step>'+(pitch.alter?'<alter>'+pitch.alter+'</alter>':'')+
            '<octave>'+pitch.octave+'</octave></pitch>')
        }
        out.push('<duration>'+token.duration+'</duration>')
        if(note?.tieIn)out.push('<tie type="stop"/>')
        if(note?.tieOut)out.push('<tie type="start"/>')
        out.push('<voice>'+(s+1)+'</voice><type>'+types[token.flags+2]+'</type>')
        if(token.dotted)out.push('<dot/>')
        if(token.triplet)out.push('<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>')
        out.push('<staff>'+(s+1)+'</staff>')
        if(note?.tieIn||note?.tieOut){
          out.push('<notations>')
          if(note.tieIn)out.push('<tied type="stop"/>')
          if(note.tieOut)out.push('<tied type="start"/>')
          out.push('</notations>')
        }
        out.push('</note>')
      }
    }
    out.push('</measure>')
  }
  out.push('</part>')
  return out.join('\n')
}

type Hit={pitch:number;start:number;length:number;velocity:number;staff:number}
export type XmlPart={name:string;notes:Hit[];length:number;skipped:number;signatures:{step:number;signature:Signature}[]}
export const musicXmlLimit=32*1024*1024
const child=(el:Element,tag:string)=>Array.from(el.children).find(c=>c.localName===tag)
const value=(el:Element,tag:string)=>child(el,tag)?.textContent?.trim()??''
const error=(why:string):never=>{throw Error('MusicXML · '+why)}
function positive(text:string){
  const number=Number(text)
  if(!Number.isFinite(number)||number<=0||number>1e8)return error('Invalid duration or divisions.')
  return number
}

function readPart(part:Element,name:string):XmlPart {
  const notes:Hit[]=[],held=new Map<string,Hit>()
  let unit=1,step=0,skip=0,transpose=0,signature:Signature|undefined
  const signatures:XmlPart['signatures']=[]
  for(const measure of Array.from(part.children)){
    if(measure.localName!=='measure')continue
    let pos=0,prior=0,end=0
    for(const item of Array.from(measure.children)){
      const kind=item.localName
      if(kind==='attributes'){
        const div=value(item,'divisions')
        if(div)unit=4/positive(div)
        const trans=child(item,'transpose')
        if(trans)transpose=Number(value(trans,'chromatic'))+12*Number(value(trans,'octave-change'))
        const time=child(item,'time')
        if(time){
          const num=value(time,'beats').split('+').reduce((a,b)=>a+Number(b),0),den=Number(value(time,'beat-type'))
          if(Number.isInteger(num)&&num>=1&&num<=32&&[1,2,4,8,16,32].includes(den)&&
            (signature?.numerator!==num||signature.denominator!==den)){
            signature={numerator:num,denominator:den as Signature['denominator']}
            signatures.push({step,signature})
          }
        }
      }else if(kind==='backup'||kind==='forward'){
        pos=Math.max(0,pos+(kind==='backup'?-1:1)*positive(value(item,'duration'))*unit)
      }else if(kind==='note'){
        if(child(item,'grace')){skip++;continue}
        const duration=positive(value(item,'duration'))*unit
        const chord=!!child(item,'chord')
        const start=chord?prior:pos
        if(!chord){prior=start;pos+=duration}
        end=Math.max(end,start+duration)
        const raw=child(item,'pitch')??child(item,'unpitched')
        if(raw){
          const letter=value(raw,'step')||value(raw,'display-step')
          const idx='CDEFGAB'.indexOf(letter)
          const octave=Number(value(raw,'octave')||value(raw,'display-octave'))
          const pitch=Math.round((1+octave)*12+[0,2,4,5,7,9,11][idx]!+Number(value(raw,'alter'))+transpose)
          if(letter.length!==1||!Number.isInteger(pitch)||pitch<0||pitch>127||duration<1/1024){skip++;continue}
          const staff=Number(value(item,'staff'))||1
          const voice=staff+' '+value(item,'voice')+' '+pitch
          const ties=Array.from(item.children).filter(el=>el.localName==='tie').map(t=>t.getAttribute('type'))
          if(!ties.length){
            const notations=child(item,'notations')
            if(notations)for(const el of Array.from(notations.children))if(el.localName==='tied')ties.push(el.getAttribute('type'))
          }
          const priorHit=held.get(voice)
          const on=step+start
          let note:Hit
          if(priorHit&&ties.includes('stop')&&Math.abs(priorHit.start+priorHit.length-on)<.0001){
            note=priorHit
            note.length=on+duration-note.start
          }else{
            const dynamics=Number(item.getAttribute('dynamics')??110)
            note={pitch,start:on,length:duration,velocity:Number.isFinite(dynamics)?clamp(dynamics*.9/127,0,1):.8,
              staff:clamp(Math.round(staff),1,16)}
            notes.push(note)
          }
          if(ties.includes('start'))held.set(voice,note)
          else held.delete(voice)
        }else if(!child(item,'rest'))skip++
      }
      end=Math.max(end,pos)
    }
    if(signature&&measure.getAttribute('implicit')!=='yes')end=Math.max(end,signature.numerator*16/signature.denominator)
    step+=end
    if(step>1e6||notes.length>250000||signatures.length>1024)error('This part exceeds the project limits.')
  }
  return {name,notes,length:step,signatures,skipped:skip}
}

function stripComments(source:string){
  let at=0
  const chunks:string[]=[]
  for(;;){
    const start=source.indexOf('<!--',at)
    if(start<0)break
    const end=source.indexOf('-->',start+4)
    if(end<0||chunks.length>=100000)error('Invalid comments.')
    chunks.push(source.slice(at,start))
    at=end+3
  }
  chunks.push(source.slice(at))
  return chunks.join('')
}

// Resolve no entities, DTDs, stylesheet instructions or external files. A
// common PUBLIC score-partwise doctype is discarded before parsing the XML.
// Only scalars from direct children are read, no imported markup is rendered.
export function parseMusicXml(source:string):XmlPart[]{
  if(source.length>musicXmlLimit)error('Choose a score under 32 MiB.')
  const text=stripComments(source).replace(/^\uFEFF?\s*<\?xml\s+[^<>?]*\?>/i,'')
    .replace(/^\s*<!DOCTYPE\s+score-partwise\s+PUBLIC\s+"[^<>\[\]"]*"\s+"[^<>\[\]"]*"\s*>/,'').trim()
  if(/<!|<\?|\0/.test(text)||!/^<score-partwise[\s>]/.test(text))error('Use an uncompressed score-partwise XML file without DTDs or processing instructions.')
  let elements=0,depth=0
  for(const tag of text.matchAll(/<[^<>]*>/g)){
    if(tag[0][1]==='/')depth--
    else if(!tag[0].endsWith('/>'))depth++
    if(++elements>600000||depth>64||depth<0)error('Excessively complex score.')
  }
  if(depth)error('Incomplete XML.')
  const doc=new DOMParser().parseFromString(text,'application/xml')
  if(doc.documentElement.localName!=='score-partwise'||doc.querySelector('parsererror'))error('Malformed XML.')
  const names=new Map<string,string>()
  const list=child(doc.documentElement,'part-list')
  if(list)for(const el of Array.from(list.children)){
    if(el.localName==='score-part')names.set(el.getAttribute('id')??'',value(el,'part-name').slice(0,140))
  }
  const parts:XmlPart[]=[]
  for(const row of Array.from(doc.documentElement.children))if(row.localName==='part'){
    const parsed=readPart(row,names.get(row.getAttribute('id')??'')||'Part '+(parts.length+1))
    if(parsed.notes.length)parts.push(parsed)
    if(parts.length>512)error('More than 512 parts.')
  }
  if(!parts.length)error('No playable notes found.')
  return parts
}

export type ScorePlacement='new'|'replace'|'insert'
export function xmlImport(p:Project,patternId:string,channel:string,parts:XmlPart[],mode:ScorePlacement,at=0,colorStaff=false){
  const pattern=p.patterns.find(a=>a.id===patternId)
  if(!pattern||!parts.length)throw Error('Select a part first.')
  const name=parts.length===1?parts[0]!.name:'Imported score'
  const offset=mode==='insert'?Math.max(0,at):0
  const span=Math.max(...parts.map(a=>a.length))+offset
  const remaining=p.patterns.reduce((n,a)=>n+a.notes.length,0)-(mode==='replace'?pattern.notes.filter(n=>n.channel===channel).length:0)
  if(span>1e6||remaining+parts.reduce((n,a)=>n+a.notes.length,0)>250000)throw Error('The score would exceed the project limits.')
  const notes=parts.flatMap((part,i)=>part.notes.map(({staff,...note}):Note=>({
    ...note,start:offset+note.start,id:uid(),channel,color:colorStaff?(i+staff-1)%16:undefined,
  })))
  const created=mode==='new'?{...makePattern(p.patterns.length+1,span),name,notes}:undefined
  const changes:TimeMarker[]=created?parts[0]!.signatures.map(({signature,step})=>({
    signature,step,pattern:created.id,id:uid(),color:created.color,name:signature.numerator+'/'+signature.denominator,
  })):[]
  if(created&&(p.patterns.length>=1024||(p.markers?.length??0)+changes.length>1024||
    p.alternates?.some(row=>(row.markers?.length??0)+(p.markers??[]).filter(m=>m.pattern).length+changes.length>1024)))
    throw Error('Free a pattern or time markers before importing.')
  return {created,notes,apply:(d:Project)=>{
    if(created){
      d.patterns.push(created)
      if(changes.length)d.markers=[...d.markers??[],...changes]
      return
    }
    const dest=d.patterns.find(a=>a.id===patternId)
    if(!dest)return
    if(mode==='replace')dest.notes=dest.notes.filter(n=>n.channel!==channel)
    dest.notes=dest.notes.concat(notes)
    if(span>dest.length)resizePattern(d,patternId,span)
  }}
}
