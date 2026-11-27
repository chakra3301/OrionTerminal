import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareSound } from './sound';
import { Lifetime } from './policy';
vi.mock('./soundGraph', () => ({ renderBootSound: vi.fn(async () => ({})) }));
afterEach(() => { vi.unstubAllGlobals(); });
describe('startup sound', () => {
  it.each([{ enabled: false, reduced: false }, { enabled: true, reduced: true }])('creates no audio context for %j', async options => {
    const audio = vi.fn(); vi.stubGlobal('AudioContext', audio); vi.stubGlobal('OfflineAudioContext', audio);
    expect(await prepareSound('first', options, new Lifetime())).toBeNull();
    expect(audio).not.toHaveBeenCalled();
  });
  it('runs silently and closes a blocked context', async () => {
    const close = vi.fn(async () => {});
    vi.stubGlobal('AudioContext', class { state = 'suspended'; resume = async () => {}; close = close; });
    expect(await prepareSound('later', { enabled: true, reduced: false }, new Lifetime())).toBeNull();
    expect(close).toHaveBeenCalledOnce();
  });
  it('closes the context on render failure', async () => {
    const { renderBootSound } = await import('./soundGraph');
    vi.mocked(renderBootSound).mockRejectedValueOnce(Error('offline failed'));
    const close = vi.fn(async () => {});
    vi.stubGlobal('AudioContext', class { state = 'running'; resume = async () => {}; close = close; });
    expect(await prepareSound('first', { enabled: true, reduced: false }, new Lifetime())).toBeNull();
    expect(close).toHaveBeenCalledOnce();
  });
  it('uses the audio clock, seeks at reveal, stops and disconnects on disposal', async () => {
    const gain = { connect: vi.fn(), disconnect: vi.fn(), gain: { value: 1, cancelScheduledValues: vi.fn(), setValueAtTime: vi.fn(), setValueCurveAtTime: vi.fn() } };
    const source = { buffer: null, connect: vi.fn(), start: vi.fn(), stop: vi.fn(), disconnect: vi.fn() };
    const close = vi.fn(async () => {});
    vi.stubGlobal('AudioContext', class { state = 'running'; currentTime = 1; destination = {}; resume = async () => {}; close = close; createGain = () => gain; createBufferSource = () => source; });
    const lifetime = new Lifetime();
    const sound = await prepareSound('later', { enabled: true, reduced: false }, lifetime);
    sound!.start(3.2);
    expect(source.start).toHaveBeenCalledWith(1.03, 3.2);
    expect(sound!.time()).toBe(3.2);
    sound!.reveal(7.25);
    expect(source.start).toHaveBeenLastCalledWith(1.03, 7.25);
    lifetime.dispose();
    expect(source.stop).toHaveBeenCalled(); expect(source.disconnect).toHaveBeenCalled();
    expect(gain.disconnect).toHaveBeenCalled(); expect(close).toHaveBeenCalledOnce();
  });
});
