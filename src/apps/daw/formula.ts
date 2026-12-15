// A bounded numeric stack machine. Project text is data only. There are no
// properties, assignment, loops or calls outside this fixed vocabulary.
export type Operation={name:string;args:number;value:number}
export type Formula=Operation[]
const binary:Record<string,number>={
  or:1,xor:1,and:2,'=':3,'==':3,'!=':3,'<>':3,'<':3,'>':3,'<=':3,'>=':3,
  '+':4,'-':4,'*':5,'/':5,'%':5,mod:5,div:5,shl:5,shr:5,'^':7,
}
const arity=new Map<string,number>([
  'a b c input pi gettempo songtime time date rand mousex mousey',
  'sin cos tan tg ctg sec cosec asin acos atan arcsin arccos arctg sinh cosh tanh arctanh arccosh degtorad radtodeg exp ln log log10 log2 neg abs sqr sqrt round trunc int ceil floor frac fold sign seededrand not',
  'power pow intpower atan2 logn ife ifg ifge ifl ifle min max tension warp',
  'case if inter internoswap map',
].flatMap((row,n)=>row.split(' ').map(name=>[name,n] as const)))
const word=/\s+|(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z_]\w*|==|!=|<>|<=|>=|[()\-,+*/%^=<>]/gy

export function compileFormula(text:string,link=false):Formula {
  if(typeof text!=='string'||text.length>1024)throw new Error('Use up to 1,024 characters.')
  const raw=text.trim().toLowerCase()
  const tokens:string[]=[]
  for(let i=0;i<raw.length;){
    word.lastIndex=i
    const next=word.exec(raw)
    if(!next)throw new Error('Unexpected character at '+(i+1)+'.')
    if(next[0].trim())tokens.push(next[0])
    i=word.lastIndex
  }
  let index=0
  const program:Formula=[]
  function emit(name:string,args=0,value=0) {
    if(program.length>=192)throw new Error('Use at most 192 operations.')
    program.push({name,args,value})
  }
  function parse(min=0,depth=0) {
    if(depth>32)throw new Error('Use fewer nested expressions.')
    const token=tokens[index++]
    if(!token)throw new Error('Expected a number, control or function.')
    if(token==='+'||token==='-'||token==='not'&&tokens[index]!=='('){
      parse(6,depth+1)
      if(token!=='+')emit(token==='-'?'neg':'not',1)
    } else if(token==='(') {
      parse(0,depth+1)
      if(tokens[index++]!==')')throw new Error('Expected a closing parenthesis.')
    } else if(Number.isFinite(Number(token)))emit('num',0,Number(token))
    else {
      const n=arity.get(token)
      const many=token==='sum'
      if(n===undefined&&!many)throw new Error('Unknown control or function “'+token+'”.')
      if(link&&n===0&&!['input','pi'].includes(token))throw new Error('Use Input and numbers in controller links.')
      let count=0
      if(tokens[index]==='(') {
        index++
        if(tokens[index]!==')')for(;;) {
          parse(0,depth+1)
          count++
          if(tokens[index]!==',')break
          index++
        }
        if(tokens[index++]!==')')throw new Error('Expected a closing parenthesis for '+token+'.')
      }
      if(many?count<1:count!==n)throw new Error(token+' takes '+(many?'one or more':n)+' arguments.')
      emit(token,count)
    }
    for(;;) {
      const name=tokens[index]
      if(!name||!Object.hasOwn(binary,name)||binary[name]!<min)return
      index++
      parse(binary[name]!+(name==='^'?0:1),depth+1)
      emit(name,2)
    }
  }
  parse()
  if(index!==tokens.length)throw new Error('Unexpected “'+tokens[index]+'”.')
  return program
}

// This function is shared with the AudioWorklet. Keep all state local, and
// reuse a preallocated stack when processing a stream of controller values.
export function evaluateFormula(ops:Formula,stack:Float64Array,input=0,a=0,b=0,c=0,songTime=0,tempo=120,ms=0,mx=.5,my=.5) {
  let size=0
  for(let k=0;k<ops.length;k++){
    const op=ops[k]!
    size-=op.args
    const x=stack[size]!,y=stack[size+1]!,z=stack[size+2]!
    let v=0
    switch(op.name){
      case 'num':v=op.value;break
      case 'input':v=input;break
      case 'a':v=a;break
      case 'b':v=b;break
      case 'c':v=c;break
      case 'songtime':v=songTime;break
      case 'time':v=ms;break
      case 'date':v=Math.floor(ms/86400000)+25569;break
      case 'gettempo':v=tempo;break
      case 'mousex':v=mx;break
      case 'mousey':v=my;break
      case 'pi':v=Math.PI;break
      case '+':v=x+y;break
      case '-':v=x-y;break
      case '*':v=x*y;break
      case '/':v=y?x/y:0;break
      case '%':case 'mod':v=y?x%y:0;break
      case 'div':v=y?Math.trunc(x/y):0;break
      case 'shl':v=x<<y;break
      case 'shr':v=x>>y;break
      case '^':case 'power':case 'pow':v=x**y;break
      case 'intpower':v=x**Math.trunc(y);break
      case 'or':v=Number(!!x||!!y);break
      case 'and':v=Number(!!x&&!!y);break
      case 'xor':v=Number(!!x!==!!y);break
      case 'not':v=Number(!x);break
      case 'abs':v=Math.abs(x);break
      case 'neg':v=-x;break
      case 'sign':v=Math.sign(x);break
      case 'sqrt':v=Math.sqrt(x);break
      case 'sqr':v=x*x;break
      case 'sin':v=Math.sin(x);break
      case 'cos':v=Math.cos(x);break
      case 'tan':case 'tg':v=Math.tan(x);break
      case 'ctg':v=1/Math.tan(x);break
      case 'cosec':v=1/Math.sin(x);break
      case 'sec':v=1/Math.cos(x);break
      case 'asin':case 'arcsin':v=Math.asin(x);break
      case 'acos':case 'arccos':v=Math.acos(x);break
      case 'atan':case 'arctg':v=Math.atan(x);break
      case 'atan2':v=Math.atan2(x,y);break
      case 'sinh':v=Math.sinh(x);break
      case 'cosh':v=Math.cosh(x);break
      case 'tanh':v=Math.tanh(x);break
      case 'arctanh':v=Math.atanh(x);break
      case 'arccosh':v=Math.acosh(x);break
      case 'degtorad':v=x*Math.PI/180;break
      case 'radtodeg':v=x*180/Math.PI;break
      case 'exp':v=Math.exp(x);break
      case 'ln':case 'log':v=Math.log(x);break
      case 'log2':v=Math.log2(x);break
      case 'log10':v=Math.log10(x);break
      case 'logn':v=Math.log(y)/Math.log(x);break
      case 'round':v=Math.round(x);break
      case 'floor':case 'int':v=Math.floor(x);break
      case 'trunc':v=Math.trunc(x);break
      case 'ceil':v=Math.ceil(x);break
      case 'frac':v=x-Math.trunc(x);break
      case 'min':v=Math.min(x,y);break
      case 'max':v=Math.max(x,y);break
      case '=':case '==':case 'ife':v=Number(x===y);break
      case '!=':case '<>':v=Number(x!==y);break
      case '>':case 'ifg':v=Number(x>y);break
      case '<':case 'ifl':v=Number(x<y);break
      case '>=':case 'ifge':v=Number(x>=y);break
      case '<=':case 'ifle':v=Number(x<=y);break
      case 'inter':v=Number(x>Math.min(y,z)&&x<Math.max(y,z));break
      case 'internoswap':v=Number(x>y&&x<z);break
      case 'if':v=x>.5?y:z;break
      case 'case':v=x===1?y:z;break
      case 'map':v=x*(z-y)+y;break
      case 'sum':for(let j=0;j<op.args;j++)v+=stack[size+j]!;break
      case 'fold':v=1-Math.abs(1-Math.abs(x%2));break
      case 'warp':v=x<y?.5*x/y:1-.5*(1-x)/(1-y);break
      case 'tension':{
        const d=.1*(1001**Math.min(1,Math.abs(y))-1)
        v=d<.000001?x:y<0?((1+d)**x-1)/d:1-((1+d)**(1-x)-1)/d
        break
      }
      case 'rand':case 'seededrand':{
        const r=Math.sin(1245.67*(op.name==='rand'?ms:x)+.72)*29389.2345
        v=r-Math.floor(r)
        break
      }
    }
    stack[size++]=Number.isFinite(v)?v:0
  }
  return Math.max(0,Math.min(1,stack[0]??0))
}
