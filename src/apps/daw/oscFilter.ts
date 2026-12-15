// These coefficient builders are also passed to the audio thread as
// self-contained functions. Keep the accumulators in double precision.
export function fastCoefficients(x:number,y:number,rate:number){
  const a=Math.expm1(Math.log(601)*x)/600
  const r=1-Math.expm1(Math.log(601)*(1-y*.625))/600
  if(rate===44100||!a||a===1&&!r)return {a,r}
  const ratio=44100/rate
  const p=1-a+r
  const d=p*p-4*r
  const feedback=r**ratio
  const sum=d>=0?Math.max(0,(p+Math.sqrt(d))/2)**ratio+Math.max(0,(p-Math.sqrt(d))/2)**ratio:
    2*Math.sqrt(feedback)*Math.cos(Math.acos(Math.max(-1,Math.min(1,p/(2*Math.sqrt(r)))))*ratio)
  return {a:Math.max(0,Math.min(2*(1+feedback)-.00001,1+feedback-sum)),r:feedback}
}

// [b0,b1,b2,a1,a2,second pass,gain] in the convention of createIIRFilter.
// Fitted from transfer functions of a common full-band excitation through
// each filter with X and Y independently stepped at 44.1 kHz.
export function modFilter(c:Float64Array,mode:number,x:number,y:number,rate:number,fast:typeof fastCoefficients){
  c[5]=mode===5||mode===7?1:0
  c[6]=1
  c[7]=0
  if(mode===0){
    const {a,r}=fast(x,y,rate)
    c[0]=a;c[1]=c[2]=0
    c[3]=a-1-r;c[4]=r
    return
  }
  if(mode>=6){
    const f=Math.min(1,(26**x-1)/25*44100/rate)
    const damping=f*(1-.8*y)
    c[0]=0;c[1]=f*f;c[2]=0
    c[3]=f*f+damping-2;c[4]=1-damping
    if(mode===7)c[7]=.2*f*y
    return
  }
  const factor=(51**x-1)/50
  const w=Math.min(.98*Math.PI,(.02+2.98*factor)*44100/rate)
  const q=.4*11.674**y-.3
  const alpha=Math.sin(w)/(2*q),cos=Math.cos(w)
  const scale=1/(1+alpha)
  c[3]=-2*cos*scale;c[4]=(1-alpha)*scale
  switch(mode){
    case 2:c[0]=alpha*scale;c[1]=0;c[2]=-c[0];break
    case 3:c[0]=c[2]=(1+cos)*.5*scale;c[1]=-2*c[0];break
    case 4:c[0]=c[2]=scale;c[1]=c[3];break
    default:
      c[0]=c[2]=(1-cos)*.5*scale;c[1]=2*c[0]
      if(mode===5)c[6]=1-.15*q*(1-factor)
  }
}

export function filterPair(rate:number,fast:typeof fastCoefficients,coefficients:typeof modFilter){
  const c=new Float64Array(8),mem=new Float64Array(8)
  let last=-1,lastX=-1,lastY=-1,off=false,zero=false
  function set(mode:number,x:number,y:number){
    if(last===mode&&lastX===x&&lastY===y)return
    if(last!==mode)mem.fill(0)
    last=mode;lastX=x;lastY=y
    off=mode===0&&x===1&&y===0
    zero=x<=0&&(mode===0||mode>=6)
    if(off||zero){mem.fill(0);return}
    coefficients(c,mode,x,y,rate,fast)
  }
  function run(value:number,side:number){
    if(off)return value
    if(zero)return 0
    for(let k=0;k<=c[5]!;k++){
      const i=4*side+2*k
      const next=Math.min(64,Math.max(-64,c[0]!*value+mem[i]!))
      const extra=k?c[7]!:0
      mem[i]=c[1]!*value-(c[3]!+extra)*next+mem[i+1]!
      mem[i+1]=c[2]!*value-(c[4]!-extra)*next
      value=next
    }
    return value*c[6]!
  }
  return {set,run}
}
