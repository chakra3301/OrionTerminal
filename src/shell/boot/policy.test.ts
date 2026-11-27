import { describe, expect, it, vi } from 'vitest';
import { bootPlan, pickMode, hasPlayed, markPlayed, BootTimeline, Lifetime } from './policy';

describe('boot plan', () => {
  it('uses absence only for first launch; failures select later', async () => {
    expect(await pickMode(async () => null)).toBe('first');
    expect(await pickMode(async () => false)).toBe('later');
    expect(await pickMode(async () => { throw Error('db'); })).toBe('later');
    expect(bootPlan('first', false)).toEqual({ start: 0, fade: 9.2, end: 10, still: false, hold: 0 });
    expect(bootPlan('later', false)).toEqual({ start: 3.2, fade: 7.25, end: 8.05, still: false, hold: 0 });
  });
  it('uses the landed logo for one second under reduced motion', () => {
    const plan = bootPlan('first', true);
    expect(plan).toMatchObject({ start: 4.4, still: true, hold: 1 });
    const t = new BootTimeline(plan);
    expect(t.step(0.9, true)).toEqual({ time: 4.4, fade: false });
    expect(t.step(1, true)).toEqual({ time: 4.4, fade: true });
  });
  it('remembers the run across reloads and tolerates unavailable storage', () => {
    sessionStorage.clear();
    expect(hasPlayed(sessionStorage)).toBe(false);
    markPlayed(sessionStorage);
    expect(hasPlayed(sessionStorage)).toBe(true);
    expect(hasPlayed({ getItem: () => { throw Error(); } })).toBe(false);
    expect(() => markPlayed({ setItem: () => { throw Error(); } })).not.toThrow();
  });
});
describe('boot timeline', () => {
  it('skips to the fade cue but waits for hydrate', () => {
    const t = new BootTimeline(bootPlan('later', false));
    t.skip();
    expect(t.step(0, false)).toEqual({ time: 7.25, fade: false });
    expect(t.step(0, true)).toEqual({ time: 7.25, fade: true });
  });
  it('holds the exact fade frame until ready', () => {
    const t = new BootTimeline(bootPlan('first', false));
    expect(t.step(9.1, false)).toEqual({ time: 9.1, fade: false });
    expect(t.step(20, false)).toEqual({ time: 9.2, fade: false });
    expect(t.step(25, true)).toEqual({ time: 9.2, fade: true });
  });
  it('reveals on any failure, still respecting readiness', () => {
    const t = new BootTimeline(bootPlan('first', false));
    t.fail();
    expect(t.step(0, false).fade).toBe(false);
    expect(t.step(0, true).fade).toBe(true);
  });
});
describe('boot lifetime', () => {
  it('releases all resources once, including arrivals after disposal', () => {
    const lifetime = new Lifetime(), raf = vi.fn(), audio = vi.fn(), gpu = vi.fn(), late = vi.fn();
    lifetime.add(raf); lifetime.add(audio); lifetime.add(gpu);
    lifetime.dispose(); lifetime.dispose(); lifetime.add(late);
    expect([raf, audio, gpu, late].map(f => f.mock.calls.length)).toEqual([1, 1, 1, 1]);
    expect(lifetime.disposed).toBe(true);
  });
  it('continues releasing when a resource throws', () => {
    const lifetime = new Lifetime(), last = vi.fn();
    lifetime.add(last); lifetime.add(() => { throw Error('lost context'); });
    lifetime.dispose(); expect(last).toHaveBeenCalledOnce();
  });
});
