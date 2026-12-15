// The first observed Web Audio bus is checked before transport starts.
// Recheck every block so a device renegotiation can't create silent lanes.
export function captureWorklet(){
  return `
class DiscreteRecorder extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.pins=options.processorOptions.pins
    this.highest=Math.max(...this.pins)
    this.at=0
    this.started=false
    this.end=false
    this.buf=this.pins.map(()=>new Float32Array(2048))
    this.port.onmessage=()=>{
      this.end=true
      this.flush()
      this.port.postMessage(null)
    }
  }
  flush(){
    if(!this.at)return
    const planes=this.buf.map(a=>a.slice(0,this.at))
    this.port.postMessage({start:this.first,planes},planes.map(a=>a.buffer))
    this.at=0
  }
  process(inputs){
    if(this.end)return false
    const input=inputs[0]
    if(!input.length&&!this.started)return true
    if(input.length<=this.highest){
      this.flush()
      this.port.postMessage({error:'Input has '+input.length+(input.length===1?' channel.':' channels.')+' Choose a device with at least '+(this.highest+1)+'.'})
      this.end=true
      return false
    }
    if(!this.started){this.port.postMessage({ready:true});this.started=true}
    const frames=input[0].length
    for(let offset=0;offset<frames;){
      if(!this.at)this.first=currentFrame+offset
      const count=Math.min(frames-offset,2048-this.at)
      for(let i=0;i<this.pins.length;i++){
        const row=input[this.pins[i]]
        this.buf[i].set(offset===0&&count===frames?row:row.subarray(offset,offset+count),this.at)
      }
      offset+=count
      this.at+=count
      if(this.at===2048)this.flush()
    }
    return true
  }
}
registerProcessor('orion-discrete-recorder',DiscreteRecorder)
`
}
