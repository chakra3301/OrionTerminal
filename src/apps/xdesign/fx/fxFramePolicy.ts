import { isFxVideoLayer } from "./fxMediaClock";
import { FX_CUSTOM_ID, type FxScene } from "./fxModel";
import { fxLayerEffect } from "./fxRegistry";

/** Check once per resolved scene. When a shader has its own clock or state,
 * even holding the timeline still can produce another distinct frame. */
export function fxFramePolicy(scene: FxScene) {
  let clock = false, continuous = false, pointer = false;
  for (const layer of scene.layers) {
    if (layer.hidden) continue;
    const spec = fxLayerEffect(layer);
    if (!spec || layer.effectId === FX_CUSTOM_ID || spec.simulation || spec.temporal ||
        layer.effectId === "fluidSimulation" || isFxVideoLayer(layer) ||
        layer.events?.length || Object.keys(layer.bindings ?? {}).length ||
        Number(layer.params.momentum) || Number(layer.params.spring)) continuous = true;
    if (spec?.frag.includes("uTime") || Object.keys(layer.keyframes ?? {}).length) clock = true;
    if (spec?.frag.includes("uMouse") || layer.effectId === "fastBlur") pointer = true;
  }
  return { clock, continuous, pointer };
}

export function pointerSettled(mouse: number[], target: number[], speed: number) {
  return speed < .0001 && Math.abs(mouse[0]! - target[0]!) < .00001 && Math.abs(mouse[1]! - target[1]!) < .00001;
}
