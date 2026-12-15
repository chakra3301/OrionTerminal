// FL uses the nearest timebase from the Project Settings list for FLP
// playback. Convert positions before writing an unsupported timebase so
// exported songs keep their musical length. Scores may have their own PPQ.
export const flTimebases=[24,48,72,96,120,144,168,192,384,768,960]
export function flPpq(ppq:number) {
  return flTimebases.reduce((a,b)=>Math.abs(b-ppq)<=Math.abs(a-ppq)?b:a)
}
