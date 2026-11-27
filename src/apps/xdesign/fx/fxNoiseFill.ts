import type { FxEffectSpec } from './fxModel';
import { nextVisualRevision } from './fxVisualRevisions';

export const NOISE_FILL_BASIS_VERSION = 5;
export const NOISE_FILL_RENDER_VERSION = 6;

export function reviseNoiseFill(previous: FxEffectSpec): FxEffectSpec {
  const params = previous.params.map(param => {
    if (param.key !== 'kind' || param.type !== 'select') return param;
    return {
      ...param,
      options: [
        { value: 0, label: 'Simplex 2S' },
        { value: 6, label: 'Perlin' },
        { value: 7, label: 'Voronoi' },
        ...param.options.slice(1),
      ],
    };
  });
  const revised = nextVisualRevision(previous, NOISE_FILL_GLSL, params);
  return {
    ...revised,
    params: revised.params.map(param => param.key === 'renderVersion' && param.type === 'number'
      ? { ...param, default: NOISE_FILL_RENDER_VERSION, max: NOISE_FILL_RENDER_VERSION }
      : param),
  };
}

const NOISE_FILL_GLSL = `
vec2 noiseFillGradient(vec2 vertex, float motionTime) {
  float angle = fxHash21(vertex + vec2(31.71, 19.63)) * 6.2831853;
  if (motionTime != 0.) {
    float rate = fxHash21(vertex + vec2(74.27, 9.02));
    // Adjacent gradients turn independently so the bands deform in place.
    angle += motionTime * mix(-1., 1., step(.5, rate)) * mix(.75, 8.2, fract(rate * 2.));
  }
  return vec2(cos(angle), sin(angle));
}

float noiseFillContribution(vec2 cell, vec2 relative, vec2 vertex, float motionTime) {
  vec2 delta = relative - vertex + (vertex.x + vertex.y) * .2113248654;
  float weight = max(0., 2./3. - dot(delta, delta));
  weight *= weight;
  return weight * weight * dot(delta, noiseFillGradient(cell + vertex, motionTime));
}

float noiseFillSimplex(vec2 p, float motionTime) {
  vec2 skewed = p + (p.x + p.y) * .3660254038;
  vec2 cell = floor(skewed), f = fract(skewed);
  vec2 relative = f - (f.x + f.y) * .2113248654;
  bool upper = f.x + f.y > 1.;
  vec2 xNeighbor = upper && 2.*f.y - f.x > 1. ? vec2(1., 2.) : vec2(1., 0.);
  vec2 yNeighbor = upper && 2.*f.x - f.y > 1. ? vec2(2., 1.) : vec2(0., 1.);
  if (!upper && 2.*f.x < f.y) xNeighbor = vec2(-1., 0.);
  if (!upper && 2.*f.y < f.x) yNeighbor = vec2(0., -1.);
  float field = noiseFillContribution(cell, relative, vec2(0.), motionTime);
  field += noiseFillContribution(cell, relative, vec2(1.), motionTime);
  field += noiseFillContribution(cell, relative, xNeighbor, motionTime);
  field += noiseFillContribution(cell, relative, yNeighbor, motionTime);
  return field * 18.;
}

float noiseFillPerlin(vec2 p, float motionTime) {
  vec2 cell = floor(p), f = fract(p);
  vec2 curve = f*f*f * (f*(f*6. - 15.) + 10.);
  vec2 x = vec2(1., 0.), y = vec2(0., 1.);
  float a = dot(noiseFillGradient(cell, motionTime), f);
  float b = dot(noiseFillGradient(cell + x, motionTime), f - x);
  float c = dot(noiseFillGradient(cell + y, motionTime), f - y);
  float d = dot(noiseFillGradient(cell + 1., motionTime), f - 1.);
  return mix(mix(a, b, curve.x), mix(c, d, curve.x), curve.y) * 1.8;
}

float noiseFillCells(vec2 p, bool smoothCells, float motionTime) {
  vec2 cell = floor(p), f = fract(p);
  float nearest = 2., weight = 0.;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(x, y), vertex = cell + offset;
      vec2 jitter = vec2(fxHash21(vertex), fxHash21(vertex + 17.));
      if (motionTime != 0.) {
        vec2 phase = jitter * 6.2831853;
        jitter += .34 * (sin(phase + motionTime * vec2(3.2, -4.6)) - sin(phase));
        jitter = clamp(jitter, 0., 1.);
      }
      vec2 delta = offset + jitter - f;
      float distanceSquared = dot(delta, delta);
      nearest = min(nearest, distanceSquared);
      if (smoothCells) weight += exp(-10. * distanceSquared);
    }
  }
  if (smoothCells) nearest = max(0., -.1 * log(max(.00001, weight)));
  return 1. - sqrt(nearest) * 2.5;
}

float noiseFillAlternate(vec2 p) {
  if (u_kind < 1.5) return (fxFbmS(p * 1.2) - .5) * 3.6;
  if (u_kind < 2.5) return (fxRidge(p) - .5) * 3.;
  if (u_kind < 3.5) return fxNoise2(p) * 2. - 1.;
  return abs(fxSimplex(p)) * 2. - 1.;
}

float noiseFillField(vec2 p, float motionTime) {
  if (u_kind < .5) return noiseFillSimplex(p, motionTime);
  if (u_kind > 3.5 && u_kind < 4.5) return noiseFillCells(p, false, motionTime);
  if (u_kind > 6.5) return noiseFillCells(p * 1.13, true, motionTime);
  if (u_kind > 5.5) return noiseFillPerlin(p * 1.27, motionTime);
  if (motionTime == 0.) return noiseFillAlternate(p);

  float slice = motionTime * 2.8;
  float t = smoothstep(0., 1., fract(slice));
  vec2 basisOffset = vec2(43.24, -59.13);
  vec2 samplePoint = p + floor(slice) * basisOffset;
  return dot(normalize(vec2(1. - t, t)),
    vec2(noiseFillAlternate(samplePoint), noiseFillAlternate(samplePoint + basisOffset)));
}

vec4 fxRevisedMain(vec2 uv) {
  vec4 base = texture(uTex, uv);
  if (u_mix <= 0.) return base;

  vec2 center = vec2(u_position.x, 1. - u_position.y) + (fxPointer() - .5) * (u_trackMouse * .65);
  vec2 p = (uv - center) * vec2(uResolution.x / uResolution.y, 1.);
  p = fxRotate2(radians(u_angle)) * p;
  p *= 2. * vec2(u_skew, 1. - u_skew);
  float bulgeRadius = mix(.09, .65, u_bulgeScale);
  p *= 1. - .80 * u_bulgeAmount * exp(-dot(p, p) / (bulgeRadius * bulgeRadius));

  float time = uTime * u_speed;
  float frequency = mix(.16, 7.5, u_scale * u_scale);
  p = fxRotate2(-1.733) * (p * frequency) + vec2(-47.77, 68.406);
  p += u_phase * vec2(3.7, 2.1) + time * u_drift * vec2(.52, -.36);
  float motionTime = u_renderVersion >= ${NOISE_FILL_RENDER_VERSION - .5} ? time * .9 : 0.;
  vec2 flowPhase = p.yx * vec2(1.18, 1.37);
  p += .37 * (sin(flowPhase + motionTime * vec2(2.1, -2.4)) - sin(flowPhase));
  float field = noiseFillField(p, motionTime);
  float level = field * (1.87 * u_amplitude) + (u_threshold - .5) * 1.8 + .062;
  float shade = (1. - smoothstep(.03, .86, abs(level) - u_colorPosition)) * min(1., u_amplitude * 3.);
  float palettePhase = time * u_colorShift * 2.5;
  shade = mix(shade, .5 - .5 * cos(shade * 3.14159265 + palettePhase), u_colorShift * min(1., abs(palettePhase)));

  const vec3 luma = vec3(.2126, .7152, .0722);
  vec3 cool = .86 * mix(vec3(dot(u_colorB, luma)), u_colorB, .76) + .060;
  vec3 warm = .86 * mix(vec3(dot(u_colorA, luma)), u_colorA, .76) + .025;
  cool.b += .126 * u_colorB.b;
  warm.g += .02 * u_colorA.g;

  // The red and blue transitions lead the green channel through the color fringe.
  float fringe = shade / mix(.26, 1., shade);
  float chroma = clamp(u_chroma * 2., 0., 2.);
  vec3 paletteMix = mix(vec3(shade), vec3(fringe, shade, fringe), chroma);
  vec3 color = mix(cool, warm, clamp(paletteMix, 0., 1.));
  return mix(base, vec4(clamp(color, 0., 1.), 1.), u_mix);
}
`;
