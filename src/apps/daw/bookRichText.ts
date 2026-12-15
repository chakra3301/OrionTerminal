import { bookLimit, pageLimit } from './notebook'

// RTF is treated as text. No external objects, document fields, images,
// fonts or links are loaded. Keep the original bytes for unedited pages.
export const boldStyle=1,italicStyle=2,underlineStyle=4
type Run={text:string;style:number}
const symbols:Record<string,string>={
  par:'\n',line:'\n',tab:'\t',endash:'–',emdash:'—',bullet:'•',lquote:'‘',rquote:'’',ldblquote:'“',rdblquote:'”',
}
const ignored=new Set(['fonttbl','colortbl','stylesheet','info','pict','object','header','footer','filetbl',
  'datastore','xmlopen','fldinst','shp','datafield','listtable','listoverridetable','generator','themedata','colorschememapping'])
const cp1252=new TextDecoder('windows-1252')
const bytes=Array.from({length:256},(_,i)=>cp1252.decode(Uint8Array.of(i)))
const word=/[A-Za-z]+/y,num=/-?\d+/y
export function richText(source:string){
  const runs:Run[]=[]
  let state={skip:false,style:0,uc:1}
  const stack:(typeof state)[]=[]
  let fallback=0,chars=0
  const emit=(s:string)=>{
    if(!s||state.skip)return
    if(fallback){fallback--;return}
    const prev=runs.at(-1)
    if(prev?.style===state.style)prev.text+=s
    else runs.push({text:s,style:state.style})
    chars+=s.length
  }
  if(source.length<=bookLimit)for(let i=0;i<source.length&&chars<pageLimit&&runs.length<=8192;){
    const c=source[i++]!
    if(c==='{'){
      if(stack.length>128)break
      stack.push(state)
      state={...state}
    }else if(c==='}'){
      state=stack.pop()??{skip:false,style:0,uc:1}
      fallback=0
    }else if(c==='\\'){
      const mark=source[i]
      if(mark==='*'){state.skip=true;i++;continue}
      if(mark==="'"){
        const v=parseInt(source.slice(i+1,i+3),16)
        if(Number.isFinite(v))emit(bytes[v]!)
        i+=3
        continue
      }
      word.lastIndex=i
      const ctrl=word.exec(source)?.[0]
      if(!ctrl){
        if(mark==='\\'||mark==='{'||mark==='}')emit(mark)
        if(mark==='~')emit('\u00a0')
        if(mark==='_')emit('‑')
        i++
        continue
      }
      i=word.lastIndex
      num.lastIndex=i
      const digits=num.exec(source)?.[0]
      if(digits)i=num.lastIndex
      if(source[i]===' ')i++
      const n=digits===undefined?1:Number(digits)
      if(ctrl==='bin'){if(n<0||!Number.isSafeInteger(n))break;i+=n;continue}
      if(ignored.has(ctrl)){state.skip=true;continue}
      if(state.skip)continue
      if(ctrl==='uc')state.uc=Math.max(0,Math.min(n,16))
      if(ctrl==='u'){
        fallback=0
        emit(String.fromCharCode(n&65535))
        fallback=state.uc
      }else if(ctrl==='plain')state.style=0
      else if(ctrl==='ulnone')state.style&=~underlineStyle
      else if(ctrl==='b'||ctrl==='i'||ctrl==='ul'){
        const bit=ctrl==='b'?boldStyle:ctrl==='i'?italicStyle:underlineStyle
        state.style=n?state.style|bit:state.style&~bit
      }else if(Object.hasOwn(symbols,ctrl))emit(symbols[ctrl]!)
    }else if(c!=='\r'&&c!=='\n'&&c!=='\0')emit(bytes[c.charCodeAt(0)]??c)
  }
  const last=runs.at(-1)
  if(last?.text.endsWith('\n'))last.text=last.text.slice(0,-1)
  return {runs,text:runs.map(r=>r.text).join('')}
}

function styles(source:string|undefined,text:string){
  const bits=new Uint8Array(text.length)
  if(!source)return bits
  const parsed=richText(source)
  if(parsed.text!==text)return bits
  let i=0
  for(const run of parsed.runs){
    bits.fill(run.style,i,i+run.text.length)
    i+=run.text.length
  }
  return bits
}

// Use RTF Unicode escapes, including one escape per surrogate for symbols
// outside the BMP. Only character formatting is written on an edited page.
export function encodeRich(text:string,bits?:Uint8Array){
  let prev=0,out='{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0{\\fonttbl{\\f0\\fswiss Arial;}}\\f0\\fs24 '
  for(let i=0;i<text.length;i++){
    const style=bits?.[i]??0
    if(style!==prev){
      out+='\\plain\\f0\\fs24'+(style&boldStyle?'\\b':'')+(style&italicStyle?'\\i':'')+(style&underlineStyle?'\\ul':'')+' '
      prev=style
    }
    const c=text[i]!,v=text.charCodeAt(i)
    if(c==='\n'||c==='\r'&&text[i+1]!=='\n')out+='\\par '
    else if(c==='\t')out+='\\tab '
    else if(c==='\\'||c==='{'||c==='}')out+='\\'+c
    else if(v>=32&&v<127)out+=c
    else if(c!=='\r')out+='\\u'+(v>32767?v-65536:v)+'?'
  }
  return out+'\\par }\0'
}
export function toggleStyle(source:string|undefined,text:string,from:number,to:number,style:number){
  const bits=styles(source,text)
  const unstyle=bits.subarray(from,to).every(v=>(v&style)!==0)
  for(let i=from;i<to;i++)bits[i]=unstyle?bits[i]!&~style:bits[i]!|style
  return encodeRich(text,bits)
}
export function editRich(source:string,old:string,next:string){
  const bits=styles(source,old)
  let start=0,end=0
  while(start<old.length&&old[start]===next[start])start++
  while(end<Math.min(old.length,next.length)-start&&old[old.length-end-1]===next[next.length-end-1])end++
  const n=new Uint8Array(next.length)
  n.set(bits.subarray(0,start))
  n.fill(bits[Math.max(0,start-1)]??0,start,next.length-end)
  n.set(bits.subarray(old.length-end),next.length-end)
  return encodeRich(next,n)
}
