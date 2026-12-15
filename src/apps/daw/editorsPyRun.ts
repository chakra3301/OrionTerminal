import { problem, type Expr, type Statement } from './editorsPyParse'
import type { Note } from './model'

export type PyNote={kind:'note';note:Note;selected:boolean}
export type ObjectValue=PyNote|{kind:'flpianoroll'|'random'|'math'|'score'|'form'}
export type Value=number|string|ObjectValue|Value[]
type Env=Map<string,Value>
type Result={op:string;value:Value}
export function numeric(x:Value|undefined){
  if(typeof x!=='number'||!Number.isFinite(x)||Math.abs(x)>1e12)throw Error('Expected a finite number within the score limits.')
  return x
}
export function label(x:Value|undefined){
  if(typeof x!=='string'||x.length>4096)throw Error('Expected a short string.')
  return x
}
function list(x:Value|undefined){
  if(!Array.isArray(x))throw Error('Expected a list.')
  return x
}
function object(x:Value):ObjectValue{
  if(typeof x!=='object'||Array.isArray(x))throw Error('Expected a note, form or score.')
  return x
}
function truth(x:Value){return Array.isArray(x)?!!x.length:!!x}
function index(x:Value[],n:number){
  const i=n<0?x.length+n:n
  if(!Number.isInteger(i)||i<0||i>=x.length)throw Error('List index outside the available range.')
  return i
}
function arity(n:number,min:number,max=min){
  if(n<min||n>max)throw Error('Check the number of arguments.')
}
export interface PyHost {
  random:()=>number
  read:(obj:ObjectValue,name:string)=>Value
  write:(obj:ObjectValue,name:string,value:Value)=>void
  call:(obj:ObjectValue,name:string,args:Value[],spend:(n:number)=>void)=>Value
}

// Only expression nodes in the grammar can enter this evaluator. All
// arithmetic, ranges, output and list/string allocation have finite budgets.
// The host exposes a copy of the current note selection, never application
// or user objects. Attribute names never resolve against JS properties.
export function runScoreText(rows:Statement[],host:PyHost){
  let line=1,work=1600000,storage=500000,depth=0
  const functions=new Map<string,Statement>(),global:Env=new Map()
  const running=new Set<string>()
  const score:ObjectValue={kind:'score'},module:ObjectValue={kind:'flpianoroll'}
  global.set('score',score)
  global.set('True',1);global.set('False',0);global.set('None',0)
  function spend(n=1){
    work-=n
    if(work<0)throw Error('Too many operations. Select fewer notes or shorten the loop.')
  }
  function reserve(n:number){
    storage-=n
    if(storage<0||!Number.isSafeInteger(n)||n<0)throw Error('This script builds too much data.')
  }
  function calc(op:string,a:Value,b:Value):Value{
    if(op==='==')return +(a===b)
    if(op==='!=')return +(a!==b)
    if(op==='+'&&Array.isArray(a)){
      const right=list(b)
      reserve(a.length+right.length)
      return a.concat(right)
    }
    if(op==='+'&&typeof a==='string'){
      const right=label(b)
      reserve(a.length+right.length)
      return label(a+right)
    }
    if(op==='*'&&(Array.isArray(a)||Array.isArray(b))){
      const values=Array.isArray(a)?a:list(b)
      const count=Math.max(0,Math.trunc(numeric(Array.isArray(a)?b:a)))
      if(!values.length)return []
      reserve(count*values.length)
      return Array.from({length:count*values.length},(_,i)=>values[i%values.length]!)
    }
    const x=numeric(a),y=numeric(b)
    switch(op){
      case '>':return +(x>y)
      case '<':return +(x<y)
      case '>=':return +(x>=y)
      case '<=':return +(x<=y)
      case '+':return numeric(x+y)
      case '-':return numeric(x-y)
      case '*':return numeric(x*y)
      case '/':return numeric(x/y)
      case '//':return numeric(Math.floor(x/y))
      case '**':return numeric(x**y)
      case '%':return numeric(x-Math.floor(x/y)*y)
      case '&':return x&y
      case '|':return x|y
      default:throw Error('Unsupported score operator.')
    }
  }
  function invoke(name:string,args:Value[]):Value{
    const def=functions.get(name)
    if(def){
      if(running.has(name)||running.size>=12)throw Error('Score functions cannot recurse.')
      const variables:Env=new Map(),origin=line
      running.add(name)
      arity(args.length,def.params.length-1)
      args.forEach((x,i)=>variables.set(def.params[i+1]!,x))
      const result=block(def.body,variables)
      if(result&&result.op!=='return')throw Error('Expected a loop.')
      running.delete(name)
      line=origin
      return result?.value??0
    }
    if(name==='Note'||name==='ScriptDialog')return host.call(module,name,args,spend)
    if(name==='range'){
      arity(args.length,1,3)
      const first=args.length===1?0:numeric(args[0])
      const end=numeric(args.length===1?args[0]:args[1]),step=numeric(args[2]??1)
      if(!step||![first,end,step].every(Number.isInteger))throw Error('Use integers and a nonzero increment for range().')
      const count=Math.max(0,Math.ceil((end-first)/step))
      if(count>40000)throw Error('A loop can contain up to 40,000 items.')
      reserve(count)
      return Array.from({length:count},(_,i)=>first+i*step)
    }
    if(name==='len'){
      arity(args.length,1)
      return typeof args[0]==='string'?args[0].length:list(args[0]).length
    }
    if(name==='str'){
      arity(args.length,1)
      return typeof args[0]==='string'?args[0]:String(numeric(args[0]))
    }
    if(name==='bool'){arity(args.length,1);return +truth(args[0]!)}
    if(name==='min'||name==='max'){
      const values=args.length===1&&Array.isArray(args[0])?args[0]:args
      if(!values.length)throw Error('Expected at least one value.')
      spend(values.length)
      return values.reduce<number>((v,x)=>name==='min'?Math.min(v,numeric(x)):Math.max(v,numeric(x)),numeric(values[0]))
    }
    if(name==='int'||name==='float'||name==='abs'||name==='round'){
      arity(args.length,1,name==='round'?2:1)
      const x=numeric(args[0])
      if(name==='int')return Math.trunc(x)
      if(name==='abs')return Math.abs(x)
      if(name==='float')return x
      const digits=numeric(args[1]??0)
      if(!Number.isInteger(digits)||Math.abs(digits)>12)throw Error('Round to at most 12 digits.')
      const scale=10**digits,f=x*scale,low=Math.floor(f)
      return numeric((f-low===.5&&low%2===0?low:Math.round(f))/scale)
    }
    throw Error('Unsupported function “'+name.slice(0,32)+'”.')
  }
  function method(obj:Value,name:string,args:Value[]):Value{
    if(Array.isArray(obj)&&name==='append'){
      arity(args.length,1);reserve(1)
      obj.push(args[0]!)
      return 0
    }
    const target=object(obj)
    if(target.kind==='random'){
      if(name==='random'){arity(args.length,0);return host.random()}
      if(name==='choice'){
        arity(args.length,1)
        const values=list(args[0])
        return values[index(values,Math.floor(host.random()*values.length))]!
      }
      if(name==='randint'||name==='uniform'){
        arity(args.length,2)
        const a=numeric(args[0]),b=numeric(args[1])
        return numeric(name==='uniform'?a+host.random()*(b-a):a+Math.floor(host.random()*(b-a+1)))
      }
    }
    if(target.kind==='math'){
      arity(args.length,1)
      const a=numeric(args[0])
      switch(name){
        case 'floor':return Math.floor(a)
        case 'ceil':return Math.ceil(a)
        case 'sin':return Math.sin(a)
        case 'cos':return Math.cos(a)
        case 'sqrt':return numeric(Math.sqrt(a))
        case 'log2':return numeric(Math.log2(a))
        case 'log':return numeric(Math.log(a))
      }
    }
    return host.call(target,name,args,spend)
  }
  function evaluate(e:Expr,env:Env):Value {
    if(++depth>100)throw Error('Reduce expression nesting.')
    spend()
    const value=compute(e,env)
    depth--
    return value
  }
  function compute(e:Expr,env:Env):Value{
    const {name,args}=e
    const value=(i:number)=>evaluate(args[i]!,env)
    switch(e.op){
      case 'number':return numeric(Number(name))
      case 'string':return name
      case 'name':{
        const v=env.get(name)??global.get(name)
        if(v===undefined)throw Error('Unknown name “'+name.slice(0,28)+'”.')
        return v
      }
      case 'choose':return value(truth(value(0))?1:2)
      case 'unary':return name==='not'?+!truth(value(0)):numeric(value(0))*(name==='-'?-1:1)
      case 'compare':{
        let left=value(0),i=0
        for(const op of name.split(' ')){
          const right=value(++i)
          if(!calc(op,left,right))return 0
          left=right
        }
        return 1
      }
      case 'binary':{
        if(name===':='){
          const v=value(1);env.set(args[0]!.name,v);return v
        }
        const x=value(0)
        if(name==='and')return truth(x)?value(1):x
        if(name==='or')return truth(x)?x:value(1)
        return calc(name,x,value(1))
      }
      case 'list':reserve(args.length);return args.map(x=>evaluate(x,env))
      case 'collect':{
        const items=list(value(1)),out:Value[]=[]
        const previous=env.get(name)
        const n=items.length
        reserve(n)
        for(let i=0;i<n;i++){
          env.set(name,items[i]!)
          if(!args[2]||truth(value(2)))out.push(value(0))
        }
        if(previous===undefined)env.delete(name);else env.set(name,previous)
        return out
      }
      case 'index':{
        const values=list(value(0))
        return values[index(values,numeric(value(1)))]!
      }
      case 'slice':{
        const values=list(value(0))
        reserve(values.length)
        return values.slice(numeric(value(1)),args[2]?numeric(value(2)):undefined)
      }
      case 'field':{
        const target=object(value(0))
        if(target.kind==='flpianoroll'&&name==='score')return score
        if(target.kind==='math'&&name==='pi')return Math.PI
        return host.read(target,name)
      }
      case 'call':{
        const fn=args[0]!
        const target=fn.op==='field'?evaluate(fn.args[0]!,env):undefined
        const params=args.slice(1).map(x=>evaluate(x,env))
        if(target!==undefined)return method(target,fn.name,params)
        if(fn.op==='name')return invoke(fn.name,params)
        throw Error('Choose a named score function.')
      }
      default:throw Error('Unsupported expression.')
    }
  }
  function assign(e:Expr,x:Value,env:Env,op:string){
    spend()
    if(e.op==='list'&&op==='='){
      const values=list(x)
      arity(values.length,e.args.length)
      e.args.forEach((a,i)=>assign(a,values[i]!,env,op))
      return
    }
    const delta=(old:Value)=>op==='='?x:calc(op[0]!,old,x)
    if(e.op==='name'){
      env.set(e.name,op==='='?x:delta(evaluate(e,env)))
      return
    }
    if(e.op==='field'){
      const obj=object(evaluate(e.args[0]!,env))
      host.write(obj,e.name,op==='='?x:delta(host.read(obj,e.name)))
      return
    }
    if(e.op==='index'){
      const values=list(evaluate(e.args[0]!,env)),i=index(values,numeric(evaluate(e.args[1]!,env)))
      values[i]=delta(values[i]!)
      return
    }
    throw Error('Assign to a local variable or a note field.')
  }
  function block(items:Statement[],env:Env):Result|undefined{
    for(const row of items){
      line=row.line;spend()
      const {code,args,params}=row,name=params[0]!
      const first=()=>evaluate(args[0]!,env)
      switch(code){
        case 'def':{
          if(env!==global||functions.has(name))throw Error('Use unique, top-level functions.')
          functions.set(name,row)
          break
        }
        case 'import':global.set(params[1]!,{kind:name as 'flpianoroll'|'math'|'random'});break
        case 'from':case 'pass':break
        case 'return':return {op:code,value:args.length?first():0}
        case 'break':case 'continue':return {op:code,value:0}
        case 'if':case 'elif':{
          const r=block(truth(first())?row.body:row.otherwise,env)
          if(r)return r
          break
        }
        case 'for':{
          const values=list(first()),count=values.length
          for(let i=0;i<count;i++){
            spend()
            env.set(name,values[i]!)
            const result=block(row.body,env)
            if(result?.op==='break')break
            if(result?.op==='return')return result
          }
          break
        }
        case 'expr':first();break
        default:assign(args[0]!,evaluate(args[1]!,env),env,code)
      }
    }
    return undefined
  }
  try {
    if(block(rows,global))throw Error('Unexpected top-level return or loop command.')
    if(functions.has('createDialog'))invoke('createDialog',[])
    const apply=functions.get('apply')
    if(!apply)throw Error('Include a def apply(form) function.')
    line=apply.line
    invoke('apply',apply.params.length>1?[{kind:'form'}]:[])
  } catch(e) {problem(line,e instanceof Error?e.message:'Could not apply score operations.')}
}
