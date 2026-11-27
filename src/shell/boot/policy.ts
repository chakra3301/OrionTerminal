import { log } from '@/lib/log';

export type BootMode = 'first' | 'later';
export const FADE_DUR = 0.8;
export const LATER_FROM = 3.2;
export const MODES = { first: { fade: 9.2, end: 10 }, later: { fade: 7.25, end: 8.05 } };
export const RUN_KEY = 'orion.boot.played';
export const LOAD_LIMIT_MS = 4000;
export const BOOT_REVEAL_TIMEOUT_MS = LOAD_LIMIT_MS + MODES.first.end * 1000 + 1000;

export async function pickMode(read: () => Promise<unknown>): Promise<BootMode> {
  try { return await read() === null ? 'first' : 'later'; }
  catch (error) { log.warn('boot.seen read failed', error); return 'later'; }
}
export function hasPlayed(storage?: Pick<Storage, 'getItem'>): boolean {
  try { return (storage ?? sessionStorage).getItem(RUN_KEY) === '1'; } catch { return false; }
}
export function markPlayed(storage?: Pick<Storage, 'setItem'>): void {
  try { (storage ?? sessionStorage).setItem(RUN_KEY, '1'); } catch (error) { log.warn('boot run marker unavailable', error); }
}
export function bootPlan(mode: BootMode, reduced: boolean) {
  return { start: reduced ? 4.4 : mode === 'later' ? LATER_FROM : 0, ...MODES[mode], still: reduced, hold: reduced ? 1 : 0 };
}
export class BootTimeline {
  private skipped = false;
  constructor(readonly plan: ReturnType<typeof bootPlan>) {}
  skip() { this.skipped = true; }
  fail() { this.skipped = true; }
  step(elapsed: number, ready: boolean) {
    const reached = this.skipped || (this.plan.still ? elapsed >= this.plan.hold : this.plan.start + elapsed >= this.plan.fade);
    return { time: this.plan.still ? this.plan.start : reached ? this.plan.fade : this.plan.start + elapsed, fade: reached && ready };
  }
}
export class Lifetime {
  disposed = false;
  private releases: Array<() => void> = [];
  add(release: () => void) {
    if (this.disposed) this.release(release); else this.releases.push(release);
  }
  private release(fn: () => void) {
    try { fn(); } catch (error) { log.warn('boot cleanup failed', error); }
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const fn of this.releases.reverse()) this.release(fn);
    this.releases = [];
  }
}
