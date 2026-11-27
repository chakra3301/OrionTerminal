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

export function zoomAt(scale: number, next: number, pan: { x: number; y: number }, anchor: { x: number; y: number }) {
  const zoom = Math.min(4, Math.max(0.1, next));
  const ratio = zoom / Math.max(0.01, scale);
  return { zoom, x: anchor.x - (anchor.x - pan.x) * ratio, y: anchor.y - (anchor.y - pan.y) * ratio };
}
