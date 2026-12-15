import { scaleSteps, scaleNames, type Scale, fitPitch } from './editorsTools'
import { drumKey } from './drumKit'
import type { Channel } from './model'

export const keyboardRows=['1234567890-=','QWERTYUIOP[]',"ASDFGHJKL;'",'ZXCVBNM,./']
export const keyboardNames=['Piano','Scale','Scale + chords','Triads','Sevenths','Jankó','Slices','Custom'] as const
export type KeyboardName=typeof keyboardNames[number]
export type KeyLayout=(number[]|null)[] // null passes through to shortcuts, [] reserves the key
export type Typing={
  name:KeyboardName;root:number;octave:number;scale:Scale;velocity:number;snap:boolean
  custom?:{title:string;layout:KeyLayout}
}
export const defaultTyping:Typing={name:'Piano',root:0,octave:4,scale:'Major',velocity:105,snap:false}
export function loadTyping():Typing {
  try {
    const t=JSON.parse(localStorage.getItem('orion.daw.typing')||'{}')
    const valid=(n:number,min:number,max:number)=>Number.isInteger(n)&&n>=min&&n<=max
    if(!keyboardNames.includes(t.name)||!valid(t.root,0,11)||!valid(t.octave,0,8)||
       !scaleNames().includes(t.scale)||!valid(t.velocity,1,127)||typeof t.snap!=='boolean')return defaultTyping
    if(t.name==='Custom'||t.custom) {
      const map=t.custom?.layout
      if(typeof t.custom?.title!=='string'||t.custom.title.length>160||!Array.isArray(map)||map.length!==52||
        !map.every(a=>a===null||Array.isArray(a)&&a.length<=16&&a.every(n=>valid(n,0,127))))return defaultTyping
    }
    return t
  } catch {return defaultTyping}
}

const symbols:Record<string,string>={Minus:'-',Equal:'=',BracketLeft:'[',BracketRight:']',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/'}
export function keySymbol(code:string) {
  return /^(Key[A-Z]|Digit[0-9])$/.test(code)?code.slice(-1):symbols[code]
}
const offsets=[0,14,28,42]
const white=[0,2,4,5,7,9,11]
function scaleStep(n:number,scale:number[]) {
  return 12*Math.floor(n/scale.length)+scale[n%scale.length]!
}
function noteNumber(token:string) {
  if(/^\d{1,3}$/.test(token))return +token
  const m=/^([A-G])([#B]?)(\d{1,2})$/.exec(token)
  if(!m)return NaN
  return 12*Number(m[3])+white['CDEFGAB'.indexOf(m[1]!)]!+(m[2]==='#'?1:m[2]==='B'?-1:0)
}

// Read FL keyboard layouts as bounded text only, including the reserved key
// positions between rows. Never pass an imported file to the OS shell.
export function readLayout(text:string):KeyLayout {
  if(text.length>16384)throw new Error('Choose a keyboard layout up to 16 KiB.')
  const lines=text.replace(/^\uFEFF/,'').trim().split(/\r\n?|\n/)
  if(lines.length!==52)throw new Error('A keyboard layout needs 52 lines, including the reserved keys.')
  return lines.map((line,i)=>{
    const value=line.trim().toUpperCase()
    if(value==='FREE')return null
    if(value==='LOCK')return []
    const notes=value.split(',').map(token=>noteNumber(token.trim()))
    if(notes.length>16||notes.some(n=>!Number.isInteger(n)||n<0||n>127))
      throw new Error('Invalid note on line '+(i+1)+'. Use C5, 60, a comma-separated chord, FREE or LOCK.')
    return [...new Set(notes)]
  })
}
export function keyChord(code:string,settings:Typing,channel?:Channel):number[]|undefined {
  const symbol=keySymbol(code)
  if(!symbol)return
  const r=keyboardRows.findIndex(row=>row.includes(symbol))
  if(r<0)return
  const col=keyboardRows[r]!.indexOf(symbol)
  const {name,scale,octave,root}=settings
  const base=octave*12+root
  const degrees=scaleSteps(scale)
  let pitches:number[]
  if(name==='Custom') {
    const chord=settings.custom?.layout[offsets[r]!+col]
    if(!chord)return
    pitches=chord.map(n=>base+n-48)
  } else if(name==='Piano') {
    const pad=channel&&drumKey(channel,code)
    if(pad!==undefined)return [pad]
    const at=base+(r<2?12:0)
    if(r%2)pitches=[at+scaleStep(col,white)]
    else {
      const current=scaleStep(col,white),prev=col?scaleStep(col-1,white):-1
      if(current-prev<2)return []
      pitches=[at+current-1]
    }
  } else if(name==='Slices')pitches=col>=8?[]:[base+12+(3-r)*8+col]
  else if(name==='Jankó')pitches=[base+9+r+col*2]
  else {
    const chords=name==='Sevenths'||name==='Triads'||name==='Scale + chords'&&r===0
    const origin=base+12*(name==='Scale + chords'&&r===0?1:3-r)
    pitches=(chords?(name==='Sevenths'?[0,2,4,6]:[0,2,4]):[0]).map(d=>origin+scaleStep(col+d,degrees))
  }
  const notes=pitches.filter(n=>n>=0&&n<=127)
  return settings.snap?[...new Set(notes.map(n=>fitPitch(n,root,scale)))]:notes
}
export const keyCode=(symbol:string)=>Object.keys(symbols).find(k=>symbols[k]===symbol)??(/\d/.test(symbol)?'Digit':'Key')+symbol
