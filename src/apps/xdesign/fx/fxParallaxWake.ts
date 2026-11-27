export const parallaxWakeGLSL = `
float wakeDepth(vec2 p) {
  vec2 size = vec2(textureSize(uSrc, 0));
  float ratio = (uSceneResolution.x / uSceneResolution.y) / (size.x / size.y);
  vec2 fit = min(vec2(1.), vec2(ratio, 1. / ratio));
  vec4 map = texture(uSrc, clamp((p - .5) * fit + .5, 0., 1.));
  if (map.a > .999) return map.r;
  return mix(1. - dot(texture(uTex, p).rgb, vec3(.299, .587, .114)), map.r, map.a);
}

vec2 wakeProject(vec2 uv, vec2 steering) {
  // Read the height field along the displaced ray. A single sample leaves
  // the outer silhouette pinned to its original screen coordinates.
  vec2 p = uv;
  vec2 lens = (uv - .5) * u_projection * .067;
  float anchor = u_pivot > .5 ? .6 : .16;
  for (int i = 0; i < 5; i++) {
    float depth = wakeDepth(p);
    float weight = clamp((depth - anchor) / max(.2, u_range), -.55, 1.);
    p = mix(p, uv - (steering + lens) * weight * u_depthAmount, .5);
  }
  return p;
}

vec3 wakeGrade(vec3 sampleColor) {
  float sky = smoothstep(.14, .76, sampleColor.g);
  vec3 shade = sampleColor * vec3(.88, .69, .91) + vec3(.124, .066, .137);
  vec3 blue = vec3(.305, .652, .866) + (sampleColor - vec3(.024, .78, .80)) * .32;
  return mix(sampleColor, mix(shade, blue, sky), u_grade);
}

vec3 wakeAcquire(vec2 uv, vec2 p, vec3 color) {
  float loss = u_sync;
  float time = uTime * u_drift;
  float gate = smoothstep(.08, .64, loss);
  float reach = 1. - length((uv - vec2(.51, .52)) * vec2(1.15, .87));
  float cloud = fxNoise2(uv * vec2(12., 8.) + vec2(time * 3., 0.));
  float recovery = smoothstep(.49, .70, reach * .30 + cloud * .24 + (1. - loss) * .62);
  recovery *= smoothstep(0., .18, 1. - loss);
  float pulse = smoothstep(.06, .39, loss) * (1. - smoothstep(.67, 1., loss));
  vec2 cells = vec2(mix(38., 16., u_blocks));
  cells.y /= uResolution.x / uResolution.y;
  vec2 grid = (uv + vec2(cloud - .5, 0.) * pulse * .052) * cells;
  vec2 id = floor(grid);
  vec2 edge = min(fract(grid), 1. - fract(grid));
  float tick = floor(time * 23.);
  float packet = fxHash21(id + tick * 2.1);
  float group = fxHash21(floor(id / vec2(4., 2.)) + floor(tick * .4));
  float spread = smoothstep(.14, .49, loss) * (1. - smoothstep(.82, .985, loss));
  float square = smoothstep(1. - spread * .47 * u_breakup, 1.03 - spread * .47 * u_breakup,
    packet * .65 + group * .35);
  square *= smoothstep(0., .19, min(edge.x, edge.y));
  vec2 tile = (id + .5) / cells;
  vec3 sampled = wakeGrade(texture(uTex, mix(tile, p, .26) + vec2((group - .5) * .39, 0.)).rgb);
  vec3 signal = mix(vec3(.23, .10, .45), sampled * vec3(.56, 1.14, 1.40), recovery);
  vec3 violet = u_shadow * (.40 + reach * .67) + color * vec3(.04, .083, .17) * pow(max(0., reach), 3.);
  color = mix(color, violet, gate * (1. - recovery * .85));
  return mix(color, signal * (.62 + .56 * group), square * (.50 + .40 * pulse));
}

vec3 wakeHaze(vec2 uv, vec2 p, vec2 steering, float shift, vec3 color, float entrance) {
  float body = 1. - smoothstep(.24, .57, uv.y);
  float density = smoothstep(.015, .18, shift);
  float veil = 0.;
  vec2 center = vec2(.54, .5) - steering * vec2(.17, .09);
  float ripple = sin(p.y * 138. + p.x * 34.) * .0037;
  vec2 fan = (vec2(steering.x, steering.y + .018) * mix(1.06, -1.68, body)) + vec2(ripple, 0.);
  for (int i = 1; i <= 7; i++) {
    float t = float(i) / 7.;
    vec2 smear = p + fan * t + vec2(0., (t - t * t) * body * shift);
    veil += (1. - smoothstep(.07, .76, texture(uTex, smear).g)) * (1. - t * .55);
  }
  veil *= .20;
  float fringe = max(0., veil - (1. - smoothstep(.05, .72, texture(uTex, p).g)) * .55);
  float field = exp(-dot((uv - center) * vec2(1., .68), (uv - center) * vec2(1., .68)) * 3.5);
  vec3 ink = mix(u_trailTint, vec3(.27, .36, .92), .25 + .25 * body);
  color = mix(color, ink, (fringe * (.61 + .31 * body) + field * (.075 + .23 * body)) * density * u_trailIntensity);
  float sweep = smoothstep(.31, .83, uv.x + (uv.y - .5) * .11);
  color = mix(color, vec3(.16, .30, .83) + color * .24, sweep * entrance * .60 * u_grade);
  return color;
}

vec4 fxDepthWake(vec2 uv, vec2 pointer) {
  vec2 axes = vec2(u_mouseAxes > 1.5 ? 0. : 1., u_mouseAxes > .5 && u_mouseAxes < 1.5 ? 0. : 1.);
  vec2 movement = (pointer - uPreviousMouse) * axes;
  vec2 steering = (pointer - .5) * vec2(.66, .32) * u_pointer;
  // The first sweep travels through the same projected surface as the cursor.
  float entrance = (1. - smoothstep(.15, .63, u_sync)) * smoothstep(0., .11, u_sync);
  steering += vec2(.28, -.047) * entrance * u_breakup;
  float shift = max(abs(steering.x), abs(steering.y));
  vec2 p = wakeProject(uv, steering);
  float depth = wakeDepth(p);
  // The tighter ripples break up the head's contour while the shallower
  // background and the broader shoulder wake remain soft.
  float ripple = sin(p.y * 173. + p.x * 63.) + .42 * sin(p.y * 283. - p.x * 49.);
  float nearHead = smoothstep(.34, .63, uv.y) * smoothstep(.07, .44, depth);
  p.x += ripple * nearHead * u_fluidity * u_projection * (.0018 + .040 * shift);
  vec2 offset = vec2(.009, -.004) * u_projection * (.5 + depth + shift);
  vec4 crisp = texture(uTex, p);
  float shoulder = 1. - smoothstep(.24, .57, uv.y);
  float shoulderWake = shoulder * smoothstep(.014, .16, shift) * u_trailIntensity;
  vec3 fringe = vec3(texture(uTex, p + offset).r, crisp.g, texture(uTex, p - offset).b);
  vec3 color = wakeGrade(crisp.rgb) + (fringe - crisp.rgb) * (.63 * u_projection * (1. - shoulderWake));
  float contour = abs(wakeDepth(p + offset) - wakeDepth(p - offset));
  color += vec3(-.035, .18, .24) * smoothstep(.018, .17, contour) * u_projection * (1. - shoulderWake);
  if (shoulderWake > .001) {
    vec2 blur = steering * vec2(.54, .22);
    vec3 soft = texture(uTex, p - blur * .60).rgb + texture(uTex, p - blur * .24).rgb
      + crisp.rgb * 2. + texture(uTex, p + blur * .37).rgb + texture(uTex, p + blur).rgb;
    color = mix(color, wakeGrade(soft / 6.), shoulderWake);
  }
  vec2 separation = (steering + vec2(.029, -.012)) * (depth + .2) * .39;
  float delayedEdge = abs(texture(uTex, p + separation).g - crisp.g);
  color = mix(color, u_trailTint, delayedEdge * (.09 + shift * .33) * u_trailIntensity);
  if (shift > .008) color = wakeHaze(uv, p, steering, shift, color, entrance);

  // A few translucent squares remain visible on the cyan backing.
  vec2 cells = vec2(36., 22.);
  vec2 id = floor(uv * cells);
  float stamp = step(.991, fxHash21(id + 6.4));
  float paper = smoothstep(.29, .71, crisp.g);
  color += vec3(-.014, .056, .036) * stamp * paper * u_grade;

  float dt = uDeltaTime;
  if (dt > 0. && u_trailIntensity > 0.) {
    vec2 radial = (uv - pointer) * vec2(1.6, 1.);
    float brush = exp(-dot(radial, radial) / mix(.045, .72, u_trailRadius));
    float impulse = smoothstep(.008, .65, length(movement) / dt);
    float flow = brush * impulse * u_fluidity;
    vec2 curl = vec2(fxNoise2(uv * 17. + uTime * 1.3) - .5,
                     fxNoise2(uv * 16. - uTime * 1.1 + 28.) - .5);
    vec2 carried = uv + movement * (.21 + flow * 1.6) + curl * flow * dt * .21;
    vec4 old = texture(uHistory, clamp(carried, 0., 1.));
    float contrast = smoothstep(.035, .38, length(color - old.rgb));
    float decay = pow(mix(.14, .991, 1. - pow(1. - u_persistence, 2.4)), dt * 60.);
    float history = min(.957, decay * u_trailIntensity * (1.30 + .17 * brush));
    vec3 stained = mix(old.rgb, u_trailTint, brush * impulse * contrast * .43);
    color = mix(color, stained, old.a * history * (1. - smoothstep(.12, .5, u_sync)));
  }
  if (u_sync > 0.) color = wakeAcquire(uv, p, color);
  return vec4(color, crisp.a);
}
`;

export const parallaxSurfaceGLSL = `
float surfaceDepth(vec2 uv, vec2 spacing) {
  vec2 dx = vec2(spacing.x, 0.);
  vec2 dy = vec2(0., spacing.y);
  return .4 * wakeDepth(uv) + .15 * (
    wakeDepth(uv + dx) + wakeDepth(uv - dx) + wakeDepth(uv + dy) + wakeDepth(uv - dy)
  );
}

vec2 intersectSurface(vec2 uv, vec2 ray) {
  vec2 origin = uv + ray * u_pivot;
  float nearZ = 0.;
  float farZ = 0.;
  float nearHit = 1. - wakeDepth(origin);
  float farHit = nearHit;
  for (int i = 1; i <= 12; i++) {
    nearZ = farZ;
    nearHit = farHit;
    farZ = float(i) * u_range / 12.;
    farHit = 1. - wakeDepth(origin - ray * farZ) - farZ;
    if (farHit < 0.) break;
  }
  if (farHit >= 0.) return origin - ray * farZ;

  for (int i = 0; i < 4; i++) {
    float midZ = .5 * (nearZ + farZ);
    float hit = 1. - wakeDepth(origin - ray * midZ) - midZ;
    if (hit < 0.) {
      farZ = midZ;
      farHit = hit;
    } else {
      nearZ = midZ;
      nearHit = hit;
    }
  }
  float fraction = clamp(nearHit / max(.00001, nearHit - farHit), 0., 1.);
  return origin - ray * mix(nearZ, farZ, fraction);
}

float surfaceRandom(vec2 p, vec2 direction, float seed) {
  return fract(sin(dot(p, direction)) * seed);
}

float surfaceSlope(vec2 id, vec2 distance) {
  vec2 slope = vec2(
    surfaceRandom(id, vec2(127.1, 311.7), 43758.5453),
    surfaceRandom(id, vec2(269.5, 183.3), 43758.5453)
  );
  return dot(2. * slope - 1., distance);
}

float surfaceNoise(vec2 uv) {
  vec2 cell = floor(uv);
  vec2 f = fract(uv);
  vec2 blend = smoothstep(vec2(0.), vec2(1.), f);
  vec2 x = vec2(1., 0.);
  vec2 y = x.yx;
  float low = mix(surfaceSlope(cell, f), surfaceSlope(cell + x, f - x), blend.x);
  float high = mix(surfaceSlope(cell + y, f - y), surfaceSlope(cell + 1., f - 1.), blend.x);
  return mix(low, high, blend.y);
}

vec2 surfaceCurl(vec2 uv, float t) {
  vec2 p = uv + t * vec2(.25, .15);
  vec2 e = vec2(.04, 0.);
  return vec2(
    surfaceNoise(p + e.yx) - surfaceNoise(p - e.yx),
    surfaceNoise(p - e) - surfaceNoise(p + e)
  ) / .08;
}

vec4 fxSurfaceWake(vec2 uv, vec2 pointer) {
  vec2 pull = (pointer - .5) * u_pointer;
  vec2 hit = intersectSurface(uv, .2 * u_depthAmount * pull);
  vec2 spacing = 1.5 / vec2(textureSize(uSrc, 0));
  vec2 e = 2.5 / uResolution;
  float depth = surfaceDepth(hit, spacing);
  vec2 slope = vec2(
    surfaceDepth(hit + vec2(e.x, 0.), spacing) - surfaceDepth(hit - vec2(e.x, 0.), spacing),
    surfaceDepth(hit + vec2(0., e.y), spacing) - surfaceDepth(hit - vec2(0., e.y), spacing)
  );
  float surface = smoothstep(.08, .28, depth);
  vec2 center = .5 + pull;
  vec2 contour = 18. * u_projection * slope;
  vec2 projected = hit + contour + (hit - center) * (.45 * depth * u_projection);
  vec2 brushUV = (projected - center) * vec2(uResolution.x / uResolution.y, 1.);
  float radius = mix(.12, .5, u_trailRadius);
  float brush = exp(-2. * dot(brushUV, brushUV) / (radius * radius));

  // The scene clock is in seconds. Keep the pixel breaks and the fluid field on the same clock.
  float frame = uTime * u_drift * 60.;
  float time = frame * .035;
  vec2 eddy = surfaceCurl(brushUV * 3.5 + contour * 5., time);
  vec2 ripple = surfaceCurl(brushUV * 7. - eddy * .8, time * 1.4);
  vec2 displaced = mix(eddy, ripple, .35) * (brush * u_fluidity * .08);

  vec2 grid = projected * mix(vec2(152., 38.), vec2(2., 14.), u_blocks);
  grid.x += floor(depth * 16.) * .5;
  vec2 tile = floor(grid);
  float tilePhase = surfaceRandom(tile, vec2(127.1, 311.7), 43758.5453);
  float jitter = surfaceRandom(tile + floor(frame * .18 + tilePhase * 6.), vec2(39.34, 19.83), 23421.63);
  float threshold = u_breakup * .55 * (brush * .75 + length(slope) * 4.8 * surface) * mix(.4, 1., surface);
  float broken = 1. - step(threshold, jitter);
  displaced += broken * (fract(jitter * vec2(19.31, 37.1)) - .5)
    * vec2(.03 + .09 * u_breakup, .01 * u_breakup);
  displaced *= mix(.4, 1.35, surface);

  vec4 clean = texture(uTex, hit);
  vec2 sampleUV = hit + displaced;
  float separation = (1.8 * length(displaced) + .008 * broken) * u_breakup;
  vec4 current = texture(uTex, sampleUV);
  current.r = texture(uTex, sampleUV + vec2(separation, 0.)).r;
  current.b = texture(uTex, sampleUV - vec2(separation, 0.)).b;

  float wisp = smoothstep(-.25, .75, surfaceNoise(brushUV * 6. - eddy * 1.2 + time * vec2(.9, -.6)));
  float streak = brush * u_trailIntensity * mix(.45, 1., wisp) * mix(.2, 1.25, surface);
  float block = broken * mix(.35, 1., fract(jitter * 7.11));
  float ridge = smoothstep(.7, .95, .5 + .5 * sin(45. * depth - 2. * time));
  float light = .8 * streak + brush * surface * (1.1 * block + .5 * ridge * u_trailIntensity);
  current.rgb += u_trailTint * light * (1. - .35 * current.rgb);
  float border = step(.92, max(fract(grid.x), fract(grid.y))) * block * mix(.3, 1., surface);
  current.rgb = mix(current.rgb, 1.2 * u_trailTint, border * .6 * u_trailIntensity * step(.1, u_trailIntensity));

  vec4 previous = texture(uHistory, hit - eddy * (.003 * u_fluidity * surface));
  float decay = pow(mix(.82, .965, u_persistence), max(uDeltaTime * 60., 1.));
  float historyAvailable = previous.a * step(.001, previous.r + previous.g + previous.b);
  vec3 residue = mix(clean.rgb, previous.rgb, historyAvailable * decay);
  float fresh = min(1., brush * 1.6);
  vec3 difference = abs(previous.rgb - clean.rgb);
  float trace = min(1., 2. * max(difference.r, max(difference.g, difference.b)));
  vec3 afterglow = u_trailTint * (.15 * trace * decay * u_trailIntensity * surface * historyAvailable);
  return vec4(mix(residue, current.rgb, fresh) + afterglow * step(fresh, .99) * step(.02, trace), current.a);
}
`;
