import { colors } from './editorsParameters'

export type PianoTheme={
  notes:string[];grid:string;contrast:number;segments:number
  inverted:boolean;shadow:boolean;rounded:boolean;sticky:boolean
  incremental:boolean;indicator:boolean;mini:boolean;lengths:boolean
}
export const defaultTheme:PianoTheme={
  notes:colors,grid:'#385561',contrast:12,segments:4,inverted:false,shadow:false,rounded:false,sticky:true,
  incremental:false,indicator:true,mini:true,lengths:true,
}
const hex=/^#[0-9a-f]{6}$/i
const valid=(value:unknown)=>typeof value==='string'&&hex.test(value)
function validNotes(notes:unknown):notes is string[] {
  return Array.isArray(notes)&&notes.length===16&&notes.every(valid)
}
// Same little-endian color word used by FL channel and track fields.
// Presets are text with numbered entries. Read in any order but never
// silently turn a partial or duplicate set into a saved display setting.
const rgb=(word:string)=>word.slice(4,6)+word.slice(2,4)+word.slice(0,2)
export function importPalette(text:string) {
  const notes=Array<string>(16).fill('')
  for(const line of text.trim().split(/\r?\n/)) {
    const match=/^Color(\d|1[0-5])=00([0-9a-f]{6})$/i.exec(line.trim())
    if(!match||notes[Number(match[1])])throw Error('Expected a numbered 16-color NCP preset.')
    notes[Number(match[1])]='#'+rgb(match[2]!).toLowerCase()
  }
  if(!validNotes(notes))throw Error('This palette is missing note colors.')
  return notes
}
export function exportPalette(notes:string[]) {
  if(!validNotes(notes))throw Error('Select a color for each of the 16 note groups.')
  return notes.map((value,i)=>'Color'+i+'=00'+rgb(value.slice(1)).toUpperCase()+'\r\n').join('')
}

export function parseTheme(text:string|null):PianoTheme {
  if(!text)return defaultTheme
  try {
    const p=JSON.parse(text) as PianoTheme
    if(!validNotes(p.notes)||!valid(p.grid)||!Number.isInteger(p.contrast)||p.contrast<0||p.contrast>75
      ||![0,1,2,4,8,16].includes(p.segments)||![p.inverted,p.shadow,p.rounded,p.sticky].every(b=>typeof b==='boolean'))return defaultTheme
    const view={...defaultTheme,notes:p.notes,grid:p.grid,contrast:p.contrast,segments:p.segments}
    for(const key of ['inverted','shadow','rounded','sticky','incremental','indicator','mini','lengths'] as const)
      if(typeof p[key]==='boolean')view[key]=p[key]
    return view
  } catch {return defaultTheme}
}

function components(color:string) {
  const word=parseInt(color.slice(1),16)
  return [word>>>16,word>>>8&255,word&255] as const
}
function shade(color:string,factor:number) {
  return '#'+components(color).map(n=>Math.round(n*factor).toString(16).padStart(2,'0')).join('')
}
export function gridColors(theme:PianoTheme) {
  const base=theme.grid
  const dim=theme.contrast===12&&base==='#385561'?'#304b56':shade(base,1-theme.contrast/100)
  return theme.inverted?[dim,base] as const:[base,dim] as const
}
export function ink(color:string) {
  const [r,g,b]=components(color)
  return .2126*r+.7152*g+.0722*b<126?'#f5fbff':'#15282d'
}
