export function gain(ctx: BaseAudioContext, value: number) {
  const node = ctx.createGain()
  node.gain.value = value
  return node
}

export function smooth(param: AudioParam, value: number, immediate: boolean, now: number) {
  if (immediate) param.value = value
  else {
    param.cancelScheduledValues(now)
    param.setTargetAtTime(value, now, .005)
  }
}
