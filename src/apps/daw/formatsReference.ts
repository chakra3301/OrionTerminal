// Ephemeral hints for disambiguating duplicate filenames. Never treat a
// project path as a location to read, write, or persist in an Orion project.
const hints=new WeakMap<object,string[]>()
function tail(path:string) {
  const out:string[]=[]
  const parts=path.slice(-4096).split(/[\\/]/)
  for(let i=parts.length-1;i>=0&&out.length<8;i--){
    const name=parts[i]!
    if(!name||name.length>255||name==='.'||name==='..'||/[:\0-\x1f]/.test(name))break
    out.push(name.normalize('NFC').toLowerCase())
  }
  return out
}
export function rememberReference(owner:object,raw:string) {
  const parts=tail(raw.split('\0',1)[0]!)
  if(parts.length>1)hints.set(owner,parts)
  else hints.delete(owner)
}

export function referenceChoice<T extends {relative:string}>(owner:object,options:T[]) {
  if(options.length===1)return options[0]
  const parts=hints.get(owner)
  if(!parts||options.length>256)return
  let longest=1,winner:T|undefined
  for(const candidate of options){
    const path=tail(candidate.relative)
    let n=0
    while(n<parts.length&&parts[n]===path[n])n++
    if(n>longest){longest=n;winner=candidate}
    else if(n===longest)winner=undefined
  }
  return winner
}
