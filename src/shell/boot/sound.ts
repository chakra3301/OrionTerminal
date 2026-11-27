import { log } from '@/lib/log';
import { SOUND_CUES } from './cues';
import { FADE_DUR, Lifetime, type BootMode } from './policy';
import { renderBootSound } from './soundGraph';

export type BootSound = {
  start: (from: number) => void;
  time: () => number;
  hold: () => void;
  reveal: (from: number) => void;
};
export async function prepareSound(mode: BootMode, options: { enabled: boolean; reduced: boolean }, lifetime: Lifetime): Promise<BootSound | null> {
  if (!options.enabled || options.reduced || lifetime.disposed) return null;
  let context: AudioContext | undefined;
  let closed = false;
  const close = () => {
    if (closed || !context) return;
    closed = true;
    void context.close().catch(error => log.warn('boot audio close failed', error));
  };
  lifetime.add(close);
  try {
    const ac = context = new AudioContext();
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    lifetime.add(() => clearTimeout(resumeTimer));
    // A blocked resume promise can remain pending until a gesture; boot never waits for one.
    await Promise.race([ac.resume(), new Promise<void>(resolve => { resumeTimer = setTimeout(resolve, 100); })]);
    clearTimeout(resumeTimer);
    if (lifetime.disposed || ac.state !== 'running') { close(); return null; }
    const at = performance.now();
    const buffer = await renderBootSound(mode, SOUND_CUES);
    performance.measure('boot.sound', { start: at });
    if (lifetime.disposed) { close(); return null; }
    const gain = ac.createGain(); gain.connect(ac.destination);
    let source: AudioBufferSourceNode | null = null, from = 0, startedAt = 0, held = true;
    const stop = () => {
      source?.stop(); source?.disconnect(); source = null;
    };
    lifetime.add(() => { stop(); gain.disconnect(); });
    const start = (offset: number) => {
      stop(); held = false;
      from = offset; startedAt = ac.currentTime + 0.03;
      source = ac.createBufferSource(); source.buffer = buffer;
      source.connect(gain); source.start(startedAt, offset);
    };
    return {
      start,
      time: () => { if (ac.state !== 'running') throw new Error('Boot audio clock interrupted'); return from + Math.max(0, ac.currentTime - startedAt); },
      hold: () => { if (!held) { held = true; stop(); } },
      reveal: offset => {
        if (held || Math.abs(from + Math.max(0, ac.currentTime - startedAt) - offset) > 0.05) start(offset);
        const curve = Float32Array.from({ length: 128 }, (_, i) => { const t = i / 127; return 1 - t * t * (3 - 2 * t); });
        gain.gain.cancelScheduledValues(ac.currentTime);
        gain.gain.setValueCurveAtTime(curve, ac.currentTime, FADE_DUR);
      },
    };
  } catch (error) { log.warn('boot sound unavailable; playing silently', error); close(); return null; }
}
