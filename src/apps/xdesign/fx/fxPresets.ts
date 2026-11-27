/**
 * Preset scenes — one click, full vibe. Each is a curated layer stack with
 * bindings already wired so it feels alive immediately. Applied by
 * replacing the current scene (they're starting points, not add-ons).
 */

import { ulid } from "ulid";
import {
  emptyScene,
  defaultParams,
  type FxBinding,
  type FxBlendMode,
  type FxEvent,
  type FxKeyframe,
  type FxLayer,
  type FxParamValue,
  type FxScene,
} from "./fxModel";
import { fxEffect } from "./fxRegistry";

export type FxPresetLayer = {
  effect: string;
  name?: string;
  params?: Record<string, FxParamValue>;
  blend?: FxBlendMode;
  opacity?: number;
  targetLayerIndex?: number;
  bindings?: Record<string, FxBinding>;
  keyframes?: Record<string, FxKeyframe[]>;
  events?: Omit<FxEvent, "id">[];
};

export type FxPreset = {
  id: string;
  name: string;
  description: string;
  background: string;
  duration?: number;
  layers: FxPresetLayer[];
};

export function buildPreset(preset: FxPreset): FxScene {
  const scene = emptyScene();
  scene.background = preset.background;
  scene.duration = preset.duration ?? scene.duration;
  const built = new Map<number, FxLayer>();
  for (const [index, l] of preset.layers.entries()) {
    const spec = fxEffect(l.effect);
    if (!spec) continue;
    const layer: FxLayer = {
      id: ulid(),
      effectId: l.effect,
      name: l.name ?? spec.label,
      opacity: l.opacity ?? 1,
      blend: l.blend ?? spec.defaultBlend,
      params: { ...defaultParams(spec), ...l.params },
    };
    const target = l.targetLayerIndex === undefined ? undefined : built.get(l.targetLayerIndex);
    if (target && spec.category === "effect" && fxEffect(target.effectId)?.category !== "effect") layer.targetLayerId = target.id;
    if (l.bindings) layer.bindings = { ...l.bindings };
    if (l.keyframes) layer.keyframes = structuredClone(l.keyframes);
    if (l.events) layer.events = structuredClone(l.events).map(event => ({ ...event, id: ulid() }));
    scene.layers.push(layer);
    built.set(index, layer);
  }
  return scene;
}

export const FX_PRESETS: FxPreset[] = [
  {
    id: "synthwave",
    name: "Synthwave sunset",
    description: "Striped sun, laser grid, tape grain",
    background: "#0b0220",
    layers: [
      { effect: "sunGrid" },
      { effect: "bloom", params: { threshold: 0.45, intensity: 0.9 } },
      { effect: "grain", params: { amount: 0.08 } },
      { effect: "vignette", params: { amount: 0.5 } },
    ],
  },
  {
    id: "deepspace",
    name: "Deep space",
    description: "Nebula, parallax stars, quiet vignette",
    background: "#02010a",
    layers: [
      { effect: "nebula" },
      { effect: "starfield", blend: "screen", params: { density: 1.4, twinkle: 1 } },
      {
        effect: "depthParallax",
        params: { amount: 0.5 },
      },
      { effect: "vignette", params: { amount: 0.55, radius: 0.85 } },
    ],
  },
  {
    id: "rainwindow",
    name: "Rain window",
    description: "City-glow blur behind wet glass",
    background: "#050810",
    layers: [
      { effect: "nebula", name: "City glow", params: { colorA: "#050a18", colorB: "#274a7a", colorC: "#e0a050", scale: 3, speed: 0.15 } },
      { effect: "bokeh", blend: "screen", params: { density: 1.4, size: 1.3, speed: 0.15 } },
      { effect: "blur", params: { radius: 0.45 } },
      { effect: "rainGlass", params: { amount: 0.65 } },
      { effect: "vignette", params: { amount: 0.5 } },
    ],
  },
  {
    id: "cyberterminal",
    name: "Cyber terminal",
    description: "Glyph rain, scanlines, a cursor that burns",
    background: "#020604",
    layers: [
      { effect: "caustics", name: "Data flow", params: { colorA: "#0c3a24", colorB: "#020604", speed: 0.7 } },
      {
        effect: "mouseGlow",
        blend: "screen",
        params: { color: "#39ff88", size: 0.5, reactive: 0.9 },
      },
      { effect: "ascii", params: { color: "#39ff88", background: "#020604", cells: 120 } },
      { effect: "scanlines", params: { strength: 0.3 } },
      { effect: "vignette", params: { amount: 0.6 } },
    ],
  },
  {
    id: "liquidchrome",
    name: "Liquid chrome",
    description: "Molten metal that flees your cursor",
    background: "#0a0a0f",
    layers: [
      { effect: "gradient", name: "Steel", params: { colorA: "#1a1d26", colorB: "#c9d4e8", angle: 60, warp: 0.8, warpScale: 4, speed: 0.35 } },
      { effect: "noiseDistort", params: { scale: 6, strength: 0.2, speed: 0.5 } },
      {
        effect: "mouseLiquid",
        params: { strength: 0.8, reactive: 1 },
      },
      { effect: "adjust", params: { contrast: 1.5, saturation: 0.4 } },
      { effect: "bloom", params: { threshold: 0.7, intensity: 0.8 } },
    ],
  },
  {
    id: "storm",
    name: "Electric storm",
    description: "Bolts over a boiling sky — strikes chase the mouse",
    background: "#05060d",
    layers: [
      { effect: "nebula", name: "Storm clouds", params: { colorA: "#05060d", colorB: "#2a3350", colorC: "#4a5a8a", scale: 3.2, warp: 2.4, speed: 0.5 } },
      {
        effect: "lightning",
        blend: "screen",
        bindings: {
          x: { source: "mouseX", amount: 0.9, smooth: 0.5 },
          intensity: { source: "mouseSpeed", amount: 0.8, smooth: 0.2 },
        },
      },
      { effect: "grain", params: { amount: 0.1 } },
      { effect: "vignette", params: { amount: 0.6 } },
    ],
  },
  {
    id: "hypno",
    name: "Hypno tunnel",
    description: "Warp tube + kaleidoscope + chroma split",
    background: "#02020a",
    layers: [
      { effect: "tunnel" },
      { effect: "kaleido", params: { segments: 8, speed: 0.2 } },
      { effect: "chromab", params: { amount: 0.5, mouse: 0.5 } },
      { effect: "vignette", params: { amount: 0.45 } },
    ],
  },
  {
    id: "soundbloom",
    name: "Sound bloom",
    description: "Turn on the mic — nebula & glow breathe with the music",
    background: "#03010a",
    layers: [
      {
        effect: "nebula",
        name: "Reactive gas",
        params: { colorA: "#03010a", colorB: "#7a2fbf", colorC: "#00e0ff", scale: 2.6, speed: 0.3 },
        bindings: {
          density: { source: "audio", amount: 0.7, smooth: 0.15 },
          warp: { source: "audio", amount: 0.5, smooth: 0.2 },
        },
      },
      {
        effect: "mouseGlow",
        blend: "screen",
        params: { color: "#00e0ff", size: 0.3 },
        bindings: {
          size: { source: "audio", amount: 0.8, smooth: 0.1 },
          intensity: { source: "audio", amount: 0.9, smooth: 0.1 },
        },
      },
      { effect: "bloom", params: { threshold: 0.5, intensity: 1 } },
      { effect: "vignette", params: { amount: 0.55 } },
    ],
  },
  {
    id: "hearth",
    name: "Hearth",
    description: "Fire, embers, warm CRT glass",
    background: "#0a0402",
    layers: [
      { effect: "fire" },
      { effect: "bokeh", name: "Embers", blend: "screen", params: { color: "#ff9a3e", size: 0.5, density: 2, speed: 0.8 } },
      { effect: "crt", params: { curve: 0.5, grille: 0.2 } },
      { effect: "vignette", params: { amount: 0.55 } },
    ],
  },
  {
    id: "pearl-study", name: "Pearl study", description: "Sculptural pearl with tactile grain and warm window light", background: "#080f14",
    layers: [
      { effect: "sdf3d", name: "Pearl sculpture", params: { colorA: "#182d38", colorB: "#d6e2df", shape: 1, roughness: 0.22, speed: 0.16 }, bindings: { rotation: { source: "scroll", amount: 0.5, smooth: 0.25 } } },
      { effect: "windowLight", params: { amount: 0.22, scale: 2, speed: 0.015 } },
      { effect: "grain", params: { amount: 0.035 } },
    ],
  },
  {
    id: "night-drift", name: "Night drift", description: "Deep atmospheric particles and quiet reactive light", background: "#02070c",
    layers: [
      { effect: "gradient", name: "Deep water", params: { colorA: "#03090e", colorB: "#0d2933", warp: 0.6, speed: 0.12 } },
      { effect: "particles", blend: "screen", params: { density: 22, size: 0.7, color: "#a5d4d3", speed: 0.2 } },
      { effect: "mouseGlow", blend: "screen", params: { color: "#698998", size: 0.3, intensity: 0.3 } },
      { effect: "vignette", params: { amount: 0.4 } },
    ],
  },
  {
    id: "printed-light", name: "Printed light", description: "Flowing indigo ink, warm paper and animated stipple", background: "#dedbcf",
    layers: [
      { effect: "gradient", name: "Ink wash", params: { colorA: "#14263a", colorB: "#ece7dc", warp: 0.9, speed: 0.18 } },
      { effect: "flowField", params: { amount: 0.4, speed: 0.15 } },
      { effect: "stipple", params: { ink: "#183044", paper: "#e4e0d5", density: 240, contrast: 1.25 } },
      { effect: "grain", params: { amount: 0.06 } },
    ],
  },
];
