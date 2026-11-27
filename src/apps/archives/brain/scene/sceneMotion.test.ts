import { expect, it } from 'vitest';
import { AtlasForms, ATLAS_FORMS } from './atlas-forms.js';
import { NetworkActivity } from './network-activity.js';
function physics() {
  const rest = new Float64Array(Array.from({ length: 60 }, (_, i) => Math.sin(i * 1.3) * 4));
  return { rest, positions: rest.slice(), previous: rest.slice(), display: new Float32Array(rest), links: [[0, 1], [1, 2]] as [number, number][], lengths: new Float64Array(2), pin: null as unknown };
}
it('assembles every approved form sequentially without changing the archive topology', () => {
  for (const { id } of ATLAS_FORMS) {
    const p = physics(), forms = new AtlasForms(p), links = JSON.stringify(p.links);
    forms.set(id); const transition = forms.transition!;
    expect(new Set(transition.starts).size).toBe(20);
    for (let i = 0; i < 90; i++) forms.advance(.05);
    expect(transition.starts.some(start => start > 4.5)).toBe(true);
    for (let i = 0; i < 100; i++) forms.advance(.05);
    expect(forms.current).toBe(id);
    expect(Array.from(p.rest)).toEqual(Array.from(transition.to));
    expect(JSON.stringify(p.links)).toBe(links);
  }
});
it('holds on pause, interaction and pinning, retargets continuously and supports instant reduced motion', () => {
  const p = physics(), forms = new AtlasForms(p); forms.set('bloom');
  forms.advance(.3); const before = Array.from(p.rest);
  forms.advance(0); forms.advance(1, { held: true }); p.pin = {}; forms.advance(1);
  expect(Array.from(p.rest)).toEqual(before); p.pin = null;
  forms.set('tidal'); expect(Array.from(forms.transition!.from)).toEqual(before);
  forms.advance(.01, { reduced: true }); expect(forms.current).toBe('tidal'); expect(forms.transition).toBeNull();
});
it('sends bounded packets only on real edges and lights receiving nodes', () => {
  const activity = new NetworkActivity(4, [[0, 1], [1, 2]], [.04, .04, .04, .04], () => .1);
  activity.fireCell(0); expect(activity.pulses[0]!.e).toBe(0);
  const before = JSON.stringify(activity.pulses); activity.advance(0); activity.advance(1, { reduced: true }); expect(JSON.stringify(activity.pulses)).toBe(before);
  for (let i = 0; i < 500; i++) activity.advance(.04);
  expect(activity.arrivals).toBeGreaterThan(0); expect(activity.relays).toBeGreaterThan(0);
  expect(activity.fire[3]).toBe(0); expect(activity.pulses.length).toBeLessThanOrEqual(activity.limit);
});
