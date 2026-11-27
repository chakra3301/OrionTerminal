export const fractureStage = `
vec4 fxMain(vec2 uv) {
  vec2 light = (uv - vec2(.515, 0.)) / u_falloff;
  float pool = pow(max(0., 1. - length(light)), 1.3);
  float grain = (fxHash21(gl_FragCoord.xy) - .5) / 255.;
  return vec4(mix(u_shadow, u_floor, pool) + grain, 1.);
}
`;

export const fractureCore = `
mat3 fracturePose(vec3 angle) {
  vec3 c = cos(angle), s = sin(angle);
  mat3 roll = mat3(c.z,s.z,0., -s.z,c.z,0., 0.,0.,1.);
  mat3 yaw = mat3(c.y,0.,-s.y, 0.,1.,0., s.y,0.,c.y);
  mat3 pitch = mat3(1.,0.,0., 0.,c.x,s.x, 0.,-s.x,c.x);
  return roll * yaw * pitch;
}

float fractureBox(vec3 q, float halfEdge, float bevel) {
  vec3 face = abs(q) - (halfEdge - bevel);
  return length(max(face, 0.)) + min(max(face.x, max(face.y, face.z)), 0.) - bevel;
}

vec3 fractureNormal(vec3 q, float halfEdge, float bevel) {
  vec3 face = abs(q) - (halfEdge - bevel);
  vec3 corner = max(face, 0.);
  if (dot(corner, corner) > .0000001) return normalize(corner) * sign(q);
  if (face.x >= max(face.y, face.z)) return vec3(sign(q.x), 0., 0.);
  if (face.y >= face.z) return vec3(0., sign(q.y), 0.);
  return vec3(0., 0., sign(q.z));
}

vec4 fxMain(vec2 uv) {
  vec2 screen = (uv - u_placement) * vec2(uSceneResolution.x / uSceneResolution.y, 1.);
  float phase = .5 + .5 * cos(6.2831853 * uTime / u_period);
  float center = .474 + u_spread * smoothstep(0., 1., phase);
  float camera = 12.22 / u_size;
  vec3 ray = normalize(vec3(screen, 1.8));
  vec3 cameraRayOrigin = vec3(0., 0., -camera);
  float axial = -dot(ray, cameraRayOrigin);
  float offset2 = max(0., camera * camera - axial * axial);
  float bound = 1.732051 * (center + .5) + .52;
  if (offset2 >= bound * bound) return vec4(0.);

  vec2 pointer = uMouse - .5;
  vec3 angle = radians(vec3(u_pitch - 43.36 * u_tilt * pointer.y,
    u_yaw + 84.65 * u_tilt * pointer.x, u_roll));
  mat3 pose = fracturePose(angle);
  vec3 origin = pose * cameraRayOrigin, direction = pose * ray;
  float span = sqrt(bound * bound - offset2);
  float enter = axial - span, exit = axial + span;
  float depth = enter;
  float minimum = 1e3, nearestDepth = enter;
  bool hit = false, core = false;
  const float coreEdge = .291;

  // Mirror the eight positions into one octant. The ray can still hit any face
  // of any block, including the rear faces seen through the gaps.
  for (int step = 0; step < 62; ++step) {
    vec3 p = origin + direction * depth;
    float block = fractureBox(abs(p) - center, .5, u_bevel);
    float inner = fractureBox(p, coreEdge, .053);
    float clearance = min(block, inner);
    if (clearance < minimum) {
      minimum = clearance;
      nearestDepth = depth;
      core = inner < block;
    }
    if (clearance < .0012) {
      hit = true;
      break;
    }
    depth += max(.0018, clearance * .94);
    if (depth > exit) break;
  }

  // Integrate a small luminous volume in front of the first opaque surface.
  float mist = 0., halation = 0.;
  float glowReach = 1.8;
  if (offset2 < glowReach * glowReach && u_glow > 0.) {
    float reach = sqrt(glowReach * glowReach - offset2);
    float front = axial - reach;
    float interval = max(0., min(hit ? depth : exit, axial + reach) - front) / 18.;
    for (int j = 0; j < 18; ++j) {
      vec3 p = origin + direction * (front + (float(j) + .5) * interval);
      float gap = max(0., fractureBox(p, coreEdge, .053));
      mist += exp(-gap * 7.8) * interval;
      halation += exp(-gap * 32.) * interval;
    }
  }
  vec3 emission = 1. - exp(-4. * u_coreTint);
  vec3 light = emission * emission;
  vec3 vapor = light * (mist * .91 + halation * 2.7) * u_glow;
  float pixel = max(.003, camera / (1.8 * uResolution.y));
  float edge = 1. - smoothstep(0., .75 * pixel, minimum);
  float coverage = max(edge, clamp(max(vapor.r, max(vapor.g, vapor.b)) * 4., 0., .96));
  if (coverage < .0001) return vec4(0.);

  vec3 p = origin + direction * nearestDepth;
  vec3 shading;
  if (core) {
    vec3 n = fractureNormal(p, coreEdge, .053);
    float facing = max(0., dot(n, -direction));
    float bevel = 1. - max(abs(n.x), max(abs(n.y), abs(n.z)));
    float rim = max(pow(1. - facing, 3.), smoothstep(.05, .28, bevel) * .58);
    shading = emission * .84 + light * (.19 + .24 * u_glow) * rim;
  } else {
    vec3 n = fractureNormal(abs(p) - center, .5, u_bevel) * sign(p);
    vec3 normal = transpose(pose) * n;
    float facing = max(0., dot(normal, -ray));
    float plane = max(abs(n.x), max(abs(n.y), abs(n.z)));
    float bevelGlint = mix(.48, 1., smoothstep(.76, .98, plane));
    float rim = pow(1. - facing, 3.12) * bevelGlint;
    float key = max(0., dot(normal, normalize(vec3(-.4, .9, .06))));
    float irradiance = max(0., dot(n, normalize(-p)));
    float bounce = irradiance * exp(-dot(p, p) * 1.21);
    float sheen = rim * exp(-.25 * length(p));
    float sealed = 1. - smoothstep(.0, .48, phase);
    float seamLight = sealed * exp(-offset2 * 1.08) * .091;
    vec3 spill = u_coreTint / max(.756, max(u_coreTint.r, max(u_coreTint.g, u_coreTint.b)));
    vec3 reflection = mix(vec3(.40, .42, .40), vec3(.34, .37, .40), sealed);
    shading = u_shellTint * (.08 + .34 * key) + rim * reflection;
    shading += (spill * (bounce * (2.08 + rim * .75) + seamLight)
      + light * sheen * mix(.10, .70, sealed)) * u_glow;
    shading += (fxHash21(gl_FragCoord.xy) - .5) / 255.;
  }
  return vec4((shading * edge + vapor) / coverage, coverage);
}
`;

export const fractureOptics = `
vec4 fxMain(vec2 uv) {
  vec4 source = fxSceneSample(uTex, uv);
  vec2 aspect = vec2(uSceneResolution.x / uSceneResolution.y, 1.);
  float focus = length((uv - u_focusCenter) * aspect);
  float diffusion = .0028 * (1. - smoothstep(.072, .155, focus));
  float defocus = clamp((focus - u_focus) / .34, 0., 1.) / 115.;
  float radius = u_softness * max(diffusion, defocus);
  if (radius <= .0001) return source;
  vec3 optical = source.rgb * 2.;
  // Spread samples across the aperture so thin grazing highlights stay continuous.
  const mat2 turn = mat2(-.737369, .675490, -.675490, -.737369);
  vec2 direction = vec2(1., 0.);
  for (int tap = 0; tap < 10; ++tap) {
    float distance = sqrt((float(tap) + .5) / 10.);
    optical += fxSceneSample(uTex, uv + direction * radius * distance / aspect).rgb;
    direction = turn * direction;
  }
  return vec4(optical / 12., source.a);
}
`;
