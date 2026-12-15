// Linear gain is kept across mixer routing and float exports. Integer
// waveform writers clamp at the output device's full-scale boundary.
export const maxClipGain=10**(36/20)
export const minClipGain=10**(-96/20)
export const gainDb=(gain:number)=>gain>0?20*Math.log10(gain):-Infinity
export const dbGain=(db:number)=>db< -96?0:10**(Math.min(db,36)/20)
