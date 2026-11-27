import { convertFileSrc } from '@tauri-apps/api/core';
import type { Asset } from '@/store/assetsStore';
import { modelFormat } from './modelFormats';
import { createThumbnailStage, mountModel, type ModelControls } from './modelScene';

const TURN_SECONDS = 40;
const FRAME_MS = 1000 / 24;
type Target = { context: CanvasRenderingContext2D; ready(): void; notified: boolean };
type Entry = {
  asset: Asset;
  canvas: HTMLCanvasElement;
  targets: Map<HTMLCanvasElement, Target>;
  scene?: ModelControls;
  cancelLoad?: () => void;
  ready: boolean;
  angle: number;
};

// Visible cards share one WebGL context; their display canvases keep their last frame offscreen.
export class ModelThumbnailPool {
  private entries = new Map<string, Entry>();
  private stage?: ReturnType<typeof createThumbnailStage>;
  private queue = Promise.resolve();
  private frame = 0;
  private last: number | null = null;
  private motion = window.matchMedia('(prefers-reduced-motion: reduce)');

  subscribe(asset: Asset, canvas: HTMLCanvasElement, ready: () => void) {
    const format = modelFormat(asset), context = canvas.getContext('2d');
    if (!format || !context || asset.sizeBytes > 64 * 1024 * 1024) return () => {};
    const key = `${asset.filePath}:${asset.sizeBytes}:${asset.createdAt}`;
    let entry = this.entries.get(key);
    if (!entry) {
      const source = document.createElement('canvas'); source.width = 320; source.height = 240;
      entry = { asset, canvas: source, targets: new Map(), ready: false, angle: 0 };
      this.entries.set(key, entry);
      const pending = entry;
      this.queue = this.queue.catch(() => {}).then(() => this.load(pending));
    }
    canvas.width = 320; canvas.height = 240;
    entry.targets.set(canvas, { context, ready, notified: false });
    if (this.entries.size === 1) {
      document.addEventListener('visibilitychange', this.syncMotion);
      this.motion.addEventListener('change', this.syncMotion);
    }
    if (entry.ready) this.copy(entry);
    const subscribed = entry;
    return () => {
      subscribed.targets.delete(canvas);
      if (!subscribed.targets.size) {
        subscribed.cancelLoad?.(); subscribed.scene?.dispose();
        this.entries.delete(key);
      }
      if (!this.entries.size) {
        document.removeEventListener('visibilitychange', this.syncMotion);
        this.motion.removeEventListener('change', this.syncMotion);
        this.stage?.dispose(); this.stage = undefined;
      }
      this.syncMotion();
    };
  }

  private copy(entry: Entry) {
    for (const [canvas, target] of entry.targets) {
      target.context.clearRect(0, 0, canvas.width, canvas.height);
      target.context.drawImage(entry.canvas, 0, 0);
      if (!target.notified) { target.notified = true; target.ready(); }
    }
  }

  private async load(entry: Entry) {
    if (!entry.targets.size) return;
    try {
      this.stage ??= createThumbnailStage();
      await new Promise<void>(resolve => {
        const finish = () => { clearTimeout(timeout); entry.cancelLoad = undefined; resolve(); };
        const fail = () => { entry.ready = false; entry.scene?.dispose(); finish(); this.syncMotion(); };
        const timeout = setTimeout(fail, 20000);
        entry.cancelLoad = finish;
        try {
          entry.scene = mountModel(entry.canvas, convertFileSrc(entry.asset.filePath), modelFormat(entry.asset)!, {
            thumbnail: true, thumbnailStage: this.stage,
            onReady: () => {
              if (entry.targets.size) { entry.ready = true; this.copy(entry); this.syncMotion(); }
              finish();
            },
            onError: fail,
          });
        } catch { fail(); }
      });
    } catch { entry.scene?.dispose(); }
  }

  private syncMotion = () => {
    cancelAnimationFrame(this.frame); this.frame = 0; this.last = null;
    if (!document.hidden && !this.motion.matches && [...this.entries.values()].some(entry => entry.ready)) {
      this.frame = requestAnimationFrame(this.tick);
    }
  };

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    if (this.last !== null && now - this.last < FRAME_MS) return;
    const delta = this.last === null ? 0 : Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    for (const entry of this.entries.values()) if (entry.ready) {
      entry.angle = (entry.angle + delta * Math.PI * 2 / TURN_SECONDS) % (Math.PI * 2);
      entry.scene?.thumbnailFrame(entry.angle);
      this.copy(entry);
    }
  };
}

export const modelThumbnails = new ModelThumbnailPool();
