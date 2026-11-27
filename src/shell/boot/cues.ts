import { MODES, LATER_FROM } from './policy';
export { LATER_FROM } from './policy';
// Timeline in seconds. The star times are the teaser's, shifted so the belt lights at 0.5 s.
export const BELT = 0.5, LOGO_IN = 3.5, DRAW = 4.5, WIND = 4.8, STRIKE = 5.0, CUT = 5.09, SLOW_END = 6.15, GONE = 6.6;
// Impact frame phases, in seconds after CUT: inverted, glyphs, inverted with glyphs, then the glitch tail.
export const IMPACT = [0.05, 0.09, 0.14] as const, IMPACT_TAIL = 0.4;
export const DITHER_A = 6.2, DITHER_B = 7.4, TITLE = 6.75;



export const STARS = [
  { x: 957, y: 158, size: 3.3, at: 2.63 },
  { x: 767, y: 254, size: 5.6, at: 0.76 },
  { x: 1052, y: 294, size: 4.3, at: 1.19 },
  { x: 904, y: 609, size: 4.3, at: 0.50 },
  { x: 947, y: 581, size: 4.5, at: 0.55 },
  { x: 987, y: 546, size: 4.0, at: 0.60 },
  { x: 837, y: 902, size: 4.0, at: 1.66 },
  { x: 1153, y: 847, size: 5.8, at: 2.22 },
  { x: 954, y: 759, size: 2.6, at: 3.10 },
];
export const EDGES: [number, number][] = [[1, 0], [0, 2], [1, 3], [2, 5], [3, 4], [4, 5], [3, 6], [5, 7]];
export const SWORD = 8;

export const SOUND_CUES = { STARS, EDGES, SWORD, LOGO_IN, DRAW, WIND, STRIKE, CUT, IMPACT, IMPACT_TAIL, SLOW_END, DITHER_A, DITHER_B, TITLE, MODES, LATER_FROM,
  letterLocks: [...'ORION'].map((_, i) => TITLE + 0.12 + i * 0.085), sparkleAt: TITLE + 0.17,
  subLocks: [...'STUDIO'].map((_, i) => TITLE + 0.5 + i * 0.045), ruleAt: TITLE + 0.75,
  keys: [...'Ready when you are.'].flatMap((c, k) => c === ' ' ? [] : [TITLE + 1.05 + k * 0.04]) };
export type SoundCues = typeof SOUND_CUES;
