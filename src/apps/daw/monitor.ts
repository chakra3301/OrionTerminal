import type { DawAudio } from './audio'

// Let idle windows wake on auditions without running a frame loop all day.
export function monitor(audio: Pick<DawAudio,'monitoring'>, draw:()=>void) {
  let animation=0, timer=0
  let active=true
  function refresh() {
    const playing=audio.monitoring()
    if(playing||active)draw()
    active=playing
    if(playing)animation=requestAnimationFrame(refresh)
    else timer=window.setTimeout(refresh,100)
  }
  refresh()
  return ()=>{cancelAnimationFrame(animation);window.clearTimeout(timer)}
}
