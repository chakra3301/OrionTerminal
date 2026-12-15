// Voice order follows stereo position. Alternating detune is asymmetric,
// and the tension of the unison level control tilts the entire row.
const spread=[43.85,-53.45,46.45,-59.05,51.55,-56.45,44.35,-55.85,48.85]
const levels=[0,1,.634,.45996,.36024,.29586,.251,.21786,.19249,.1724]
export function nativeUnison(count:number,i:number,detune:number,width:number,tilt:number,phase:number){
  if(count<=1)return {pan:0,cents:0,level:1,phase:0}
  const side=2*i/(count-1)-1
  return {
    pan:side*width,cents:spread[i]!*Math.abs(side)*detune/43.85,
    level:levels[count]!*(1+(1-2*Math.abs(side))*(1-tilt)),
    phase:i*phase/count,
  }
}

// Sample one period of the continuously variable shape control. Above the
// square position, the pulse asymmetry changes with duty cycle.
export function nativeShape(shape:number,t:number){
  if(shape<=128) {
    const tri=t<=.75?1-4*Math.abs(t-.25):4*(t-1)
    const sin=Math.sin(2*Math.PI*t)
    return sin+(tri-sin)*shape/128
  }
  if(shape<256){
    const edge=(256-shape)/512
    if(t<edge)return t/edge
    if(t>1-edge)return (t-1)/edge
    return (1-2*t)/(1-2*edge)
  }
  if(shape<384){
    const saw=1-2*t
    return saw+((t<.5?1:-1)-saw)*(shape-256)/128
  }
  return t<.5-.375*(shape-384)/128?1:-1
}
export function shapeHarmonic(shape:number,h:number):[number,number]{
  const pi=Math.PI*h
  let a=0,b=0
  if(shape<=128){
    const tri=8*Math.sin(pi/2)/(pi*pi)
    const sine=h===1?1:0
    b=sine+(tri-sine)*shape/128
  }else if(shape<256){
    const edge=(256-shape)/512
    b=Math.sin(2*pi*edge)/(pi*pi*edge*(1-2*edge))
  }else if(shape<384)b=2/pi*(1+(h%2?1:-1)*(shape-256)/128)
  else{
    const angle=2*pi*(.5-.375*(shape-384)/128)
    a=2*Math.sin(angle)/pi
    b=2*(1-Math.cos(angle))/pi
  }
  return [a,b]
}
const cache=new WeakMap<BaseAudioContext,Map<string,PeriodicWave>>()
export function nativeWave(ctx:BaseAudioContext,shape:number,phase:number){
  const table=cache.get(ctx)??new Map<string,PeriodicWave>()
  const key=shape+'/'+phase
  const existing=table.get(key)
  if(existing)return existing
  const real=new Float32Array(257),imag=new Float32Array(257)
  for(let h=1;h<=256;h++){
    const [a,b]=shapeHarmonic(shape,h)
    const r=2*Math.PI*h*phase
    real[h]=a*Math.cos(r)+b*Math.sin(r)
    imag[h]=b*Math.cos(r)-a*Math.sin(r)
  }
  const result=ctx.createPeriodicWave(real,imag,{disableNormalization:true})
  if(table.size>=128)table.delete(table.keys().next().value!)
  table.set(key,result)
  cache.set(ctx,table)
  return result
}
