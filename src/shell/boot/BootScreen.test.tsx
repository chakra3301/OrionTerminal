import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { BootScreen } from './BootScreen';
import { createDrawing } from './drawing';
import { prepareSound } from './sound';
import { getAppState, setAppState } from '@/lib/db';
vi.mock('./drawing', () => ({ createDrawing: vi.fn() }));
vi.mock('./sound', () => ({ prepareSound: vi.fn(async () => null) }));
vi.mock('@/lib/db', () => ({ getAppState: vi.fn(async () => null), setAppState: vi.fn(async () => {}) }));
vi.mock('./preferences', () => ({ useBootSound: { getState: () => ({ enabled: true, hydrate: async () => {} }) } }));
let root: Root, host: HTMLDivElement, dispose: ReturnType<typeof vi.fn<() => void>>, render: ReturnType<typeof vi.fn<(t: number) => void>>;
async function flush(ms = 0) { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); }
beforeEach(() => {
  vi.useFakeTimers(); vi.clearAllMocks(); sessionStorage.clear();
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  dispose = vi.fn(); render = vi.fn();
  vi.mocked(createDrawing).mockImplementation((_s, _c, _m, life) => { life.add(dispose); return { models: Promise.resolve(), render }; });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });
it('holds at the fade cue, mounts the next screen at reveal, and releases on unmount', async () => {
  const reveal = vi.fn(), done = vi.fn();
  await act(async () => root.render(<BootScreen ready={false} onReveal={reveal} onDone={done} />));
  await flush(10000); expect(reveal).not.toHaveBeenCalled();
  expect(render).toHaveBeenLastCalledWith(9.2);
  await act(async () => root.render(<BootScreen ready onReveal={reveal} onDone={done} />));
  await flush(32); expect(reveal).toHaveBeenCalledOnce();
  await flush(820); expect(done).toHaveBeenCalledOnce();
  expect(setAppState).toHaveBeenCalledWith('boot.seen', true);
  await act(async () => root.unmount()); expect(dispose).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
it('any key skips, waits for readiness, and records the first launch', async () => {
  const reveal = vi.fn();
  await act(async () => root.render(<BootScreen ready={false} onReveal={reveal} onDone={() => {}} />));
  await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' })));
  await flush(32); expect(reveal).not.toHaveBeenCalled();
  expect(setAppState).toHaveBeenCalledWith('boot.seen', true);
  await act(async () => root.render(<BootScreen ready onReveal={reveal} onDone={() => {}} />));
  await flush(32); expect(reveal).toHaveBeenCalledOnce();
});
it('fails to reveal after four seconds if a model never loads', async () => {
  vi.mocked(createDrawing).mockImplementation((_s, _c, _m, life) => { life.add(dispose); return { models: new Promise(() => {}), render }; });
  const reveal = vi.fn();
  await act(async () => root.render(<BootScreen ready onReveal={reveal} onDone={() => {}} />));
  await flush(4050); expect(reveal).toHaveBeenCalledOnce(); expect(dispose).toHaveBeenCalledOnce();
});
it('uses a still, silent frame under OS reduced motion', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const reveal = vi.fn();
  await act(async () => root.render(<BootScreen ready onReveal={reveal} onDone={() => {}} />));
  await flush(900); expect(render).toHaveBeenLastCalledWith(4.4); expect(reveal).not.toHaveBeenCalled();
  await flush(200); expect(reveal).toHaveBeenCalledOnce();
  expect(prepareSound).toHaveBeenCalledWith('first', { enabled: true, reduced: true }, expect.anything());
});
it('reveals on drawing failures and keeps first/later reads bounded', async () => {
  vi.mocked(getAppState).mockReturnValueOnce(new Promise(() => {}));
  const reveal = vi.fn();
  await act(async () => root.render(<BootScreen ready onReveal={reveal} onDone={() => {}} />));
  await flush(4050); expect(reveal).toHaveBeenCalledOnce();
});
it('gives up on slow sound at four seconds and plays loaded models silently', async () => {
  vi.mocked(prepareSound).mockReturnValueOnce(new Promise(() => {}));
  const reveal = vi.fn();
  await act(async () => root.render(<BootScreen ready onReveal={reveal} onDone={() => {}} />));
  await flush(3900); expect(render).not.toHaveBeenCalled();
  await flush(200); expect(render).toHaveBeenCalled(); expect(reveal).not.toHaveBeenCalled();
});
it('reveals when WebGL creation throws or a running context is lost', async () => {
  let fail!: (error: unknown) => void;
  vi.mocked(createDrawing).mockImplementation((_s, _c, _m, life, onFailure) => {
    life.add(dispose); fail = onFailure!; return { models: Promise.resolve(), render };
  });
  const reveal = vi.fn();
  await act(async () => root.render(<BootScreen ready onReveal={reveal} onDone={() => {}} />));
  await flush(32); fail(Error('context lost'));
  await flush(32); expect(reveal).toHaveBeenCalledOnce(); expect(dispose).toHaveBeenCalledOnce();
});
it('cancels a pending boot on unmount without later drawing or revealing', async () => {
  let finish!: () => void;
  vi.mocked(createDrawing).mockImplementation((_s, _c, _m, life) => { life.add(dispose); return { models: new Promise<void>(resolve => { finish = resolve; }), render }; });
  const reveal = vi.fn();
  await act(async () => root.render(<BootScreen ready onReveal={reveal} onDone={() => {}} />));
  await act(async () => root.unmount()); finish(); await flush(5000);
  expect(render).not.toHaveBeenCalled(); expect(reveal).not.toHaveBeenCalled(); expect(dispose).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0);
});
