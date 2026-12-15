// A voice reads a source window while an independent cursor chooses the
// starting frame of each grain. The kernel is also used in legacy WebKit.
export type GrainSource={left:Float32Array;right?:Float32Array;rate:number;onsets:number[]}
export type GrainTrigger={
  steps:number;pitch:number;seed:number;elapsed:number;time:number
  first:number;last:number;regions?:number[]
}
// Knob tapers measured with a linear-ramp probe at 44.1 kHz. Duration is
// quantized to whole ms. Spacing reaches 1 near 611, and 3 at full travel.
export const grainMs=(value:number)=>Math.round(10*(2601**(value/1000)-1))
export const grainSpacing=(value:number)=>Math.sign(value)*.3*(11**(Math.abs(value)/1000)-1)
export function grainEngine(rate:number,source:GrainSource,note:GrainTrigger,ms:typeof grainMs,spacing:typeof grainSpacing) {
  const {left,right=left,rate:sr}=source
  const {first,last}=note
  const length=last-first
  const grain=()=>({age:0,play:0,attack:0,fade:0,end:0,left:0,right:0,begin:false})
  // Very small spacing should not create an unbounded number of simultaneous
  // grains. The pool is allocated once per playing note, never per quantum.
  const pool=Array.from({length:24},grain)
  let active=0,seed=note.seed||1,next=0,number=0,position=0,started=false,finished=false
  let phase=0,previousStart=0,oldMarker=-1
  function rng(){
    seed^=seed<<13
    seed^=seed>>>17
    seed^=seed<<5
    return (seed>>>0)/4294967296
  }
  const wrap=(x:number)=>(x%length+length)%length
  return (values:number[],l:Float32Array,r:Float32Array,from:number,to:number,cents?:Float32Array)=>{
    const attack=ms(values[0]!)*rate/1000
    const hold=ms(values[1]!)*rate/1000
    const duration=Math.max(1,attack+hold)
    const hop=Math.max(1,duration*spacing(values[2]!),duration/12)
    const step=spacing(values[3]!)
    // A ramp source reveals a rectified sine, stepped once per grain. The
    // fastest cycle takes four grains whatever the output sample rate.
    const depth=values[4]!/256
    const lfo=Math.PI/Math.max(4,204-values[5]!)
    const scatter=values[6]!/256
    const pan=Math.min(1,values[7]!/64)*Math.PI/4
    const loop=!!values[8],freeze=!!values[9]
    const delta=values[10]!/4096*length
    const tHold=ms(values[11]!)*rate/1000
    const points=values[12]===2?source.onsets:values[12]===1?note.regions:undefined
    const mode=values[13]!
    const boost=mode?note.pitch-note.steps:note.pitch
    const base=sr/rate*2**(boost/12)
    const advance=duration*sr/rate/note.time
    const stride=freeze?0:step
    const shift=mode===1?note.steps*length/24:mode===2?note.steps*sr*15/values[14]!:
      mode===3?Math.max(0,(points?.[Math.max(0,Math.round(note.steps))]??first)-first):0
    const origin=Math.min(length-1,Math.max(0,delta+shift))
    if(!started) {
      started=true
      number=Math.floor(note.elapsed*rate/hop)
      next=number*hop-note.elapsed*rate
      phase=(number*lfo)%Math.PI
      position=origin+number*advance*stride
      // Account for LFO drift when starting inside an existing note. A
      // bounded geometric sum avoids replaying every preceding grain.
      if(number&&depth&&!freeze){
        const size=Math.max(4,204-values[5]!),rem=number%size
        const cycles=Math.floor(number/size)/Math.tan(lfo/2)
        const partial=Math.sin(rem*lfo/2)*Math.sin((rem-1)*lfo/2)/Math.sin(lfo/2)
        position-=(cycles+partial)*depth*advance
      }
    }else if(previousStart!==origin){
      position+=origin-previousStart
      finished=false
    }
    previousStart=origin
    for(let i=from;i<to;i++){
      if(next<=0&&!finished){
        const d=advance*(stride-(freeze?0:depth*Math.abs(Math.sin(phase))))
        phase=(phase+lfo)%Math.PI
        if(!loop&&(position>=length||position<0&&d>=0||position< -length))finished=true
        if(!finished){
          let at=wrap(position)
          if(scatter)at=wrap(at+(rng()-.5)*scatter*length)
          let sustain=hold
          if(points?.length&&d){
            const a=first+at,b=a+d
            let lo=0,hi=points.length
            while(lo<hi){
              const mid=(lo+hi)>>>1
              if(points[mid]!<Math.min(a,b))lo=mid+1
              else hi=mid
            }
            const mark=points[lo]
            if(mark!==undefined&&mark<Math.min(last,Math.max(a,b))&&mark>=first&&oldMarker!==lo){
              sustain=tHold
              at=mark-first
              oldMarker=lo
            }
          }
          if(active===pool.length)active--
          const g=pool[active++]!
          g.begin=number===0&&at===0
          g.attack=attack
          g.fade=attack+sustain
          g.end=Math.max(1,g.fade+attack)
          g.age=-next
          g.play=at+g.age*base
          const angle=Math.PI/4+(number%2?pan:-pan)
          g.left=Math.SQRT2*Math.cos(angle)
          g.right=Math.SQRT2*Math.sin(angle)
          number++
          position+=d
          if(loop)position=wrap(position)
        }
        next+=hop
      }
      next--
      const speed=cents?.[i]?base*2**(cents[i]!/1200):base
      let x=0,y=0,level=0
      for(let k=active-1;k>=0;k--){
        const g=pool[k]!
        if(g.age>=g.end||!loop&&g.play>=length){
          active--
          pool[k]=pool[active]!
          pool[active]=g
          continue
        }
        if(g.play>=length)g.play%=length
        const p=first+g.play,j=Math.floor(p),w=p-j
        const end=j+1<last?j+1:loop?first:j
        const scale=!g.attack?1:!g.begin&&g.age<g.attack?g.age/g.attack:g.age>=g.fade?(g.end-g.age)/g.attack:1
        level+=scale
        x+=(left[j]!*(1-w)+left[end]!*w)*scale*g.left
        y+=(right[j]!*(1-w)+right[end]!*w)*scale*g.right
        g.age++
        g.play+=speed
      }
      const weight=level>4?4/level:1
      l[i]=x*weight
      r[i]=y*weight
    }
    return !finished||active!==0
  }
}
