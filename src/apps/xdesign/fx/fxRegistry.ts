import {FX_CATALOGUE_VARIANTS} from "./fxCatalogueVariants";
import {nebulaVolume} from "./fxNebula";
import {reviseVisualEffect} from "./fxVisualRevisions";
import {reviseGenerator} from "./fxGeneratorRevisions";
import {reviseDistortion} from "./fxDistortionRevisions";
import {reviseSpatial} from "./fxSpatialRevisions";
import {reviseFinishing} from "./fxFinishingRevisions";
import {reviseFilter} from './fxFilterRevisions';
import {reviseBlur} from './fxBlurRevisions';
import {reviseRecursiveGrid} from "./fxRecursiveGrid";
import {FX_DETAIL_NEW,expandDetailEffect} from "./fxDetailEffects";
import {expandEffect} from "./fxExpandedEffects";
import {customSpec} from "./fxCustom";
import type {FxLayer, FxParamValue} from "./fxModel";
import { FX_LIBRARY_ADDITIONS } from "./fxLibraryEffects";
import {FX_SIMULATION_EFFECTS} from "./fxSimulationEffects";
import { FLUID_SIMULATION } from "./fxFluidSimulation";
import { NOISE_FILL_BASIS_VERSION, NOISE_FILL_RENDER_VERSION } from "./fxNoiseFill";
import { SOURCE_TRANSFORM_PARAMS, MEDIA_FIT_PARAMS } from "./fxSourceTransform";
import {pointerParams, POINTER_GLSL} from "./fxEffectParams";
import { GLYPH_CALIBRATION_VERSION, GLYPH_DETAIL_VERSION, GLYPH_DIRECTIONAL_VERSION, GLYPH_PATTERN_VERSION, GLYPH_PRESETS, GLYPH_RENDER_VERSION, GLYPH_SPRITE_TILE, GLYPH_SPRITE_VERSION, glyphCellSize } from "./fxGlyph";
/**
 * FX effect registry — every available layer type, as pure data + GLSL.
 * Slices 3/4 grow this file; the compositor and inspector are generic over
 * it, so adding an effect is (usually) just a new spec here.
 */

import type { FxEffectSpec, FxParamSpec } from "./fxModel";
import { FX_EXTRA_EFFECTS } from "./fxExtraEffects";
import {FX_DISTORTION_EFFECTS} from "./fxDistortionEffects";
import {FX_SPATIAL_EFFECTS} from "./fxSpatialEffects";
import {FX_FINISHING_EFFECTS} from "./fxFinishingEffects";
import {expandCommonEffect} from "./fxCommonEffects";
import {FX_TEMPORAL_EFFECTS} from "./fxTemporalEffects";

const gradient: FxEffectSpec = {
  id: "gradient",
  label: "Gradient",
  category: "generator",
  description: "Flowing two-color gradient with optional noise warp",
  params: [
    {key:"usePalette",label:"Use gradient stops",type:"boolean",default:0,section:"Palette"},
    {key:"palette",label:"Stops",type:"gradient",default:'[{"offset":0,"color":"#1b1b3a"},{"offset":1,"color":"#00e0ff"}]',section:"Palette",visibleWhen:{key:"usePalette",values:[1]}},
    {key:"mode",label:"Type",type:"select",options:[{value:0,label:"Linear"},{value:1,label:"Radial"},{value:2,label:"Conic"},{value:3,label:"Diamond"}],default:0},
    {key:"center",label:"Center",type:"vector",default:[.5,.5],min:-1,max:2,step:.01},
    {key:"spread",label:"Spread",type:"number",default:1,min:.01,max:5,step:.01},
    { key: "colorA", label: "Color A", type: "color", alpha:true, default: "#1b1b3a" },
    { key: "colorB", label: "Color B", type: "color", alpha:true, default: "#00e0ff" },
    { key: "angle", label: "Angle", type: "number", min: 0, max: 360, step: 1, default: 45 },
    { key: "warp", label: "Warp", type: "number", min: 0, max: 1, step: 0.01, default: 0.35 },
    { key: "warpScale", label: "Warp scale", type: "number", min: 0.5, max: 10, step: 0.1, default: 2.5 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.25 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv - u_center;
  float ang = radians(u_angle);
  vec2 dir = vec2(cos(ang), sin(ang));
  float t = dot(p, dir) + 0.5;
  if(u_mode>2.5)t=abs(p.x)+abs(p.y);else if(u_mode>1.5)t=fract(atan(p.y,p.x)/6.2831853+u_angle/360.);else if(u_mode>.5)t=length(p)*2.;
  t=(t-.5)/u_spread+.5;
  float w = fxFbmS(uv * u_warpScale + uTime * u_speed) - 0.5;
  t += w * u_warp;
  vec3 col = mix(u_colorA, u_colorB, smoothstep(0.0, 1.0, t));
  float alpha=mix(u_colorAAlpha,u_colorBAlpha,smoothstep(0.,1.,t));
  return u_usePalette>.5?fxGradient_palette(clamp(t,0.,1.)):vec4(col,alpha);
}
`,
};

const noiseDistort: FxEffectSpec = {
  id: "noiseDistort",
  label: "Noise distortion",
  category: "effect",
  description: "Organic noise displacement of everything below",
  params: [
    { key: "scale", label: "Scale", type: "number", min: 0.5, max: 20, step: 0.1, default: 4 },
    { key: "strength", label: "Strength", type: "number", min: 0, max: 0.5, step: 0.005, default: 0.12 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.4 },
    { key: "mouse", label: "Mouse pull", type: "number", min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 n = vec2(
    fxFbm(uv * u_scale + vec2(0.0, uTime * u_speed)),
    fxFbm(uv * u_scale + vec2(7.3, uTime * u_speed + 3.1))
  ) - 0.5;
  vec2 m = (uMouse - 0.5) * u_mouse;
  return texture(uTex, uv + n * u_strength + m * 0.2);
}
`,
};

// ── Source layers — rasterized CPU-side (fxRaster.ts), sampled as uSrc ────

const SRC_FRAG = `
vec4 fxMain(vec2 uv) {
  vec2 at = (uSourceTransform * vec3(uv, 1.0)).xy;
  return texture(uSrc, at);
}
`;

const POSITION_PARAMS = [
  { key: "x", label: "X", type: "number", min: -0.5, max: 1.5, step: 0.005, default: 0.5 },
  { key: "y", label: "Y", type: "number", min: -0.5, max: 1.5, step: 0.005, default: 0.5 },
  { key: "rotation", label: "Rotation", type: "number", min: -180, max: 180, step: 1, default: 0 },
] satisfies FxEffectSpec["params"];

const group: FxEffectSpec = {
  id: "group", label: "Group", category: "group",
  description: "An isolated composition with local transforms and shared effects",
  params: [
    ...POSITION_PARAMS,
    { key: "scaleX", label: "Scale X", type: "number", min: .01, max: 10, step: .01, default: 1 },
    { key: "scaleY", label: "Scale Y", type: "number", min: .01, max: 10, step: .01, default: 1 },
    { key: "originX", label: "Origin X", type: "number", min: -2, max: 3, step: .005, default: .5 },
    { key: "originY", label: "Origin Y", type: "number", min: -2, max: 3, step: .005, default: .5 },
    { key: "clip", label: "Clip content", type: "boolean", default: 0, section: "Clipping" },
    { key: "width", label: "Clip width", type: "number", min: .01, max: 4, step: .005, default: 1, section: "Clipping", visibleWhen: { key: "clip", values: [1] } },
    { key: "height", label: "Clip height", type: "number", min: .01, max: 4, step: .005, default: 1, section: "Clipping", visibleWhen: { key: "clip", values: [1] } },
  ],
  frag: "vec4 fxMain(vec2 uv) { return texture(uTex, uv); }",
};

const srcShape: FxEffectSpec = {
  id: "srcShape",
  label: "Shape",
  category: "source",
  source: true,
  description: "Rect or ellipse — mask, backdrop, or design element",
  params: [
    { key: "shape", label: "Shape", type: "select", options: [{ value: 0, label: "Rectangle" }, { value: 1, label: "Ellipse" },{value:2,label:"Polygon"},{value:3,label:"Star"}], default: 0 },
    {key:"sides",label:"Sides / points",type:"number",min:3,max:32,step:1,default:5,visibleWhen:{key:"shape",values:[2,3]}},
    {key:"innerRadius",label:"Inner radius",type:"number",min:.01,max:.99,step:.01,default:.45,visibleWhen:{key:"shape",values:[3]}},
    {key:"strokeWidth",label:"Stroke width",type:"number",min:0,max:.05,step:.001,default:0},
    {key:"stroke",label:"Stroke",type:"color",default:"#ffffff",alpha:true},
    { key: "color", label: "Color", type: "color", alpha:true, default: "#ffffff" },
    { key: "width", label: "Width", type: "number", min: 0.01, max: 1.5, step: 0.005, default: 0.4 },
    { key: "height", label: "Height", type: "number", min: 0.01, max: 1.5, step: 0.005, default: 0.4 },
    { key: "radius", label: "Corner radius", type: "number", min: 0, max: 1, step: 0.01, default: 0.08 },
    ...POSITION_PARAMS,
    ...SOURCE_TRANSFORM_PARAMS,
  ],
  frag: SRC_FRAG,
};

const srcText: FxEffectSpec = {
  id: "srcText",
  label: "Text",
  category: "source",
  source: true,
  description: "A line of type — effects above distort it",
  params: [
    { key: "content", label: "Text", type: "text", default: "ORION FX" },
    { key: "color", label: "Color", type: "color", alpha:true, default: "#ffffff" },
    { key: "size", label: "Size", type: "number", min: 0.02, max: 0.6, step: 0.005, default: 0.14 },
    { key: "weight", label: "Weight", type: "select", options: [{ value: 400, label: "Regular" }, { value: 600, label: "Semibold" }, { value: 800, label: "Bold" }], default: 600 },
    { key: "font", label: "Font", type: "select", options: [{ value: 0, label: "Space Grotesk" }, { value: 1, label: "JetBrains Mono" }, { value: 2, label: "System" }], default: 0 },
    {key:"fontFamily",label:"Custom font family",type:"text",default:"",section:"Typography"},
    {key:"italic",label:"Italic",type:"boolean",default:0,section:"Typography"},
    {key:"letterSpacing",label:"Letter spacing",type:"number",min:-.2,max:1,step:.01,default:0,section:"Typography"},
    {key:"lineHeight",label:"Line height",type:"number",min:.5,max:3,step:.05,default:1.2,section:"Typography"},
    {key:"textAlign",label:"Text alignment",type:"select",options:[{value:0,label:"Center"},{value:1,label:"Left"},{value:2,label:"Right"}],default:0,section:"Typography"},
    {key:"strokeWidth",label:"Text stroke",type:"number",min:0,max:.2,step:.005,default:0,section:"Typography"},
    {key:"stroke",label:"Stroke color",type:"color",default:"#000000",alpha:true,section:"Typography"},
    ...POSITION_PARAMS,
    ...SOURCE_TRANSFORM_PARAMS,
  ],
  frag: SRC_FRAG,
};

const srcImage: FxEffectSpec = {
  id: "srcImage",
  label: "Image",
  category: "source",
  source: true,
  description: "An image file — distort it, mask with it",
  params: [
    { key: "file", label: "File", type: "image", default: "" },
    { key: "scale", label: "Scale", type: "number", min: 0.05, max: 3, step: 0.01, default: 1 },
    ...POSITION_PARAMS,
    ...SOURCE_TRANSFORM_PARAMS,
    ...MEDIA_FIT_PARAMS,
  ],
  frag: SRC_FRAG,
};

const srcSVG:FxEffectSpec={...srcImage,id:"srcSVG",label:"SVG",description:"Editable SVG artwork with live effects and masks",params:[{key:"svg",label:"SVG markup",type:"text",default:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><path d="M100 10 190 170H10Z" fill="white"/></svg>'},...srcImage.params.filter(p=>p.key!=="file")]};

const srcVideo: FxEffectSpec = {
  id: "srcVideo",
  label: "Video",
  category: "source",
  source: true,
  description: "A video file, playing live — distort it, mask it, grade it",
  params: [
    { key: "file", label: "File", type: "video", default: "" },
    { key: "scale", label: "Scale", type: "number", min: 0.05, max: 3, step: 0.01, default: 1 },
    ...POSITION_PARAMS,
    ...SOURCE_TRANSFORM_PARAMS,
    ...MEDIA_FIT_PARAMS,
    {key:"trimStart",label:"In point",type:"number",min:0,max:36000,step:.01,default:0,unit:"s",section:"Playback"},
    {key:"trimEnd",label:"Out point (0 = end)",type:"number",min:0,max:36000,step:.01,default:0,unit:"s",section:"Playback"},
    {key:"playbackRate",label:"Playback rate",type:"number",min:.05,max:4,step:.05,default:1,section:"Playback"},
    {key:"delay",label:"Start delay",type:"number",min:0,max:600,step:.01,default:0,unit:"s",section:"Playback"},
    {key:"loop",label:"Loop video",type:"boolean",default:1,section:"Playback"},
  ],
  frag: SRC_FRAG,
};

const legacyVideoSequence:FxEffectSpec={...srcVideo,id:"videoSequence",label:"Video sequence",category:"generator",description:"Scene-clocked frames, progress scrubbing and bounded temporal sampling",params:[...srcVideo.params,
 {key:"mode",label:"Playback",type:"select",options:[{value:0,label:"Scene time"},{value:1,label:"Progress"},{value:2,label:"Mouse trail"},{value:3,label:"Time stretch"},{value:4,label:"Slice"},{value:5,label:"Noise"}],default:0,section:"Sequence"},
 {key:"progress",label:"Progress",type:"number",min:0,max:1,step:.001,default:0,section:"Sequence",visibleWhen:{key:"mode",values:[1]}},
 {key:"duration",label:"Duration (0 = video)",type:"number",min:0,max:600,step:.01,default:0,unit:"s",section:"Sequence"},
 {key:"historyTime",label:"History window",type:"number",min:.05,max:4,step:.01,default:1,unit:"s",section:"Sequence",visibleWhen:{key:"mode",values:[2,3,4,5]}},
 ...pointerParams(),
 {key:"frameRate",label:"Frame rate",type:"number",min:1,max:60,step:1,default:24,section:"Sequence"},
 {key:"quality",label:"Decode resolution",type:"select",options:[{value:256,label:"256 px"},{value:512,label:"512 px"},{value:1024,label:"1024 px"},{value:2048,label:"2048 px"}],default:1024,section:"Sequence"},
 {key:"exposure",label:"Exposure",type:"number",min:-4,max:4,step:.01,default:0,section:"Color"},
 {key:"saturation",label:"Saturation",type:"number",min:0,max:2,step:.01,default:1,section:"Color"},
 {key:"contrast",label:"Contrast",type:"number",min:0,max:2,step:.01,default:1,section:"Color"}],frag:`vec4 fxMain(vec2 uv){vec4 c=texture(uSrc,uv);vec3 rgb=c.rgb*exp2(u_exposure);rgb=mix(vec3(dot(rgb,vec3(.2126,.7152,.0722))),rgb,u_saturation);return vec4(clamp((rgb-.5)*u_contrast+.5,0.,1.),c.a);}`};

const sequenceMode = (values: number[]) => ({ key: "mode", values });
const sequenceControl = (key: string, label: string, value: number, modes: number[]): FxParamSpec => ({
  key, label, type: "number", min: 0, max: 100, step: 1, default: value * 100,
  unit: "%", section: "Mode controls", visibleWhen: sequenceMode(modes),
});
const videoSequence: FxEffectSpec = {
  ...legacyVideoSequence,
  description: "Play or scrub a video, and blend its frames with pointer trails, perspective, slices or flowing noise",
  legacyParams: legacyVideoSequence.params,
  params: [
    { key: "renderVersion", label: "Rendering version", type: "number", min: 1, max: 2, step: 1, default: 2, hidden: true },
    ...srcVideo.params.filter(p => p.key !== "playbackRate" && p.key !== "loop"),
    ...legacyVideoSequence.params.filter(p => !srcVideo.params.includes(p) && p.key !== "progress").map(p => {
      if (p.key === "mode" && p.type === "select") return { ...p, label: "Mode", options: p.options?.map(o => o.value === 0 ? { ...o, label: "Playback" } : o) };
      if (p.key === "duration") return { ...p, max: 10, step: .1 };
      if (p.key === "frameRate" && p.type === "number") return { ...p, min: 2, max: 24, default: 15, unit: "fps" };
      if (p.key === "quality" || p.key === "historyTime") return { ...p, hidden: true };
      return p;
    }),
    { key: "sequenceQuality", label: "Quality", type: "number", min: 0, max: 100, step: 1, default: 70, unit: "%", section: "Sequence" },
    sequenceControl("progress", "Progress", 0, [0, 1, 3, 4, 5]),
    { key: "playbackRate", label: "Speed", type: "number", min: 7, max: 200, step: 1, default: 100, unit: "%", section: "Mode controls", visibleWhen: sequenceMode([0, 3, 4, 5]) },
    { key: "loop", label: "Loop", type: "boolean", default: 1, section: "Mode controls", visibleWhen: sequenceMode([0, 3, 4]) },
    sequenceControl("amount", "Amount", 1, [2, 3, 4, 5]),
    sequenceControl("radius", "Radius", .4, [2]),
    sequenceControl("decay", "Decay", .5, [2, 3]),
    sequenceControl("perspective", "Perspective", .45, [3]),
    sequenceControl("tiltX", "Tilt X", .5, [3]),
    sequenceControl("tiltY", "Tilt Y", .5, [3]),
    { key: "direction", label: "Direction", type: "select", options: [{ value: 0, label: "Horizontal" }, { value: 1, label: "Vertical" }], default: 0, section: "Mode controls", visibleWhen: sequenceMode([4]) },
    sequenceControl("sliceDensity", "Slice density", .35, [4]),
    sequenceControl("frequency", "Frequency", .35, [5]),
  ],
};

// ── Filter effects — transform the accumulated stack below ─────────────

const ripple: FxEffectSpec = {
  id: "ripple",
  label: "Ripple",
  category: "effect",
  description: "Concentric waves radiating from a point",
  params: [
    { key: "x", label: "Center X", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "y", label: "Center Y", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "amplitude", label: "Amplitude", type: "number", min: 0, max: 1, step: 0.01, default: 0.3 },
    { key: "frequency", label: "Frequency", type: "number", min: 1, max: 60, step: 0.5, default: 18 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 3, step: 0.01, default: 0.8 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 c = vec2(u_x, u_y);
  vec2 p = uv - c;
  p.x *= uResolution.x / uResolution.y;
  float d = length(p);
  float w = sin(d * u_frequency * 6.2831853 - uTime * u_speed * 6.0);
  float fall = smoothstep(0.9, 0.0, d);
  vec2 dir = d > 0.0001 ? normalize(uv - c) : vec2(0.0);
  return texture(uTex, uv + dir * w * u_amplitude * 0.02 * fall);
}
`,
};

const wave: FxEffectSpec = {
  id: "wave",
  label: "Wave",
  category: "effect",
  description: "Sinusoidal displacement — flags, water, jelly",
  params: [
    { key: "amplitudeX", label: "Amount X", type: "number", min: 0, max: 1, step: 0.01, default: 0.3 },
    { key: "amplitudeY", label: "Amount Y", type: "number", min: 0, max: 1, step: 0.01, default: 0.15 },
    { key: "frequency", label: "Frequency", type: "number", min: 0.5, max: 12, step: 0.1, default: 3 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 3, step: 0.01, default: 0.8 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  uv.x += sin(uv.y * u_frequency * 6.2831853 + uTime * u_speed * 2.0) * u_amplitudeX * 0.04;
  uv.y += sin(uv.x * u_frequency * 6.2831853 + uTime * u_speed * 1.7) * u_amplitudeY * 0.04;
  return texture(uTex, uv);
}
`,
};

const chromab: FxEffectSpec = {
  id: "chromab",
  label: "Dispersion",
  category: "effect",
  description: "Chromatic aberration — RGB channels split radially",
  params: [
    { key: "amount", label: "Amount", type: "number", min: 0, max: 1, step: 0.005, default: 0.25 },
    { key: "mouse", label: "Mouse pull", type: "number", min: 0, max: 1, step: 0.01, default: 0 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 dir = (uv - 0.5) * u_amount * 0.05 + (uMouse - 0.5) * u_mouse * 0.03;
  float r = texture(uTex, uv + dir).r;
  float g = texture(uTex, uv).g;
  float b = texture(uTex, uv - dir).b;
  return vec4(r, g, b, 1.0);
}
`,
};

const blur: FxEffectSpec = {
  id: "blur",
  label: "Blur",
  category: "effect",
  description: "Soft disc blur of everything below",
  params: [
    { key: "radius", label: "Radius", type: "number", min: 0, max: 1, step: 0.005, default: 0.3 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float r = u_radius * 0.04;
  if (r < 0.0002) return texture(uTex, uv);
  vec4 acc = texture(uTex, uv) * 1.5;
  float total = 1.5;
  for (int i = 0; i < 12; i++) {
    float a = 6.2831853 * float(i) / 12.0;
    vec2 d = vec2(cos(a), sin(a));
    acc += texture(uTex, uv + d * r) * 1.0;
    acc += texture(uTex, uv + d * r * 0.5) * 1.3;
    total += 2.3;
  }
  return acc / total;
}
`,
};

const bloom: FxEffectSpec = {
  id: "bloom",
  label: "Bloom",
  category: "effect",
  description: "Bright areas glow and bleed outward",
  params: [
    { key: "threshold", label: "Threshold", type: "number", min: 0, max: 1, step: 0.01, default: 0.55 },
    { key: "intensity", label: "Intensity", type: "number", min: 0, max: 3, step: 0.01, default: 1.1 },
    { key: "radius", label: "Radius", type: "number", min: 0, max: 1, step: 0.005, default: 0.4 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec4 base = texture(uTex, uv);
  vec3 glow = vec3(0.0);
  float r = u_radius * 0.06;
  for (int i = 0; i < 16; i++) {
    float a = 6.2831853 * float(i) / 16.0;
    float m = fract(float(i) * 0.618) * 0.75 + 0.25;
    vec3 c = texture(uTex, uv + vec2(cos(a), sin(a)) * r * m).rgb;
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    glow += c * smoothstep(u_threshold, 1.0, lum);
  }
  glow /= 16.0;
  return vec4(base.rgb + glow * u_intensity, 1.0);
}
`,
};

const vignette: FxEffectSpec = {
  id: "vignette",
  label: "Vignette",
  category: "effect",
  description: "Darkened edges pull focus to the center",
  params: [
    { key: "amount", label: "Amount", type: "number", min: 0, max: 1, step: 0.01, default: 0.6 },
    { key: "radius", label: "Radius", type: "number", min: 0.1, max: 1.2, step: 0.01, default: 0.75 },
    { key: "softness", label: "Softness", type: "number", min: 0.01, max: 1, step: 0.01, default: 0.45 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec3 col = texture(uTex, uv).rgb;
  vec2 p = uv - 0.5;
  p.x *= uResolution.x / uResolution.y;
  float v = smoothstep(u_radius - u_softness, u_radius, length(p));
  return vec4(col * (1.0 - v * u_amount), texture(uTex, uv).a);
}
`,
};

const grain: FxEffectSpec = {
  id: "grain",
  label: "Film grain",
  category: "effect",
  description: "Animated photographic noise",
  params: [
    { key: "amount", label: "Amount", type: "number", min: 0, max: 1, step: 0.005, default: 0.12 },
    { key: "size", label: "Size", type: "number", min: 1, max: 8, step: 0.5, default: 1.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec3 col = texture(uTex, uv).rgb;
  vec2 gp = floor(uv * uResolution / max(u_size, 1.0));
  float g = fxHash21(gp + fract(uTime * 7.13) * vec2(17.0, 23.0)) - 0.5;
  return vec4(col + g * u_amount, texture(uTex, uv).a);
}
`,
};

const pixelate: FxEffectSpec = {
  id: "pixelate",
  label: "Pixelate",
  category: "effect",
  description: "Chunky mosaic cells",
  params: [
    { key: "cells", label: "Cells", type: "number", min: 4, max: 300, step: 1, default: 64 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 asp = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 g = uv * asp * u_cells;
  vec2 c = (floor(g) + 0.5) / u_cells / asp;
  return texture(uTex, c);
}
`,
};

const ascii: FxEffectSpec = {
  id: "ascii",
  label: "Glyph dither",
  category: "effect",
  source: true,
  description: "Characters, geometric tiles and sprites mapped to source luminance",
  params: [
    { key: "renderVersion", label: "Rendering version", type: "number", min: 1, max: GLYPH_RENDER_VERSION, step: 1, default: GLYPH_RENDER_VERSION, hidden: true },
    { key: "legacy", label: "Legacy color response", type: "number", min: 0, max: 1, step: 1, default: 0, hidden: true },
    { key: "preset", label: "Preset", type: "select", options: [...GLYPH_PRESETS], default: 1, section: "Glyphs" },
    { key: "ramp", label: "Characters", type: "text", default: " .:-=+*#%@", section: "Glyphs", visibleWhen: { key: "preset", values: [0, 1, 2, 3] } },
    { key: "font", label: "Font", type: "select", options: [{ value: 0, label: "JetBrains Mono" }, { value: 2, label: "System mono" }], default: 0, section: "Glyphs", visibleWhen: { key: "preset", values: [0, 1, 2, 3] } },
    { key: "glyphScale", label: "Scale", type: "number", min: 0, max: 100, step: 1, default: 50, unit: "%", section: "Glyphs" },
    { key: "gamma", label: "Gamma", type: "number", min: 0, max: 100, step: 1, default: 50, unit: "%", section: "Glyphs" },
    { key: "phase", label: "Phase", type: "number", min: 0, max: 100, step: 1, default: 0, unit: "%", section: "Glyphs" },
    { key: "mix", label: "Mix", type: "number", min: 0, max: 100, step: 1, default: 100, unit: "%", section: "Glyphs" },
    { key: "colorMode", label: "Color mode", type: "select", options: [{ value: 1, label: "Texture" }, { value: 0, label: "Monochrome" }, { value: 2, label: "Sprite" }], default: 1, section: "Color" },
    { key: "color", label: "Ink", type: "color", alpha: true, default: "#ffffff", section: "Color", visibleWhen: { key: "colorMode", values: [0] } },
    { key: "showBackground", label: "Background", type: "boolean", default: 1, section: "Color" },
    { key: "background", label: "Paper", type: "color", alpha: true, default: "#000000", section: "Color", visibleWhen: { key: "showBackground", values: [1] } },
    { key: "invert", label: "Invert order", type: "boolean", default: 0, section: "Color" },
    { key: "offsetX", label: "Position X", type: "number", min: 0, max: 1, step: 0.01, default: 0.5, section: "Placement" },
    { key: "offsetY", label: "Position Y", type: "number", min: 0, max: 1, step: 0.01, default: 0.5, section: "Placement" },
    { key: "sprite", label: "Sprite", type: "image", default: "", section: "Sprite" },
    { key: "spriteColumns", label: "Sprite columns (0 = auto)", type: "number", min: 0, max: 64, step: 1, default: 0, section: "Sprite" },
    { key: "spriteRows", label: "Sprite rows", type: "number", min: 1, max: 64, step: 1, default: 1, section: "Sprite" },
    { key: "cells", label: "Columns override", type: "number", min: 0, max: 300, step: 1, default: 0, section: "Advanced" },
    { key: "boost", label: "Contrast", type: "number", min: 0.5, max: 2.5, step: 0.01, default: 1, section: "Advanced" },
    ...pointerParams().map(param => ({ ...param, visibleWhen: { key: "renderVersion", values: [3, GLYPH_CALIBRATION_VERSION, GLYPH_SPRITE_VERSION, GLYPH_DETAIL_VERSION, GLYPH_DIRECTIONAL_VERSION, GLYPH_PATTERN_VERSION, GLYPH_RENDER_VERSION] } })),
  ],
  frag: `
${POINTER_GLSL}
// Integrate a small pixel footprint without crossing into another glyph.
// Preserving premultiplied coverage also retains the color of thin sprites.
vec4 glyphTap(vec2 at, vec2 index, vec2 layoutSize, float tilePixels) {
  float border=.5/tilePixels;
  vec4 ink=texture(uSrc,(index+clamp(at,border,1.-border))/layoutSize);
  return vec4(ink.rgb*ink.a,ink.a);
}
vec4 glyphFootprint(vec2 at, vec2 radius, vec2 index, vec2 layoutSize, float tilePixels) {
  vec2 other=radius*vec2(1.,-1.);
  vec4 sum=glyphTap(at+radius,index,layoutSize,tilePixels)+glyphTap(at-radius,index,layoutSize,tilePixels)
          +glyphTap(at+other,index,layoutSize,tilePixels)+glyphTap(at-other,index,layoutSize,tilePixels);
  return vec4(sum.rgb/max(sum.a,.00001),sum.a*.25);
}
vec4 fxMain(vec2 uv) {
  vec4 original = texture(uTex, uv);
  bool modern = u_renderVersion > 1.5;
  bool centered = u_renderVersion > 2.5;
  bool calibrated = u_renderVersion > 3.5;
  float cellSize = modern ? mix(${glyphCellSize(0).toFixed(1)}, ${glyphCellSize(100).toFixed(1)}, u_glyphScale / 100.0) : exp2(mix(1.0, 6.0, u_glyphScale / 100.0));
  float rows = u_cells > 0.5 ? u_cells : (modern ? uSceneResolution.y : uResolution.y) / cellSize;
  vec2 asp = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 offset = vec2(u_offsetX - 0.5, 0.5 - u_offsetY);
  if (centered) offset += vec2(0.5) + (fxPointer() - 0.5) * u_trackMouse;
  vec2 grid = asp * rows;
  if (calibrated) {
    float pitch = u_cells > 0.5 ? uSceneResolution.x / u_cells : cellSize;
    grid = uSceneResolution / pitch;
  }
  vec2 g = (uv - offset) * grid;
  vec2 cell = calibrated ? (floor(g) + 0.5) / grid + offset : (floor(g) + 0.5) / rows / asp + offset;
  vec2 sampleAt = calibrated && uIsolated > 0.5 ? cell : clamp(cell, 0.0, 1.0);
  vec4 source = texture(uTex, sampleAt);
  float brightness = dot(source.rgb, vec3(0.299, 0.587, 0.114)) * u_boost;
  float lum = clamp(brightness, 0.0, 1.0);
  if (centered) lum = clamp(brightness * 6.0 * pow(u_gamma / 100.0, 2.0), 0.0, 1.0);
  else lum = modern ? clamp(lum * pow(10.0, u_gamma / 50.0 - 1.0), 0.0, 1.0) : pow(lum, exp2((50.0 - u_gamma) / 25.0));
  lum = mix(lum, 1.0-lum, u_invert);
  if (calibrated) {
    lum = fract(min(lum, 0.99999) + mod(u_phase, 100.0) / 100.0);
  } else if (u_phase > 0.0) lum = fract(lum + u_phase / 100.0);
  float slots = modern ? 64.0 : 16.0;
  float slot = floor(lum * (slots - 0.001));
  vec2 guv = fract(g);
  float inset = modern ? 0.008 : 0.06;
  float gx = (slot + inset + guv.x * (1.0 - 2.0*inset)) / slots;
  vec4 tile;
  bool filterGlyph = u_renderVersion > 8.5;
  vec2 radius = min(vec2(.25), fwidth(g)*.25);
  vec2 atlasSize = vec2(textureSize(uSrc, 0));
  // Procedural glyphs use a 4096×64 strip. Sprite sheets retain their rows.
  float spriteTile = ${GLYPH_SPRITE_TILE.toFixed(1)};
  if (u_renderVersion >= ${GLYPH_SPRITE_VERSION.toFixed(1)} && atlasSize.x <= spriteTile * 64.0 && min(atlasSize.x, atlasSize.y) >= spriteTile) {
    vec2 layoutSize = atlasSize / spriteTile;
    float frameCount = layoutSize.x * layoutSize.y;
    float level = clamp(dot(source.rgb, vec3(0.2126, 0.7152, 0.0722)) * u_boost * 6.0 * pow(u_gamma / 100.0, 2.0), 0.0, 1.0);
    level = mix(level, 1.0 - level, u_invert);
    float frame = min(floor(level * frameCount), frameCount - 1.0);
    float shift = floor(u_phase / 100.0 * frameCount + 0.5);
    frame = mod(frame + shift, frameCount);
    vec2 cellIndex = vec2(mod(frame, layoutSize.x), layoutSize.y - 1.0 - floor(frame / layoutSize.x));
    vec2 sampleInTile = clamp(guv, vec2(0.5 / spriteTile), vec2(1.0 - 0.5 / spriteTile));
    tile = filterGlyph ? glyphFootprint(guv, radius, cellIndex, layoutSize, spriteTile)
                       : texture(uSrc, (cellIndex + sampleInTile) / layoutSize);
  } else {
    tile = filterGlyph ? glyphFootprint(guv, radius, vec2(slot, 0.), vec2(slots, 1.), atlasSize.y)
                       : texture(uSrc, vec2(gx, guv.y));
  }
  float glyph = tile.a;
  vec3 ink = u_colorMode < 0.5 ? u_color : source.rgb;
  if (u_colorMode > 0.5 && u_colorMode < 1.5 && u_legacy > 0.5) ink *= 1.0 + (1.0-lum)*0.8;
  if (u_colorMode > 1.5) ink = tile.rgb;
  float alpha = mix(glyph, 1.0, u_showBackground) * source.a;
  vec3 color = mix(u_background, ink, u_showBackground > 0.5 ? glyph : 1.0);
  if (calibrated) {
    float inkCoverage = glyph * (u_colorMode < 0.5 ? u_colorAlpha : 1.0);
    float paperCoverage = u_showBackground * u_backgroundAlpha * (1.0 - inkCoverage);
    float coverage = inkCoverage + paperCoverage;
    color = (ink * inkCoverage + u_background * paperCoverage) / max(coverage, 0.00001);
    alpha = coverage * source.a;
  }
  vec4 result = vec4(color, alpha);
  float m = u_mix / 100.0;
  float a = mix(original.a, result.a, m);
  vec3 rgb = mix(original.rgb * original.a, result.rgb * result.a, m);
  return vec4(a > 0.00001 ? rgb / a : vec3(0.0), a);
}
`,
};

const halftone: FxEffectSpec = {
  id: "halftone",
  label: "Halftone",
  category: "effect",
  description: "Print-style dot screening",
  params: [
    { key: "cells", label: "Dots", type: "number", min: 10, max: 200, step: 1, default: 60 },
    { key: "size", label: "Dot size", type: "number", min: 0.2, max: 2, step: 0.01, default: 1 },
    { key: "colorA", label: "Paper", type: "color", default: "#0a0a12" },
    { key: "colorB", label: "Ink", type: "color", default: "#e6f4ec" },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 asp = vec2(uResolution.x / uResolution.y, 1.0);
  vec2 g = uv * asp * u_cells;
  vec2 cell = (floor(g) + 0.5) / u_cells / asp;
  float lum = dot(texture(uTex, cell).rgb, vec3(0.299, 0.587, 0.114));
  float d = length(fract(g) - 0.5);
  float dotOn = 1.0 - smoothstep(sqrt(lum) * 0.5 * u_size - 0.05, sqrt(lum) * 0.5 * u_size, d);
  return vec4(mix(u_colorA, u_colorB, dotOn), texture(uTex, uv).a);
}
`,
};

const scanlines: FxEffectSpec = {
  id: "scanlines",
  label: "Scanlines",
  category: "effect",
  description: "CRT monitor lines with subtle flicker",
  params: [
    { key: "strength", label: "Strength", type: "number", min: 0, max: 1, step: 0.01, default: 0.4 },
    { key: "density", label: "Density", type: "number", min: 0.2, max: 2, step: 0.01, default: 1 },
    { key: "flicker", label: "Flicker", type: "number", min: 0, max: 1, step: 0.01, default: 0.15 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec3 col = texture(uTex, uv).rgb;
  float l = 0.5 + 0.5 * sin(uv.y * uResolution.y * 3.1415926 * u_density);
  col *= 1.0 - u_strength * 0.6 * l;
  col *= 1.0 - u_flicker * 0.08 * (0.5 + 0.5 * sin(uTime * 47.0));
  return vec4(col, texture(uTex, uv).a);
}
`,
};

const adjust: FxEffectSpec = {
  id: "adjust",
  label: "Adjust",
  category: "effect",
  description: "Hue · saturation · brightness · contrast",
  params: [
    { key: "hue", label: "Hue", type: "number", min: -180, max: 180, step: 1, default: 0 },
    { key: "saturation", label: "Saturation", type: "number", min: 0, max: 2, step: 0.01, default: 1 },
    { key: "brightness", label: "Brightness", type: "number", min: -1, max: 1, step: 0.01, default: 0 },
    { key: "contrast", label: "Contrast", type: "number", min: 0, max: 2, step: 0.01, default: 1 },
  ],
  frag: `
vec3 fxHueRotate(vec3 c, float a) {
  const mat3 toYIQ = mat3(0.299, 0.587, 0.114, 0.596, -0.274, -0.322, 0.211, -0.523, 0.312);
  const mat3 toRGB = mat3(1.0, 0.956, 0.621, 1.0, -0.272, -0.647, 1.0, -1.106, 1.703);
  vec3 yiq = c * toYIQ;
  float h = atan(yiq.z, yiq.y) + a;
  float chroma = length(yiq.yz);
  return vec3(yiq.x, chroma * cos(h), chroma * sin(h)) * toRGB;
}
vec4 fxMain(vec2 uv) {
  vec3 col = texture(uTex, uv).rgb;
  col = fxHueRotate(col, radians(u_hue));
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(lum), col, u_saturation);
  col = (col - 0.5) * u_contrast + 0.5 + u_brightness;
  return vec4(col, texture(uTex, uv).a);
}
`,
};

const kaleido: FxEffectSpec = {
  id: "kaleido",
  label: "Kaleidoscope",
  category: "effect",
  description: "Angular mirror segments around the center",
  params: [
    { key: "segments", label: "Segments", type: "number", min: 2, max: 24, step: 1, default: 6 },
    { key: "angle", label: "Angle", type: "number", min: 0, max: 360, step: 1, default: 0 },
    { key: "speed", label: "Spin", type: "number", min: 0, max: 2, step: 0.01, default: 0.1 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv - 0.5;
  float asp = uResolution.x / uResolution.y;
  p.x *= asp;
  float a = atan(p.y, p.x) + radians(u_angle) + uTime * u_speed;
  float r = length(p);
  float seg = 6.2831853 / max(u_segments, 2.0);
  a = abs(mod(a, seg) - seg * 0.5);
  p = vec2(cos(a), sin(a)) * r;
  p.x /= asp;
  return texture(uTex, clamp(p + 0.5, 0.001, 0.999));
}
`,
};

const gradientMap: FxEffectSpec = {
  id: "gradientMap",
  label: "Gradient map",
  category: "effect",
  description: "Remap luminance to a three-stop ramp",
  params: [
    { key: "shadows", label: "Shadows", type: "color", default: "#03060a" },
    { key: "mids", label: "Midtones", type: "color", default: "#b14cff" },
    { key: "highlights", label: "Highlights", type: "color", default: "#39ff88" },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float lum = dot(texture(uTex, uv).rgb, vec3(0.299, 0.587, 0.114));
  vec3 col = lum < 0.5
    ? mix(u_shadows, u_mids, lum * 2.0)
    : mix(u_mids, u_highlights, lum * 2.0 - 1.0);
  return vec4(col, texture(uTex, uv).a);
}
`,
};

const mirror: FxEffectSpec = {
  id: "mirror",
  label: "Mirror",
  category: "effect",
  description: "Reflect one half of the scene onto the other",
  params: [
    { key: "axis", label: "Axis", type: "select", options: [{ value: 0, label: "Vertical fold" }, { value: 1, label: "Horizontal fold" }], default: 0 },
    { key: "position", label: "Position", type: "number", min: 0.05, max: 0.95, step: 0.005, default: 0.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  if (u_axis < 0.5) {
    if (uv.x > u_position) uv.x = 2.0 * u_position - uv.x;
  } else {
    if (uv.y > u_position) uv.y = 2.0 * u_position - uv.y;
  }
  return texture(uTex, clamp(uv, 0.0, 1.0));
}
`,
};

const posterize: FxEffectSpec = {
  id: "posterize",
  label: "Posterize",
  category: "effect",
  description: "Quantized color bands with optional dither",
  params: [
    { key: "levels", label: "Levels", type: "number", min: 2, max: 16, step: 1, default: 5 },
    { key: "dither", label: "Dither", type: "number", min: 0, max: 1, step: 0.01, default: 0.2 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec3 col = texture(uTex, uv).rgb;
  float d = (fxHash21(uv * uResolution) - 0.5) * u_dither / u_levels;
  col = floor((col + d) * u_levels + 0.5) / u_levels;
  return vec4(col, texture(uTex, uv).a);
}
`,
};

// ── Centerpiece generators ───────────────────────────────────

const aurora: FxEffectSpec = {
  id: "aurora",
  label: "Aurora",
  category: "generator",
  description: "Curtains with vertical rays — sharp base, long violet fade",
  params: [
    { key: "colorA", label: "Base (green)", type: "color", default: "#2aff8f" },
    { key: "colorB", label: "Tip (violet)", type: "color", default: "#8f4cff" },
    { key: "intensity", label: "Intensity", type: "number", min: 0, max: 2, step: 0.01, default: 1 },
    { key: "spread", label: "Height", type: "number", min: 0.1, max: 1, step: 0.01, default: 0.55 },
    { key: "rays", label: "Ray detail", type: "number", min: 0, max: 1, step: 0.01, default: 0.7 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.35 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec3 col = vec3(0.0);
  float t = uTime * u_speed;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float seed = fi * 17.3;
    // Curtain sheet: x wanders slowly so the whole sheet folds.
    float x = uv.x + fxFbmS(vec2(uv.x * 1.4 + seed, t * 0.22 + seed)) * 0.4 - 0.2;
    // Vertical rays: 1D noise in x only — columns of light, shimmering.
    float rays = fxFbmS(vec2(x * (6.0 + u_rays * 10.0) + seed * 7.0, t * (0.6 + fi * 0.15)));
    rays = pow(rays, 2.2 - u_rays);
    // Lower edge wanders; envelope = sharp bottom, long fade upward.
    float base = 0.24 + fi * 0.08 + 0.16 * fxSimplex(vec2(x * 1.6 + seed, t * 0.3));
    float h = (uv.y - base) / max(u_spread, 0.1);
    float env = exp(-h * 2.2) * smoothstep(-0.04, 0.05, h);
    float glow = rays * env * (1.0 - fi * 0.22);
    vec3 c = mix(u_colorA, u_colorB, clamp(h * 1.1, 0.0, 1.0));
    col += c * glow * u_intensity;
  }
  // Faint diffuse haze so curtains sit in atmosphere, not on black.
  col += u_colorA * 0.03 * u_intensity * smoothstep(0.0, 0.6, uv.y);
  float a = clamp(max(col.r, max(col.g, col.b)) * 1.4, 0.0, 1.0);
  return vec4(col, a);
}
`,
};

const nebula: FxEffectSpec = {
  id: "nebula",
  label: "Nebula",
  category: "generator",
  description: "Astro clouds — double domain warp, ridged filaments, stars",
  params: [
    { key: "colorA", label: "Deep space", type: "color", default: "#05010f" },
    { key: "colorB", label: "Cloud", type: "color", default: "#7a2fbf" },
    { key: "colorC", label: "Hot core", type: "color", default: "#ff7ad9" },
    { key: "scale", label: "Scale", type: "number", min: 0.5, max: 8, step: 0.1, default: 2.4 },
    { key: "warp", label: "Warp", type: "number", min: 0, max: 4, step: 0.05, default: 1.8 },
    { key: "density", label: "Density", type: "number", min: 0, max: 1, step: 0.01, default: 0.55 },
    { key: "stars", label: "Stars", type: "number", min: 0, max: 1, step: 0.01, default: 0.5 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.25 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p0 = uv - 0.5;
  p0.x *= uResolution.x / uResolution.y;
  vec2 p = p0 * u_scale;
  float t = uTime * u_speed;

  // Double domain warp — the flow that makes clouds read as gas, not noise.
  vec2 q = vec2(fxFbmS(p + vec2(0.0, t * 0.10)), fxFbmS(p + vec2(5.2, 1.3) - t * 0.08));
  vec2 r = vec2(
    fxFbmS(p + q * u_warp + vec2(1.7, 9.2) + t * 0.12),
    fxFbmS(p + q * u_warp + vec2(8.3, 2.8) - t * 0.10)
  );
  float clouds = fxFbmS(p + r * u_warp);
  float fil = fxRidge(p * 1.7 + r * u_warp * 0.8);

  // Density shaping: soft threshold keeps true blacks between clouds.
  float d = smoothstep(0.42 - u_density * 0.3, 0.9, clouds);
  float core = pow(clamp(clouds * 1.15, 0.0, 1.0), 5.0);

  vec3 col = u_colorA;
  col = mix(col, u_colorB, d);
  col += u_colorC * pow(fil, 3.5) * (0.25 + 0.75 * d);   // glowing filaments inside clouds
  col += u_colorC * core * 0.55;                          // hot core bloom
  col = mix(col, col * col * 1.6 + col * 0.25, 0.35);    // gentle filmic-ish curve

  // Two star layers behind the gas — dimmed where clouds are dense.
  float starVis = (1.0 - d * 0.85) * u_stars;
  for (int i = 0; i < 2; i++) {
    float fi = float(i) + 1.0;
    vec2 sp = (p0 + 0.5) * (140.0 * fi);
    vec2 id = floor(sp);
    vec2 gv = fract(sp) - 0.5;
    float h = fxHash21(id + fi * 31.7);
    if (h > 0.978) {
      vec2 off = vec2(fxHash21(id + 1.3), fxHash21(id + 2.7)) - 0.5;
      float sd = length(gv - off * 0.7);
      float tw = 0.7 + 0.3 * sin(uTime * (0.5 + h * 3.0) + h * 40.0);
      col += vec3(0.9, 0.95, 1.0) * exp(-sd * sd * 300.0) * tw * starVis / fi;
    }
  }
  return vec4(col, 1.0);
}
`,
};

const plasma: FxEffectSpec = {
  id: "plasma",
  label: "Plasma",
  category: "generator",
  description: "Retro demo-scene interference waves",
  params: [
    { key: "colorA", label: "Color A", type: "color", default: "#ff3ea5" },
    { key: "colorB", label: "Color B", type: "color", default: "#00e0ff" },
    { key: "scale", label: "Scale", type: "number", min: 0.5, max: 6, step: 0.1, default: 1.6 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float t = uTime * u_speed;
  float v = sin((uv.x + t * 0.30) * u_scale * 6.2831853);
  v += sin((uv.y + t * 0.24) * u_scale * 5.0);
  v += sin((uv.x + uv.y) * u_scale * 4.0 + t * 2.0);
  v += sin(length(uv - 0.5) * u_scale * 8.0 - t * 3.0);
  v *= 0.25;
  vec3 col = mix(u_colorA, u_colorB, 0.5 + 0.5 * sin(v * 3.1415926 + t * 0.4));
  return vec4(col, 1.0);
}
`,
};

const beam: FxEffectSpec = {
  id: "beam",
  label: "Beam",
  category: "generator",
  description: "A glowing light beam with pulse",
  params: [
    { key: "color", label: "Color", type: "color", default: "#00e0ff" },
    { key: "x", label: "X", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "y", label: "Y", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "angle", label: "Angle", type: "number", min: -180, max: 180, step: 1, default: 0 },
    { key: "width", label: "Width", type: "number", min: 0.05, max: 2, step: 0.01, default: 0.5 },
    { key: "intensity", label: "Intensity", type: "number", min: 0, max: 3, step: 0.01, default: 1.2 },
    { key: "pulse", label: "Pulse", type: "number", min: 0, max: 1, step: 0.01, default: 0.3 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 3, step: 0.01, default: 1 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv - vec2(u_x, u_y);
  p.x *= uResolution.x / uResolution.y;
  p = fxRotate2(radians(u_angle)) * p;
  float pulse = 1.0 + u_pulse * 0.5 * sin(uTime * u_speed * 3.0);
  float d = abs(p.y);
  float core = exp(-d * d / (u_width * u_width * 0.002));
  float halo = exp(-d / (u_width * 0.15));
  vec3 col = u_color * (core * 1.2 + halo * 0.45) * pulse * u_intensity;
  return vec4(col, clamp(core + halo * 0.6, 0.0, 1.0));
}
`,
};

const wisps: FxEffectSpec = {
  id: "wisps",
  label: "Wisps",
  category: "generator",
  description: "Drifting smoke tendrils",
  params: [
    { key: "color", label: "Color", type: "color", default: "#9ab0a8" },
    { key: "scale", label: "Scale", type: "number", min: 0.5, max: 4, step: 0.05, default: 1.4 },
    { key: "intensity", label: "Intensity", type: "number", min: 0, max: 2, step: 0.01, default: 0.9 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec3 col = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    vec2 p = uv;
    p.y += sin(p.x * 3.0 + uTime * u_speed * (0.4 + fi * 0.13) + fi * 2.1) * 0.15;
    float n = fxFbmS(p * vec2(2.0, 6.0) * u_scale + vec2(fi * 13.7, uTime * u_speed * 0.35));
    float band = exp(-abs(uv.y - (0.2 + fi * 0.2)) * 7.0);
    col += u_color * n * n * band * u_intensity * 0.7;
  }
  float a = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  return vec4(col, a);
}
`,
};

const starfield: FxEffectSpec = {
  id: "starfield",
  label: "Starfield",
  category: "generator",
  description: "Parallax stars with twinkle",
  params: [
    { key: "color", label: "Color", type: "color", default: "#e6f4ec" },
    { key: "density", label: "Density", type: "number", min: 0.2, max: 3, step: 0.05, default: 1 },
    { key: "twinkle", label: "Twinkle", type: "number", min: 0, max: 2, step: 0.01, default: 0.8 },
    { key: "speed", label: "Drift", type: "number", min: 0, max: 2, step: 0.01, default: 0.15 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec3 col = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i) + 1.0;
    vec2 p = uv * u_density * fi * 18.0 + vec2(uTime * u_speed * fi * 0.8, 0.0);
    vec2 id = floor(p);
    vec2 gv = fract(p) - 0.5;
    float h = fxHash21(id);
    if (h > 0.93) {
      vec2 off = vec2(fxHash21(id + 1.3), fxHash21(id + 2.7)) - 0.5;
      float d = length(gv - off * 0.8);
      float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 5.0) * u_twinkle * 4.0 + h * 40.0);
      col += u_color * exp(-d * d * 160.0) * tw / fi;
    }
  }
  float a = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
  return vec4(col, a);
}
`,
};

const recursiveGrid: FxEffectSpec = {
  id: "recursiveGrid",
  label: "Recursive grid",
  category: "generator",
  description: "Infinitely zooming nested grid lines",
  params: [
    { key: "color", label: "Lines", type: "color", default: "#00e0ff" },
    { key: "scale", label: "Scale", type: "number", min: 0.5, max: 6, step: 0.1, default: 1.5 },
    { key: "thickness", label: "Thickness", type: "number", min: 0.1, max: 1, step: 0.01, default: 0.35 },
    { key: "intensity", label: "Intensity", type: "number", min: 0, max: 2, step: 0.01, default: 0.9 },
    { key: "speed", label: "Zoom", type: "number", min: -2, max: 2, step: 0.01, default: 0.4 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv - 0.5;
  p.x *= uResolution.x / uResolution.y;
  float z = fract(uTime * u_speed * 0.3);
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 6; i++) {
    float lv = float(i) - z;
    float s = exp2(lv) * u_scale;
    vec2 g = abs(fract(p * s + 0.5) - 0.5);
    float line = 1.0 - smoothstep(0.0, u_thickness * 0.06, min(g.x, g.y));
    float fade = sin(3.1415926 * clamp((lv + 1.0) / 6.0, 0.0, 1.0));
    col += u_color * line * fade * u_intensity * 0.6;
    alpha = max(alpha, line * fade);
  }
  return vec4(col, clamp(alpha * u_intensity, 0.0, 1.0));
}
`,
};

const metaballs: FxEffectSpec = {
  id: "metaballs",
  label: "Metaballs",
  category: "generator",
  description: "Gooey blobs — one follows the mouse",
  params: [
    { key: "colorA", label: "Core", type: "color", default: "#ff3ea5" },
    { key: "colorB", label: "Edge", type: "color", default: "#b14cff" },
    { key: "size", label: "Size", type: "number", min: 0.2, max: 3, step: 0.01, default: 1 },
    { key: "soft", label: "Softness", type: "number", min: 0, max: 1, step: 0.01, default: 0.25 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.6 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float asp = uResolution.x / uResolution.y;
  float f = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    vec2 c = i == 5
      ? uMouse
      : 0.5 + 0.36 * vec2(
          sin(uTime * u_speed * (0.4 + fi * 0.11) + fi * 2.4),
          cos(uTime * u_speed * (0.5 + fi * 0.09) + fi * 1.7)
        );
    vec2 d = uv - c;
    d.x *= asp;
    f += u_size * 0.004 / max(dot(d, d), 0.0001);
  }
  float m = smoothstep(1.0, 1.0 + u_soft + 0.02, f);
  vec3 col = mix(u_colorB, u_colorA, clamp(f * 0.3, 0.0, 1.0));
  // Bright meniscus at the goo boundary — sells the surface tension.
  float edge = smoothstep(0.92, 1.02, f) - smoothstep(1.05, 1.5 + u_soft, f);
  col += u_colorB * edge * 0.8;
  return vec4(col, m);
}
`,
};

const sdfShape: FxEffectSpec = {
  id: "sdfShape",
  label: "3D shape",
  category: "generator",
  description: "Raymarched sphere / box / torus with noisy surface",
  params: [
    { key: "shape", label: "Shape", type: "select", options: [{ value: 0, label: "Sphere" }, { value: 1, label: "Box" }, { value: 2, label: "Torus" }], default: 0 },
    { key: "colorA", label: "Surface", type: "color", default: "#00e0ff" },
    { key: "colorB", label: "Rim", type: "color", default: "#ff3ea5" },
    { key: "distort", label: "Distort", type: "number", min: 0, max: 1, step: 0.01, default: 0.15 },
    { key: "zoom", label: "Size", type: "number", min: 0.4, max: 2.5, step: 0.01, default: 1 },
    { key: "speed", label: "Spin", type: "number", min: 0, max: 2, step: 0.01, default: 0.4 },
  ],
  frag: `
float fxSdMap(vec3 p) {
  float t = uTime * u_speed;
  float cy = cos(t), sy = sin(t);
  p.xz = mat2(cy, -sy, sy, cy) * p.xz;
  p.yz = mat2(0.9272, -0.3746, 0.3746, 0.9272) * p.yz;
  float d;
  if (u_shape < 0.5) {
    d = length(p) - 0.62;
  } else if (u_shape < 1.5) {
    vec3 q = abs(p) - vec3(0.46);
    d = length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
  } else {
    vec2 q = vec2(length(p.xz) - 0.5, p.y);
    d = length(q) - 0.2;
  }
  d += (fxFbm(p.xy * 3.0 + p.z * 2.0 + uTime * u_speed * 0.6) - 0.5) * u_distort * 0.35;
  return d;
}
vec4 fxMain(vec2 uv) {
  vec2 p = (uv - 0.5) * 2.0;
  p.x *= uResolution.x / uResolution.y;
  vec3 ro = vec3(0.0, 0.0, -2.2 / u_zoom);
  vec3 rd = normalize(vec3(p, 1.6));
  float t = 0.0;
  float d = 1e9;
  for (int i = 0; i < 48; i++) {
    d = fxSdMap(ro + rd * t);
    if (d < 0.002 || t > 6.0) break;
    t += d * 0.85;
  }
  if (d >= 0.002) return vec4(0.0);
  vec3 pos = ro + rd * t;
  vec2 e = vec2(0.004, 0.0);
  vec3 n = normalize(vec3(
    fxSdMap(pos + e.xyy) - fxSdMap(pos - e.xyy),
    fxSdMap(pos + e.yxy) - fxSdMap(pos - e.yxy),
    fxSdMap(pos + e.yyx) - fxSdMap(pos - e.yyx)
  ));
  float diff = clamp(dot(n, normalize(vec3(0.6, 0.8, -0.5))), 0.0, 1.0);
  float rim = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 2.5);
  vec3 col = u_colorA * (0.25 + diff * 0.85) + u_colorB * rim * 1.2;
  return vec4(col, 1.0);
}
`,
};

const caustics: FxEffectSpec = {
  id: "caustics",
  label: "Caustics",
  category: "generator",
  description: "Underwater light patterns",
  params: [
    { key: "colorA", label: "Light", type: "color", default: "#00e0ff" },
    { key: "colorB", label: "Water", type: "color", default: "#03202e" },
    { key: "scale", label: "Scale", type: "number", min: 0.5, max: 6, step: 0.1, default: 2 },
    { key: "intensity", label: "Intensity", type: "number", min: 0, max: 3, step: 0.01, default: 1.2 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv * u_scale * 4.0;
  p.x *= uResolution.x / uResolution.y;
  float c = 0.0;
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    vec2 q = p + vec2(
      fxFbmS(p * 0.8 + uTime * u_speed * 0.30 + fi * 3.1),
      fxFbmS(p * 0.8 + vec2(3.1, 7.7) - uTime * u_speed * 0.24 + fi * 1.7)
    ) * 1.6;
    float n = fxNoise2(q);
    c += pow(n, 4.0);
  }
  vec3 col = u_colorB + u_colorA * c * u_intensity * 0.9;
  return vec4(col, 1.0);
}
`,
};

// ── Mouse effects — uMouse + uMouseSpeed driven ─────────────────────

const mouseGlow: FxEffectSpec = {
  id: "mouseGlow",
  label: "Cursor glow",
  category: "generator",
  description: "A light that follows the cursor — flares when you move fast",
  params: [
    { key: "color", label: "Color", type: "color", default: "#00e0ff" },
    { key: "size", label: "Size", type: "number", min: 0.05, max: 1.5, step: 0.01, default: 0.35 },
    { key: "intensity", label: "Intensity", type: "number", min: 0, max: 3, step: 0.01, default: 1 },
    { key: "reactive", label: "Speed flare", type: "number", min: 0, max: 1, step: 0.01, default: 0.6 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv - uMouse;
  p.x *= uResolution.x / uResolution.y;
  float d = length(p);
  float core = exp(-d * d / (u_size * u_size * 0.02));
  float halo = exp(-d / (u_size * 0.35));
  float boost = 1.0 + uMouseSpeed * u_reactive * 2.5;
  vec3 col = u_color * (core + halo * 0.4) * u_intensity * boost;
  return vec4(col, clamp(core + halo * 0.5, 0.0, 1.0));
}
`,
};

const spotlight: FxEffectSpec = {
  id: "spotlight",
  label: "Point Light",
  category: "effect",
  description: "A movable point source with ambient fill, tinted falloff and surface glints.",
  params: [
    { key: "radius", label: "Radius", type: "number", min: 0.05, max: 1, step: 0.005, default: 0.3 },
    { key: "softness", label: "Softness", type: "number", min: 0.01, max: 0.8, step: 0.01, default: 0.2 },
    { key: "dim", label: "Darkness", type: "number", min: 0, max: 1, step: 0.01, default: 0.85 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv - uMouse;
  p.x *= uResolution.x / uResolution.y;
  float lit = smoothstep(u_radius, u_radius - u_softness - 0.001, length(p));
  vec3 col = texture(uTex, uv).rgb;
  return vec4(col * mix(1.0 - u_dim, 1.0, lit), 1.0);
}
`,
};

const lens: FxEffectSpec = {
  id: "lens",
  label: "Lens",
  category: "effect",
  description: "Magnifying glass at the cursor, with chromatic fringe",
  params: [
    { key: "radius", label: "Radius", type: "number", min: 0.05, max: 0.8, step: 0.005, default: 0.25 },
    { key: "strength", label: "Magnify", type: "number", min: -1, max: 1, step: 0.01, default: 0.5 },
    { key: "fringe", label: "Fringe", type: "number", min: 0, max: 1, step: 0.01, default: 0.3 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float asp = uResolution.x / uResolution.y;
  vec2 p = uv - uMouse;
  p.x *= asp;
  float d = length(p);
  float k = smoothstep(u_radius, 0.0, d) * u_strength * 0.6;
  vec2 q = uv - (uv - uMouse) * k;
  float ca = k * u_fringe * 0.03;
  vec2 dir = d > 0.0001 ? (uv - uMouse) / max(d, 0.0001) : vec2(0.0);
  vec3 col = vec3(
    texture(uTex, q + dir * ca).r,
    texture(uTex, q).g,
    texture(uTex, q - dir * ca).b
  );
  float rim = smoothstep(u_radius * 0.85, u_radius, d) * (1.0 - smoothstep(u_radius, u_radius * 1.06, d));
  col *= 1.0 - rim * 0.3;
  return vec4(col, 1.0);
}
`,
};

const repel: FxEffectSpec = {
  id: "repel",
  label: "Repel",
  category: "effect",
  description: "Pixels flee the cursor — negative strength attracts",
  params: [
    { key: "radius", label: "Radius", type: "number", min: 0.05, max: 1, step: 0.005, default: 0.3 },
    { key: "strength", label: "Strength", type: "number", min: -1, max: 1, step: 0.01, default: 0.5 },
    { key: "reactive", label: "Speed boost", type: "number", min: 0, max: 1, step: 0.01, default: 0.4 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float asp = uResolution.x / uResolution.y;
  vec2 p = uv - uMouse;
  p.x *= asp;
  float d = length(p);
  float amp = u_strength * (1.0 + uMouseSpeed * u_reactive * 2.0);
  float f = amp * 0.15 * exp(-d * d / (u_radius * u_radius * 0.5));
  vec2 dir = d > 0.0001 ? p / d : vec2(0.0);
  dir.x /= asp;
  return texture(uTex, clamp(uv - dir * f, 0.0, 1.0));
}
`,
};

const mouseLiquid: FxEffectSpec = {
  id: "mouseLiquid",
  label: "Liquid cursor",
  category: "effect",
  description: "The image melts where the cursor moves — speed-reactive",
  params: [
    { key: "radius", label: "Radius", type: "number", min: 0.05, max: 1, step: 0.005, default: 0.35 },
    { key: "scale", label: "Detail", type: "number", min: 1, max: 16, step: 0.1, default: 6 },
    { key: "strength", label: "Strength", type: "number", min: 0, max: 1, step: 0.01, default: 0.5 },
    { key: "reactive", label: "Speed drive", type: "number", min: 0, max: 1, step: 0.01, default: 0.7 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv - uMouse;
  p.x *= uResolution.x / uResolution.y;
  float prox = exp(-dot(p, p) / (u_radius * u_radius * 0.6));
  float amp = u_strength * prox * (0.25 + uMouseSpeed * u_reactive * 2.5);
  vec2 n = vec2(
    fxFbmS(uv * u_scale + uTime * 0.7),
    fxFbmS(uv * u_scale + 7.3 - uTime * 0.6)
  ) - 0.5;
  return texture(uTex, clamp(uv + n * amp * 0.3, 0.0, 1.0));
}
`,
};

const vhs: FxEffectSpec = {
  id: "vhs",
  label: "VHS glitch",
  category: "effect",
  description: "Tape damage — line jitter, band tears, chroma bleed, static",
  params: [
    { key: "glitch", label: "Glitch", type: "number", min: 0, max: 1, step: 0.01, default: 0.4 },
    { key: "noise", label: "Static", type: "number", min: 0, max: 1, step: 0.01, default: 0.5 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 1 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float t = uTime * u_speed;
  float line = floor(uv.y * uResolution.y / 3.0);
  float band = step(0.985 - u_glitch * 0.05, fxHash21(vec2(floor(uv.y * 16.0), floor(t * 8.0))));
  float jitter = (fxHash21(vec2(line, floor(t * 24.0))) - 0.5) * 0.012 * u_glitch + band * 0.06 * u_glitch;
  vec2 q = vec2(uv.x + jitter, uv.y);
  float ca = 0.002 * (1.0 + u_glitch * 3.0);
  vec3 col = vec3(
    texture(uTex, q + vec2(ca, 0.0)).r,
    texture(uTex, q).g,
    texture(uTex, q - vec2(ca, 0.0)).b
  );
  col *= 0.92 + 0.08 * sin(uv.y * uResolution.y * 3.1415926);
  col += (fxHash21(uv * uResolution + fract(t) * 100.0) - 0.5) * 0.12 * u_noise;
  col += band * 0.08;
  return vec4(col, 1.0);
}
`,
};

const shimmer: FxEffectSpec = {
  id: "shimmer",
  label: "Heat shimmer",
  category: "effect",
  description: "Rising heat-haze distortion",
  params: [
    { key: "scale", label: "Scale", type: "number", min: 0.5, max: 6, step: 0.1, default: 2 },
    { key: "strength", label: "Strength", type: "number", min: 0, max: 1, step: 0.01, default: 0.35 },
    { key: "speed", label: "Rise", type: "number", min: 0, max: 3, step: 0.01, default: 1 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float n = fxFbmS(vec2(uv.x * u_scale * 6.0, uv.y * u_scale * 3.0 - uTime * u_speed * 1.2));
  float m = (n - 0.5) * u_strength * 0.02;
  return texture(uTex, clamp(uv + vec2(m, m * 0.4), 0.0, 1.0));
}
`,
};

const edgeGlow: FxEffectSpec = {
  id: "edgeGlow",
  label: "Neon edges",
  category: "effect",
  description: "Glowing outline of everything below (sobel)",
  params: [
    { key: "color", label: "Glow", type: "color", default: "#39ff88" },
    { key: "gain", label: "Gain", type: "number", min: 1, max: 20, step: 0.1, default: 6 },
    { key: "thickness", label: "Thickness", type: "number", min: 0.5, max: 4, step: 0.1, default: 1 },
    { key: "keep", label: "Keep image", type: "number", min: 0, max: 1, step: 0.01, default: 0.35 },
  ],
  frag: `
float fxLumAt(vec2 q) {
  return dot(texture(uTex, q).rgb, vec3(0.299, 0.587, 0.114));
}
vec4 fxMain(vec2 uv) {
  vec2 px = u_thickness / uResolution;
  float gx = fxLumAt(uv + vec2(px.x, 0.0)) - fxLumAt(uv - vec2(px.x, 0.0));
  float gy = fxLumAt(uv + vec2(0.0, px.y)) - fxLumAt(uv - vec2(0.0, px.y));
  float e = clamp(length(vec2(gx, gy)) * u_gain, 0.0, 1.0);
  vec3 col = texture(uTex, uv).rgb * u_keep + u_color * e;
  return vec4(col, 1.0);
}
`,
};

// ── Finale pack ────────────────────────────────────────────────

const lightning: FxEffectSpec = {
  id: "lightning",
  label: "Lightning",
  category: "generator",
  description: "Jagged bolt with flicker — aim it with X",
  params: [
    { key: "color", label: "Color", type: "color", default: "#b9e2ff" },
    { key: "x", label: "X", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "wander", label: "Wander", type: "number", min: 0, max: 1, step: 0.01, default: 0.35 },
    { key: "jag", label: "Jaggedness", type: "number", min: 0.5, max: 8, step: 0.1, default: 3 },
    { key: "thickness", label: "Thickness", type: "number", min: 0.2, max: 3, step: 0.01, default: 1 },
    { key: "intensity", label: "Intensity", type: "number", min: 0, max: 3, step: 0.01, default: 1.2 },
    { key: "speed", label: "Strike rate", type: "number", min: 0, max: 3, step: 0.01, default: 1 },
  ],
  frag: `
float fxBolt(vec2 uv, float seed, float t) {
  float x = u_x + (fxFbmS(vec2(uv.y * u_jag * 4.0 + seed, t * 13.7 + seed)) - 0.5) * u_wander;
  float d = abs(uv.x - x);
  float core = exp(-d * 700.0 / u_thickness);
  float halo = exp(-d * 60.0 / u_thickness) * 0.35;
  return core + halo;
}
vec4 fxMain(vec2 uv) {
  float t = floor(uTime * u_speed * 6.0);
  float flicker = 0.35 + 0.65 * step(0.45, fxHash21(vec2(t, 7.0)));
  float b = fxBolt(uv, 0.0, t);
  b += fxBolt(uv, 41.7, t + 13.0) * 0.45 * step(0.7, fxHash21(vec2(t, 3.0)));
  vec3 col = (u_color * b + vec3(1.0) * b * b * 0.6) * u_intensity * flicker;
  return vec4(col, clamp(b * flicker, 0.0, 1.0));
}
`,
};

const tunnel: FxEffectSpec = {
  id: "tunnel",
  label: "Warp tunnel",
  category: "generator",
  description: "Flying down an endless neon tube",
  params: [
    { key: "colorA", label: "Rings", type: "color", default: "#00e0ff" },
    { key: "colorB", label: "Walls", type: "color", default: "#1a0533" },
    { key: "rings", label: "Rings", type: "number", min: 1, max: 20, step: 0.5, default: 6 },
    { key: "spokes", label: "Spokes", type: "number", min: 0, max: 24, step: 1, default: 8 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 3, step: 0.01, default: 1 },
    { key: "spin", label: "Spin", type: "number", min: -2, max: 2, step: 0.01, default: 0.3 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = (uv - 0.5) * 2.0;
  p.x *= uResolution.x / uResolution.y;
  p -= (uMouse - 0.5) * 0.4;
  float r = length(p);
  float a = atan(p.y, p.x);
  float z = 0.25 / max(r, 0.02) + uTime * u_speed;
  float ring = smoothstep(0.35, 0.5, abs(fract(z * u_rings * 0.3) - 0.5));
  float spoke = u_spokes < 0.5 ? 1.0 : 0.55 + 0.45 * sin(a * u_spokes + uTime * u_spin * 3.0 + z * 0.5);
  float depth = smoothstep(0.0, 0.5, r);
  vec3 col = mix(u_colorB, u_colorA, ring) * spoke * depth;
  col += u_colorA * exp(-r * 6.0) * 0.4;
  return vec4(col, 1.0);
}
`,
};

const voronoi: FxEffectSpec = {
  id: "voronoi",
  label: "Voronoi cells",
  category: "generator",
  description: "Living cellular tiles with glowing borders",
  params: [
    { key: "colorA", label: "Cell", type: "color", default: "#0a1015" },
    { key: "colorB", label: "Center", type: "color", default: "#123a4a" },
    { key: "line", label: "Border glow", type: "color", default: "#00e0ff" },
    { key: "scale", label: "Scale", type: "number", min: 1, max: 16, step: 0.1, default: 5 },
    { key: "width", label: "Border width", type: "number", min: 0.01, max: 0.3, step: 0.005, default: 0.06 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 2, step: 0.01, default: 0.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv * u_scale;
  p.x *= uResolution.x / uResolution.y;
  vec2 i = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec2 n = vec2(float(x), float(y));
    vec2 o = vec2(fxHash21(i + n), fxHash21(i + n + 31.3));
    o = 0.5 + 0.42 * sin(uTime * u_speed + 6.2831853 * o);
    float d = length(n + o - f);
    if (d < f1) { f2 = f1; f1 = d; }
    else if (d < f2) { f2 = d; }
  }
  float border = 1.0 - smoothstep(0.0, u_width * 2.0, f2 - f1);
  vec3 col = mix(u_colorB, u_colorA, smoothstep(0.0, 0.9, f1));
  col = mix(col, u_line, border);
  return vec4(col, 1.0);
}
`,
};

const sunGrid: FxEffectSpec = {
  id: "sunGrid",
  label: "Synthwave sun",
  category: "generator",
  description: "Striped sunset over a scrolling laser grid",
  params: [
    { key: "sunA", label: "Sun top", type: "color", default: "#ffd23e" },
    { key: "sunB", label: "Sun bottom", type: "color", default: "#ff3ea5" },
    { key: "gridColor", label: "Grid", type: "color", default: "#ff3ea5" },
    { key: "sky", label: "Sky", type: "color", default: "#12042e" },
    { key: "horizon", label: "Horizon", type: "number", min: 0.2, max: 0.7, step: 0.005, default: 0.42 },
    { key: "sunSize", label: "Sun size", type: "number", min: 0.1, max: 0.5, step: 0.005, default: 0.26 },
    { key: "speed", label: "Grid speed", type: "number", min: 0, max: 3, step: 0.01, default: 1 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float asp = uResolution.x / uResolution.y;
  vec3 col = u_sky * (0.7 + 0.6 * uv.y);
  if (uv.y > u_horizon) {
    vec2 sp = vec2((uv.x - 0.5) * asp, uv.y - u_horizon - u_sunSize * 0.85);
    float d = length(sp);
    float stripe = smoothstep(0.35, 0.65, 0.5 + 0.5 * sin((uv.y - u_horizon) * 160.0));
    float cutoff = smoothstep(u_sunSize * 0.45, 0.0, uv.y - u_horizon);
    float disc = smoothstep(u_sunSize, u_sunSize - 0.008, d) * max(stripe, 1.0 - cutoff);
    vec3 sun = mix(u_sunB, u_sunA, clamp((sp.y / u_sunSize) * 0.5 + 0.5, 0.0, 1.0));
    col = mix(col, sun, disc);
    col += sun * exp(-d * 5.0) * 0.35;
  } else {
    float py = max(u_horizon - uv.y, 0.001);
    float z = 0.03 / py;
    float gx = abs(fract((uv.x - 0.5) * z * 6.0 + 0.5) - 0.5);
    float gy = abs(fract(z + uTime * u_speed * 0.5) - 0.5);
    float lw = 0.04 + py * 0.12;
    float line = max(smoothstep(lw, 0.0, gx), smoothstep(lw, 0.0, gy));
    float fade = smoothstep(0.0, 0.12, py);
    col = mix(col * 0.25, u_gridColor, line * fade * 0.9);
    col += u_gridColor * 0.12 * (1.0 - fade);
  }
  return vec4(col, 1.0);
}
`,
};

const fire: FxEffectSpec = {
  id: "fire",
  label: "Fire",
  category: "generator",
  description: "Rising flames with a hot ember core",
  params: [
    { key: "tint", label: "Tint", type: "color", default: "#ff8c1a" },
    { key: "height", label: "Height", type: "number", min: 0.2, max: 1.5, step: 0.01, default: 0.7 },
    { key: "scale", label: "Detail", type: "number", min: 0.5, max: 5, step: 0.1, default: 1.8 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 3, step: 0.01, default: 1.2 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float n = fxFbmS(vec2(uv.x * u_scale * 4.0, uv.y * u_scale * 2.5 - uTime * u_speed * 1.6));
  n = n * 0.75 + 0.25 * fxRidge(vec2(uv.x * u_scale * 7.0, uv.y * u_scale * 4.0 - uTime * u_speed * 2.2));
  float f = clamp((n * 1.5 - uv.y / u_height) * 1.7, 0.0, 1.0);
  vec3 ramp = vec3(f * 1.7, f * f * 1.5, f * f * f * 1.1);
  vec3 col = ramp * (u_tint / max(max(u_tint.r, u_tint.g), max(u_tint.b, 0.01)));
  return vec4(col, smoothstep(0.03, 0.35, f));
}
`,
};

const bokeh: FxEffectSpec = {
  id: "bokeh",
  label: "Bokeh",
  category: "generator",
  description: "Dreamy out-of-focus light discs drifting by",
  params: [
    { key: "color", label: "Tint", type: "color", default: "#ffd9a0" },
    { key: "size", label: "Size", type: "number", min: 0.2, max: 2, step: 0.01, default: 1 },
    { key: "density", label: "Density", type: "number", min: 0.3, max: 3, step: 0.05, default: 1 },
    { key: "speed", label: "Drift", type: "number", min: 0, max: 2, step: 0.01, default: 0.3 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float asp = uResolution.x / uResolution.y;
  vec3 col = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i) + 1.0;
    vec2 p = uv * vec2(asp, 1.0) * u_density * (2.0 + fi) + vec2(uTime * u_speed * (0.12 * fi), fi * 9.7);
    vec2 id = floor(p);
    vec2 gv = fract(p) - 0.5;
    float h = fxHash21(id);
    if (h > 0.55) {
      vec2 off = (vec2(fxHash21(id + 1.3), fxHash21(id + 2.7)) - 0.5) * 0.6;
      float r = (0.12 + 0.22 * fxHash21(id + 5.1)) * u_size;
      float d = length(gv - off);
      float disc = smoothstep(r, r * 0.75, d);
      float ring = smoothstep(r, r * 0.92, d) - smoothstep(r * 0.92, r * 0.8, d);
      float tw = 0.5 + 0.5 * sin(uTime * (0.4 + h) + h * 30.0);
      col += u_color * (disc * 0.22 + ring * 0.25) * tw / fi;
    }
  }
  float a = clamp(max(col.r, max(col.g, col.b)) * 1.8, 0.0, 1.0);
  return vec4(col, a);
}
`,
};

const rainGlass: FxEffectSpec = {
  id: "rainGlass",
  label: "Rain on glass",
  category: "effect",
  description: "Wobbling droplets refract everything below",
  params: [
    { key: "scale", label: "Drop size", type: "number", min: 0.5, max: 4, step: 0.05, default: 1.5 },
    { key: "refract", label: "Refraction", type: "number", min: 0, max: 1, step: 0.01, default: 0.5 },
    { key: "amount", label: "Coverage", type: "number", min: 0, max: 1, step: 0.01, default: 0.5 },
    { key: "speed", label: "Wobble", type: "number", min: 0, max: 2, step: 0.01, default: 0.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 g = uv * vec2(10.0, 14.0) / u_scale;
  g.x *= uResolution.x / uResolution.y;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float h = fxHash21(id);
  vec2 c = vec2(0.3 + 0.4 * fxHash21(id + 1.7), 0.3 + 0.4 * fxHash21(id + 3.1));
  c += 0.05 * sin(uTime * u_speed * 2.0 + h * 20.0);
  float r = 0.1 + 0.2 * fxHash21(id + 5.3);
  float d = length((f - c) * vec2(1.0, 0.8));
  float inDrop = smoothstep(r, r * 0.7, d) * step(1.0 - u_amount, h);
  vec2 refr = (f - c) * u_refract * 0.15 * inDrop;
  vec3 col = texture(uTex, clamp(uv - refr, 0.0, 1.0)).rgb;
  float spec = smoothstep(0.05, 0.0, length(f - c + vec2(0.04, -0.05))) * inDrop;
  col += spec * 0.5;
  col *= 1.0 - inDrop * 0.08;
  return vec4(col, 1.0);
}
`,
};

const interference: FxEffectSpec = {
  id: "interference",
  label: "Interference",
  category: "generator",
  description: "Two wave sources — hypnotic moiré rings",
  params: [
    { key: "colorA", label: "Crest", type: "color", default: "#00e0ff" },
    { key: "colorB", label: "Trough", type: "color", default: "#03060a" },
    { key: "frequency", label: "Frequency", type: "number", min: 2, max: 60, step: 0.5, default: 22 },
    { key: "separation", label: "Separation", type: "number", min: 0, max: 0.8, step: 0.005, default: 0.35 },
    { key: "speed", label: "Speed", type: "number", min: 0, max: 3, step: 0.01, default: 0.8 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = (uv - 0.5) * 2.0;
  p.x *= uResolution.x / uResolution.y;
  vec2 m = (uMouse - 0.5) * 0.6;
  float d1 = length(p - vec2(u_separation, 0.0) - m);
  float d2 = length(p + vec2(u_separation, 0.0) + m);
  float v = sin(d1 * u_frequency - uTime * u_speed * 3.0) + sin(d2 * u_frequency - uTime * u_speed * 3.0);
  v = v * 0.25 + 0.5;
  vec3 col = mix(u_colorB, u_colorA, smoothstep(0.25, 0.75, v));
  return vec4(col, 1.0);
}
`,
};

const crt: FxEffectSpec = {
  id: "crt",
  label: "CRT monitor",
  category: "effect",
  description: "Barrel curve, aperture grille, corner shadow",
  params: [
    { key: "curve", label: "Curvature", type: "number", min: 0, max: 1, step: 0.01, default: 0.4 },
    { key: "grille", label: "Grille", type: "number", min: 0, max: 1, step: 0.01, default: 0.35 },
    { key: "corner", label: "Corner shadow", type: "number", min: 0, max: 1, step: 0.01, default: 0.5 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 p = uv * 2.0 - 1.0;
  p *= 1.0 + u_curve * 0.12 * dot(p, p);
  vec2 q = (p + 1.0) * 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0) return vec4(0.0, 0.0, 0.0, 1.0);
  vec3 col = texture(uTex, q).rgb;
  float m = mod(floor(q.x * uResolution.x), 3.0);
  vec3 mask = m < 1.0 ? vec3(1.1, 0.85, 0.85) : m < 2.0 ? vec3(0.85, 1.1, 0.85) : vec3(0.85, 0.85, 1.1);
  col *= mix(vec3(1.0), mask, u_grille);
  vec2 e = abs(p);
  float shadow = smoothstep(1.0, 1.0 - u_corner * 0.5, max(e.x, e.y) + pow(e.x * e.y, 2.0) * u_corner);
  return vec4(col * shadow, 1.0);
}
`,
};

const sharpen: FxEffectSpec = {
  id: "sharpen",
  label: "Sharpen",
  category: "effect",
  description: "Crisp up everything below",
  params: [
    { key: "amount", label: "Amount", type: "number", min: 0, max: 2, step: 0.01, default: 0.6 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 px = 1.0 / uResolution;
  vec3 c = texture(uTex, uv).rgb;
  vec3 n = texture(uTex, uv + vec2(0.0, px.y)).rgb
         + texture(uTex, uv - vec2(0.0, px.y)).rgb
         + texture(uTex, uv + vec2(px.x, 0.0)).rgb
         + texture(uTex, uv - vec2(px.x, 0.0)).rgb;
  return vec4(clamp(c * (1.0 + 4.0 * u_amount) - n * u_amount, 0.0, 1.0), texture(uTex, uv).a);
}
`,
};

const depthParallax: FxEffectSpec = {
  id: "depthParallax",
  label: "Depth parallax",
  category: "effect",
  description: "Fake 3D — bright areas shift with the mouse",
  params: [
    { key: "amount", label: "Amount", type: "number", min: 0, max: 1, step: 0.005, default: 0.35 },
    { key: "bias", label: "Depth bias", type: "number", min: -0.5, max: 0.5, step: 0.01, default: 0 },
  ],
  frag: `
vec4 fxMain(vec2 uv) {
  float d = dot(texture(uTex, uv).rgb, vec3(0.299, 0.587, 0.114));
  vec2 off = (uMouse - 0.5) * u_amount * 0.05 * (d - 0.5 + u_bias);
  return texture(uTex, clamp(uv + off, 0.0, 1.0));
}
`,
};

export const FX_CUSTOM_STARTER = `vec4 fxMain(vec2 uv) {
  // Your shader. Available:
  //   uTex (stack below) · uTime · uMouse (0..1) · uResolution
  //   u_a u_b u_c u_d (sliders) · u_colorA u_colorB (colors)
  //   fxHash21(p) · fxNoise2(p) · fxFbm(p) · fxRotate2(a)
  vec4 below = texture(uTex, uv);
  float wave = sin(uv.y * 30.0 * u_a + uTime * 2.0) * 0.02 * u_b;
  vec3 col = texture(uTex, uv + vec2(wave, 0.0)).rgb;
  col = mix(col, u_colorA, u_c * 0.25);
  return vec4(col, 1.0);
}`;

const custom: FxEffectSpec = {
  id: "custom",
  source:true,
  label: "Custom shader",
  category: "effect",
  description: "Write your own GLSL — or ask Claude to",
  params: [
    { key: "shaderConfig", label:"Shader configuration",type:"text",default:"",hidden:true },
    { key:"file",label:"Texture source",type:"image",default:"" },
    { key: "code", label: "Code", type: "text", default: FX_CUSTOM_STARTER, hidden: true },
    { key: "a", label: "A", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "b", label: "B", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "c", label: "C", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "d", label: "D", type: "number", min: 0, max: 1, step: 0.005, default: 0.5 },
    { key: "colorA", label: "Color A", type: "color", default: "#00e0ff" },
    { key: "colorB", label: "Color B", type: "color", default: "#ff3ea5" },
  ],
  frag: FX_CUSTOM_STARTER,
};

export const FX_EFFECTS: FxEffectSpec[] = [
  group,
  ...FX_EXTRA_EFFECTS,
  ...FX_TEMPORAL_EFFECTS,
  ...FX_FINISHING_EFFECTS,
  ...FX_SPATIAL_EFFECTS,
  ...FX_DISTORTION_EFFECTS,
  ...FX_SIMULATION_EFFECTS,
  FLUID_SIMULATION,
  ...FX_LIBRARY_ADDITIONS,
  gradient,
  aurora,
  nebula,
  { ...nebula, id: "nebula2", label: "Nebula 2", description: "Original astro clouds — double domain warp, ridged filaments and twinkling stars" },
  nebulaVolume,
  plasma,
  beam,
  wisps,
  starfield,
  recursiveGrid,
  metaballs,
  sdfShape,
  caustics,
  srcShape,
  srcText,
  srcImage,
  srcSVG,
  srcVideo,
  videoSequence,
  noiseDistort,
  ripple,
  wave,
  chromab,
  blur,
  bloom,
  vignette,
  grain,
  pixelate,
  ascii,
  halftone,
  scanlines,
  adjust,
  kaleido,
  gradientMap,
  mirror,
  posterize,
  lightning,
  tunnel,
  voronoi,
  sunGrid,
  fire,
  bokeh,
  rainGlass,
  interference,
  crt,
  sharpen,
  mouseGlow,
  spotlight,
  lens,
  repel,
  mouseLiquid,
  vhs,
  shimmer,
  edgeGlow,
  depthParallax,
  custom,
...FX_DETAIL_NEW,
...FX_CATALOGUE_VARIANTS,
].map(expandCommonEffect).map(expandEffect).map(expandDetailEffect).map(reviseRecursiveGrid).map(reviseVisualEffect).map(reviseGenerator).map(reviseDistortion).map(reviseSpatial).map(reviseFinishing).map(reviseFilter).map(reviseBlur);

const byId = new Map(FX_EFFECTS.map((s) => [s.id, s]));

export function fxEffect(id: string): FxEffectSpec | undefined {
  return byId.get(id);
}

export function fxLayerEffect(layer:FxLayer):FxEffectSpec|undefined {
  let base=fxEffect(layer.effectId);
  if (base?.id === "fluidParallaxGlitch" && Number(layer.params.flowStyle) >= 2) {
    base = { ...base, temporal: "feedback" };
  }
  const version=Number(layer.params?.renderVersion??1);
  if (base?.mipmappedInput && ((base.id === "fog" && version < 4) ||
      ((base.id === "reflectiveSurface" || base.id === "light2d") && version < 3))) {
    base = { ...base, mipmappedInput: false };
  }
  const previous=version<1.5?base?.legacyParams:version<2.5?base?.priorParams:undefined;
  if(base&&previous)base={...base,params:base.params.map(p=>previous.find(q=>q.key===p.key)??{...p,hidden:true})};
  if (base?.id === "interference" || base?.id === "noiseFill" || base?.id === "glitch") {
    base = { ...base, params: base.params.map(param => param.key === "renderVersion" && param.type === "number"
      ? { ...param, default: version }
      : param) };
  }
  if (base?.id === "noiseFill" && version < NOISE_FILL_RENDER_VERSION) {
    const params = base.params.map(param => {
      if (version >= NOISE_FILL_BASIS_VERSION || param.key !== "kind" || param.type !== "select") return param;
      const options = param.options.filter(option => option.value < 6)
        .map(option => option.value === 0 ? { ...option, label: "Simplex" } : option);
      return { ...param, options };
    });
    base = { ...base, params };
  }
  return base?customSpec(base,layer):undefined;
}

export type FxLibraryEffect = FxEffectSpec & { variantOf?: string };

function libraryVariant(id: string, variantOf: string, label: string, renderVersion: number, overrides: Record<string, FxParamValue> = {}): FxLibraryEffect {
  const defaults: Record<string, FxParamValue> = { ...overrides, renderVersion };
  const spec = fxLayerEffect({ id, effectId: variantOf, name: label, opacity: 1, params: defaults })!;
  return {
    ...spec,
    id,
    variantOf,
    label,
    params: spec.params.map(p => p.key in defaults ? { ...p, default: defaults[p.key] } as typeof p : p),
  };
}

// The picker inserts the canonical effect ID with an earlier rendering version.
// Scene rendering, media and history continue to dispatch through that ID.
export const FX_LIBRARY_EFFECTS: FxLibraryEffect[] = [
  ...FX_EFFECTS,
  libraryVariant("shape3dLegacy", "shape3d", "3D SDF (Legacy)", 1, { lightPosition: [.25, .25, -3] }),
  libraryVariant("lightTrailLegacy", "lightTrail", "Light Trail (Legacy)", 3, { size: .5, intensity: .5, turbulence: .25, glow: .5 }),
  libraryVariant("videoLegacy", "videoSequence", "Video (Legacy)", 1),
  libraryVariant("patternLegacy", "pattern", "Pattern (Legacy)", 2, { weight: .1, fill: "#3333ff", speed: .25 }),
  libraryVariant("fbmLegacy", "fbm", "FBM (Legacy)", 2, { scale: .2, octaves: 6, amount: .5, speed: .25, drift: .5 }),
  libraryVariant("pixelateLegacy", "pixelate", "Pixelate (Legacy)", 2, { amount: .5 }),
  libraryVariant("waterRippleLegacy", "waterRipple", "Water Ripple (Legacy)", 1, { strength: .5, viscosity: .25, lighting: .5, highlight: "#ffffff", speed: .75 }),
];

const libraryById = new Map(FX_LIBRARY_EFFECTS.map(spec => [spec.id, spec]));

export function fxLibraryEffect(id: string): FxLibraryEffect | undefined {
  return libraryById.get(id);
}
