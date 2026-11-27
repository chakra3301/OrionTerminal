import { boolParam, choiceParam, colorParam, numberParam, POINTER_GLSL, pointerParams, positionParams } from "./fxEffectParams";
import type { FxEffectSpec } from "./fxModel";
import { aerialSignalBody } from "./fxTemplateShaders";
import { parallaxSurfaceGLSL, parallaxWakeGLSL } from "./fxParallaxWake";

const atkinsonDither: FxEffectSpec = {
  id: "atkinsonDither",
  label: "Atkinson Dither",
  category: "effect",
  description: "Diffuse quantization error across neighboring pixels in black and white or two custom inks.",
  params: [
    numberParam("mix", "Mix", 1),
    numberParam("threshold", "Threshold", .5),
    numberParam("contrast", "Contrast", .5),
    boolParam("invert", "Invert"),
    choiceParam("colorMode", "Color mode", ["Black and white", "Custom colors"]),
    { ...colorParam("darkColor", "Dark color", "#000000"), visibleWhen: { key: "colorMode", values: [1] } },
    { ...colorParam("lightColor", "Light color", "#ffffff"), visibleWhen: { key: "colorMode", values: [1] } },
  ],
  frag: `
float ditherLevel(vec3 source) {
  float gray = dot(source, vec3(.2126, .7152, .0722));
  float contrast = u_contrast - .5;
  float cutoff = mix(.14, .46, u_threshold) + .21 * contrast - .16 * contrast * contrast;
  return smoothstep(cutoff - .12, cutoff + .11, gray);
}

vec4 fxMain(vec2 uv) {
  vec4 source = texture(uTex, uv);
  if (u_mix <= 0. || source.a <= 0.) return source;

  // Evaluate a small tile in scanline order. Each input error is shared
  // equally with the two right pixels, three below, and one two rows below.
  ivec2 size = textureSize(uTex, 0);
  ivec2 point = clamp(ivec2(uv * vec2(size)), ivec2(0), size - 1);
  int scanline = size.y - 1 - point.y;
  int stagger = (scanline / 6 % 2) * 4;
  int column = (point.x + stagger) % 8;
  int row = scanline % 6;
  ivec2 origin = point + ivec2(-column, row);
  int last = row * 8 + column;

  float errors[48];
  float ink = 0.;
  for (int i = 0; i < 48; i++) {
    if (i > last) break;
    int x = i % 8, y = i / 8;
    ivec2 at = origin + ivec2(x, -y);
    vec4 sampleColor = at.x >= 0 && at.x < size.x ? texelFetch(uTex, at, 0) : vec4(0.);
    float incoming = 0.;
    if (x >= 1) incoming += errors[i - 1];
    if (x >= 2) incoming += errors[i - 2];
    if (y >= 1) {
      if (x >= 1) incoming += errors[i - 9];
      incoming += errors[i - 8];
      if (x <= 6) incoming += errors[i - 7];
    }
    if (y >= 2) incoming += errors[i - 16];
    float level = ditherLevel(sampleColor.rgb) + incoming;
    ink = step(.5, level);
    errors[i] = (level - ink) * sampleColor.a * .125;
  }
  if (u_invert > .5) ink = 1. - ink;
  vec3 color = u_colorMode > .5 ? mix(u_darkColor, u_lightColor, ink) : vec3(ink);
  return vec4(mix(source.rgb, color, u_mix), source.a);
}
`,
};

const sliceControls = [
  numberParam("amount", "Amount", .5),
  ...positionParams(),
  { ...numberParam("angle", "Angle", 1, 0, 360, 1), unit: "°" },
];

const extend: FxEffectSpec = {
  id: "extend",
  label: "Extend",
  category: "effect",
  description: "Pull the two sides of a cut apart and stretch its center slice into the gap.",
  params: sliceControls,
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  float angle = radians(u_angle);
  vec2 normal = vec2(sin(angle), cos(angle));
  float distanceToCut = dot((uv - u_position) * aspect, normal);
  float halfGap = u_amount * .25 * dot(abs(normal), aspect);
  vec2 displaced = uv - normal * clamp(distanceToCut, -halfGap, halfGap) / aspect;
  return texture(uTex, displaced);
}
`,
};

const scan: FxEffectSpec = {
  id: "scan",
  label: "Scan",
  category: "effect",
  description: "Smear one side of a directional scan line while keeping the far side sharp.",
  params: sliceControls,
  frag: `
vec4 fxMain(vec2 uv) {
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  float angle = radians(u_angle);
  vec2 normal = vec2(cos(angle), -sin(angle));
  float distanceToCut = min(0., dot((uv - u_position) * aspect, normal));
  float span = .5 * dot(abs(normal), aspect);
  float compression = mix(.8, 24., u_amount * u_amount) / span;
  float scannedDistance = (exp(distanceToCut * compression) - 1.) / compression;
  vec2 displaced = uv + normal * (scannedDistance - distanceToCut) / aspect;
  return texture(uTex, displaced);
}
`,
};

const depthTrail = { key: "flowStyle", values: [2, 3] };
const legacyTrail = { key: "flowStyle", values: [0, 1, 2] };
const signalWake = { key: "flowStyle", values: [0, 1] };
const fluidParallaxGlitch: FxEffectSpec = {
  id: "fluidParallaxGlitch",
  label: "Fluid Parallax Glitch",
  category: "effect",
  source: true,
  description: "Pointer-driven distortion with depth projection, persistent color trails and signal breakup.",
  params: [
    numberParam("mix", "Mix", 1),
    choiceParam("flowStyle", "Flow style", ["Band shift", "Liquid wake", "Depth trail", "Surface wake"]),
    numberParam("drift", "Drift speed", .8, 0, 2),
    { ...numberParam("echo", "Color echoes", .85), visibleWhen: signalWake },
    { ...numberParam("sync", "Signal loss", .28), visibleWhen: legacyTrail },
    { ...colorParam("shadow", "Signal tint", "#2c104b"), visibleWhen: legacyTrail },
    { key: "file", label: "Depth map", type: "image", default: "", section: "Depth", visibleWhen: depthTrail },
    ...[
      numberParam("depthAmount", "Amount", .72, 0, 1, .01, "Depth"),
      numberParam("range", "Range", .88, 0, 1, .01, "Depth"),
      choiceParam("pivot", "Pivot", ["Background", "Foreground"], 0, "Depth"),
      numberParam("projection", "Projection depth", .95, 0, 1, .01, "Depth"),
      numberParam("persistence", "Persistence", .88, 0, 1, .01, "Trail"),
      numberParam("trailIntensity", "Intensity", .7, 0, 1, .01, "Trail"),
      numberParam("fluidity", "Fluid distortion", .73, 0, 1, .01, "Trail"),
      numberParam("trailRadius", "Radius", .76, 0, 1, .01, "Trail"),
      colorParam("trailTint", "Color", "#264dee", "Trail"),
      numberParam("breakup", "Glitch breakup", .77, 0, 1, .01, "Glitch"),
      numberParam("blocks", "Block size", .12, 0, 1, .01, "Glitch"),
    ].map(param => ({ ...param, visibleWhen: depthTrail })),
    { ...numberParam("grade", "Cyan and violet grade", 0, 0, 1, .01, "Glitch"), visibleWhen: { key: "flowStyle", values: [2] } },
    numberParam("pointer", "Pointer pull", .82, 0, 1, .01, "Interactivity"),
    ...pointerParams().filter(param => param.key !== "trackMouse").map(param =>
      param.type === "number" && param.key === "momentum" ? { ...param, default: .3 } : param),
  ],
  frag: POINTER_GLSL + aerialSignalBody + parallaxWakeGLSL + parallaxSurfaceGLSL + `
vec4 fxLiquidWake(vec2 uv, vec2 pointer) {
  float t = uTime * u_drift;
  vec2 distance = uv - pointer;
  float reach = exp(-dot(distance, distance * vec2(2.7, 1.9))) * u_pointer;
  vec2 steer = (pointer - .5) * reach;
  float y = uv.y - .48;
  float swell = .59 * sin(t * 2.05 + y * 6.3) + .41 * sin(y * 10. - t * 1.24);
  vec2 focus = (uv - mix(vec2(.54, .62), pointer, .4)) * vec2(1.3, 1.);
  float ripple = sin(length(focus) * 154. + y * 28. - t * 8.);
  float rippleMask = exp(-dot(focus, focus) * 9.);
  vec2 p = uv - steer * vec2(.29, .1);
  p += u_echo * vec2(.053 * swell + .0032 * ripple * rippleMask,
                    .014 * sin(p.x * 9. + t * 1.9) + .0018 * ripple * rippleMask);
  p.x -= steer.x * y * 1.06;
  p.y -= steer.y * y * .35;

  float stretch = u_echo * (.054 + .053 * abs(swell) + .14 * length(steer));
  vec2 wake = stretch * vec2(cos(t * 1.24 + y * 6.7) - steer.x * 2.1, .34 * sin(t + y * 4.));
  float loss = u_sync * u_sync;
  if (loss > 0.) {
    float row = fxHash21(vec2(floor(uv.y * 26.), floor(t * 9.)));
    p.x += loss * (row - .5) * .12;
  }
  vec4 core = texture(uTex, p);
  vec3 nearTap = texture(uTex, p + wake * .37).rgb;
  vec3 farTap = texture(uTex, p + wake * .83).rgb;
  vec3 tip = texture(uTex, p + wake * 1.36).rgb;
  vec3 counter = texture(uTex, p - wake * .28).rgb;
  vec3 split = vec3(nearTap.r, farTap.g, counter.b);
  vec3 trail = core.rgb * .15 + texture(uTex, p + wake * .18).rgb * .19
    + nearTap * .20 + texture(uTex, p + wake * .6).rgb * .18 + farTap * .14
    + texture(uTex, p + wake * 1.09).rgb * .10 + tip * .04;
  vec3 color = mix(core.rgb, split, u_echo * .52);
  color = mix(color, trail, u_echo * .61);
  float fringe = (abs(counter.g - farTap.g) * .40 + abs(core.g - tip.g) * .31) * u_echo;
  color.b += fringe * .94;
  color.g *= 1. - fringe * .39;
  color.g += max(0., core.g - counter.g) * rippleMask * u_echo * .17;
  color *= 1. + .019 * ripple * rippleMask * u_echo;
  float sweep = smoothstep(.36, .95, uv.x + (uv.y - .5) * .32 + swell * .17);
  vec3 cobalt = vec3(color.r * .85, color.g * .42, mix(color.b, 1., .6));
  color = mix(color, cobalt, sweep * (.22 * u_echo + .69 * sqrt(u_sync)));

  if (loss > 0.) {
    // Acquisition starts in violet and recovers in irregular patches.
    vec2 cells = vec2(35., 22.);
    vec2 grid = mix(uv, p, .47) * cells;
    vec2 cell = floor(grid);
    float tick = floor(t * 13.);
    float tile = fxHash21(cell + tick * 3.17);
    float cluster = fxHash21(floor(cell / vec2(4., 2.)) + floor(tick * .5));
    float recovery = smoothstep(.1, .51, u_sync) * (1. - smoothstep(.62, 1., u_sync));
    float broken = smoothstep(1. - .5 * recovery, 1.06 - .5 * recovery, .68 * tile + .32 * cluster);
    vec2 edge = min(fract(grid), 1. - fract(grid));
    float packetMask = smoothstep(.02, .24, min(edge.x, edge.y));
    vec2 tileUV = (cell + .5) / cells;
    vec3 packet = texture(uTex, mix(tileUV, p, .37) + vec2((tile - .5) * .47, cluster * .11 - .055)).rgb;
    float vignette = exp(-dot(uv - .5, (uv - .5) * vec2(7., 5.)));
    vec3 standby = u_shadow * (.48 + .58 * vignette) + color * vec3(.13, .23, .25) * vignette;
    color = mix(color, standby, smoothstep(.04, .94, u_sync));
    vec3 violet = vec3(packet.b * .5, packet.r * .4 + packet.g * .22, packet.g + packet.b * .26);
    vec3 packetTint = mix(mix(u_shadow, violet, .65), packet, 1. - smoothstep(.25, .85, u_sync));
    color = mix(color, packetTint * (.42 + .72 * cluster), broken * packetMask * .88);
  }
  return vec4(color, core.a);
}

vec4 fxMain(vec2 uv) {
  vec4 source = texture(uTex, uv);
  if (u_mix <= 0.) return source;
  vec2 pointer = fxPointer();
  vec4 effect = u_flowStyle > 2.5 ? fxSurfaceWake(uv, pointer)
    : u_flowStyle > 1.5 ? fxDepthWake(uv, pointer)
    : u_flowStyle > .5 ? fxLiquidWake(uv, pointer) : fxSignal(uv, pointer);
  return mix(source, effect, u_mix);
}
`,
};

export const FX_LIBRARY_ADDITIONS = [atkinsonDither, extend, scan, fluidParallaxGlitch];
