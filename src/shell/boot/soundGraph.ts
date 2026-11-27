import type { BootMode } from './policy';
import type { SoundCues } from './cues';
// The boot's sound, rendered offline from the picture's own cue times so it can play in sync from any point.
// Nothing here is a recording: every sound is built from oscillators, filtered noise and one generated reverb.

const SR = 48000;
const HZ = {
  D1: 36.71, F1: 43.65, A1: 55, D2: 73.42, A2: 110, D3: 146.83, A3: 220, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392,
  A4: 440, C5: 523.25, D5: 587.33, E5: 659.26, F5: 698.46, A5: 880, D6: 1174.66, E6: 1318.51, A6: 1760, D7: 2349.32, E7: 2637.02, A7: 3520,
};
// Star notes by star index, highest star highest note; the sword star (8) gets its own sound.
const STAR_NOTES = [HZ.D6, HZ.A5, HZ.F5, HZ.A4, HZ.C5, HZ.D5, HZ.D4, HZ.G4];
const SUS2 = [HZ.D3, HZ.A3, HZ.D4, HZ.E4, HZ.A4];
const SPARKS = [HZ.D6, HZ.E6, HZ.A6, HZ.D7, HZ.E7];
const CHIRPS = [1046.5, 1318.51, 1567.98, 2093, 2637.02, 3135.96];
// Partials of a struck free bar: [ratio, level].
const BAR: [number, number][] = [[1, 1], [2.76, 0.55], [5.4, 0.35], [8.93, 0.22], [13.34, 0.12]];

function mulberry32(a: number) { return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

export async function renderBootSound(mode: BootMode, C: SoundCues) {
  const first = mode === 'first', fade = C.MODES[mode]!.fade;
  const ac = new OfflineAudioContext(2, Math.ceil((C.MODES[mode]!.end + 1.6) * SR), SR);
  const rand = mulberry32(first ? 47 : 48), R = (a: number, b: number) => a + (b - a) * rand(), pick = <T,>(list: T[]): T => list[Math.floor(rand() * list.length)]!;

  const bus = ac.createGain(), floor = ac.createBiquadFilter(), comp = ac.createDynamicsCompressor();
  floor.type = 'highpass'; floor.frequency.value = 24;
  bus.gain.value = 0.5; comp.threshold.value = -9; comp.knee.value = 3; comp.ratio.value = 10; comp.attack.value = 0.001; comp.release.value = 0.15;
  bus.connect(floor).connect(comp).connect(ac.destination);
  const verb = ac.createConvolver(); verb.buffer = room(3.4); verb.connect(bus);
  // A dotted echo, mostly for the star notes.
  const echoIn = ac.createGain(), echo = ac.createDelay(1), echoTone = ac.createBiquadFilter(), echoBack = ac.createGain(), echoOut = ac.createGain();
  echo.delayTime.value = 0.36; echoTone.type = 'lowpass'; echoTone.frequency.value = 2600; echoBack.gain.value = 0.38; echoOut.gain.value = 0.5;
  echoIn.connect(echo).connect(echoTone).connect(echoBack).connect(echo);
  echoTone.connect(echoOut).connect(bus); echoTone.connect(verb);

  function room(seconds: number) {
    const buf = ac.createBuffer(2, Math.ceil(seconds * SR), SR);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c); let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const u = i / d.length, k = 0.08 + 0.85 * u; // the tail darkens as it decays
        lp += (1 - k) * ((rand() * 2 - 1) - lp);
        d[i]! = lp * Math.pow(1 - u, 2.2) * (i < SR * 0.012 ? i / (SR * 0.012) : 1);
      }
    }
    return buf;
  }
  const noiseBuf = fill(1, SR * 2, () => rand() * 2 - 1);
  // Digital grit: noise held for a dozen samples and cut to eight levels, like a starved converter.
  const crunchBuf = fill(1, SR, (i, prev) => i % 12 ? prev : Math.round((rand() * 2 - 1) * 4) / 4);
  // Random bits at 2 kHz, the sound of data on a wire.
  const bitsBuf = fill(1, SR, (i, prev) => i % 24 ? prev : rand() < 0.5 ? -0.7 : 0.7);
  function fill(ch: number, n: number, fn: (i: number, prev: number) => number) {
    const buf = ac.createBuffer(ch, n, SR), d = buf.getChannelData(0); let prev = 0;
    for (let i = 0; i < n; i++) prev = d[i]! = fn(i, prev);
    return buf;
  }

  function out(node: AudioNode, { pan = 0, dry = 1, wet = 0.2, echo = 0 } = {}) {
    const p = ac.createStereoPanner(); p.pan.value = pan; node.connect(p);
    const d = ac.createGain(); d.gain.value = dry; p.connect(d).connect(bus);
    if (wet) { const w = ac.createGain(); w.gain.value = wet; p.connect(w).connect(verb); }
    if (echo) { const e = ac.createGain(); e.gain.value = echo; p.connect(e).connect(echoIn); }
    return p;
  }
  const vca = () => { const g = ac.createGain(); g.gain.value = 0; return g; };
  const filt = (type: BiquadFilterType, f: number, q = 0.7) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const osc = (type: OscillatorType, f: number, at: number, dur: number) => { const o = ac.createOscillator(); o.type = type; o.frequency.value = f; o.start(Math.max(0, at)); o.stop(at + dur); return o; };
  const noise = (at: number, dur: number, buf = noiseBuf) => { const n = ac.createBufferSource(); n.buffer = buf; n.loop = true; n.start(Math.max(0, at), R(0, 0.9)); n.stop(at + dur); return n; };
  const shaper = (fn: (x: number) => number) => { const c = new Float32Array(1024); for (let i = 0; i < 1024; i++) c[i]! = fn(i / 1023 * 2 - 1); const w = ac.createWaveShaper(); w.curve = c; return w; };
  // Fast rise to `peak`, then an exponential fall that is all but silent after `dur`.
  function hit(p: AudioParam, at: number, peak: number, dur: number, attack = 0.004) { p.setValueAtTime(0, at); p.linearRampToValueAtTime(peak, at + attack); p.setTargetAtTime(0, at + attack, dur / 5); }
  // In over `a`, held until t1, out over `r`.
  function swell(p: AudioParam, t0: number, a: number, t1: number, r: number, peak: number) { p.setValueAtTime(0, t0); p.linearRampToValueAtTime(peak, t0 + a); p.setValueAtTime(peak, t1); p.linearRampToValueAtTime(0, t1 + r); }

  // Glassy FM bell: the modulation falls away faster than the tone, so the strike is bright and the tail pure.
  function bell(at: number, f: number, peak: number, { pan = 0, dur = 2.4, wet = 0.5, echo = 0.3, ratio = 3.5, index = 2.2 } = {}) {
    const car = osc('sine', f, at, dur + 0.2), mod = osc('sine', f * ratio, at, dur + 0.2), depth = ac.createGain();
    depth.gain.setValueAtTime(f * index, at); depth.gain.setTargetAtTime(0, at, dur / 8);
    mod.connect(depth).connect(car.frequency);
    const g = vca(); hit(g.gain, at, peak, dur); car.connect(g); out(g, { pan, wet, echo });
  }
  // Struck metal; each partial is doubled a few cents apart so the ring shimmers.
  function metal(at: number, base: number, peak: number, dur: number, { pan = 0, wet = 0.4 } = {}) {
    const sum = ac.createGain(), p = out(sum, { pan, wet });
    for (const [k, a] of BAR) {
      if (base * k > 15000) continue;
      for (const det of ([0.998, 1.003] as const)) { const o = osc('sine', base * k * det, at, dur + 0.1), v = vca(); hit(v.gain, at, peak * a * 0.5, dur / Math.sqrt(k), 0.002); o.connect(v).connect(sum); }
    }
    return p;
  }
  // Air moving past: band-passed noise that rises and falls while it travels across the stereo field.
  function whoosh(at: number, dur: number, peak: number, { f0 = 400, f1 = 3000, q = 1.4, pan0 = 0, pan1 = 0, top = 0.65, wet = 0.15 } = {}) {
    const n = noise(at, dur + 0.05), bp = filt('bandpass', f0, q), g = vca();
    bp.frequency.setValueAtTime(f0, at); bp.frequency.exponentialRampToValueAtTime(f1, at + dur * top); bp.frequency.exponentialRampToValueAtTime(Math.max(f0, f1 * 0.5), at + dur);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + dur * top); g.gain.linearRampToValueAtTime(0, at + dur);
    n.connect(bp).connect(g);
    const p = out(g, { pan: pan0, wet }); p.pan.setValueAtTime(pan0, at); p.pan.linearRampToValueAtTime(pan1, at + dur);
  }
  // Analog pad: three detuned saws per note, spread left, centre and right, through a low-pass that opens as it swells.
  function pad(t0: number, a: number, t1: number, r: number, notes: number[], peak: number, { cut0 = 300, cut1 = 1400, open = a * 1.5, res = 0.9, wet = 0.45 } = {}) {
    ([[-9, -0.6], [0, 0], [8, 0.6]] as const).forEach(([cents, pan]) => {
      const lp = filt('lowpass', cut0, res), g = vca();
      lp.frequency.setValueAtTime(cut0, t0); lp.frequency.exponentialRampToValueAtTime(cut1, t0 + open);
      lp.frequency.setValueAtTime(cut1, t1); lp.frequency.exponentialRampToValueAtTime(cut0, t1 + r);
      swell(g.gain, t0, a, t1, r, peak / 3);
      for (const f of notes) { const o = osc('sawtooth', f, t0, t1 + r - t0 + 0.05); o.detune.value = cents + R(-3, 3); const v = ac.createGain(); v.gain.value = 1 / notes.length; o.connect(v).connect(lp); }
      lp.connect(g); out(g, { pan, wet });
    });
  }
  // The 808: one long bass note that slides. The fundamental leads, so it's felt on headphones and big speakers;
  // a quieter octave and a slightly lopsided curve add the overtones that carry it on laptop speakers.
  const TONE = 420;
  function bass808(t0: number, t1: number) {
    const lo = osc('sine', HZ.D1, t0, t1 - t0), hi = osc('sine', HZ.D2, t0, t1 - t0), loG = ac.createGain(), hiG = ac.createGain(), mix = ac.createGain(), drive = vca();
    loG.gain.value = 0.8; hiG.gain.value = 0.25; lo.connect(loG).connect(mix); hi.connect(hiG).connect(mix);
    const curve = shaper(x => Math.tanh(3.2 * (x + 0.12)) - Math.tanh(0.384)), dc = filt('highpass', 18), tone = filt('lowpass', TONE, 0.9), level = ac.createGain();
    level.gain.value = 0.4;
    mix.connect(drive).connect(curve).connect(dc).connect(tone).connect(level); out(level, { wet: 0.03 });
    return { gain: drive.gain, tone: tone.frequency, level: level.gain, pitch: (fn: (p: AudioParam, harmonic: number) => void) => ([lo.frequency, hi.frequency] as const).forEach((p, i) => fn(p, i + 1)) };
  }
  function burst(at: number, dur: number, peak: number, { type = 'highpass', f = 1500, q = 0.7, pan = 0, wet = 0.3, buf }: { type?: BiquadFilterType; f?: number; q?: number; pan?: number; wet?: number; buf?: AudioBuffer } = {}) {
    const n = noise(at, dur + 0.05, buf), b = filt(type, f, q), g = vca();
    hit(g.gain, at, peak, dur, 0.001); n.connect(b).connect(g); out(g, { pan, wet });
  }
  // A grain of broken signal: crushed noise, raw bits or a square chirp, hard-gated.
  function grain(at: number, dur: number, peak: number, pan: number, kind: string) {
    const g = vca(), e = Math.min(0.0015, dur / 4);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + e); g.gain.setValueAtTime(peak, at + dur - e); g.gain.linearRampToValueAtTime(0, at + dur);
    if (kind === 'tone') osc('square', pick(CHIRPS), at, dur + 0.01).connect(filt('lowpass', 5000)).connect(g);
    else noise(at, dur + 0.01, kind === 'bits' ? bitsBuf : crunchBuf).connect(g);
    out(g, { pan, wet: 0.08 });
  }
  // A letter settling: a click with a short pitched body.
  function tick(at: number, f: number, peak: number, pan = 0) {
    burst(at, 0.012, peak, { type: 'bandpass', f: 3200, q: 3, pan, wet: 0.15 });
    const o = osc('triangle', f, at, 0.1), g = vca(); hit(g.gain, at, peak * 0.6, 0.07, 0.001); o.connect(g); out(g, { pan, wet: 0.25, echo: 0.1 });
  }
  function rumble(t0: number, a: number, t1: number, r: number, peak: number) {
    const n = noise(t0, t1 + r - t0 + 0.05), lp = filt('lowpass', 130, 0.8), lp2 = filt('lowpass', 170, 0.5), g = vca();
    swell(g.gain, t0, a, t1, r, peak); n.connect(lp).connect(lp2).connect(g); out(g, { wet: 0.2 });
  }

  const { STARS, EDGES, SWORD, LOGO_IN, DRAW, WIND, STRIKE, CUT, IMPACT, IMPACT_TAIL, SLOW_END, DITHER_A, DITHER_B } = C;

  // The sky: a dark, resonant drone that opens up as the stars arrive, cut away for the wind-up.
  const skyFrom = first ? 0 : C.LATER_FROM;
  pad(skyFrom, first ? 1.4 : 0.3, WIND, 0.2, [HZ.D2, HZ.A2, HZ.D3], 0.08, { cut0: 180, cut1: 720, open: LOGO_IN - skyFrom, res: 2.2, wet: 0.3 });

  // The 808 under everything: in under the stars, a punch on the logo, a bend up with the wind-up and dead air for the strike,
  // a slam on the hit, a sag through the slow motion and a slide home to D for the title.
  { const P2 = CUT + IMPACT[2]!, BED = 0.35, out808 = C.MODES[mode]!.end + 0.6, b = bass808(first ? 0.2 : LOGO_IN - 0.01, out808 + 0.2);
    const punch = (at: number, f: number, from: number, tau: number) => b.pitch((p, k) => { p.setValueAtTime(f * from * k, at); p.setTargetAtTime(f * k, at, tau); });
    const open = (at: number, f: number, tau: number) => { b.tone.setValueAtTime(f, at); b.tone.setTargetAtTime(TONE, at, tau); };
    if (first) { b.gain.setValueAtTime(0, 0.2); b.gain.linearRampToValueAtTime(BED, 2.6); b.gain.setValueAtTime(BED, LOGO_IN); }
    else b.gain.setValueAtTime(0, LOGO_IN);
    b.gain.linearRampToValueAtTime(1, LOGO_IN + 0.004); b.gain.setTargetAtTime(BED, LOGO_IN + 0.004, 0.3);
    punch(LOGO_IN, HZ.D1, 4, 0.06); open(LOGO_IN, 1200, 0.3);
    b.pitch((p, k) => { p.setValueAtTime(HZ.D1 * k, WIND); p.exponentialRampToValueAtTime(HZ.A1 * k, STRIKE - 0.01); });
    b.gain.setValueAtTime(BED, WIND); b.gain.linearRampToValueAtTime(0.7, STRIKE - 0.012); b.gain.linearRampToValueAtTime(0, STRIKE - 0.004);
    b.gain.setValueAtTime(0, CUT); b.gain.linearRampToValueAtTime(1.6, CUT + 0.003); b.gain.setTargetAtTime(0.55, CUT + 0.003, 0.4);
    punch(CUT, HZ.A1, 4, 0.08); open(CUT, 1600, 0.5);
    b.pitch((p, k) => { p.setValueAtTime(HZ.A1 * k, P2); p.exponentialRampToValueAtTime(HZ.F1 * k, SLOW_END); p.exponentialRampToValueAtTime(HZ.D1 * k, SLOW_END + 0.14); });
    b.gain.setValueAtTime(0.6, SLOW_END); b.gain.linearRampToValueAtTime(0.75, SLOW_END + 0.05); b.gain.setTargetAtTime(BED, SLOW_END + 0.05, 0.4);
    b.gain.setValueAtTime(BED, fade); b.gain.linearRampToValueAtTime(0, out808); }

  if (first) {
    // A bell for each star as it lights, placed where it sits on screen.
    STARS.forEach((s, i) => { if (i !== SWORD) bell(s.at, STAR_NOTES[i]!, 0.15 * s.size / 5, { pan: clamp((s.x - 960) / 600, -0.8, 0.8) }); });
    // A thin whistle runs along each line as it draws.
    for (const [a, c] of EDGES) {
      const A = STARS[a]!, B = STARS[c]!, [f, to] = A.at >= B.at ? [A, B] : [B, A];
      whoosh(Math.max(A.at, B.at) + 0.05, 0.5, 0.012, { f0: 2600, f1: 7200, q: 7, pan0: clamp((f.x - 960) / 600, -0.8, 0.8), pan1: clamp((to.x - 960) / 600, -0.8, 0.8), top: 0.3, wet: 0.25 });
    }
    // The sword star: a darker, gong-like bell with a metal shimmer.
    const s = STARS[SWORD]!;
    bell(s.at, HZ.D4, 0.26, { ratio: 1.4, index: 1.6, dur: 3.4, wet: 0.6 }); metal(s.at, HZ.A5, 0.05, 2.4, { wet: 0.6 });
  }

  // The logo arrives: a reverse swell sucks in, then a deep metal ring and a minor-ninth chord over the 808's punch.
  { const n = noise(LOGO_IN - 0.7, 0.72), lp = filt('lowpass', 300), g = vca();
    lp.frequency.setValueAtTime(300, LOGO_IN - 0.7); lp.frequency.exponentialRampToValueAtTime(4000, LOGO_IN);
    g.gain.setValueAtTime(0.0001, LOGO_IN - 0.7); g.gain.exponentialRampToValueAtTime(0.15, LOGO_IN - 0.01); g.gain.linearRampToValueAtTime(0, LOGO_IN + 0.01);
    n.connect(lp).connect(g); out(g, { wet: 0.25 }); }
  metal(LOGO_IN, HZ.A2, 0.12, 3.5, { wet: 0.6 });
  pad(LOGO_IN, 0.25, WIND, 0.2, [HZ.D3, HZ.A3, HZ.C4, HZ.E4, HZ.F4], 0.16, { cut0: 400, cut1: 2200, open: 1.0, wet: 0.5 });

  // The sword star flares, rings like a drawn blade and streaks away to the left.
  { const o = osc('sine', HZ.D7, DRAW - 0.3, 0.32), lfo = osc('sine', 9, DRAW - 0.3, 0.32), wob = ac.createGain(), g = vca();
    wob.gain.value = 18; lfo.connect(wob).connect(o.frequency);
    g.gain.setValueAtTime(0, DRAW - 0.3); g.gain.linearRampToValueAtTime(0.05, DRAW); g.gain.linearRampToValueAtTime(0, DRAW + 0.02); o.connect(g); out(g, { wet: 0.4 }); }
  metal(DRAW, HZ.A6, 0.22, 1.1, { pan: -0.3, wet: 0.45 });
  burst(DRAW, 0.18, 0.16, { type: 'bandpass', f: 7000, q: 2, pan: -0.2 });
  whoosh(DRAW, 0.32, 0.12, { f0: 1500, f1: 6000, q: 2, pan0: 0, pan1: -0.85 });

  // The wind-up: a riser from the left that cuts dead just before the strike, then the sword flies in.
  whoosh(WIND - 0.05, STRIKE - WIND + 0.04, 0.55, { f0: 300, f1: 5000, q: 2, pan0: -0.85, pan1: -0.4, top: 0.97 });
  { const o = osc('sawtooth', 220, WIND, STRIKE - WIND), lp = filt('lowpass', 1800), g = vca();
    o.frequency.setValueAtTime(220, WIND); o.frequency.exponentialRampToValueAtTime(1760, STRIKE - 0.01);
    g.gain.setValueAtTime(0, WIND); g.gain.linearRampToValueAtTime(0.11, STRIKE - 0.012); g.gain.linearRampToValueAtTime(0, STRIKE - 0.005);
    o.connect(lp).connect(g); out(g, { pan: -0.5, wet: 0.2 }); }
  whoosh(STRIKE, CUT - STRIKE + 0.02, 0.55, { f0: 800, f1: 4000, q: 0.9, pan0: -0.9, pan1: 0, top: 0.9, wet: 0.1 });

  // The hit: crack, body thud and the logo ringing like a struck bell, all into a big room, over the 808's slam.
  burst(CUT, 0.05, 0.9, { f: 900, buf: crunchBuf, wet: 0.5 });
  burst(CUT, 0.3, 0.6, { type: 'lowpass', f: 380, wet: 0.3 });
  metal(CUT, 330, 0.32, 3.2, { wet: 0.6 });
  metal(CUT, 1240, 0.14, 1.4, { wet: 0.5 });
  // The impact frame, phase by phase: crunch on the inverted frames, data chirps on the glyph frame.
  const [P0, P1, P2] = IMPACT.map(k => CUT + k) as [number, number, number];
  ([[CUT, -0.3], [CUT + 0.017, 0.3], [CUT + 0.034, 0]] as const).forEach(([at, pan]) => grain(at, 0.014, 0.35, pan, 'crunch'));
  ([3135.96, 2637.02, 2093, 1567.98] as const).forEach((f, i) => { const at = P0 + i * 0.01, o = osc('square', f, at, 0.012), g = vca();
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(0.12, at + 0.001); g.gain.setValueAtTime(0.12, at + 0.008); g.gain.linearRampToValueAtTime(0, at + 0.0095);
    o.connect(filt('lowpass', 6000)).connect(g); out(g, { pan: (i - 1.5) * 0.3, wet: 0.1 }); });
  grain(P0, P1 - P0, 0.1, 0, 'bits');
  ([[P1, 0.3], [P1 + 0.017, -0.3], [P1 + 0.034, 0]] as const).forEach(([at, pan]) => grain(at, 0.014, 0.3, pan, 'crunch'));
  { const o = osc('square', 82.4, P1, P2 - P1 + 0.01), lp = filt('lowpass', 800), g = vca();
    g.gain.setValueAtTime(0, P1); g.gain.linearRampToValueAtTime(0.25, P1 + 0.002); g.gain.setValueAtTime(0.25, P2 - 0.002); g.gain.linearRampToValueAtTime(0, P2);
    o.connect(lp).connect(g); out(g, { wet: 0.1 }); }
  for (let i = 0; i < 18; i++) {
    const k = P2 + (CUT + IMPACT_TAIL - P2) * Math.pow(rand(), 1.6), e = Math.exp(-(k - P2) / 0.08);
    grain(k, R(0.004, 0.014), 0.2 * e, R(-0.7, 0.7), pick(['crunch', 'crunch', 'bits', 'tone']));
  }
  // The white flash as the picture comes back.
  burst(P2, 0.35, 0.12, { f: 4000, wet: 0.4 });

  // Slow motion: a low rumble and fragments tinkling off, while the 808 sags.
  rumble(CUT + 0.05, 0.25, SLOW_END, 0.35, 1.2);
  for (let i = 0; i < 16; i++) {
    const at = P2 + 0.04 + (SLOW_END - 0.05 - P2 - 0.04) * Math.pow(rand(), 1.6);
    bell(at, pick(SPARKS), R(0.035, 0.07), { pan: R(-0.7, 0.7), dur: 0.6, wet: 0.5, echo: 0.1 });
  }

  // It whips out to the right.
  whoosh(SLOW_END - 0.03, 0.34, 0.45, { f0: 600, f1: 4200, q: 1.1, pan0: 0, pan1: 0.9, top: 0.35 });
  metal(SLOW_END + 0.02, 2093, 0.07, 0.6, { pan: 0.6 });

  // The glyph dither: data chatter, thick at first and thinning out.
  for (let i = 0; i < 70; i++) {
    const u = Math.pow(rand(), 1.4), at = DITHER_A + (DITHER_B - DITHER_A) * u;
    grain(at, R(0.005, 0.025), 0.05 * Math.pow(1 - u, 0.7), R(-0.8, 0.8), rand() < 0.5 ? 'tone' : rand() < 0.6 ? 'bits' : 'crunch');
  }

  if (first) {
    // The title: an open chord comes home under it, each letter ticks into place, the sparkle chimes and the line types out.
    pad(C.TITLE - 0.15, 1.2, fade, 0.9, SUS2, 0.22, { cut0: 500, cut1: 2400, open: 1.6, wet: 0.5 });
    C.letterLocks.forEach((at, i) => tick(at, [HZ.D5, HZ.E5, HZ.A5, HZ.D6, HZ.E6][i]!, 0.16, (i - 2) * 0.15));
    bell(C.sparkleAt, HZ.D7, 0.08, { dur: 2.5, wet: 0.6, echo: 0.4 }); bell(C.sparkleAt + 0.03, HZ.A7, 0.04, { dur: 2, wet: 0.6, echo: 0.4 });
    C.subLocks.forEach((at, i) => tick(at, HZ.A6, 0.06, (i - (C.subLocks.length - 1) / 2) * 0.08));
    whoosh(C.ruleAt, 0.7, 0.025, { f0: 3000, f1: 8000, q: 4, top: 0.3, wet: 0.4 });
    C.keys.forEach((at, i) => burst(at, 0.008, R(0.035, 0.05), { type: 'bandpass', f: R(2500, 4200), q: 2.5, pan: -0.2 + i * 0.02, wet: 0.1 }));
  } else {
    pad(fade - 0.6, 0.6, fade, 0.8, SUS2, 0.12, { cut0: 500, cut1: 2000, open: 0.6, wet: 0.5 });
  }
  // The desktop arrives.
  bell(fade, HZ.D5, 0.1, { dur: 2.2, wet: 0.55, echo: 0.3 }); bell(fade + 0.04, HZ.A5, 0.07, { dur: 2.2, wet: 0.55, echo: 0.3 });

  const buf = await ac.startRendering();
  // Normalise so the loudest moment, the hit, peaks at -1 dBFS.
  let peak = 0; for (let c = 0; c < 2; c++) for (const v of buf.getChannelData(c)) peak = Math.max(peak, Math.abs(v));
  if (peak > 0) for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i]! *= 0.891 / peak; }
  return buf;
}
