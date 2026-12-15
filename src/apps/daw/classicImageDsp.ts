// Scan left to right at a fixed duration per pixel. Red and green are
// independent gains. The optional blue component contracts the pitch range.
export const beepFrames=(n:number)=>Math.round(64+256*(33**(n/4096)-1))
export function beepFrequency(hz:number,position:number,spread:number,linear:boolean){
  return linear?Math.max(40,2*hz+position*spread*1.5):2*hz*2**(position*spread/1200)
}
export type ImageTrigger={hz:number;elapsed:number;values:number[]}
export type PixelSource={width:number;height:number;pixels:Uint8Array}
export function sineTable(){
  return Float32Array.from({length:8192},(_,i)=>Math.sin(Math.PI*2*i/8192))
}

// Serialized into a worklet. All dependencies are explicit so minification
// does not leave references to module-local variable names in the processor.
export function imageEngine(rate:number,source:PixelSource,trigger:ImageTrigger,wave:Float32Array,
  length:typeof beepFrames,frequency:typeof beepFrequency){
  const {width,height,pixels}=source
  const {values,hz,elapsed}=trigger
  const spread=Math.round(1+9999*values[0]!)
  const column=rate*length(Math.round(1+4095*values[1]!))/44100
  const linear=values[2]!>=.5,blue=values[3]!>=.5,grainy=values[4]!>=.5
  const loop=values[5]!>=.5,wide=values[6]!>=.5
  const h=Math.min(height,Math.round(1+255*values[7]!))
  const amp=Math.SQRT1_2/(255*Math.sqrt(h))
  const rows=Array.from({length:h},(_,j)=>{
    const y=h===1?.5:j/(h-1)
    const angle=(j+.5)*2.399963
    return {offset:Math.round(y*(height-1))*width*3,y:.5-y,
      phase:angle*8192/(Math.PI*2),side:wide?Math.sin(angle)*3360:0,step:0,l:0,r:0,dl:0,dr:0}
  })
  const active=rows.slice()
  let time=elapsed*rate,prev=-1
  const sin=(phase:number)=>{
    const i=Math.floor(phase)
    return wave[i&8191]!+(wave[(i+1)&8191]!-wave[i&8191]!)*(phase-i)
  }
  function advance(index:number){
    const x=loop?index%width:index
    const last=x===0?(index&&loop?width-1:-1):x-1
    active.length=0
    for(const row of rows){
      const current=row.offset+3*x,prior=row.offset+3*last
      row.l=last<0?0:pixels[prior]!
      row.r=last<0?0:pixels[prior+1]!
      row.dl=(x<width?pixels[current]!:0)-row.l
      row.dr=(x<width?pixels[current+1]!:0)-row.r
      if(!row.l&&!row.r&&!row.dl&&!row.dr)continue
      const range=blue&&x<width?spread*(1-pixels[current+2]!/256):spread
      const f=frequency(hz,row.y,range,linear)
      if(f>rate*.48)continue
      row.step=8192*f/rate
      if(prev===-1)row.phase=(row.phase+row.step*time)%8192
      active.push(row)
    }
    prev=index
  }
  return function process(left:Float32Array,right:Float32Array,start:number,end:number,motion?:Float32Array){
    for(let i=start;i<end;i++,time++){
      const x=time/column,index=Math.floor(x),t=x-index
      if(!loop&&index>width)return false
      if(index!==prev)advance(index)
      const bend=motion?.[i]?2**(motion[i]!/1200):1
      let l=0,r=0
      for(const row of active){
        const a=sin(row.phase)
        l+=a*(row.l+t*row.dl)
        r+=(wide?sin(row.phase+row.side):a)*(row.r+t*row.dr)
        row.phase+=row.step*bend
      }
      const g=grainy?amp*sin(t*8192):amp
      left[i]=l*g;right[i]=r*g
    }
    return true
  }
}

export function imageProcessor(name:string){
  return `
const imageSynth=(${imageEngine.toString()})
const pixelFrames=(${beepFrames.toString()})
const pixelFrequency=(${beepFrequency.toString()})
const wave=(${sineTable.toString()})()
class SpectralScanner extends AudioWorkletProcessor {
  constructor(options){
    super()
    const {id,trigger,start,stop}=options.processorOptions
    this.id=id
    this.trigger=trigger
    this.start=Math.round(start*sampleRate)
    this.stop=Math.round(stop*sampleRate)
  }
  process([input],[output]){
    if(currentFrame>=this.stop||!output.length)return false
    const from=Math.max(0,this.start-currentFrame)
    const end=Math.min(output[0].length,this.stop-currentFrame)
    if(from>=end)return true
    if(!this.scan){
      const source=banks.get(this.id)
      if(!source)return false
      this.scan=imageSynth(sampleRate,source,this.trigger,wave,pixelFrames,pixelFrequency)
    }
    return this.scan(output[0],output[1],from,end,input[0])
  }
}
registerProcessor('${name}',SpectralScanner)
`
}
