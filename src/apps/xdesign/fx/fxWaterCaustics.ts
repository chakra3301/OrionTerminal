export const WATER_CAUSTICS_RENDER_VERSION = 6;

export const WATER_CAUSTICS_GLSL = `
float fxWaterFocus(vec2 p, float time, float width, bool revisedMotion) {
  vec2 folds = vec2(
    sin(dot(p, vec2(1.70, 1.50)) + .6 + time * .36),
    cos(dot(p, vec2(-1.32, 1.80)) + 2.3 - time * .48)
  );
  if (u_iterations >= 2.) folds.x *= cos(.75 * p.y - 2. - time * .6);
  if (u_iterations >= 3.) folds.y *= sin(1.31 * p.x + 2. + time * .38);
  if (u_iterations >= 4.) folds += vec2(.37 * cos(dot(p, vec2(1.90, 3.52)) - time * .46),
    .38 * sin(dot(p, vec2(3.30, -.94)) + time * .42));
  for (int i = 4; i < 8; i++) {
    if (float(i) >= u_iterations) break;
    float harmonic = float(i) - 3.;
    folds += sin(p.yx * (3.5 + harmonic) + time * vec2(.37, -.43) + harmonic * vec2(2.1, 1.7)) * (.13 / harmonic);
  }
  vec2 surface = p + (revisedMotion ? .49 : .70) * u_amplitude * folds;
  if (revisedMotion) {
    // Local currents move the folds through one another even with no overall drift.
    vec2 phase = vec2(dot(p, vec2(.70, 1.22)), dot(p, vec2(-1.12, .64)));
    surface += .62 * u_amplitude * (sin(phase + time * vec2(.42, -.63)) - sin(phase));
  }
  vec2 cell = floor(surface);
  vec2 local = fract(surface);
  vec2 first = step(vec2(.5), local) - 2.;
  float totalWeight = 0., squaredWeight = 0.;
  for (int y = 0; y < 4; y++) {
    for (int x = 0; x < 4; x++) {
      vec2 neighbor = first + vec2(x, y);
      vec2 id = cell + neighbor;
      vec2 seed = vec2(fxHash21(id), fxHash21(id + vec2(29., -29.)));
      vec2 phase = seed.yx * 6.2831853;
      vec2 flow = .115 * (sin(phase + time * vec2(1., .87)) - sin(phase));
      vec2 delta = local - (neighbor + .5 + .87 * (seed - .5) + flow);
      float weight = exp(-dot(delta, delta) / width);
      totalWeight += weight;
      squaredWeight += weight * weight;
    }
  }

  // A single dominant weight is the dark center of a cell. Overlapping weights focus the light.
  float focus = max(0., 1. - squaredWeight / max(.000001, totalWeight * totalWeight));
  float swell = .52 + .23 * sin(dot(p, vec2(1.96, .90)) + .8 + time * .75)
    * cos(dot(p, vec2(-.73, 2.)) - time * .3) + .19 * sin(dot(p, vec2(-1.36, 2.33)) + .9 - time * .55);
  return .029 + .024 * swell + (revisedMotion ? .88 : 1.) * (.202 + .078 * swell) * pow(focus / .65, 6.80)
    * (.15 + .85 * (1. - exp(-focus / .639)));
}

vec4 fxRevisedMain(vec2 uv) {
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  vec2 center = vec2(u_center.x, 1. - u_center.y) + (fxPointer() - .5) * u_trackMouse;
  vec2 delta = (uv - center) * aspect;
  mat2 turn = fxRotate2(-radians(u_angle));
  vec2 position = turn * delta;
  position.x *= 1. - u_skew;
  float time = uTime * u_speed;
  bool revisedMotion = u_renderVersion >= ${WATER_CAUSTICS_RENDER_VERSION - .5};
  vec2 p = position * (13.8 * u_scale) + vec2(2.42, 1.67) + time * u_drift * vec2(1., -.5);
  float area = 1.;
  if (u_mixRadius < 1.) {
    float radius = sqrt(max(.001, u_mixRadius) * .5);
    float fade = clamp(1. - length(delta) / radius, 0., 1.);
    area = mix(fxSpatialEase(u_easing, fade), 1., smoothstep(.5, 1., u_mixRadius));
  }
  if (u_invert > .5) area = 1. - area;

  // Distortion moves the underlying artwork, including when Mix is zero.
  vec2 sourceUV = uv;
  if (u_distortion > 0. && area > 0.) {
    float refractionTime = revisedMotion ? 6.1 * time : time;
    vec2 flow = vec2(fxSimplex(p * .60 + vec2(refractionTime * .42, 0.)),
      fxSimplex(p * .60 + vec2(13.4, 18.7 - refractionTime * .35)));
    sourceUV += transpose(turn) * flow * (.027 * pow(u_distortion, .88) * area * sqrt(area)) / aspect;
  }
  vec4 source = texture(uTex, sourceUV);
  if (u_mix <= 0. || area <= 0.) return source;

  float width = .374 * exp2((.5 - u_refraction) * .28 + (.5 - u_sharpness) * .85);
  vec2 lightPosition = revisedMotion ? p * 1.10 : p;
  float lightTime = revisedMotion ? 15. * time : time;
  float intensity = fxWaterFocus(lightPosition, lightTime, width, revisedMotion);
  float ambiance = u_ambient - .25;
  intensity = mix(intensity, .19, ambiance * .42) + ambiance * .141;
  vec3 light = u_light * max(0., intensity) * (2. * u_brightness);
  vec3 result = source.rgb + (light + u_water * u_ambient) * (u_mix * area);
  return vec4(result, source.a);
}`;
