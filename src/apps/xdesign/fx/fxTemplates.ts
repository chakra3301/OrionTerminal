import stillRoomArt from "../../../assets/fx/templates/still-room.webp?no-inline";
import deadAirArt from "../../../assets/fx/templates/dead-air.webp?no-inline";
import pelagicArt from "../../../assets/fx/templates/pelagic.webp?no-inline";
import aerialArt from "../../../assets/fx/templates/aerial.webp?no-inline";
import aerialDepth from "../../../assets/fx/templates/aerial-depth.webp?no-inline";
import aerialLettering from "../../../assets/fx/templates/aerial-wordmark.webp?no-inline";
import happyFishArt from "../../../assets/fx/templates/happy-fish-aquarium.webp?no-inline";
import type { FxParamSpec, FxParamValue, FxScene } from "./fxModel";
import { boolParam, colorParam, numberParam, vectorParam } from "./fxEffectParams";
import { FAST_BLUR_RENDER_VERSION } from "./fxBlurRevisions";
import { fractureCore, fractureOptics, fractureStage } from "./fxFractureCore";
import { buildPreset, type FxPreset, type FxPresetLayer } from "./fxPresets";
import { aerialFilmGrain, aerialOverlay, aerialPhotoTone, aerialPixelReveal, aerialWordmark, phaseField, strataLettering, strataPavilion, surveyField, transitLedPanel, transitTunnel } from "./fxTemplateShaders";

export const FX_TEMPLATE_CATEGORIES = ["Hero", "3D", "Interactive", "Motion poster", "Background"] as const;
export type FxTemplate = FxPreset & {
  categories: readonly (typeof FX_TEMPLATE_CATEGORIES)[number][];
  artwork?: string;
  depthMap?: string;
  lettering?: string;
  previewStart?: number;
  size?: readonly [width: number, height: number];
};

const textLayer = (name: string, content: string, x: number, y: number, size: number, color: string,
  style: Record<string, FxParamValue> = {}): FxPresetLayer => ({
  effect: "srcText", name,
  params: { content, x, y, size, color, anchorX: 0, textAlign: 1, weight: 400, letterSpacing: -.04, ...style },
});
const label = (name: string, content: string, x: number, y: number, color: string): FxPresetLayer =>
  textLayer(name, content, x, y, .021, color, { font: 1, letterSpacing: .08 });
const rule = (x: number, y: number, width: number, color: string): FxPresetLayer => ({
  effect: "srcShape", name: "Fine rule", params: { x, y, width, height: .012, scaleY: .2, anchorX: 0, radius: 0, color },
});
const photo = (name: string, scale = 1): FxPresetLayer => ({
  effect: "srcImage", name, params: { fit: 1, scale },
});
const finish = (amount: number): FxPresetLayer => ({ effect: "grain", name: "Fine grain", params: { amount } });

const field = (name: string, code: string, colorA: string, colorB: string, frequency: number, drift: number): FxPresetLayer => ({
  effect: "custom", name,
  params: {
    code, colorA, colorB, frequency, drift,
    shaderConfig: JSON.stringify({ controls: [
      numberParam("frequency", "Line frequency", frequency, 2, 80, .25),
      numberParam("drift", "Drift speed", drift, 0, 2, .01),
    ] }),
  },
});

function customPass(name: string, code: string, controls: FxParamSpec[], params?: Record<string, FxParamValue>): FxPresetLayer {
  return { effect: "custom", name, params: { code, shaderConfig: JSON.stringify({ controls }), ...params } };
}

const fracturePointer = { trackOutside: 1, momentum: .26, spring: .58 };

const strataCaption = (layer: FxPresetLayer): FxPresetLayer => ({
  ...layer,
  events: [{ name: "Reveal exhibition copy", trigger: "appear", start: 1.98, duration: .46, ease: "outQuad",
    channels: [{ key: "$opacity", from: 0, to: 1 }] }],
});

export const FX_TEMPLATES: readonly FxTemplate[] = [
  {
    id: "fracture-core", name: "Fracture Core", categories: ["3D", "Hero", "Interactive", "Motion poster"],
    description: "Eight graphite blocks open and close around a luminous core. Move the pointer to tilt the cube.",
    background: "#000000", size: [1440, 900], duration: 5.236, previewStart: 0,
    layers: [
      customPass("Olive stage", fractureStage, [
        colorParam("shadow", "Shadow", "#000000"),
        colorParam("floor", "Floor light", "#2b311a"),
        numberParam("falloff", "Light spread", 1.02, .4, 1.8, .01),
      ]),
      customPass("Fractured cube", fractureCore, [
        colorParam("coreTint", "Core color", "#52c100"),
        colorParam("shellTint", "Shell color", "#080a08"),
        numberParam("glow", "Glow", 1, 0, 2),
        numberParam("spread", "Separation", .609, 0, .96, .001),
        numberParam("period", "Cycle (seconds)", 5.236, 1, 16, .001),
        vectorParam("placement", "Center", [.5, .5], 0, 1),
        numberParam("size", "Scale", 1, .35, 1.65),
        numberParam("bevel", "Bevel", .065, .01, .20, .001),
        numberParam("pitch", "Pitch", -111.74, -180, 180),
        numberParam("yaw", "Yaw", -94.16, -180, 180),
        numberParam("roll", "Roll", 38.88, -180, 180),
        numberParam("tilt", "Pointer tilt", 1, 0, 1.75),
        boolParam("trackOutside", "Track outside canvas", fracturePointer.trackOutside),
        numberParam("momentum", "Momentum", fracturePointer.momentum),
        numberParam("spring", "Spring", fracturePointer.spring),
      ], fracturePointer),
      { effect: "motionBlur", name: "Motion blur", params: { persistence: .69, strength: .23, length: .08, softness: .50 } },
      customPass("Optical falloff", fractureOptics, [
        numberParam("softness", "Edge softness", .82, 0, 2),
        numberParam("focus", "Focus radius", .103, 0, .35, .001),
        vectorParam("focusCenter", "Focus center", [.5, .5], 0, 1),
      ]),
      { effect: "ascii", name: "Glyph dither", blend: "screen", opacity: .39,
        params: { preset: 0, ramp: "    31o+4a9   ", cells: 92, gamma: 50, colorMode: 1, showBackground: 0 } },
    ],
  },
  {
    id: "happy-fish", name: "Happy Fish", categories: ["Hero", "Interactive", "Motion poster"], duration: 8,
    description: "An aquarium printed in plum, coral and apricot, with animated dots and a blur that follows your pointer.",
    background: "#ffffff", size: [1440, 900], artwork: happyFishArt, previewStart: 0,
    layers: [
      { effect: "srcImage", name: "Aquarium", params: { fit: 1, y: .606, frameWidth: 1, frameHeight: .791 } },
      {
        effect: "fastBlur", name: "Fast Blur",
        params: { renderVersion: FAST_BLUR_RENDER_VERSION, position: [.5, .5], amount: .37, mix: 1,
          mixRadius: .42, trackMouse: 1, momentum: 1 },
      },
      { effect: "gradientMap", name: "Plum and apricot ink", params: {
        phase: .25, scale: .5, wrap: 0, speed: 0,
        palette: JSON.stringify([
          { offset: 0, color: "#ca65d6" },
          { offset: .30, color: "#da5ac4" },
          { offset: .52, color: "#ff658d" },
          { offset: .66, color: "#ffb14a" },
          { offset: .82, color: "#fff061" },
          { offset: .94, color: "#ffffff" },
          { offset: 1, color: "#ffffff" },
        ]),
      } },
      { effect: "dither", name: "Blue Noise Dither", params: {
        kind: 0, threshold: .48, mix: .58, speed: 2.5, levels: 6, size: 1,
      } },
      textLayer("Title", "Happy Fish", .042, .055, .10, "#6849c4", {
        anchorY: 0, weight: 600, letterSpacing: -.045,
      }),
      { effect: "halftone", name: "CMYK Halftone", params: {
        style: 0, sampling: 1, center: [.323, .447], scale: .67, softness: .5, rotation: 31, gamma: -.06, mix: 1,
      } },
    ],
  },
  {
    id: "strata", name: "Strata", categories: ["3D", "Hero", "Interactive", "Motion poster"], duration: 10,
    description: "An ORION exhibition poster with silver and brass slats that rise as you pass over them.",
    background: "#071710", size: [1440, 900], previewStart: 0,
    layers: [
      textLayer("ORION wordmark", "ORION", .042, .258, .379, "#354b48", {
        fontFamily: "Marcellus", letterSpacing: -.063,
      }),
      {
        ...customPass("Wordmark outline and fill", strataLettering, [numberParam("ink", "Ink reveal", 1)]),
        targetLayerIndex: 0,
        events: [{ name: "Draw the wordmark", trigger: "appear", start: 1.78, duration: .86, ease: "linear",
          channels: [{ key: "ink", from: 0, to: 1 }] }],
      },
      {
        ...customPass("Metal pavilion", strataPavilion, [
          numberParam("fold", "Unfold", 1),
          numberParam("angle", "View angle", 38, 12, 58, 1),
          numberParam("elevation", "Elevation", 32, 12, 55, 1),
          numberParam("scale", "Scale", 1, .48, 1.4),
          numberParam("wave", "Profile depth", .93, 0, 1.3),
          numberParam("drift", "Idle drift", 1.15, 0, 3),
          numberParam("lift", "Pointer lift", .92),
          numberParam("hover", "Pointer response", 0),
          colorParam("silver", "Silver", "#aaa59f"),
          colorParam("brass", "Brass", "#9f8052"),
        ]),
        bindings: { hover: { source: "hover", amount: 1, smooth: .61 } },
        events: [{ name: "Turn the pavilion", trigger: "appear", start: 1.64, duration: .72, ease: "inOutQuart",
          channels: [{ key: "fold", from: 0, to: 1 }] }],
      },
      strataCaption(textLayer("Exhibition", "STRATA: MATERIALS IN MOTION", .962, .829, .033, "#b8c9bb", {
        fontFamily: "Marcellus", anchorX: 1, textAlign: 2, letterSpacing: -.02,
      })),
      strataCaption(textLayer("Program series", "STUDY 02  ·  OPEN INSTALLATION", .963, .782, .02, "#bb9f67", {
        font: 1, anchorX: 1, textAlign: 2, letterSpacing: .15, scaleX: .60, scaleY: .60,
      })),
      strataCaption(textLayer("Exhibition schedule", "18:00  DOORS & MATERIAL STUDY\n19:30  PANEL: METAL AND LIGHT\n21:00  LIVE SPATIAL SET", .963, .916, .02, "#9aaba0", {
        font: 1, anchorX: 1, textAlign: 2, letterSpacing: .006, lineHeight: 1.55, scaleX: .70, scaleY: .70,
      })),
      strataCaption(textLayer("Venue", "EXHIBITION 02\n\nORION PAVILION\nSTUDIO 47  ·  HALL B", .037, .902, .02, "#a4b1a5", {
        font: 1, letterSpacing: .02, lineHeight: 1.37, scaleX: .65, scaleY: .65,
      })),
    ],
  },
  {
    id: "transit", name: "Transit", categories: ["3D", "Interactive", "Motion poster"], duration: 12,
    description: "An endless ORION tunnel with green guide lights and an RGB dot-matrix display.",
    background: "#000000", size: [1440, 900], previewStart: .54,
    layers: [
      { effect: "srcText", name: "Tunnel lettering", params: {
        content: "ORION", size: .41, fontFamily: "Tektur", weight: 800,
        letterSpacing: .025, scaleX: .97, scaleY: 1.04,
      } },
      {
        ...customPass("Corridor projection", transitTunnel, [
          numberParam("speed", "Forward drift", .46, 0, 4),
          numberParam("steering", "Pointer steering", .27, 0, .65),
          numberParam("spacing", "Panel depth", .39, .18, .95),
          numberParam("curvature", "Screen curve", .11, 0, .25),
          numberParam("travel", "Scroll travel", 0, 0, 22),
          colorParam("gridColor", "Guide lights", "#29e321"),
        ]),
        targetLayerIndex: 0,
        bindings: { travel: { source: "scroll", amount: 0.82, smooth: .46 } },
      },
      customPass("RGB dot matrix", transitLedPanel, [
        numberParam("columns", "LED columns", 172, 40, 320, 1),
        numberParam("split", "RGB separation", .66, 0, 1.35),
        numberParam("matrix", "LED mix", 1),
      ]),
    ],
  },
  {
    id: "aerial", name: "Aerial", categories: ["Hero", "Interactive", "Motion poster"], duration: 3,
    description: "Rosie in blue and lavender, with a depth-projected fluid glitch and a printed ORION wordmark.",
    background: "#000000", artwork: aerialArt, depthMap: aerialDepth, lettering: aerialLettering,
    previewStart: 0, size: [1440, 900],
    layers: [
      photo("Rosie portrait"),
      {
        ...customPass("Portrait tone", aerialPhotoTone, [
          numberParam("exposure", "Exposure", -.05, -.5, .5, .005),
          numberParam("saturation", "Saturation", 1.12, 0, 2),
          numberParam("contrast", "Contrast", .8, 0, 2),
        ]),
        targetLayerIndex: 0,
      },
      {
        ...customPass("Pixel reveal", aerialPixelReveal, [
          numberParam("cover", "Cover", 1),
          numberParam("scale", "Cell scale", .77),
          numberParam("softness", "Softness", .10),
          numberParam("glow", "Edge glow", .50),
          colorParam("edgeColor", "Edge color", "#110e25"),
          colorParam("centerColor", "Center color", "#004b4b"),
        ]),
        events: [{
          name: "Reveal portrait", trigger: "appear", start: 0, duration: 1, ease: "inOutQuad",
          channels: [{ key: "cover", from: 1, to: 0 }],
        }],
      },
      {
        effect: "fluidParallaxGlitch",
        params: { flowStyle: 3, drift: .50, pointer: .85, momentum: .35, spring: 0, trailTint: "#10241f" },
      },
      { ...photo("ORION lettering"), params: { fit: 2 }, blend: "add" },
      {
        ...customPass("Print reveal", aerialWordmark, [
          numberParam("reveal", "Reveal", 0),
          numberParam("stagger", "Letter stagger", .70),
          numberParam("inkGap", "Row spacing", .13),
        ]),
        targetLayerIndex: 4,
        events: [{
          name: "Print wordmark", trigger: "appear", start: .725, duration: 1.65, ease: "inOutQuad",
          channels: [{ key: "reveal", from: 0, to: 1 }],
        }],
      },
      {
        ...customPass("Gradient map", aerialOverlay, [
          numberParam("phase", "Phase", .31),
          numberParam("scale", "Scale", .70),
          colorParam("low", "Shadows", "#d6bcf4"),
          colorParam("mid", "Midtones", "#598bdc"),
          colorParam("high", "Highlights", "#dd809e"),
        ]),
        blend: "overlay",
      },
      customPass("Film grain", aerialFilmGrain, [
        numberParam("amount", "Amount", .19),
        numberParam("chromatic", "Chromatic", .44),
        numberParam("clump", "Clumping", .11),
        numberParam("crush", "Crush", .46),
        numberParam("speed", "Speed", .75, 0, 2),
      ]),
    ],
  },
  {
    id: "aperture", name: "Aperture", categories: ["Hero", "3D", "Interactive"], duration: 12,
    description: "A rotating refractive sculpture for a product launch.",
    background: "#10110c",
    layers: [
      { effect: "gradient", name: "Olive studio light", blend: "normal", params: {
        mode: 1, center: [.78, .66], scale: .84, phase: 0, wrap: 2, warp: .105, speed: .035,
        palette: JSON.stringify([{ offset: 0, color: "#707440" }, { offset: .32, color: "#3e4528" }, { offset: .68, color: "#171d14" }, { offset: 1, color: "#0b100c" }]),
      } },
      { effect: "shape3d", name: "Refractive sculpture", params: {
        position: [.725, .51], shape: 0, scale: .415, axis: [215, 144, 146], direction: [.3, 1, .18],
        speed: .24, pointerTilt: .36, trackMouse: .035, variation: .74, twist: [.24, -.25], rounding: .12,
        deformType: 4, deformAmount: .38, color: "#b5c4a0", lightColor: "#edf5be", lightPosition: [.1, .85, -3], refraction: .53,
        behavior: 1, roughness: .13, opaqueness: .15, textureType: 4, textureAmount: .43, textureScale: .63,
        specular: .94, fresnel: .8,
      } },
      finish(.045),
      label("Collection", "APERTURE OBJECTS", .065, .12, "#e0e9ae"),
      textLayer("Headline", "Bend\nthe light.", .065, .49, .174, "#f2f0d9", { weight: 600, lineHeight: .83, letterSpacing: -.073 }),
      rule(.067, .718, .145, "#bac485"),
      textLayer("Subhead", "Sculptural optics for living spaces.", .065, .779, .033, "#e1e3c6"),
    ],
  },
  {
    id: "still-room", name: "Still Room", categories: ["Hero"], duration: 14,
    description: "A quiet architectural portfolio with drifting sunlight.",
    background: "#4a3529", artwork: stillRoomArt,
    layers: [
      photo("Travertine interior", 1.035),
      { effect: "depthParallax", name: "Interior depth", params: { amount: .19 } },
      { effect: "windowLight", name: "Passing sunlight", params: {
        position: [.77, .27], style: 2, angle: -34, windowSize: .76, blur: .6, sunHeight: .25,
        speed: .55, lightColor: "#f1cc9a", shadowColor: "#b3a08e", intensity: .5, leafAmount: .74, mix: .65,
      } },
      finish(.032),
      label("Studio", "STILL ROOM / ARCHITECTURE", .065, .116, "#fff4de"),
      textLayer("Headline", "A place\nfor quiet.", .065, .488, .165, "#fff8ea", { fontFamily: "Georgia", lineHeight: .82, letterSpacing: -.064 }),
      rule(.065, .752, .065, "#fff1d7"),
      textLayer("Subhead", "Spaces shaped by light and time.", .065, .809, .031, "#fff4e1"),
    ],
  },
  {
    id: "dead-air", name: "Dead Air", categories: ["Motion poster", "Hero"], duration: 8,
    description: "An underground radio poster with bursts of moving print texture.",
    background: "#080615", artwork: deadAirArt,
    layers: [
      photo("Cobalt portrait", 1.055),
      { effect: "depthParallax", name: "Portrait drift", params: { amount: .37 } },
      { effect: "halftone", name: "Print interference", opacity: .45, params: {
        style: 2, scale: .78, gamma: .08, rotation: 29, mix: 1,
      }, keyframes: { scale: [{ t: 0, v: .78 }, { t: .26, v: .78 }, { t: .33, v: .21 }, { t: .43, v: .78 }, { t: .63, v: .78 }, { t: .71, v: .16 }, { t: .84, v: .78 }, { t: 1, v: .78 }] } },
      { effect: "scanlines", name: "Transmission lines", params: { strength: .2, density: 1.75, flicker: .19 } },
      label("Station ID", "DEAD AIR  /  INDEPENDENT RADIO", .064, .122, "#dfd8ff"),
      textLayer("Headline", "DEAD\nAIR", .051, .523, .251, "#eaff4e", { fontFamily: "Arial", weight: 800, lineHeight: .79, letterSpacing: -.083 }),
      rule(.064, .812, .244, "#eaff4e"),
      label("Schedule", "LIVE AFTER MIDNIGHT", .064, .866, "#eaff4e"),
    ],
  },
  {
    id: "pelagic", name: "Pelagic", categories: ["Hero", "Interactive"], duration: 15,
    description: "An ocean editorial with caustic light and a rippling pointer wake.",
    background: "#04131b", artwork: pelagicArt,
    layers: [
      photo("Submerged silk", 1.045),
      { effect: "flowField", name: "Undertow", params: { amount: .19, speed: .42, fieldScale: .46, mix: .76 } },
      { effect: "caustics", name: "Refracted sun", blend: "screen", opacity: .24, params: {
        light: "#629baa", water: "#000107", scale: .61, brightness: .38, speed: .3,
      } },
      { effect: "particles", name: "Suspended sediment", blend: "screen", opacity: .28, params: {
        color: "#afd1cc", density: 17, size: .52, speed: .38, mouse: .25,
      } },
      { effect: "waterRipple", name: "Pointer wake", params: {
        strength: .39, radius: .03, refraction: .38, lighting: .16, dispersion: .12, highlight: "#b2ded9", mix: .84,
      } },
      label("Series", "PELAGIC / OCEAN JOURNAL", .064, .115, "#c5e6e1"),
      textLayer("Headline", "Beneath the surface.", .06, .752, .116, "#e5f4eb", { weight: 400, letterSpacing: -.075 }),
      textLayer("Subhead", "An atlas of the open ocean.", .064, .857, .035, "#d3e8e7"),
    ],
  },
  {
    id: "phase-shift", name: "Phase Shift", categories: ["Background", "Interactive"], duration: 12,
    description: "An animated refraction plate in violet, coral, and black.",
    background: "#110718",
    layers: [
      field("Flowing refraction", phaseField, "#3c37e7", "#f77f6c", 3.5, .42),
      { effect: "bloom", name: "Soft highlights", params: { threshold: .52, intensity: .32 } },
      finish(.05),
    ],
  },
  {
    id: "field-notes", name: "Field Notes", categories: ["Motion poster", "Interactive"], duration: 16,
    description: "An ivory motion poster with hand-drawn contours and crisp red accents.",
    background: "#f1eade",
    layers: [
      field("Topographic contours", surveyField, "#f1eade", "#233a3b", 49, .48),
      finish(.042),
      label("Series", "FIELD NOTES / TERRAIN STUDIES", .066, .139, "#9c3328"),
      textLayer("Headline", "Reading\nthe land.", .064, .493, .145, "#1c2a2a", { fontFamily: "Georgia", lineHeight: .88, letterSpacing: -.065 }),
      rule(.067, .731, .093, "#9c3328"),
      textLayer("Subhead", "A study of shifting contours.", .066, .794, .032, "#293b3d"),
    ],
  },
];

export function templatePoster(template: FxTemplate): string {
  return `${import.meta.env.BASE_URL}fx-templates/${template.id}.webp`;
}

const embeddedArtwork = new Map<string, Promise<string>>();

function embedArtwork(url: string): Promise<string> {
  const existing = embeddedArtwork.get(url);
  if (existing) return existing;
  const pending = fetch(url).then(async response => {
    if (!response.ok) throw new Error(`Artwork request failed (${response.status})`);
    const blob = new Blob([await response.arrayBuffer()], { type: "image/webp" });
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }).catch(error => {
    embeddedArtwork.delete(url);
    throw error;
  });
  embeddedArtwork.set(url, pending);
  return pending;
}

export async function buildTemplate(template: FxTemplate): Promise<FxScene> {
  const scene = buildPreset(template);
  if (template.size) [scene.width, scene.height] = template.size;
  const imageLayers = scene.layers.filter(layer => layer.effectId === "srcImage");
  const depthLayer = scene.layers.find(layer => layer.effectId === "fluidParallaxGlitch");
  const assets = [
    [template.artwork, imageLayers[0]],
    [template.depthMap, depthLayer],
    [template.lettering, imageLayers[1]],
  ] as const;
  await Promise.all(assets.map(async ([url, layer]) => {
    if (url && layer) layer.params.file = await embedArtwork(url);
  }));
  return scene;
}
