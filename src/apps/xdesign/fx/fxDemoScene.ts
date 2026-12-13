import previewVideo from "../../../assets/fx/preview-motion.mp4?url";
import { defaultParams, emptyScene, type FxLayer, type FxParamValue, type FxScene } from "./fxModel";
import { fxEffect, type FxLibraryEffect } from "./fxRegistry";

const previewVideoUrl = new URL(previewVideo, import.meta.url).href;

export const THUMB_W = 432;
export const THUMB_H = 280;
export const PREVIEW_TIME = 1.2;

// Highlights, shadows, fine edges and flat colour give filters something
// meaningful to change at card size. This artwork is authored for the library.
export const FX_DEMO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="432" height="280" viewBox="0 0 432 280">
<defs>
 <linearGradient id="back" x2="1" y2="1"><stop stop-color="#243b51"/><stop offset=".6" stop-color="#111b29"/><stop offset="1" stop-color="#0b1018"/></linearGradient>
 <linearGradient id="logo" x1="-90" y1="-66" x2="84" y2="70" gradientUnits="userSpaceOnUse"><stop stop-color="#ffffff"/><stop offset=".2" stop-color="#f3ded0"/><stop offset=".47" stop-color="#c98773"/><stop offset=".72" stop-color="#734d68"/><stop offset="1" stop-color="#23334e"/></linearGradient>
 <linearGradient id="ramp"><stop stop-color="#10151e"/><stop offset=".3" stop-color="#53647d"/><stop offset=".65" stop-color="#db9a7a"/><stop offset="1" stop-color="#fff8e5"/></linearGradient>
 <pattern id="grid" width="22" height="22" patternUnits="userSpaceOnUse"><path d="M22 0H0V22" fill="none" stroke="#9bb5cc" stroke-opacity=".12" stroke-width=".6"/></pattern>
</defs>
<path fill="url(#back)" d="M0 0h432v280H0z"/><path fill="url(#grid)" d="M0 0h432v280H0z"/>
<ellipse cx="246" cy="208" rx="116" ry="15" fill="#050b13" opacity=".65"/>
<g transform="translate(249 121) rotate(-18) scale(.88)">
 <g transform="translate(0 7)" fill="#162132"><path fill-rule="evenodd" d="M-55-56H55L81-30V30L55 56H-55L-81 30V-30ZM-45.5-28V28H45.5V-28Z"/><path d="M-118-66h33v33h-33ZM85 33h33v33h-33Z"/></g>
 <g fill="url(#logo)" stroke="#e6f7ff" stroke-opacity=".3" stroke-width=".8"><path fill-rule="evenodd" d="M-55-56H55L81-30V30L55 56H-55L-81 30V-30ZM-45.5-28V28H45.5V-28Z"/><path d="M-118-66h33v33h-33ZM85 33h33v33h-33Z"/></g>
</g>
<g fill="#e8f2f3"><text x="29" y="78" font-family="sans-serif" font-weight="700" font-size="49" letter-spacing="-3">FX</text><text x="31" y="102" font-family="monospace" font-size="9" letter-spacing="2">ORION STUDIO</text></g>
<g fill="#e8d5bc"><circle cx="81" cy="151" r="5"/><circle cx="58" cy="178" r="3"/><circle cx="106" cy="185" r="7"/></g>
<g fill="none" stroke="#d4e8e8" stroke-width="1.2"><path d="m344 31 39 34-39 34-39-34z"/><path d="M29 220h374" opacity=".5"/></g>
<path d="M30 239h372v12H30z" fill="url(#ramp)"/>
<g stroke="#eff1e8" stroke-width="2">${Array.from({length:22}, (_,i)=>`<path d="M${32+i*17} 263v-7"/>`).join("")}</g>
</svg>`;
export const FX_DEMO_IMAGE = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(FX_DEMO_SVG)}`;

function layer(effectId: string, id: string, params: Record<string, FxParamValue> = {}): FxLayer {
  const spec = fxEffect(effectId)!;
  return { id, effectId, name: spec.label, opacity: 1, blend:spec.defaultBlend, params: { ...defaultParams(spec), ...params } };
}

const DEMO_PARAMS: Record<string, Record<string, FxParamValue>> = {
  srcText: { content: "Aa", size: .48, weight: 600 },
  srcShape: { shape: 2, width: .55, height: .66, color: "#d9e6e8", rotation: -12 },
  srcImage: { file: FX_DEMO_IMAGE },
  srcSVG: { svg: FX_DEMO_SVG },
  srcVideo: { file: previewVideoUrl },
  videoSequence: { file: previewVideoUrl, mode: 4, sliceDensity: 30, exposure: .15 },
  videoLegacy: { file: previewVideoUrl },
  plasma: { colorA: "#182a53", colorB: "#f3bd9c", scale: 2.4 },
  particles: { density: 8, size: 3, color: "#d8edf1" },
  beam: { center: [.5,.5], scale: .61, thickness: .64, angle: -18, phase: .32, speed: .05, color: "#aa8aff", chroma: .22 },
  lightning: { thickness: 2.8, intensity: 2.5, speed: .47, wander: .56, jag: 1.8 },
  starfield: { density: .9, twinkle: .55, color: "#deedff" },
  bokeh: { size: 1.6, density: .85, color: "#ffce92" },
  sineWaves: { mix: 1, amplitude: .8, mixRadius: .85 },
  ascii: { glyphScale: 30, colorMode: 0 },
  pixelate: { amount: .64 },
  blur: { radius: .8 },
  adjust: { hue: .13, saturation: .55, contrast: 1.25, temperature: .3 },
  transform2d: { rotation: -18, scale: .57, repeat: 1 },
  grain: { amount: .7, size: 2.5 },
  simpleGrain: { amount: .65, scale: .3 },
  dither: { mix: 1, size: 2 },
  analogPrint: { mix: 1, useInk: 1 },
  stipple: { mix: 1, scale: .32 },
  posterize: { levels: 3 },
  chromab: { amount: .65 },
  pixelStretch: { bands: .3, dispersion: .3 },
  pixelSort: { threshold: .3, length: .7 },
  feedback: { zoom: .035, rotation: 4, style: 1, strength: .12, persistence: .94 },
  mouseTrail: { kind: 2, radius: .3, strength: .8 },
  lightTrail: { auto: 1, size: .42, persistence: .62 },
  lightTrailLegacy: { auto: 1 },
  fluidSimulation: { quality: 256, simulationResolution: 64, densityDiffusion: .45 },
  pathDraw: { thickness: .35, decay: .8 },
  blobTracking: { threshold: .65, style: 6, label: 2, connectors: 1, maxDistance: .8 },
  particleEmission: { count: 700, spread: .65, size: .012, color: "#badde4" },
  particleFormation: { count: 1200, size: .006, color: "#c7e9ed", scale: .75 },
  clothPhysics: { file: FX_DEMO_IMAGE, mode: 0, wind: .7 },
  depthParallax: { file: FX_DEMO_IMAGE, amount: .9, range: .85, trackMouse: 1 },
  shape3d: { shape: 1, opaqueness: .7, roughness: .18, lightOpacity: 1 },
  strip3d: { opaqueness: .7, roughness: .15, lightOpacity: 1 },
};

/** Demo settings never enter the authored document or change registry defaults. */
export function demoSceneFor(spec: FxLibraryEffect): FxScene {
  const scene = { ...emptyScene(), width: THUMB_W, height: THUMB_H, background: "#101722" };
  if (spec.id === "bokeh") scene.background = "#02050b";
  const prefix = `demo-${spec.id}`;
  if (spec.category === "group") {
    const group = layer("group", `${prefix}-group`, { rotation: -12, scaleX: .85, scaleY: .85 });
    scene.layers = [group, ...[.25, .5, .75].map((x, i) => ({ ...layer("srcShape", `${prefix}-${i}`, { x, y: .5, shape: i, width: .2, height: .38, color: ["#c6e5ed", "#dca28b", "#e5dccb"][i]! }), parentId: group.id }))];
    return scene;
  }
  // Refractive generators sample the stack, just as filters do.
  const effectId = spec.variantOf ?? spec.id;
  if (spec.category === "effect" || ["sdf2d", "shape3d", "strip3d", "recursiveGrid"].includes(effectId)) {
    scene.layers.push(layer("srcImage", `${prefix}-base`, { file: FX_DEMO_IMAGE }));
  }
  scene.layers.push({
    id: `${prefix}-fx`, effectId, name: spec.label, opacity: 1, blend: spec.defaultBlend,
    params: { ...defaultParams(spec), ...DEMO_PARAMS[spec.id] },
  });
  return scene;
}

export function previewPointer(time: number): [number, number] {
  return [.5 + Math.cos(time * 3.1) * .24, .5 + Math.sin(time * 4.3) * .22];
}

export function previewNeedsHistory(scene: FxScene): boolean {
  return scene.layers.some(l => { const s = fxEffect(l.effectId); return !!(s?.temporal || s?.simulation || s?.id === "fluidSimulation"); });
}
