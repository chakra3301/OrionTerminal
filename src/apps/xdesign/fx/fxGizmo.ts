/**
 * Pure geometry for the on-canvas transform gizmo — the selected source
 * layer's bounding box in unit space (0..1), matching exactly how fxRaster /
 * fxVideo place each source. Split out from the component so it's testable.
 */

import { fxSourcePainter } from "./fxSourcePainter";
import { getSourceAspect } from "./fxSourceInfo";
import { sourceScale, sourceOrigin } from "./fxSourceTransform";
import type { FxLayer } from "./fxModel";

export type GizmoBox = { x: number; y: number; w: number; h: number; rot: number };

export const GIZMO_FONTS = ["Space Grotesk", "JetBrains Mono", "system-ui"] as const;

const measureCanvas =
  typeof document !== "undefined" ? document.createElement("canvas") : null;

function num(v: unknown, d: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : d;
}

/** Contain-fit box half-extents for an image/video of aspect `a` in a scene
 * of aspect `sceneAspect`, at user `scale`. Mirrors the fit math in
 * fxRaster's image branch. Exported for tests. */
export function containBox(a: number, sceneAspect: number, scale: number): { w: number; h: number } {
  const R = a / sceneAspect;
  return { w: scale * Math.min(1, R), h: scale * Math.min(1, 1 / R) };
}

function baseBox(layer: FxLayer, sceneW: number, sceneH: number): GizmoBox | null {
  const p = layer.params;
  const x = num(p.x, 0.5);
  const y = num(p.y, 0.5);
  const rot = num(p.rotation, 0);

  if (layer.effectId === "srcShape") {
    return { x, y, w: num(p.width, 0.4), h: num(p.height, 0.4), rot };
  }
  if (layer.effectId === "srcImage" || layer.effectId === "srcVideo" || layer.effectId === "videoSequence" || layer.effectId === "srcSVG") {
    const scale = num(p.scale, 1);
    const a = getSourceAspect(layer.id);
    if (!a) return { x, y, w: scale, h: scale, rot };
    const b=fxSourcePainter.mediaBox(p,sceneW,sceneH,a*1000,1000);
    return { x, y, w:(b.clip?b.fw:b.w)/sceneW,h:(b.clip?b.fh:b.h)/sceneH,rot };
  }
  if (layer.effectId === "srcText") {
    const ctx=measureCanvas?.getContext("2d");
    if(ctx){const b=fxSourcePainter.textBox(ctx,p,sceneW,sceneH);return {x,y,w:Math.max(b.w/sceneW,.02),h:Math.max(b.h/sceneH,.02),rot};}
    return {x,y,w:.1,h:num(p.size,.14)*num(p.lineHeight,1.2),rot};
  }
  return null;
}

export function unitBox(layer: FxLayer, sceneW: number, sceneH: number): GizmoBox | null {
  const box = baseBox(layer, sceneW, sceneH);
  if (!box) return null;
  const [sx, sy] = sourceScale(layer.params);
  const [ox, oy] = sourceOrigin(layer.params, box.w * sceneW, box.h * sceneH);
  const r = box.rot * Math.PI / 180;
  return { ...box,
    x: box.x + (ox * sx * Math.cos(r) - oy * sy * Math.sin(r)) / sceneW,
    y: box.y + (ox * sx * Math.sin(r) + oy * sy * Math.cos(r)) / sceneH,
    w: box.w * Math.abs(sx), h: box.h * Math.abs(sy),
  };
}
