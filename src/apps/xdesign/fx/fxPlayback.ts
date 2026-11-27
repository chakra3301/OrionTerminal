import type { FxScene } from "./fxModel";
import { FxBindingRuntime, type FxInputs } from "./fxBindings";
import { evalSceneKeyframes } from "./fxTimeline";
import { fxRuntime } from "./fxRuntime";
import { fxLayerEffect } from "./fxRegistry";
import { sanitizeParam } from "./fxProperties";

export class FxPlayback {
  private bindings = new FxBindingRuntime();
  private events = fxRuntime.motion();
  reset() { this.bindings.reset(); this.events.reset(); }
  tick(scene: FxScene, time: number, inputs: FxInputs & { clicks?: number }, dt: number, seek = false) {
    const base = this.bindings.tick(scene, inputs, dt, evalSceneKeyframes(scene, time));
    const values = this.events.tick(scene, time, inputs, dt, base, seek);
    for (const layer of scene.layers) {
      const overrides = values.get(layer.id);
      if (!overrides) continue;
      for (const p of fxLayerEffect(layer)?.params ?? []) {
        if (overrides[p.key] !== undefined) overrides[p.key] = sanitizeParam(p, overrides[p.key]);
      }
    }
    return values;
  }
}
