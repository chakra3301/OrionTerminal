import { expect, it, vi } from 'vitest';
import { prepareDecoder } from './decoder';
import { Lifetime } from './policy';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { LoadingManager } from 'three';
it('aborts decoder downloads and disposes a decoder that finishes after unmount', async () => {
  let finish!: () => void;
  const dispose = vi.fn(), abort = vi.fn();
  const decoder = { preload: vi.fn(), dispose, decoderPending: new Promise<void>(resolve => { finish = resolve; }) };
  const life = new Lifetime();
  const ready = prepareDecoder(decoder as unknown as DRACOLoader, { abort } as unknown as LoadingManager, life);
  life.dispose(); expect(abort).toHaveBeenCalledOnce(); expect(dispose).toHaveBeenCalledOnce();
  finish(); await expect(ready).rejects.toThrow('Boot disposed'); expect(dispose).toHaveBeenCalledTimes(2);
});
it('propagates decoder failure into the reveal path', async () => {
  const decoder = { preload: vi.fn(), dispose: vi.fn(), decoderPending: Promise.reject(Error('decoder missing')) };
  const life = new Lifetime();
  await expect(prepareDecoder(decoder as unknown as DRACOLoader, { abort: vi.fn() } as unknown as LoadingManager, life)).rejects.toThrow('decoder missing');
  life.dispose(); expect(decoder.dispose).toHaveBeenCalledOnce();
});
