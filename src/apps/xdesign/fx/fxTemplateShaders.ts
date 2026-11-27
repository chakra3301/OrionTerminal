// The background bands are cross-sections of an animated height field.
export const phaseField = `
float phaseHeight(vec2 p, float t) {
  return sin(p.x * 4.7 + p.y * 2.8 + sin(p.y * 2.0 - t) * 1.7 + t)
       + .53 * cos(p.x * 7.0 - p.y * 5.8 + sin(p.x * 3.0 + t) - t * 1.3)
       + .22 * sin(p.y * 12.5 + p.x * 7.0 - t * .6);
}
vec4 fxMain(vec2 uv) {
  vec2 p = (uv - .5) * vec2(uResolution.x / uResolution.y, 1.);
  p += (uMouse - .5) * .12;
  float t = uTime * u_drift;
  float h = phaseHeight(p, t);
  vec2 grad = vec2(dFdx(h), dFdy(h)) * uResolution.y;
  vec3 n = normalize(vec3(-grad * .17, 1.));
  float bands = h * u_frequency + p.x * 2.2;
  float filament = pow(.5 + .5 * cos(bands * 6.2831853), 8.);
  float fine = min(1., 0.02 / max(.02, fwidth(bands))) * filament;
  float glint = pow(max(0., dot(n, normalize(vec3(-.5, .6, 1.)))), 12.);
  float pink = smoothstep(-.55, .6, p.x + .35 * h);
  vec3 tint = mix(u_colorA, u_colorB, pink);
  vec3 color = tint * (.05 + glint * .7 + fine * .32 + smoothstep(.1, 1.7, h) * .18);
  color += vec3(.83, .67, .9) * glint * glint * .19;
  color *= 1. - .38 * smoothstep(.4, 1.05, length(p));
  return vec4(color, 1.);
}
`;

// Intersect concentric contour lines with two drifting survey surfaces.
export const surveyField = `
float contour(vec2 p, float time) {
  float angle = atan(p.y, p.x);
  float r = length(p);
  float folds = .06 * sin(angle * 4. + r * 9. - time)
              + .037 * cos(angle * 7. - r * 12. + time);
  return r + folds * smoothstep(.035, .28, r);
}
vec4 fxMain(vec2 uv) {
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  vec2 p = (uv - vec2(.685, .51)) * aspect;
  float time = uTime * u_drift;
  p = fxRotate2(-.2) * p;
  p.y *= 1.2;
  vec2 cursor = (uMouse - vec2(.685, .51)) * aspect;
  p += (p - cursor) * exp(-dot(p - cursor, p - cursor) * 12.) * .08;

  float h = contour(p, time);
  float count = h * u_frequency;
  float distanceToLine = abs(fract(count) - .5);
  float aa = min(.2, fwidth(count));
  float contours = 1. - smoothstep(.045, .045 + aa, distanceToLine);
  float major = 1. - smoothstep(.06, .12 + aa, abs(fract((count + 2.) / 5.) - .5));
  float limit = 1. - smoothstep(.34, .49, h + p.x * .12);
  float lines = contours * limit * (.58 + .42 * major);

  vec2 grid = abs(fract(uv * vec2(32., 18.)) - .5);
  float dots = 1. - smoothstep(.025, .075, length(grid));
  vec3 color = mix(u_colorA, u_colorB, lines * .82 + dots * .11 * (1. - lines));
  float radius = length(p - vec2(.035, -.029));
  float mark = 1. - smoothstep(.008, .011, radius);
  color = mix(color, vec3(.86, .19, .11), mark);
  return vec4(color, 1.);
}
`;

export const aerialSignalBody = `
vec4 fxSignal(vec2 uv, vec2 pointer) {
  float t = uTime * u_drift;
  vec2 cursor = pointer - .5;
  vec2 radial = (uv - pointer) * vec2(1.6, 1.);
  float response = exp(-dot(radial, radial) * 8.) * u_pointer;
  float rowWave = sin(uv.y * 39. + t * 2.7) * sin(uv.y * 71. - t * 2.1);
  float broadWave = sin(uv.y * 9. - t * 2.2);
  float pull = (cursor.x * .19 + rowWave * .016 + broadWave * .017) * response;
  vec2 p = uv + vec2(pull, cursor.y * .036 * response);
  p.x += (.015 * broadWave + .008 * rowWave) * u_echo;
  p.y += sin(p.x * 19. + t * 2.5) * .004 * u_echo;
  vec3 damaged = vec3(0.);
  if (u_sync > 0.) {
    float tick = floor(t * 21.);
    vec2 cells = vec2(39., 24.);
    float cluster = fxHash21(floor(uv * cells / vec2(4., 1.)) + tick * 1.91);
    float square = fxHash21(floor(uv * cells) - tick * 2.3);
    float drop = step(1. - .46 * u_sync, square * .63 + cluster * .37);
    float row = fxHash21(vec2(floor(uv.y * 39.), tick));
    float tear = step(1. - .35 * u_sync, row) * (row - .48);
    p.x += tear * u_sync * .32;
    p = mix(p, (floor(p * cells) + .5) / cells + vec2((cluster - .5) * .22, 0.), drop * .78);
    vec3 lostSignal = mix(u_shadow, vec3(.42, .18, .77), .24 + .76 * square);
    vec3 ghost = texture(uTex, clamp(p + vec2(.013, 0.), .002, .998)).rgb;
    ghost = mix(ghost, lostSignal * (.27 + ghost * .87), pow(u_sync, 1.25) * .90);
    ghost = mix(ghost, mix(lostSignal, ghost.bgr, .38), drop * u_sync * .7);
    damaged = ghost;
  }
  float spacing = (.014 + .013 * (.5 + .5 * sin(t * 2.3 + uv.y * 13.)) + .028 * response) * u_echo;
  float drift = .35 + .65 * cos(uv.y * 10. - t * 2.);
  vec4 base = texture(uTex, clamp(p, .002, .998));
  vec3 nearEcho = texture(uTex, clamp(p + vec2(spacing, spacing * .23 * drift), .002, .998)).rgb;
  vec3 farEcho = texture(uTex, clamp(p + vec2(spacing * 2.4, spacing * -.33), .002, .998)).rgb;
  vec3 opposite = texture(uTex, clamp(p - vec2(spacing * .88, spacing * .27 * drift), .002, .998)).rgb;
  vec3 channels = vec3(nearEcho.r, farEcho.g, opposite.b);
  vec3 color = mix(base.rgb, channels, .47 * u_echo);
  color = mix(color, mix(nearEcho, farEcho, .48), .24 * u_echo);
  float interference = sin(uv.y * 1120. + broadWave * 4. + t * 11.);
  color *= 1. + .034 * interference * u_echo;
  color = mix(color, damaged, smoothstep(0., .91, u_sync));
  return vec4(color, base.a);
}
`;

const aerialColorMath = `
float aerialLuma(vec3 color) {
  return dot(color, vec3(.299, .587, .114));
}

vec3 aerialConeResponse(vec3 color) {
  vec3 linear = mix(color / 12.92, pow((color + .055) / 1.055, vec3(2.4)), step(.04045, color));
  return pow(mat3(
    .4121656, .2118591, .0883098,
    .5362752, .6807190, .2818474,
    .0514576, .1074066, .6302614
  ) * linear, vec3(1. / 3.));
}

vec3 aerialColorRamp(vec3 from, vec3 to, float amount) {
  // Interpolate the cube roots of the cone responses so the violet ramp keeps its chroma.
  vec3 cone = mix(aerialConeResponse(from), aerialConeResponse(to), amount);
  cone *= 1. + .02 * amount * (1. - amount);
  vec3 linear = mat3(
     4.0767245, -1.2681438, -.0041120,
    -3.3072169,  2.6093323, -.7034763,
      .2307591,  -.3411344, 1.7068626
  ) * (cone * cone * cone);
  return mix(linear * 12.92, 1.055 * pow(max(linear, 0.), vec3(1. / 2.4)) - .055, step(.0031308, linear));
}
`;

export const aerialPhotoTone = aerialColorMath + `
vec4 fxMain(vec2 uv) {
  vec4 photo = texture(uTex, uv);
  vec3 exposed = clamp(photo.rgb + u_exposure, 0., 1.);
  vec3 color = mix(vec3(aerialLuma(exposed)), exposed, u_saturation);
  return vec4(clamp(.5 + (color - .5) * u_contrast, 0., 1.), photo.a);
}
`;

export const aerialPixelReveal = aerialColorMath + `
vec4 fxMain(vec2 uv) {
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  vec2 p = (uv - .5) * aspect;
  float radius = 1. - clamp(length(p) * 2. / max(1., aspect.x), 0., 1.);
  vec3 color = aerialColorRamp(u_edgeColor, u_centerColor, radius);
  vec2 cell = floor(p * mix(3., 24., u_scale));
  float threshold = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  float width = mix(.002, .35, u_softness);
  float cutoff = mix(-width, 1. + width, u_cover);
  float coverage = 1. - smoothstep(cutoff - width, cutoff + width, threshold);
  float openingTiles = smoothstep(.87, 1., threshold) * smoothstep(.88, 1., u_cover);
  coverage = min(coverage, 1. - .085 * openingTiles);
  float revealing = smoothstep(0., .02, u_cover) * (1. - smoothstep(.98, 1., u_cover));
  float glow = (1. - smoothstep(0., 2. * width + .02, abs(threshold - cutoff))) * u_glow * revealing;
  vec4 below = texture(uTex, uv);
  float alpha = max(coverage, glow);
  return vec4(below.rgb * (1. - alpha) + color * coverage + glow, 1.);
}
`;

export const aerialWordmark = `
vec4 fxMain(vec2 uv) {
  vec4 ink = texture(uTex, uv);
  if (u_reveal >= 1. || ink.a == 0.) return ink;
  if (u_reveal <= 0.) return vec4(0.);
  const float dividers[4] = float[4](.26910, .46563, .53993, .74687);
  int glyph = 0;
  for (int i = 0; i < 4; i++) {
    if (uv.x >= dividers[i]) glyph = i + 1;
  }
  // The print head travels across each letter's box, including its side bearings.
  const vec2 letterBoxes[5] = vec2[5](
    vec2(.04375, .28750), vec2(.25069, .48403), vec2(.44722, .55833),
    vec2(.52153, .76528), vec2(.72847, .95694)
  );
  vec2 box = letterBoxes[glyph];
  float order = (.5 * (box.x + box.y) + .0942) / 1.188;
  float progress = clamp((u_reveal - order * u_stagger) / max(.02, 1. - u_stagger), 0., 1.);
  if (progress <= 0.) return vec4(0.);
  float pitch = .3776 * (.05 + .10 * u_inkGap);
  float row = (uv.y - .337926) / pitch;
  float rowStart = floor(row);
  float inkWidth = mix(.60, 1., smoothstep(.30, .75, progress));
  float edge = max(fwidth(row), .001);
  float rows = smoothstep(0., edge, fract(row)) * (1. - smoothstep(inkWidth - edge, inkWidth, fract(row)));
  float local = (uv.x - box.x) / (box.y - box.x);
  float rowDelay = .25 * (.651795 - .337926 - rowStart * pitch) / .363432;
  float pull = clamp((progress - rowDelay) / .40, 0., 1.);
  float printed = mix(-.10, 1.10, 1. - pow(1. - pull, 3.));
  float head = 1. - smoothstep(printed, printed + .018, local);
  ink.a *= mix(rows * head, 1., smoothstep(.65, 1., progress));
  return ink;
}
`;

export const aerialOverlay = aerialColorMath + `
vec4 fxMain(vec2 uv) {
  vec4 scene = texture(uTex, uv);
  float luma = clamp(aerialLuma(scene.rgb), 0., 1.);
  float ramp = smoothstep(0., 1., luma) * (2. * u_scale) - 2. * (.2501 + u_phase);
  float mirror = abs(mod(-ramp, 2.) - 1.);
  vec3 grade = mirror < .5
    ? aerialColorRamp(u_low, u_mid, mirror * 2.)
    : aerialColorRamp(u_mid, u_high, mirror * 2. - 1.);
  return vec4(grade, scene.a);
}
`;

export const aerialFilmGrain = aerialColorMath + `
float aerialGrainSample(uvec2 pixel, uint frame) {
  uint bits = pixel.x * 0x9e3779b9u ^ pixel.y * 0x85ebca6bu ^ frame * 0xc2b2ae35u;
  bits = (bits ^ (bits >> 16u)) * 0x85ebca6bu;
  bits = (bits ^ (bits >> 13u)) * 0xc2b2ae35u;
  bits ^= bits >> 16u;
  return float(bits >> 8u) / 16777216.;
}

vec4 fxMain(vec2 uv) {
  vec4 source = texture(uTex, uv);
  uvec2 pixel = uvec2(uv * min(uSceneResolution, uResolution));
  uint frame = uint(max(0., uTime * u_speed * 60.));
  float soft = aerialGrainSample(pixel / 2u, frame + 1u);
  float sharp = aerialGrainSample(pixel, frame);
  float grain = mix(sharp, soft, .14) - .5;
  float bunching = aerialGrainSample(pixel / 32u, frame + 2u) - .5;
  grain *= 1. + bunching * u_clump;
  vec3 colorNoise = vec3(
    aerialGrainSample(pixel, frame + 3u),
    aerialGrainSample(pixel, frame + 4u),
    aerialGrainSample(pixel, frame + 5u)
  ) - .5;

  vec2 sampleOffset = .65 / uResolution;
  vec3 softSource = (
    texture(uTex, uv - sampleOffset).rgb + texture(uTex, uv + sampleOffset).rgb +
    texture(uTex, uv + sampleOffset * vec2(-1., 1.)).rgb +
    texture(uTex, uv + sampleOffset * vec2(1., -1.)).rgb
  ) * .25;
  float density = mix(.054, .041, smoothstep(.12, .55, aerialLuma(source.rgb)));
  vec3 undercoat = mix(source.rgb, softSource + density, u_amount);
  float luma = aerialLuma(undercoat);
  float rolloff = mix(1.12, .32, smoothstep(.55, 1., luma));
  float shadow = mix(.55, 1., smoothstep(.03, .24, luma));
  float amount = u_amount * 1.5;
  vec3 base = mix(vec3(.16), undercoat, smoothstep(.04, .32, luma));
  vec3 noisy = undercoat + ((grain * 2. - .4) * base + colorNoise * u_chromatic * .25)
    * (.18 * amount * shadow * rolloff);

  float crush = u_crush * amount;
  float contrast = 1. + 1.85 * crush;
  float crushed = clamp((luma - .5 + .22 * (grain - .2) * crush) * contrast + .5, 0., 1.);
  vec3 chroma = noisy - aerialLuma(noisy);
  vec3 color = mix(noisy, crushed + chroma * (1. + .18 * crush), crush);
  return vec4(max(color, 0.), source.a);
}
`;
export const transitTunnel = `
vec4 fxMain(vec2 uv) {
  float aspect = uSceneResolution.x / uSceneResolution.y;
  vec2 screen = uv * 2. - 1.;
  screen *= 1. + u_curvature * screen.yx * screen.yx;

  vec2 aim = (uMouse - .5) * u_steering;
  vec3 forward = normalize(vec3(-aim.x * aspect, -aim.y * .72, 1.));
  vec3 right = normalize(cross(vec3(0., 1., 0.), forward));
  vec3 up = cross(forward, right);
  vec3 ray = right * screen.x * aspect + up * screen.y + forward * 1.56;

  // A ray hits whichever of the four corridor planes it reaches first.
  vec2 across = ray.xy / vec2(aspect, 1.);
  float nearest = max(abs(across.x), abs(across.y));
  float distanceToWall = 1. / max(nearest, .001);
  bool side = abs(across.x) > abs(across.y);
  float acrossWall = side ? sign(across.x) * across.y : -sign(across.y) * across.x;
  acrossWall *= distanceToWall;
  float z = ray.z * distanceToWall;
  float row = z / u_spacing + fract(uTime * u_speed) + u_travel;
  float rowWidth = max(fwidth(row), .001);
  float acrossWidth = max(fwidth(acrossWall), .001);
  float seam = abs(fract(row + .5) - .5);
  float rib = 1. - smoothstep(.015, .015 + rowWidth * .83, seam);
  float corner = 1. - smoothstep(.004, .004 + acrossWidth, 1. - abs(acrossWall));
  float haze = exp(-.107 * z);
  float ribs = max(rib * (1. - smoothstep(.16, .69, rowWidth)), corner);

  float band = fract(row) - .5;
  vec2 typeUv = vec2(.5 + acrossWall * (side ? .55 : .76) - band * .086, .5 + band * .79);
  float withinPanel = step(abs(acrossWall), .91) * (1. - smoothstep(.37, .47, abs(band)));
  vec3 ink = texture(uTex, clamp(typeUv, vec2(0.), vec2(1.))).rgb * withinPanel;
  ink *= 1. - smoothstep(.12, .51, rowWidth);
  float colorLoss = smoothstep(2.85, 8.8, z);
  vec3 lettering = mix(ink * min(1., 1.36 * haze), ink * u_gridColor * .74 * haze, colorLoss);

  float centerGlow = exp(-dot(across, across) * 96.) * .39;
  vec3 background = vec3(.004, .005, .008) + u_gridColor * (.018 * haze + centerGlow);
  vec3 frames = u_gridColor * ribs * (.76 * haze + .027);
  return vec4(background + max(lettering, frames), 1.);
}
`;

export const transitLedPanel = `
vec4 fxMain(vec2 uv) {
  vec2 cells = vec2(u_columns, u_columns * uSceneResolution.y / uSceneResolution.x * 1.52);
  vec2 grid = uv * cells;
  grid.y += mod(floor(grid.x), 2.) * .5;
  vec2 cell = floor(grid);
  vec2 dotUv = fract(grid) - .5;
  vec2 center = (cell + vec2(.5, .5 - mod(cell.x, 2.) * .5)) / cells;
  vec2 pixel = clamp(cells / uResolution * .45, vec2(.003), vec2(.5));

  vec3 source = mix(texture(uTex, center).rgb, texture(uTex, uv).rgb, .27);
  vec3 channelDistance = abs(dotUv.x - u_split * vec3(-.22, 0., .22));
  vec3 rgb = 1. - smoothstep(vec3(.215 - pixel.x), vec3(.285 + pixel.x), channelDistance);
  float rows = 1. - smoothstep(.346 - pixel.y, .47 + pixel.y, abs(dotUv.y));
  float detail = 1. - smoothstep(.31, .64, max(pixel.x, pixel.y));
  vec3 led = source * (.035 + 1.25 * rgb * rows);
  vec3 plate = led + vec3(.002, .002, .003) * (rgb * rows);
  return vec4(mix(texture(uTex, uv).rgb, plate, u_matrix * detail), 1.);
}
`;

export const strataPavilion = `
const int STRATA_COLUMNS = 30;
const float STRATA_PITCH = .0465;
const float STRATA_MIDDLE = float(STRATA_COLUMNS - 1) * .5;

// Intersect a solid slat and return its nearest face and brushed-metal finish.
float strataSlat(vec3 origin, vec3 inverseRay, vec3 center, vec3 halfSize,
  vec3 metal, float lift, out vec3 finish) {
  vec3 relative = origin - center;
  vec3 a = (-halfSize - relative) * inverseRay;
  vec3 b = (halfSize - relative) * inverseRay;
  vec3 near = min(a, b);
  vec3 far = max(a, b);
  float hit = max(near.x, max(near.y, near.z));
  if (hit > min(far.x, min(far.y, far.z))) return 10.;

  vec3 local = relative + hit / inverseRay;
  vec3 edge = max(halfSize - abs(local), 0.);
  bool broadFace = near.x >= max(near.y, near.z);
  bool top = near.y >= near.z && !broadFace;
  float rim = broadFace ? min(edge.y, edge.z) : top ? min(edge.x, edge.z) : min(edge.x, edge.y);
  float bevel = 1. - smoothstep(.0005, .0039, rim);
  float groove = sin(local.y * 135. + 2.4 * sin(local.z * 27.));
  float broad = .49 + .048 * sin(local.y * 20. + local.z * 6.) + .012 * groove;
  float sheen = broadFace ? broad : top ? .91 : .96;
  float lip = broadFace && local.y < -halfSize.y + .004 ? .095 : .23;
  finish = metal * (sheen + bevel * lip + lift * (.34 + bevel * .31));
  return hit;
}

vec4 fxMain(vec2 uv) {
  vec4 background = texture(uTex, uv);
  float aspect = uSceneResolution.x / uSceneResolution.y;
  float fold = u_fold;
  float scale = u_scale * mix(1.19, 1., fold);
  vec2 center = vec2(mix(.5, .505, fold), mix(.50, .466, fold));
  vec2 screen = (uv - center) * vec2(aspect, 1.) / scale;
  if (abs(screen.x) > .88 || abs(screen.y) > .76) return background;

  float angle = max(.001, radians(u_angle) * fold);
  float elevation = max(.001, radians(u_elevation) * fold);
  vec3 right = vec3(cos(angle), 0., sin(angle));
  vec3 up = vec3(sin(angle) * sin(elevation), cos(elevation), -cos(angle) * sin(elevation));
  vec3 camera = cross(right, up);
  vec3 inverseRay = -1. / camera;
  vec3 rayPoint = right * screen.x + up * screen.y;
  vec3 origin = rayPoint + camera * 3.;

  const float ROW_WIDTH = .092;
  const float ROW_OFFSET = .103;
  const float EDGE_Z = ROW_WIDTH + ROW_OFFSET;
  float slope = camera.x / camera.z;
  float centerX = rayPoint.x - rayPoint.z * slope;
  float reach = abs(slope) * EDGE_Z + STRATA_PITCH * .28;
  int first = max(0, int(ceil((centerX - reach) / STRATA_PITCH + STRATA_MIDDLE)));
  int last = min(STRATA_COLUMNS - 1, int(floor((centerX + reach) / STRATA_PITCH + STRATA_MIDDLE)));

  // One longitudinal coordinate drives the paired panels. Gate it to the
  // projected pavilion so visiting the wordmark never raises a remote panel.
  vec2 pointer = (uMouse - center) * vec2(aspect, 1.) / scale;
  float pointerX = pointer.x / right.x;
  float picked = pointerX / STRATA_PITCH + STRATA_MIDDLE;
  float drift = sin(uTime * u_drift) * .37;
  float gate = u_hover * (1. - smoothstep(.127, .245, abs(pointer.y - pointerX * up.x - .038)));

  for (int column = first; column <= last; ++column) {
    float part = float(column) / float(STRATA_COLUMNS - 1);
    float x = (float(column) - STRATA_MIDDLE) * STRATA_PITCH;
    vec3 material = column < 16 ? u_silver : u_brass;
    float response = gate * (1. - smoothstep(.24, 1.06, abs(float(column) - picked)));
    float nearer = 10.;
    vec3 color = vec3(0.);
    for (int row = 0; row < 2; ++row) {
      float side = float(row) * 2. - 1.;
      float stagger = row == 1 ? 1.18 * smoothstep(.04, .25, part) : 0.;
      float swell = sin(part * 9.85 - 1.87 + side * .49 + drift - stagger);
      float divider = -.085 + .138 * sin(part * 6.24 - .53 - drift * .4) + .053 * smoothstep(.82, 1., part);
      float upper = .075 + .19 * (.5 + .5 * sin(part * 5.65 - 2.5));
      float lower = .090 + .18 * (.5 + .5 * sin(part * 5.65 - .45));
      float flatBottom = row == 0 ? divider - .025 - lower : divider + .025;
      float flatTop = row == 0 ? divider - .025 : divider + .025 + upper;
      float base = mix(flatBottom, -.142 + swell * .028 * u_wave, fold);
      float top = mix(flatTop, .059 + (.101 * swell + .013 * part) * u_wave, fold);
      top += response * u_lift * .107;
      float halfHeight = (top - base) * .5;
      vec3 plate = vec3(x, base + halfHeight, ROW_OFFSET * side);
      vec3 surface;
      float distance = strataSlat(origin, inverseRay, plate, vec3(STRATA_PITCH * .25, halfHeight, ROW_WIDTH), material, response, surface);
      if (distance < nearer) { nearer = distance; color = surface; }
    }
    // The ray sees columns in increasing x order, so no farther column can
    // occlude either of the surfaces in this one.
    if (nearer < 10.) return vec4(color, 1.);
  }
  return background;
}
`;

export const strataLettering = `
vec4 fxMain(vec2 uv) {
  vec4 text = texture(uTex, uv);
  if (u_ink >= 1.) return text;
  if (u_ink <= 0. || text.a <= 0.) return vec4(0.);

  vec2 pix = 1.45 / uResolution;
  float inside = min(min(texture(uTex, uv + vec2(pix.x, 0.)).a, texture(uTex, uv - vec2(pix.x, 0.)).a),
                     min(texture(uTex, uv + vec2(0., pix.y)).a, texture(uTex, uv - vec2(0., pix.y)).a));
  float trace = smoothstep(0., .21, u_ink) * clamp(text.a - inside, 0., 1.);
  float sweep = smoothstep(.27, .88, u_ink + .14 * sin(uv.x * 29. + uv.y * 22.) - uv.x * .10);
  return vec4(text.rgb, max(trace * .76, text.a * max(sweep, smoothstep(.83, 1., u_ink))));
}
`;
