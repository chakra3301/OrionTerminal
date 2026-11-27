import type { FxScene } from "./fxModel";
import { FX_LIBRARY_EFFECTS, fxLayerEffect } from "./fxRegistry";
import { createCompositor } from "./compositor";
import { rasterizeSource } from "./fxRaster";
import { isFxVideoLayer } from "./fxMediaClock";
import { renderVideoStill } from "./fxVideo";
import { FxPlayback } from "./fxPlayback";
import { demoSceneFor, PREVIEW_TIME, previewNeedsHistory, previewPointer, THUMB_H, THUMB_W } from "./fxDemoScene";

export { demoSceneFor, THUMB_H, THUMB_W } from "./fxDemoScene";
type Thumbs = Record<string, string>;
type Update = (thumbs: Thumbs) => void;

/** One GL context per batch; per-card contexts exceed the browser's limit. */
async function renderThumbs(entries: { id: string; scene: FxScene }[], update: Update): Promise<Thumbs> {
  const out: Thumbs = {};
  const canvas = document.createElement("canvas");
  const comp = createCompositor(canvas, { preserveDrawingBuffer: true });
  if (!comp) return out;
  try {
    for (const { id, scene } of entries) {
      const sources: string[] = [];
      try {
        for (const l of scene.layers) {
          if (!fxLayerEffect(l)?.source) continue;
          const image = isFxVideoLayer(l)
            ? await renderVideoStill(l, PREVIEW_TIME, THUMB_W, THUMB_H)
            : await rasterizeSource(l, THUMB_W, THUMB_H);
          if (image) { comp.updateSource(l.id, image); sources.push(l.id); }
        }
        const playback = new FxPlayback();
        const steps = previewNeedsHistory(scene) ? 36 : 1;
        let previous = previewPointer(0);
        for (let f = 0; f < steps; f++) {
          const time = steps === 1 ? PREVIEW_TIME : f * PREVIEW_TIME / (steps - 1);
          const mouse = previewPointer(time), delta = f ? PREVIEW_TIME / (steps - 1) : 0;
          const mouseSpeed = delta ? Math.hypot(mouse[0] - previous[0], mouse[1] - previous[1]) / delta : 0;
          const overrides = playback.tick(scene, time, { mouseX: mouse[0], mouseY: mouse[1], mouseSpeed, hover: 1, appear: 1, audio: 0, scroll: .5 }, delta);
          comp.render(scene, { time, mouse, delta }, THUMB_W, THUMB_H, overrides);
          previous = mouse;
        }
        out[id] = canvas.toDataURL("image/webp", .88);
      } catch (error) {
        console.warn(`FX thumbnail unavailable: ${id}`, error);
      } finally {
        for (const source of sources) comp.dropSource(source);
      }
      update({ ...out });
      // Publish cards progressively and return control between shader compiles.
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  } finally {
    comp.dispose();
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return out;
}

function thumbnailCache() {
  let cache: Thumbs = {}, complete = false, pending: Promise<Thumbs> | null = null;
  const listeners = new Set<Update>();
  return (entries: () => { id: string; scene: FxScene }[], update?: Update): Promise<Thumbs> => {
    if (update) { update(cache); listeners.add(update); }
    if (!complete && !pending) {
      pending = renderThumbs(entries(), value => { cache = value; for (const notify of listeners) notify(value); })
        .then(value => { cache = value; complete = Object.keys(value).length > 0; return value; })
        .finally(() => { pending = null; });
    }
    return (pending ?? Promise.resolve(cache)).finally(() => { if (update) listeners.delete(update); });
  };
}

const effects = thumbnailCache(), presets = thumbnailCache();
export function getEffectThumbs(update?: Update): Promise<Thumbs> {
  return effects(() => FX_LIBRARY_EFFECTS.map(spec => ({ id: spec.id, scene: demoSceneFor(spec) })), update);
}
export function getPresetThumbs(entries: { id: string; scene: FxScene }[], update?: Update): Promise<Thumbs> {
  return presets(() => entries, update);
}
