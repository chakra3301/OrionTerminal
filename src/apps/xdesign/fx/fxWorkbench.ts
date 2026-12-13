import type { FxEffectSpec, FxLayer, FxParamSpec } from "./fxModel";
import type { FxLibraryEffect } from "./fxRegistry";

export const FX_LIBRARY_GROUPS = [
  ["templates", "FX templates"], ["featured", "Featured"], ["all", "All effects"], ["source", "Media & text"],
  ["generator", "Generative"], ["distort", "Distortion"], ["light", "Colour & light"],
  ["texture", "Texture & print"], ["blur", "Blur"], ["interactive", "Interactive"],
  ["custom", "Custom shader"], ["legacy", "Legacy"], ["presets", "Scene starters"],
] as const;
export type FxLibraryGroup = typeof FX_LIBRARY_GROUPS[number][0];
const groups: Record<string, string[]> = {
  featured: ["fluidSimulation", "fluidParallaxGlitch", "nebula3", "recursiveGrid", "sdf3d", "particles", "flowField", "windowLight", "stipple", "ascii", "aurora", "caustics"],
  distort: ["noiseDistort", "ripple", "wave", "kaleido", "mirror", "depthParallax", "lens", "repel", "mouseLiquid", "flowField", "swirl", "transform2d", "fbm", "noise", "bulge", "bulge3d", "blinds", "stretch", "shatter", "projection", "polar", "glitch", "pixelStretch", "pixelSort", "replicate", "scan", "extend", "fluidParallaxGlitch"],
  light: ["chromab", "bloom", "vignette", "adjust", "gradientMap", "posterize", "mouseGlow", "spotlight", "light2d", "shimmer", "edgeGlow", "windowLight", "triLight", "godRays", "hologram", "duotone", "fog", "reflectiveSurface", "normalMap"],
  texture: ["grain", "pixelate", "ascii", "halftone", "scanlines", "vhs", "crt", "sharpen", "stipple", "pattern", "dither", "atkinsonDither", "lineHalftone", "analogPrint", "guilloche", "outline", "fxaa"],
  blur: ["blur", "radialBlur", "frost", "gaussianBlur", "miniBlur", "fastBlur", "progressiveBlur", "discBokeh", "diffuseBlur", "zoomBlur", "rotationalBlur", "noiseBlur", "motionBlur"],
  interactive: ["fluidSimulation", "fluidParallaxGlitch", "mouseGlow", "spotlight", "lens", "repel", "mouseLiquid", "depthParallax", "particles", "waterRipple", "mouseTrail", "pathDraw", "particleEmission", "particleFormation", "clothPhysics", "blobTracking", "feedback", "feedbackV2", "lightTrail"],
};
/** Exact names should win over incidental words in another description. */
export function libraryRank(spec: FxLibraryEffect, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const label = spec.label.toLowerCase();
  if (label === q || spec.id.toLowerCase() === q) return 0;
  if (label.startsWith(q)) return 1;
  return label.includes(q) ? 2 : 3;
}

export function libraryMatches(spec: FxLibraryEffect, group: FxLibraryGroup, query: string): boolean {
  const category = group === "all" || spec.category === group || groups[group]?.includes(spec.id)
    || group === "legacy" && spec.variantOf !== undefined || group === "custom" && spec.id === "custom";
  return Boolean(category) && query.trim().toLowerCase().split(/\s+/).every((part) => `${spec.label} ${spec.description} ${spec.id}`.toLowerCase().includes(part));
}

export const FX_ARTBOARDS = [
  { label: "Desktop", width: 1440, height: 900 },
  { label: "Laptop", width: 1280, height: 800 },
  { label: "Tablet", width: 768, height: 1024 },
  { label: "Mobile", width: 390, height: 844 },
  { label: "Square", width: 1080, height: 1080 },
  { label: "Portrait", width: 1080, height: 1920 },
] as const;

export function fittedScale(w: number, h: number, availableW: number, availableH: number): number {
  const width = Math.max(1, availableW - Math.min(88, availableW * 0.16));
  const height = Math.max(1, availableH - Math.min(112, availableH * 0.23));
  return Math.max(0.01, Math.min(width / w, height / h, 1));
}

export function zoomAt(scale: number, next: number, pan: { x: number; y: number }, anchor: { x: number; y: number }, fit = .1) {
  const zoom = Math.min(4, Math.max(Math.min(.1, fit), next));
  const ratio = zoom / Math.max(0.01, scale);
  return { zoom, x: anchor.x - (anchor.x - pan.x) * ratio, y: anchor.y - (anchor.y - pan.y) * ratio };
}

// Controls shared by different modes should only be offered where they work.
// Keep linked parameters reachable when a keyframe or binding changes the mode.
function activeMode(spec: FxEffectSpec, layer: FxLayer, key: string): boolean {
  const { params, keyframes, bindings, variableLinks } = layer;
  const value = (name: string) => Number(params[name] ?? spec.params.find(p => p.key === name)?.default);
  const animated = (name: string) => !!(bindings?.[name] || keyframes?.[name]?.length || variableLinks?.[name]);
  if (animated(key)) return true;
  switch (spec.id) {
    case "normalMap":
      return !["position", "trackMouse", "momentum", "spring", "mouseAxes"].includes(key)
        || value("mode") === 1 || animated("mode");
    case "ripple":
      return key !== "angle" || value("direction") === 1 || animated("direction");
    case "particleFormation":
    case "particleEmission":
      if (animated("shape")) return true;
      if (key === "lighting") return value("shape") === 2 || (value("renderVersion") >= 3 && value("shape") === 1);
      if (key === "file" && spec.id === "particleEmission") return value("shape") === 7;
      return true;
    case "sdf2d":
      return key !== "svg" || value("shape") === 7 || animated("shape");
    case "shape3d":
      if (animated("shape")) return true;
      if (key === "svg") return value("shape") === 22;
      if (key === "smoothing") return value("shape") === 14;
      if (key === "variation") return [0, 3, 8, 15, 19].includes(value("shape"));
      if (key === "extrude") return [4, 5, 7, 11, 12, 13, 17, 19, 22].includes(value("shape"));
  }
  return true;
}

export function inspectorSections(spec: FxEffectSpec, layer: FxLayer) {
  const sections = new Map<string, FxParamSpec[]>();
  for (const param of spec.params) {
    if (param.hidden) continue;
    const when = param.visibleWhen;
    if (when) {
      const current = layer.params[when.key] ?? spec.params.find(p => p.key === when.key)?.default;
      if (!when.values.some(value => value === current)) continue;
    }
    if (!activeMode(spec, layer, param.key)) continue;
    const section = param.section ?? "Properties";
    const controls = sections.get(section);
    if (controls) controls.push(param);
    else sections.set(section, [param]);
  }
  return [...sections];
}
