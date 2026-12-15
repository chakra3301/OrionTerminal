// Four processors are shared by all notes in a channel. Feedback and
// modulation continue across note boundaries and blocks of an offline mix.
export function miniEffects(rate:number,time:(position:number)=>number) {
  const step=2*Math.PI/rate
  const stride=Math.ceil(rate*.05)
  const phaser=new Float64Array(12)
  const previous=new Float64Array(2)
  const held=new Float64Array(2)
  const low=new Float64Array(2)
  let count=0,chorusAt=0,delayAt=0,chorusPhase=0,phase=0
  let delay:Float32Array|undefined
  let chorus:Float32Array|undefined
  let original=0
  return function run(p:readonly number[],bpm:number,srcL:Float32Array|undefined,srcR:Float32Array|undefined,
    left:Float32Array,right:Float32Array) {
    const distorted=p[25]!>=.5,chorused=p[33]!>=.5,phased=p[37]!>=.5,delayed=p[28]!>=.5
    // Gain before clipping rises quickly, then more gently around
    // the middle of the control before the high-drive region.
    const v=p[26]!*8,j=Math.min(7,Math.floor(v))
    const levels=[1,1.5,2.32,2.68,2.9,3.48,4.3,5.05,6.4]
    const boost=levels[j]!+(levels[j+1]!-levels[j]!)*(v-j)
    const ceiling=.72
    const interval=Math.max(1,Math.round(64*p[27]!**2))
    const chorusRate=step*(.07+4*p[34]!**2)
    const depth=.006*rate*p[35]!
    const width=p[39]!*2.6
    const phaseRate=step*(.05+6*p[38]!**2)
    const phaseHz=90*28**p[42]!
    const frames=Math.max(1,Math.floor(rate*15*time(p[29]!)/bpm))
    const tone=p[31]!
    const cutoff=tone===1?1:1-Math.exp(-step*300*50**tone)
    const feed=Math.min(.999,p[30]!)
    if(chorused&&!chorus)chorus=new Float32Array(stride*2)
    if(!chorused)chorus=undefined
    if(delayed&&(!delay||original!==frames)) {
      delayAt=0
      original=frames
      delay=new Float32Array(2*frames)
      low.fill(0)
    }
    if(!delayed)delay=undefined
    for(let i=0;i<left.length;i++) {
      for(let side=0;side<2;side++){
        const input=side?(srcR??srcL):srcL
        let v=input?.[i]??0
        if(distorted){
          if(!count)held[side]=Math.max(-ceiling,Math.min(ceiling,v*boost))
          v=held[side]!
        }
        if(chorus) {
          const base=side*stride
          const d=rate*.014+depth*Math.sin(chorusPhase+side*1.57)
          const pos=(chorusAt+stride-d)%stride
          const a=Math.floor(pos),f=pos-a
          const echo=chorus[base+a]!*(1-f)+chorus[base+(a+1)%stride]!*f
          chorus[base+chorusAt]=v
          v+=(echo-v)*p[36]!
        }
        if(phased){
          const freq=Math.min(.45*rate,phaseHz*2**(width*Math.sin(phase+side*1.1)))
          const g=Math.tan(Math.PI*freq/rate)
          const k=(g-1)/(g+1)
          let x=v+previous[side]!*p[40]!*.85
          for(let j=side*6;j<side*6+6;j++) {
            const y=phaser[j]!+x*k
            phaser[j]=x-k*y
            x=y
          }
          previous[side]=Math.max(-8,Math.min(8,x))
          v+=(x-v)*p[41]!
        }
        if(delay) {
          const at=2*delayAt+side
          low[side]=low[side]!+cutoff*(delay[at]!-low[side]!)
          const echo=low[side]!*feed
          delay[at]=Math.max(-8,Math.min(8,v+echo))
          v+=echo*p[32]!
        }
        if(side)right[i]=v
        else left[i]=v
      }
      count=(count+1)%interval
      if(chorus){
        chorusAt=(chorusAt+1)%stride
        chorusPhase+=chorusRate
      }
      if(phased)phase+=phaseRate
      if(delay)delayAt=(delayAt+1)%frames
    }
  }
}
