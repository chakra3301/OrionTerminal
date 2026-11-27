import { boolParam, colorParam, numberParam } from "./fxEffectParams";
import type { FxEffectSpec, FxParamSpec } from "./fxModel";

function resolution(key: string, label: string, value: number, sizes: number[]): FxParamSpec {
  return {
    key, label, type: "select", section: "Advanced", default: value,
    options: sizes.map(size => ({ value: size, label: String(size) })),
  };
}

// Adapted from Pavel Dobryakov's WebGL Fluid Simulation (MIT).
export const FLUID_SIMULATION: FxEffectSpec = {
  id: "fluidSimulation",
  label: "Fluid Simulation",
  category: "generator",
  description: "Paint swirls of fluid dye with pointer movement or touch.",
  params: [
    numberParam("densityDiffusion", "Density diffusion", 1, 0, 4, .01, "Fluid"),
    numberParam("velocityDiffusion", "Velocity diffusion", .2, 0, 4, .01, "Fluid"),
    numberParam("pressure", "Pressure", .8, 0, 1, .01, "Fluid"),
    numberParam("vorticity", "Vorticity", 30, 0, 50, 1, "Fluid"),
    numberParam("splatRadius", "Splat radius", .25, .01, 1, .01, "Fluid"),
    boolParam("colorful", "Colorful", 1, "Fluid"),
    { ...colorParam("dyeColor", "Dye color", "#5aaeff", "Fluid"), visibleWhen: { key: "colorful", values: [0] } },
    boolParam("paused", "Pause fluid", 0, "Fluid"),
    boolParam("shading", "Shading", 1, "Lighting"),
    boolParam("bloom", "Bloom", 1, "Lighting"),
    { ...numberParam("bloomIntensity", "Bloom intensity", .8, .1, 2, .01, "Lighting"), visibleWhen: { key: "bloom", values: [1] } },
    { ...numberParam("bloomThreshold", "Bloom threshold", .6, 0, 1, .01, "Lighting"), visibleWhen: { key: "bloom", values: [1] } },
    boolParam("sunrays", "Sunrays", 1, "Lighting"),
    { ...numberParam("sunraysWeight", "Sunrays weight", 1, .3, 1, .01, "Lighting"), visibleWhen: { key: "sunrays", values: [1] } },
    resolution("quality", "Dye resolution", 1024, [128, 256, 512, 1024]),
    resolution("simulationResolution", "Simulation resolution", 128, [32, 64, 128, 256]),
    numberParam("splatForce", "Splat force", 6000, 0, 12000, 50, "Advanced"),
    boolParam("transparent", "Transparent background", 0, "Advanced"),
    { ...colorParam("backgroundColor", "Background color", "#000000", "Advanced"), visibleWhen: { key: "transparent", values: [0] } },
  ],
  frag: `
uniform sampler2D uFluidDye, uFluidLighting;
uniform float uFluidReady;

vec4 fxMain(vec2 uv) {
  if (uFluidReady < .5 || any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return vec4(0.);
  vec3 dye = texture(uFluidDye, uv).rgb;
  if (u_shading > .5) {
    vec2 texel = 1. / uResolution;
    vec2 x = vec2(texel.x, 0.), y = vec2(0., texel.y);
    float dx = length(texture(uFluidDye, uv + x).rgb) - length(texture(uFluidDye, uv - x).rgb);
    float dy = length(texture(uFluidDye, uv + y).rgb) - length(texture(uFluidDye, uv - y).rgb);
    dye *= clamp(normalize(vec3(dx, dy, length(texel))).z + .7, .7, 1.);
  }
  vec4 light = (u_bloom > .5 || u_sunrays > .5) ? texture(uFluidLighting, uv) : vec4(0., 0., 0., 1.);
  float rays = u_sunrays > .5 ? light.a : 1.;
  vec3 glow = u_bloom > .5 ? light.rgb * u_bloomIntensity * rays : vec3(0.);
  glow = max(1.055 * pow(max(glow, 0.), vec3(.41666667)) - .055, 0.);
  vec3 rgb = clamp(dye * rays + glow, 0., 1.);
  float coverage = max(rgb.r, max(rgb.g, rgb.b));
  if (u_transparent < .5) return vec4(rgb + u_backgroundColor * (1. - coverage), 1.);
  return vec4(rgb / max(coverage, .00001), coverage);
}
`,
};
