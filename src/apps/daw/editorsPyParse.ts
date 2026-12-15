// Read the note-oriented subset of FL's .pyscript text format. This produces
// our own score expressions only. No Python runtime, JS code generation,
// dynamic member lookup or module loading is involved.
export type Expr={op:string;name:string;args:Expr[]}
export type Statement={
  line:number;code:string;args:Expr[];params:string[];body:Statement[];otherwise:Statement[]
}
type Line={line:number;indent:number;tokens:string[]}
export function problem(line:number,message:string):never{
  throw Error('Line '+line+' · '+message)
}
const namePattern=/^[A-Za-z][A-Za-z0-9_]*$|^_[A-Za-z0-9]*$/
const numberPattern=/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const tokens=/\s+|#.*|0[xX][0-9a-fA-F]+|[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|==|!=|>=|<=|:=|->|\*\*|\/\/|[-+*/%]=|[()[\].,:+\-*/%=<>|&]/gy
function tokenize(source:string){
  if(source.length>65536||new TextEncoder().encode(source).length>65536)
    throw Error('Keep the score script under 64 KiB.')
  const rows:Line[]=[]
  let triple='',depth=0,count=0
  for(const [index,raw] of source.replace(/^\ufeff/,'').split(/\r?\n/).entries()){
    const line=index+1,content=raw.trimStart()
    if(!content||content.startsWith('#'))continue
    if(triple){
      const end=content.indexOf(triple)
      if(end>=0){
        if(content.slice(end+3).trim())problem(line,'A description must end on its own line.')
        triple=''
      }
      continue
    }
    if(content.startsWith('"""')||content.startsWith("'''")){
      const quote=content.slice(0,3),end=content.indexOf(quote,3)
      if(end<0)triple=quote
      else if(content.slice(end+3).trim())problem(line,'A description must end on its own line.')
      continue
    }
    const indent=raw.slice(0,raw.length-content.length).replaceAll('\t','    ').length
    if(depth===0)rows.push({line,indent,tokens:[]})
    if(rows.length>1600)problem(line,'A score script can use up to 1,600 statements.')
    const current=rows[rows.length-1]!
    tokens.lastIndex=0
    while(tokens.lastIndex<content.length){
      const word=tokens.exec(content)?.[0]
      if(!word)problem(line,'Unsupported symbol or unterminated text.')
      if(word[0]==='#')break
      if(!word.trim())continue
      if(word==='('||word==='[')++depth
      if(word===')'||word===']')--depth
      if(depth<0||depth>44)problem(line,'Check parentheses and list nesting.')
      if(word.startsWith('__')||word.length>4096)problem(line,'Unsupported name or long value.')
      if(++count>16000||current.tokens.length>=600)problem(line,'Simplify this script or split the statement.')
      current.tokens.push(word)
    }
  }
  if(triple||depth)throw Error('Unclosed description, list or parentheses.')
  return rows
}
const precedence=new Map<string,number>([
  [':=',1],['or',3],['and',4],['==',6],['!=',6],['>',6],['<',6],['>=',6],['<=',6],
  ['|',7],['&',8],['+',9],['-',9],['*',10],['/',10],['//',10],['%',10],['**',12],
])
function expression(op:string,name='',...args:Expr[]):Expr{return {op,name,args}}
function statement(row:Line,surface:boolean):Statement{
  const {line,tokens}=row
  let at=0,nesting=0
  const peek=()=>tokens[at]??''
  const next=()=>tokens[at++]??problem(line,'Expected a value.')
  function eat(token:string){if(peek()===token){at++;return true}return false}
  function expect(token:string){if(!eat(token))problem(line,'Expected '+token+'.')}
  function name(){
    const t=next()
    if(!namePattern.test(t))problem(line,'Expected a variable or note field.')
    return t
  }
  function items(end:string):Expr[]{
    const values:Expr[]=[]
    while(!eat(end)){
      if(values.length)expect(',')
      if(eat(end))break
      values.push(read())
    }
    return values
  }
  function primary():Expr{
    const t=peek()
    if(eat('(')){
      const first=read()
      if(!eat(',')){expect(')');return first}
      return expression('list','',first,...items(')'))
    }
    if(eat('[')){
      if(eat(']'))return expression('list')
      const first=read()
      if(eat('for')){
        const variable=name()
        expect('in')
        const iterable=read(3)
        const where=eat('if')?[read()]:[]
        expect(']')
        return expression('collect',variable,first,iterable,...where)
      }
      if(eat(']'))return expression('list','',first)
      expect(',')
      return expression('list','',first,...items(']'))
    }
    if(['+','-','not'].includes(t))return expression('unary',next(),read(t==='not'?5:11))
    if(surface&&/^0[xX]/.test(t))return expression('number',String(Number(next())))
    if(numberPattern.test(t))return expression('number',next())
    if(t[0]==="'"||t[0]==='"')return expression('string',next().slice(1,-1).replace(/\\([nt'"\\])/g,(_,c:string)=>c==='n'?'\n':c==='t'?'\t':c))
    return expression('name',name())
  }
  function read(min=0):Expr{
    if(++nesting>50)problem(line,'Too many nested expressions.')
    let e=primary()
    while(peek()){
      if(eat('.')){e=expression('field',name(),e);continue}
      if(eat('(')){e=expression('call','',e,...items(')'));continue}
      if(eat('[')){
        const start=peek()===':'?expression('number','0'):read()
        if(eat(':')){
          const stop=peek()===']'?[]:[read()]
          e=expression('slice','',e,start,...stop)
        }else e=expression('index','',e,start)
        expect(']')
        continue
      }
      if(min<=2&&eat('if')){
        const cond=read(3)
        expect('else')
        e=expression('choose','',cond,e,read(2))
        continue
      }
      const priority=precedence.get(peek())
      if(!priority||priority<min)break
      const op=next()
      const right=read(priority+(op==='**'?0:1))
      if(op===':='&&e.op!=='name')problem(line,'Only a local variable can be assigned here.')
      if(priority===6){
        const signs=[op],values=[e,right]
        while(precedence.get(peek())===6){signs.push(next());values.push(read(7))}
        e=expression('compare',signs.join(' '),...values)
      }else e=expression('binary',op,e,right)
    }
    nesting--
    return e
  }
  function tuple(){
    const values=[read()]
    while(eat(','))values.push(read())
    return values.length===1?values[0]!:expression('list','',...values)
  }
  function annotation(){
    name()
    if(eat('.'))name()
  }
  let code=peek()
  const params:string[]=[],args:Expr[]=[]
  if(eat('def')){
    params.push(name())
    expect('(')
    while(!eat(')')){
      if(params.length>1)expect(',')
      params.push(name())
      if(eat(':'))annotation()
    }
    if(eat('->'))annotation()
    expect(':')
  }else if(surface&&eat('import')){
    do {
      const module=name()
      if(!['midi','mixer','transport','ui','channels','patterns'].includes(module))
        problem(line,'Only MIDI, mixer, transport, channel, pattern and window mappings are supported.')
      params.push(module,eat('as')?name():module)
    }while(eat(','))
  }else if(eat('import')){
    const module=name()
    if(!['flpianoroll','math','random'].includes(module))problem(line,'Only flpianoroll, math and random names are supported.')
    params.push(module,eat('as')?name():module)
  }else if(eat('from')){
    if(surface)problem(line,'Import a module by name, for example “import transport”.')
    expect('flpianoroll');expect('import');expect('*')
  }else if(eat('for')){
    params.push(name());expect('in');args.push(read());expect(':')
  }else if(eat('if')||eat('elif')){
    args.push(read());expect(':')
  }else if(eat('else'))expect(':')
  else if(eat('return')){if(peek())args.push(tuple())}
  else if(eat('pass')||eat('break')||eat('continue')){ /* no operands */ }
  else {
    args.push(tuple())
    code='expr'
    if(['=','+=','-=','*=','/=','%='].includes(peek())){
      code=next();args.push(tuple())
    }
  }
  if(peek())problem(line,'Unsupported syntax near “'+peek().slice(0,24)+'”.')
  return {line,code,params,args,body:[],otherwise:[]}
}

export function parseScoreText(source:string):Statement[]{return parseText(source,false)}
export function parseSurfaceText(source:string):Statement[]{return parseText(source,true)}
function parseText(source:string,surface:boolean):Statement[]{
  const rows=tokenize(source)
  let at=0
  function block(indent:number,depth:number){
    const body:Statement[]=[]
    const first=rows[at]
    if(depth>16)problem(first?.line??1,'Simplify nested blocks.')
    let branch:Statement|undefined
    while(at<rows.length){
      const row=rows[at]!
      if(row.indent<indent)break
      if(row.indent>indent)problem(row.line,'Unexpected indentation.')
      at++
      const item=statement(row,surface)
      if(['def','for','if','elif','else'].includes(item.code)){
        const inner=rows[at]?.indent
        if(inner===undefined||inner<=indent)problem(item.line,'Indent the statements in this block.')
        if(item.code==='def'&&depth)problem(item.line,'Place helper functions at the top level.')
        item.body=block(inner,depth+1)
      }
      if(item.code==='elif'||item.code==='else'){
        if(!branch)problem(item.line,'Expected an if condition.')
        branch.otherwise=item.code==='elif'?[item]:item.body
      }else body.push(item)
      branch=item.code==='if'||item.code==='elif'?item:undefined
    }
    return body
  }
  return block(0,0)
}
