// Measured with isolated note, channel, send and insert sweeps. The nominal
// unity points are 100/128 for note velocity and 12800/16000 on an insert.
export function faderGain(position:number) {
  return (11**position-1)/10
}
export function velocityGain(velocity:number) {
  return faderGain(velocity*1.28)
}

export function panPair(pan:number) {
  if(!pan)return [1,1] as const
  if(pan<=-1)return [Math.SQRT2,0] as const
  if(pan>=1)return [0,Math.SQRT2] as const
  const angle=(1+pan)*Math.PI/4
  return [Math.SQRT2*Math.cos(angle),Math.SQRT2*Math.sin(angle)] as const
}

// Unlike the stereo panner in Web Audio, turning a channel away from a
// hard-left sample does not move its contents across to the right speaker.
export function channelBalance(ctx:BaseAudioContext,input:AudioNode,pan=0) {
  const stereo=ctx.createGain()
  stereo.channelCountMode='explicit'
  stereo.channelCount=2
  const splitter=ctx.createChannelSplitter(2)
  input.connect(stereo).connect(splitter)
  const output=ctx.createChannelMerger(2)
  const levels=panPair(pan)
  const params=levels.map((v,i)=>{
    const amp=ctx.createGain()
    amp.gain.value=v
    splitter.connect(amp,i).connect(output,0,i)
    return amp.gain
  })
  return {output,params}
}

// Mixer pans also narrow the stereo field. Send half the attenuated
// side's loss to the other speaker, preserving the gain of a mono tone.
export function mixerPan(pan:number,separation=0,invert=false,swap=false) {
  const [left,right]=panPair(pan)
  const width=separation>0?(5**separation-1)/4:separation
  const crossLeft=left*Math.min(1,Math.max(0,1-right)+width)*.5
  const crossRight=right*Math.min(1,Math.max(0,1-left)+width)*.5
  const result=swap?[crossRight,crossLeft,right-crossRight,left-crossLeft]:
    [left-crossLeft,right-crossRight,crossLeft,crossRight]
  if(invert)for(let i=0;i<4;i++)result[i]=-result[i]!
  return result
}
