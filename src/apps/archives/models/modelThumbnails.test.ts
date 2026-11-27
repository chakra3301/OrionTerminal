import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Asset } from '@/store/assetsStore';

const mocks = vi.hoisted(() => ({ stage: vi.fn(), mount: vi.fn() }));
vi.mock('./modelScene', () => ({ createThumbnailStage: mocks.stage, mountModel: mocks.mount }));
vi.mock('@tauri-apps/api/core', () => ({ convertFileSrc: (path: string) => `asset://localhost${path}` }));

const asset: Asset = { id: 'model', kind: 'model', title: 'Rosie', originalName: 'rosie.glb', filePath: '/owned/rosie.glb', mimeType: 'model/gltf-binary', sizeBytes: 100, createdAt: 1, tags: [], favorite: false };
let pool: import('./modelThumbnails').ModelThumbnailPool;
let motion: MediaQueryList;
let frame: FrameRequestCallback | undefined;
let frameId: number;
let hidden: boolean;
let stageDispose: ReturnType<typeof vi.fn>;
let scenes: { thumbnailFrame: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn>; options: { onReady(): void; onError(): void } }[];
let releases: (() => void)[];

beforeEach(async () => {
  vi.resetModules(); vi.clearAllMocks();
  motion = Object.assign(new EventTarget(), { matches: false }) as MediaQueryList;
  vi.stubGlobal('matchMedia', () => motion);
  frame = undefined; frameId = 0; hidden = false; scenes = []; releases = [];
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frame = callback; return ++frameId; });
  vi.stubGlobal('cancelAnimationFrame', () => { frame = undefined; });
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect: vi.fn(), drawImage: vi.fn() } as never);
  stageDispose = vi.fn(); mocks.stage.mockReturnValue({ dispose: stageDispose });
  mocks.mount.mockImplementation((_canvas, _src, _format, options) => {
    const scene = { thumbnailFrame: vi.fn(), dispose: vi.fn(), options };
    scenes.push(scene); return scene;
  });
  const { ModelThumbnailPool } = await import('./modelThumbnails'); pool = new ModelThumbnailPool();
});
afterEach(() => { releases.forEach(release => release()); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function subscribe(value = asset) {
  const ready = vi.fn(); releases.push(pool.subscribe(value, document.createElement('canvas'), ready)); return ready;
}
async function loaded(index = 0) {
  await vi.waitFor(() => expect(scenes.length).toBeGreaterThan(index)); scenes[index]!.options.onReady();
  await Promise.resolve(); await Promise.resolve();
}
function advance(now: number) { const callback = frame!; frame = undefined; callback(now); }

it('shares a model scene across duplicate cards and advances a slow, complete turn', async () => {
  const ready = subscribe(); subscribe(); await loaded();
  expect(mocks.stage).toHaveBeenCalledOnce(); expect(mocks.mount).toHaveBeenCalledOnce();
  advance(0); for (let now = 50; now <= 40000; now += 50) advance(now);
  const angles = scenes[0]!.thumbnailFrame.mock.calls.map(([angle]) => angle as number);
  expect(angles[400]).toBeCloseTo(Math.PI); expect(angles.at(-1)! % (Math.PI * 2)).toBeCloseTo(0);
  expect(ready).toHaveBeenCalledOnce();
});

it('loads different assets serially while reusing the graphics stage', async () => {
  subscribe(); subscribe({ ...asset, id: 'second', filePath: '/owned/second.glb' });
  await vi.waitFor(() => expect(mocks.mount).toHaveBeenCalledOnce());
  await loaded(0); await loaded(1); expect(mocks.stage).toHaveBeenCalledOnce();
  expect(mocks.mount.mock.calls[0]![3].thumbnailStage).toBe(mocks.mount.mock.calls[1]![3].thumbnailStage);
});

it('stops hidden and reduced-motion previews, then resumes without a time jump', async () => {
  subscribe(); await loaded(); advance(0); advance(50);
  const angle = scenes[0]!.thumbnailFrame.mock.lastCall![0];
  hidden = true; document.dispatchEvent(new Event('visibilitychange')); expect(frame).toBeUndefined();
  hidden = false; document.dispatchEvent(new Event('visibilitychange')); advance(60000);
  expect(scenes[0]!.thumbnailFrame.mock.lastCall![0]).toBe(angle);
  Object.assign(motion, { matches: true }); motion.dispatchEvent(new Event('change')); expect(frame).toBeUndefined();
  Object.assign(motion, { matches: false }); motion.dispatchEvent(new Event('change')); expect(frame).toBeDefined();
});

it('releases a cancelled load so other cards load without waiting for the timeout', async () => {
  subscribe(); subscribe({ ...asset, id: 'second', filePath: '/owned/second.glb' });
  await vi.waitFor(() => expect(mocks.mount).toHaveBeenCalledOnce());
  releases.shift()!(); expect(scenes[0]!.dispose).toHaveBeenCalledOnce();
  await loaded(1); expect(stageDispose).not.toHaveBeenCalled();
});

it('disposes the stage and animation when the last visible card leaves', async () => {
  subscribe(); subscribe(); await loaded();
  releases.shift()!(); expect(scenes[0]!.dispose).not.toHaveBeenCalled();
  releases.shift()!(); expect(scenes[0]!.dispose).toHaveBeenCalledOnce(); expect(stageDispose).toHaveBeenCalledOnce(); expect(frame).toBeUndefined();
});

it('keeps a failed file as a placeholder while allowing the next model to load', async () => {
  const ready = subscribe(); subscribe({ ...asset, filePath: '/owned/valid.glb' });
  await vi.waitFor(() => expect(mocks.mount).toHaveBeenCalledOnce()); scenes[0]!.options.onError();
  await loaded(1); expect(ready).not.toHaveBeenCalled(); expect(scenes[0]!.dispose).toHaveBeenCalledOnce();
});
