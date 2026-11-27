import type { LoadingManager } from 'three';
import type { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { Lifetime } from './policy';
export function prepareDecoder(decoder: DRACOLoader, manager: LoadingManager, lifetime: Lifetime) {
  decoder.preload();
  // Three r184's preload returns the loader. Its cached promise lets us prevent
  // parse from creating workers after an unmount during decoder downloads.
  const pending = (decoder as DRACOLoader & { decoderPending: Promise<void> }).decoderPending;
  lifetime.add(() => { manager.abort(); decoder.dispose(); });
  return pending.then(() => {
    if (lifetime.disposed) { decoder.dispose(); throw new Error('Boot disposed'); }
  });
}
