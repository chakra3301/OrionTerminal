// Structural translation of a small MIDI scripting idiom. This reads literal
// addresses and recognized API calls from a syntax tree. No source is run,
// and no control flow survives in the resulting layout.
import { parseSurfaceText, problem, type Expr, type Statement } from './editorsPyParse'
import { blankProfile, byAction, type Profile } from './midiSurface'
import { addBinding, checkLayoutSize } from './midiSurfaceLayout'

type Filters={kind?:'cc'|'note';channel?:number;number?:number;button?:true}
type Translation={profile:Profile;fallbackChannel:boolean;fallbackKind:boolean;bank:boolean;fullPress:boolean}

const buttons=new Map(Object.entries({
  'transport.start()':'play','transport.stop()':'stop','transport.record()':'arm',
  'transport.setLoopMode()':'mode','transport.markerJumpJog(1)':'nextMarker','transport.markerJumpJog(-1)':'previousMarker',
  'ui.showWindow(midi.widPlaylist)':'playlist','ui.showWindow(midi.widPianoRoll)':'piano',
  'ui.showWindow(midi.widMixer)':'mixer','ui.showWindow(midi.widChannelRack)':'rack',
  'patterns.jumpToPattern((patterns.patternNumber()+1))':'nextPattern',
  'patterns.jumpToPattern((patterns.patternNumber()-1))':'prevPattern',
  'mixer.setTrackNumber((mixer.trackNumber()+1))':'nextBus',
  'mixer.setTrackNumber((mixer.trackNumber()-1))':'prevBus',
}))
const commands=new Map(Object.entries({
  'midi.FPT_Play':'toggle','midi.FPT_Stop':'stop','midi.FPT_Record':'arm','midi.FPT_Metronome':'click',
  'midi.FPT_Undo':'undo','midi.FPT_UndoUp':'redo','midi.FPT_F5':'playlist','midi.FPT_F6':'rack',
  'midi.FPT_F7':'piano','midi.FPT_F9':'mixer','midi.FPT_Loop':'mode',
}))
const api=new Set(['OnMidiMsg','OnMidiIn','OnNoteOn','OnControlChange'])
const volume='(value/127)'
const pan=new Set(['((value/63.5)-1)','(((value/127)*2)-1)','(((value*2)/127)-1)','((value-63.5)/63.5)'])
const numeric=(text:string)=>/^\d+$/.test(text)?Number(text):NaN

function actionFor(call:string,output:Translation){
  const button=buttons.get(call)
  if(button)return button
  const global=/^transport\.globalTransport\((midi\.FPT_\w+),(?:1|127|value)\)$/.exec(call)
  if(global)return commands.get(global[1]!)
  if(call==='channels.setChannelVolume(channels.selectedChannel(),'+volume+')')return 'chVolume'
  for(const str of pan)if(call==='channels.setChannelPan(channels.selectedChannel(),'+str+')')return 'chPan'
  const mixer=/^mixer\.(setTrackVolume|setTrackPan|setTrackStereoSep|soloTrack|muteTrack|setTrackNumber)\((mixer\.trackNumber\(\)|[0-8])(?:,(.*))?\)$/.exec(call)
  if(!mixer)return
  const [,method,track,value]=mixer
  const action=method==='setTrackVolume'&&value===volume?'volume':
    method==='setTrackPan'&&value&&pan.has(value)?'pan':
    method==='setTrackStereoSep'&&value&&pan.has(value)?'separation':
    value===undefined&&method==='soloTrack'?'solo':value===undefined&&method==='muteTrack'?'mute':
    value===undefined&&method==='setTrackNumber'?'select':undefined
  if(!action)return
  if(track==='mixer.trackNumber()')return action==='select'?undefined:action
  if(track==='0')return action==='volume'?'master':undefined
  if(action==='separation')return
  output.bank=true
  return action+(Number(track)-1)
}

export function translateController(source:string,filename:string,channel=0,kind:'cc'|'note'='cc'):Translation{
  checkLayoutSize(source)
  const ast=parseSurfaceText(source)
  const name=source.match(/^#\s*name\s*=\s*([^\r\n]+)/im)?.[1]??filename.replace(/^device_/i,'').replace(/\.py$/i,'')
  const output:Translation={profile:{...blankProfile(0),name:name.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,48)||'Controller'},
    fallbackChannel:false,fallbackKind:false,bank:false,fullPress:false}
  const constants=new Map<string,string>()
  const funcs=new Set<string>()
  const imports=new Map<string,string>()
  let event='',line=1
  // Convert a bounded literal or recognized member to its canonical spelling.
  // No lookups on host objects or evaluation of arithmetic are performed.
  function term(e:Expr,vars:Map<string,string>):string{
    const a=e.args[0]!,b=e.args[1]!
    if(e.op==='number'&&Number.isFinite(Number(e.name)))return String(Number(e.name))
    if(e.op==='name'){
      if(e.name==='True'||e.name==='False')return e.name
      const variable=vars.get(e.name)
      if(variable!==undefined)return variable
    }
    if(e.op==='field'&&a.op==='name'){
      if(a.name===event){
        if(['velocity','data2','controlVal'].includes(e.name))return 'value'
        if(['note','data1','controlNum'].includes(e.name))return 'number'
        if(['midiId','midiChan','status','handled'].includes(e.name))return e.name
      }else if(imports.has(a.name))return imports.get(a.name)+'.'+e.name
    }
    if(e.op==='unary'&&e.name==='-')return '-'+term(a,vars)
    if(e.op==='binary'&&['+','-','*','/'].includes(e.name))return '('+term(a,vars)+e.name+term(b,vars)+')'
    if(e.op==='call'&&a.op==='field')return term(a,vars)+'('+e.args.slice(1).map(q=>term(q,vars)).join(',')+')'
    return problem(line,'Use a literal MIDI address or a direct controller value.')
  }
  function restrict(f:Filters,cond:Expr,vars:Map<string,string>){
    const a=cond.args[0]!,b=cond.args[1]!
    if(cond.op==='binary'&&cond.name==='and'){restrict(f,a,vars);restrict(f,b,vars);return}
    function constrain(key:keyof Filters,value:NonNullable<Filters[keyof Filters]>){
      if(f[key]!==undefined&&f[key]!==value)problem(line,'Conflicting MIDI conditions.')
      Object.assign(f,{[key]:value})
    }
    if(cond.op==='compare'&&cond.args.length===2){
      const field=term(a,vars),constant=term(b,vars),n=numeric(constant)
      if(field==='value'&&(n===0&&['>','!='].includes(cond.name)||n===1&&cond.name==='>='||n===127&&cond.name==='==')){
        if(n===127)output.fullPress=true
        return constrain('button',true)
      }
      if(cond.name==='=='){
        if(field==='number'&&n<128){
          if(a.op==='field'&&a.name==='controlNum')constrain('kind','cc')
          if(a.op==='field'&&a.name==='note')constrain('kind','note')
          return constrain('number',n)
        }
        if(field==='midiChan'&&n<16)return constrain('channel',n)
        if(field==='midiId'&&(n===176||constant==='midi.MIDI_CONTROLCHANGE'))return constrain('kind','cc')
        if(field==='midiId'&&(n===144||constant==='midi.MIDI_NOTEON'))return constrain('kind','note')
        if(field==='status'&&(n>=144&&n<160||n>=176&&n<192)){
          constrain('kind',n<160?'note':'cc')
          return constrain('channel',n&15)
        }
      }
    }else if(term(cond,vars)==='value')return constrain('button',true)
    problem(line,'Use MIDI address equality, a channel filter or a nonzero button press.')
  }
  function mapFilter(f:Filters,action:string|undefined){
    if(!action)problem(line,'Only direct transport, window, channel and mixer controls can be mapped.')
    if(f.number===undefined)problem(line,'Each mapping needs an exact note or CC number.')
    const analog=byAction.get(action)?.analog
    if(analog&&f.button)problem(line,'Continuous controls must also accept zero.')
    if(f.channel===undefined)output.fallbackChannel=true
    if(!f.kind)output.fallbackKind=true
    try{
      output.profile=addBinding(output.profile,{action,kind:f.kind??kind,number:f.number,channel:f.channel??channel,
        source:'',behavior:analog?'jump':'press',feedback:false})
    }catch(error){problem(line,(error as Error).message)}
  }
  function statements(items:Statement[],filters:Filters,vars:Map<string,string>){
    for(const item of items){
      line=item.line
      const [a,b]=item.args
      if(item.code==='if'||item.code==='elif'){
        const branch={...filters}
        if(item.otherwise.length&&item.otherwise[0]!.code!=='elif'){
          if(item.body.length===1&&item.otherwise.length===1&&item.body[0]!.code==='expr'&&item.otherwise[0]!.code==='expr'&&
            term(a!,vars)==='transport.isPlaying()'&&term(item.body[0]!.args[0]!,vars)==='transport.stop()'&&
            term(item.otherwise[0]!.args[0]!,vars)==='transport.start()'){
            mapFilter(filters,'toggle');continue
          }
          problem(line,'Use one explicit address per action instead of a catch-all else.')
        }
        restrict(branch,a!,vars)
        statements(item.body,branch,new Map(vars))
        if(item.otherwise.length)statements(item.otherwise,filters,new Map(vars))
      }else if(item.code==='='){
        const value=term(b!,vars)
        if(a!.op==='field'&&term(a!,vars)==='handled'&&['1','True'].includes(value))continue
        if(a!.op==='name'&&a!.name!==event&&!vars.has(a!.name)&&!imports.has(a!.name)&&
          (/^\d+$/.test(value)||['number','value','midiId','status','midiChan'].includes(value))){
          vars.set(a!.name,value);continue
        }
        problem(line,'Assign literal numbers or MIDI event fields only.')
      }else if(item.code==='expr'&&a!.op==='call'){
        mapFilter(filters,actionFor(term(a!,vars),output))
      }else if(item.code!=='pass')problem(line,'Only direct input mappings are supported.')
    }
  }
  for(const item of ast){
    line=item.line
    if(item.code==='import'){
      for(let i=0;i<item.params.length;i+=2){
        const alias=item.params[i+1]!
        if(imports.has(alias)||constants.has(alias))problem(line,'Duplicate module or constant name.')
        imports.set(alias,item.params[i]!)
      }
    }else if(item.code==='='&&item.args[0]!.op==='name'){
      const id=item.args[0]!.name,value=term(item.args[1]!,constants)
      if(imports.has(id)||constants.has(id)||!/^\d+$/.test(value))problem(line,'Use unique numeric constants for addresses.')
      constants.set(id,value)
    }else if(item.code==='def'&&item.params.length===2&&api.has(item.params[0]!)){
      const fn=item.params[0]!
      if(funcs.has(fn))problem(line,'Duplicate input handler.')
      funcs.add(fn)
      event=item.params[1]!
      if(imports.has(event)||constants.has(event))problem(line,'Choose a different MIDI event name.')
      const filter:Filters=fn==='OnControlChange'?{kind:'cc'}:fn==='OnNoteOn'?{kind:'note'}:{}
      statements(item.body,filter,new Map(constants))
      event=''
    }else problem(line,'Use OnMidiMsg, OnMidiIn, OnControlChange or OnNoteOn. Device I/O and custom functions cannot be imported.')
  }
  if(!output.profile.links.length)throw Error('No supported MIDI mappings found.')
  return output
}
