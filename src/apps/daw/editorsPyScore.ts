import { clamp, uid, type Note } from './model'
import { timeSpan } from './editorsSelection'
import { inScale } from './editorsTools'
import type { ScriptInput, ScriptResult } from './editorsScript'
import { translatedScore } from './editorsPyFactory'
import { parseScoreText } from './editorsPyParse'
import { label, numeric, runScoreText, type PyHost, type PyNote, type Value } from './editorsPyRun'

export type PianoField={name:string;value:number;min:number;max:number;integer:boolean;choices?:string[];toggle?:boolean}
export type PianoPreview=ScriptResult&{
  fields:PianoField[];translation?:string;name:string;description:string;selection?:Set<string>;selectionOnly:boolean
}
const limit=40000
const unknown=(name:string):never=>{throw Error('Unsupported score operation “'+name.slice(0,48)+'”.')}
function control(method:string,args:Value[]):PianoField{
  const name=label(args[0])
  if(!name.trim()||name.length>128)throw Error('Use a short, unique control name.')
  let min=0,max=1,integer=false,defaultValue=args[1],toggle=false
  let choices:string[]|undefined
  switch(method){
    case 'addinput':break
    case 'addinputcheckbox':integer=toggle=true;break
    case 'addinputknob':case 'addinputknobint':
      min=numeric(args[2]);max=numeric(args[3])
      integer=method==='addinputknobint'
      break
    case 'addinputcombo':{
      const values=typeof args[1]==='string'?args[1].split(','):args[1]
      if(!Array.isArray(values)||!values.length||values.length>256)throw Error('Use up to 256 choices in a list.')
      choices=values.map(v=>label(v).slice(0,120))
      max=choices.length-1
      defaultValue=args[2]
      integer=true
      break
    }
    default:return unknown(method)
  }
  if(min>max||max-min>1e8)throw Error('Check the control range.')
  return {name,value:clamp(numeric(defaultValue),min,max),min,max,integer,choices,toggle}
}

/** Project edits happen only after the user accepts a complete preview. */
export function pianoPreview(input:ScriptInput,source:string,settings:ReadonlyMap<string,number>=new Map(),seed=1):PianoPreview{
  const {project,pattern,range,selected,channel,color}=input
  const original=input.notes.filter(n=>selected||!range||n.start>=range.start&&n.start<range.end)
    .sort((a,b)=>a.start-b.start||a.pitch-b.pitch)
  if(original.length>limit)throw Error('Select at most 40,000 notes.')
  const rows:PyNote[]=original.map(note=>({kind:'note',note,selected}))
  const ppq=project.ppq??960,ticks=ppq/4
  const fields=new Map<string,PianoField>()
  const groups=new Map<string,number>(),indexes=new Map<number,string>()
  const include=(key:string,index:number)=>{groups.set(key,index);indexes.set(index,key)}
  for(const n of original)if(n.group&&!groups.has(n.group))include(n.group,groups.size+1)
  let name='',description='',edits=false,selectionChanged=false,state=seed>>>0,allocated=0
  function fresh(base?:PyNote):PyNote{
    if(++allocated>limit*2)throw Error('Too many temporary notes.')
    const note:Note=base?{...base.note,id:uid()}:{id:uid(),channel,start:0,length:4,pitch:60,velocity:.8,color}
    delete note.rackStep
    return {kind:'note',note,selected:base?.selected??false}
  }
  function get(value:Value|undefined){
    const i=numeric(value)
    if(!Number.isInteger(i)||!rows[i])throw Error('Choose a note index within the score.')
    return i
  }
  const helper=Array.from({length:12},(_,i)=>+!inScale(i,input.root,input.scale)).join(',')
  const host:PyHost={
    random:()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296),
    read(obj,key){
      if(obj.kind==='score'){
        switch(key){
          case 'PPQ':return ppq
          case 'tsnum':return project.signature?.numerator??4
          case 'tsden':return project.signature?.denominator??4
          case 'snap_root_note':return input.root
          case 'snap_scale_helper':return helper
          case 'noteCount':return rows.length
        }
      }
      if(obj.kind==='note'){
        const n=obj.note
        switch(key){
          case 'time':return Math.round(n.start*ticks)
          case 'length':return Math.max(1,Math.round(n.length*ticks))
          case 'number':return n.pitch
          case 'color':return n.color??0
          case 'velocity':return n.velocity
          case 'release':return n.release??.5
          case 'fcut':return n.modX??.5
          case 'fres':return n.modY??.5
          case 'pan':return ((n.pan??0)+1)*.5
          case 'slide':return +!!n.slide
          case 'porta':return +!!n.portamento
          case 'pitchofs':return Math.round((n.fine??0)/10)
          case 'muted':return +!!n.muted
          case 'group':return n.group?groups.get(n.group)??0:0
          case 'selected':return +obj.selected
        }
      }
      return unknown(key)
    },
    write(obj,key,value){
      if(obj.kind!=='note')throw Error('Only note properties are writable.')
      const x=numeric(value),i=Math.round(x),unit=clamp(x,0,1)
      if(key==='selected'){selectionChanged=true;obj.selected=!!x;return}
      edits=true
      const n=obj.note={...obj.note}
      delete n.rackStep
      switch(key){
        case 'number':n.pitch=clamp(i,0,127);break
        case 'time':n.start=Math.max(0,i)/ticks;break
        case 'length':n.length=Math.max(1,i)/ticks;break
        case 'color':n.color=clamp(i,0,15);break
        case 'velocity':n.velocity=unit;break
        case 'release':n.release=unit;break
        case 'pan':n.pan=2*unit-1;break
        case 'fcut':n.modX=unit;break
        case 'fres':n.modY=unit;break
        case 'slide':n.slide=!!x;break
        case 'porta':n.portamento=!!x;break
        case 'muted':n.muted=!!x;break
        case 'pitchofs':n.fine=clamp(i,-120,120)*10;break
        case 'group':
          if(i<=0)delete n.group
          else{
            if(i>65535)throw Error('Use a group number between 0 and 65535.')
            if(!indexes.has(i))include(uid(),i)
            n.group=indexes.get(i)
          }
          break
        default:unknown(key)
      }
    },
    call(obj,key,args,spend){
      if(obj.kind==='flpianoroll'){
        if(key==='Note')return fresh()
        if(key==='ScriptDialog'){
          name=label(args[0]).slice(0,80)
          description=label(args[1]??'').slice(0,500)
          return {kind:'form'}
        }
      }
      if(obj.kind==='form'){
        if(key.toLowerCase()==='getinputvalue'){
          const name=label(args[0])
          const field=fields.get(name)
          if(!field)throw Error('Unknown input “'+name.slice(0,32)+'”.')
          return field.value
        }
        const field=control(key.toLowerCase(),args)
        if(fields.size>=64||fields.has(field.name))throw Error('Use up to 64 uniquely named controls.')
        const x=clamp(numeric(settings.get(field.name)??field.value),field.min,field.max)
        field.value=field.integer?Math.round(x):x
        fields.set(field.name,field)
        return 0
      }
      if(obj.kind==='note'&&key==='clone')return fresh(obj)
      if(obj.kind==='score'){
        switch(key){
          case 'getNote':return rows[get(args[0])]!
          case 'getDefaultNoteProperties':return fresh()
          case 'getTimelineSelection':return range?[Math.round(range.start*ticks),Math.round(range.end*ticks)]:[-1,-1]
          case 'getNextFreeGroupIndex':{
            let i=1
            while(indexes.has(i)){i++;spend(1)}
            return i
          }
          case 'addNote':{
            const item=args[0]
            if(typeof item!=='object'||Array.isArray(item)||item.kind!=='note')throw Error('Expected a note.')
            if(rows.length>=limit)throw Error('The result exceeds 40,000 notes.')
            rows.push(fresh(item))
            edits=true
            return 0
          }
          case 'deleteNote':{
            const i=get(args[0])
            spend(rows.length-i)
            rows.splice(i,1)
            edits=true
            return 0
          }
          case 'clearNotes':{
            spend(rows.length)
            if(numeric(args[0]??0)||!rows.some(n=>n.selected))rows.length=0
            else{
              let keep=0
              for(const row of rows)if(!row.selected)rows[keep++]=row
              rows.length=keep
            }
            edits=true
            return 0
          }
        }
      }
      return unknown(key)
    },
  }
  const adapted=translatedScore(source,original,ticks,settings,seed)
  if(!adapted)runScoreText(parseScoreText(source),host)
  else edits=true
  const next=(adapted?.next??rows.map(row=>row.note)).sort((a,b)=>a.start-b.start||a.pitch-b.pitch)
  if(next.some(n=>n.start+n.length>1e6||!Number.isFinite(n.start+n.length)))
    throw Error('The result would exceed the Piano roll length limit.')
  const span=(selected?timeSpan(original):range)??{start:0,end:pattern.length}
  const out=next.length?timeSpan(next):undefined
  const selection=selectionChanged?new Set(rows.filter(row=>row.selected).map(row=>row.note.id)):undefined
  if(!edits&&!selectionChanged&&original.length)throw Error('The script did not write any notes or change the selection.')
  return {name:adapted?.name??name,description:adapted?.description??description,fields:adapted?.fields??[...fields.values()],
    translation:adapted?.translation,original,next,counts:[next.length],selection,
    span:{start:Math.min(span.start,out?.start??Infinity),end:Math.max(span.end,out?.end??0)},selectionOnly:!edits}
}
