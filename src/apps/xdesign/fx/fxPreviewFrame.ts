import type { FxScene, FxParamValue } from "./fxModel";

/** Only publish geometry when it changes. The timeline clock still advances
 * for a static selection, without asking React to redraw its handles. */
let current: { authored: FxScene; scene: FxScene; time: number } | null = null;
const listeners = new Set<() => void>();
let lastNotice = 0, dirty = false;
function notify() {
  dirty = false;
  lastNotice = performance.now();
  listeners.forEach(listener => listener());
}
export const fxPreviewFrame = {
  get: (authored: FxScene) => current?.authored === authored ? current.scene : null,
  time: () => current?.time ?? 0,
  subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
  invalidate: notify,
  publish: (authored: FxScene, scene: FxScene, overrides: Map<string, Record<string, FxParamValue>>, time: number) => {
    if (!overrides.size && current?.authored === authored && current.scene === scene) {
      current.time = time;
    } else {
      const resolved = overrides.size ? { ...scene, layers: scene.layers.map(layer => {
        const p = overrides.get(layer.id);
        return p ? { ...layer, params: { ...layer.params, ...p },
          opacity: typeof p.$opacity === "number" ? Math.max(0, Math.min(1, p.$opacity)) : layer.opacity } : layer;
      }) } : scene;
      current = { authored, time, scene: resolved };
      dirty = true;
    }
    if (dirty && (!overrides.size || performance.now() - lastNotice > 33)) notify();
  },
  clear: () => { current = null; notify(); },
};
