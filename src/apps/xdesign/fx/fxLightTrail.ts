import { numberParam } from './fxEffectParams';
import type { FxEffectSpec } from './fxModel';
import { nextVisualRevision, visualRevision } from './fxVisualRevisions';

export const LIGHT_TRAIL_POINTER_RATE = 21;
export const LIGHT_TRAIL_FLUID_VERSION = 12;

export function reviseLightTrail(old: FxEffectSpec): FxEffectSpec {
  const previous = visualRevision({
    ...old,
    defaultBlend: 'add',
    isolatedHistory: true,
    frag: old.frag.replace('max(uDeltaTime,1./60.)', '(u_renderVersion>1.5?max(0.,uDeltaTime):max(uDeltaTime,1./60.))'),
  }, {
    color: '#0082f7', colorMix: .5, glow: .35, turbulence: .3, trackMouse: 0,
  }, 'vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}');

  const controls = previous.params.map(param => {
    switch (param.key) {
      case 'size': return numberParam('size', 'Radius', .4);
      case 'persistence': return numberParam('persistence', 'Tail', .5);
      case 'intensity': return numberParam('intensity', 'Strength', .6);
      case 'glow': return { ...param, label: 'Bloom' };
      default: return param;
    }
  });

  const legacy = nextVisualRevision(previous, `
vec2 trailPointer(vec2 mouse) {
  vec2 axes = vec2(u_mouseAxes>1.5 ? 0. : 1., u_mouseAxes>.5&&u_mouseAxes<1.5 ? 0. : 1.);
  return u_position + (mouse-.5)*axes*(1.+u_trackMouse);
}

vec2 trailAuto(float time) {
  return u_position + vec2(sin(time*u_speed),cos(time*u_speed*1.3))*.3;
}

vec4 fxRevisedMain(vec2 uv) {
  float dt = uDeltaTime;
  if (dt<=0.) return texture(uHistory,uv);
  vec2 aspect = vec2(uResolution.x/uResolution.y,1.);
  vec2 head = u_auto>.5 ? trailAuto(uTime) : trailPointer(uMouse);
  vec2 tail = u_auto>.5 ? trailAuto(uTime-dt) : trailPointer(uPreviousMouse);
  vec2 displacement = head-tail;
  float speed = length(displacement*aspect)/dt;
  float movement = 1.-exp(-speed*2.8);
  float radius = .014+u_size*.184;
  float distance = trailSegment(uv*aspect,tail*aspect,head*aspect);
  float broad = exp(-pow(distance/max(.001,radius),2.));
  float core = exp(-pow(distance/max(.001,radius*.30),2.));
  float outer = exp(-pow(distance/max(.001,radius*1.55),2.));
  vec3 tint = clamp(u_color*vec3(1.,.72,1.)+vec3(.23,0.,.03),0.,1.);
  vec3 hot = mix(tint,vec3(1.,.94,1.),clamp(u_colorMix*1.65,0.,1.));
  float emission = u_intensity*u_colorAlpha*movement*(1.-exp(-dt*44.));
  vec3 stroke = emission*(hot*core*2.10+tint*(broad*.64+outer*u_glow*.50));
  vec2 flow = vec2(fxNoise2(uv*21.+uTime*1.8),fxNoise2(uv*21.+14.-uTime*2.))-.5;
  vec2 historyUV = uv-flow*(.25*u_turbulence*dt)/aspect;
  historyUV -= displacement*(.68+u_distortion*.65);
  vec4 history = texture(uHistory,historyUV);
  float loss = dt*mix(4.65,.78,u_persistence);
  vec3 carried = max(history.rgb*history.a-loss,0.);
  carried.r *= exp(-dt*5.5*(1.-movement));
  carried.g *= exp(-dt*3.2*(1.-movement));
  vec3 energy = clamp(stroke+carried,0.,1.);
  float alpha = max(energy.r,max(energy.g,energy.b));
  return vec4(alpha>.001?energy/alpha:vec3(0.),alpha);
}`, controls);

  const brush = nextVisualRevision({
    ...legacy,
    frag: legacy.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV3')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV3'),
  }, `
vec3 trailEnergy(vec2 uv) {
  vec4 sampleValue = texture(uHistory, uv);
  return sampleValue.rgb * sampleValue.a;
}

vec3 trailCrescent(vec2 p, vec3 hot, vec3 cool, float gain, float charge, bool shielded) {
  // The outside follows a sphere's limb. A wider inside falloff gives the light depth.
  float sphere = mix(2.35, 3.12, charge);
  vec2 radial = p - vec2(0., sphere);
  float phase = atan(-radial.x, -radial.y) / mix(.43, shielded ? 1.45 : 1.12, u_persistence);
  float end = clamp(phase, 0., 1.);
  float taper = mix(1., .13, smoothstep(.06, 1., end));
  float edge = length(radial) - sphere;
  float outside = 1. - smoothstep(.42 * taper, .46 * taper + .04, edge);
  float inside = exp(-pow(min(edge, 0.) / (.94 * taper), 2.));
  float fade = smoothstep(-.21, .09, phase) * pow(1. - end, 1.26);
  float crescent = outside * inside * fade;
  float arcGlow = exp(-abs(edge) / (.48 * taper + .08)) * fade * u_glow;

  float cap = length(p * (shielded ? vec2(1.07, 1.16) : vec2(1.))) / mix(.56, .74, charge);
  float core = exp(-cap * cap * 1.65);
  float bloom = exp(-cap * cap * .43) * (.20 + u_glow * .76);
  return hot * core * gain * 1.14 + cool * bloom
    + mix(cool, hot, .15 * (1. - end)) * (crescent * 1.91 + arcGlow * .53) * charge;
}

vec3 trailForceField(vec2 p, float width, vec3 hot, vec3 cool, float charge, float spectral) {
  // A bow in front of the core gives the shield a clear rim and an open wake.
  float shoulder = p.y + .06;
  float front = 1.27 - .50 * shoulder * shoulder;
  float edge = (p.x - front) * inversesqrt(1. + shoulder * shoulder);
  float feather = 1. - smoothstep(.67, 2.28 + .26 * max(shoulder, 0.), abs(shoulder));
  feather *= mix(.49, 1., smoothstep(-1.35, .10, shoulder));
  float thickness = max(.062, .88 / (uResolution.y * width));
  float rimDistance = edge / thickness;
  float rim = exp(-rimDistance * rimDistance);
  float veil = exp(-abs(edge) / .24) * (1. - smoothstep(-.09, .06, edge));
  float aura = exp(-abs(edge) / .28) * u_glow;
  float glint = .86 + .14 * cos(8.5 * shoulder - uTime * 5.5);
  vec3 rimLight = mix(hot, vec3(.57, .90, 1.), .61 * spectral);
  return (rimLight * rim * 2.24 * glint + cool * (veil * .60 + aura * .58)) * feather * charge;
}

vec4 trailBrush(vec2 uv, int revision) {
  bool revolving = revision >= 5;
  bool crescent = revision >= 6;
  bool shielded = revision >= 7;
  float dt = uDeltaTime;
  if (dt <= 0.) return texture(uHistory, uv);
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  vec2 head = u_auto > .5 ? trailAuto(uTime) : trailPointer(uMouse);
  vec2 previous = u_auto > .5 ? trailAuto(uTime - dt) : trailPointer(uPreviousMouse);
  vec2 displacement = head - previous;
  float speed = length(displacement * aspect) / dt;
  float movement = 1. - exp(-speed * 2.5);
  vec2 velocity = u_auto > .5 ? displacement / dt : (trailPointer(.5 + uHistoryMotion.xy) - u_position);
  float glide = revolving ? smoothstep(.07, 1., length(velocity * aspect)) : 0.;
  float radius = .012 + .26 * pow(u_size, 1.43);
  float width = radius * (.31 + 1.44 * min(u_persistence, .5) + .38 * max(u_persistence - .5, 0.));
  vec2 offset = (uv - head) * aspect;
  vec2 direction = displacement * aspect / max(length(displacement * aspect), .00001);
  vec2 bearing = velocity * aspect / max(length(velocity * aspect), .00001);
  float along = dot(offset, direction);
  float across = length(offset - along * direction);
  float edge = length(vec2(max(along, 0.), across));
  float rim = 1. - smoothstep(width * .81, width * 1.16, edge);
  float distance = trailSegment(uv * aspect, previous * aspect, head * aspect);
  float core = exp(-pow(distance / (width * .79), 2.));
  float halo = exp(-pow(distance / (width * 1.38), 2.));

  vec2 flow = vec2(
    fxNoise2(uv * 16. + uTime * 2.2),
    fxNoise2(uv * 16. + 14. - uTime * 1.7)
  ) - .5;
  vec2 sampleUV = uv - displacement * .42 - flow * (.23 * u_turbulence * dt) / aspect;
  sampleUV += flow * (u_distortion * radius * .4 * dt) / aspect;
  vec2 blur = vec2(radius * .055 * sqrt(dt * 60.)) / aspect;
  if (revolving) {
    // Curl and expand the stored wake around the tip, including as it fades.
    vec2 pivot = head + velocity * .067 - bearing * width * .21 / aspect;
    float coast = smoothstep(.026, .064, uHistoryMotion.z) * (1. - step(.5, u_auto));
    vec2 wake = (sampleUV + displacement * .19 - velocity * (dt * mix(.25, 1.60, coast)) - pivot) * aspect;
    float curl = 1. - smoothstep(width * .48, width * 2.95, length(wake));
    float roll = (2.25 + 3.9 * u_turbulence) * curl * dt;
    wake = fxRotate2(-roll) * wake * exp(-dt * curl * .65);
    sampleUV = pivot + wake / aspect;
    blur *= crescent ? mix(.52, .36, smoothstep(0., .14, u_persistence)) : .52;
  }
  vec3 history = trailEnergy(sampleUV) * .5
    + (trailEnergy(sampleUV + vec2(blur.x, 0.)) + trailEnergy(sampleUV - vec2(blur.x, 0.))
      + trailEnergy(sampleUV + vec2(0., blur.y)) + trailEnergy(sampleUV - vec2(0., blur.y))) * .125;

  float loss = mix(33., 2.55, pow(u_persistence, .13));
  float cutoff = mix(.57, .29, u_persistence);
  if (revolving) {
    float tail = smoothstep(0., .52, u_persistence);
    loss *= mix(1., mix(1.32, .77, glide), tail);
    cutoff += tail * .08;
    if (crescent) loss *= mix(1., mix(.91, 1.15, movement), tail);
  }
  vec3 carried = max(history * exp(-dt * loss) - dt * cutoff, 0.);
  float coolDown = 1. - max(movement, glide * .80);
  carried.r *= exp(-dt * coolDown * (1. + u_colorMix * 12.));
  carried.g *= exp(-dt * coolDown * (u_colorMix * 4.));
  vec3 tint = mix(vec3(1., 0., 0.), u_color, u_colorMix);
  float spectral = sin(u_colorMix * 3.14159265);
  float rise = smoothstep(-.35, .8, displacement.y / dt);
  vec3 hot = tint + vec3(.22 * (1. - rise), .15 + .32 * rise, .36) * spectral;
  vec3 cool = mix(tint, u_color, u_colorMix * .94);
  float emission = u_intensity * u_colorAlpha * movement * (1. - exp(-dt * 19.));
  emission *= mix(.42, 1., smoothstep(0., .2, u_size));
  float gain = 2.25 + .48 * smoothstep(0., .5, u_persistence);
  vec3 pigment = (hot * core * gain + cool * halo * (.40 + u_glow * 1.68)) * rim;
  if (revolving) {
    // The bright rim follows the tangent, then rolls into a softer inside face.
    vec2 tangent = normalize(mix(direction, bearing, .7) + vec2(.00001, 0.));
    along = dot(offset, tangent);
    float side = dot(offset, vec2(-tangent.y, tangent.x));
    float cyan = 1. - smoothstep(-.9, .2, tangent.x);
    hot.r *= mix(1., mix(1.25, .37, cyan), spectral);
    hot.g += spectral * (.07 + cyan * .19);
    float charge = smoothstep(0., .5, u_persistence);
    vec3 brush = (hot * core * gain + cool * halo * (.40 + u_glow * 1.68)) * rim;
    if (crescent) {
      vec3 capLight = mix(hot, mix(vec3(1., .83, 1.), vec3(.57, .93, 1.), smoothstep(-.4, .72, tangent.y)), .72 * spectral);
      vec2 cometUV = vec2(along, -side) / width;
      vec3 comet = trailCrescent(cometUV, capLight, cool, gain, charge, shielded);
      if (shielded) comet += trailForceField(cometUV, width, capLight, cool, charge, spectral);
      pigment = mix(brush, comet, smoothstep(0., .14, u_persistence));
    } else {
      float skew = .27 + u_turbulence * .26 * sin(uTime * 4.2);
      vec2 face = fxRotate2(skew) * vec2(along + width * .78, side - width * .19);
      vec2 lens = face / (width * vec2(1.76, 1.17));
      float depth = length(lens);
      float inside = 1. - smoothstep(.94, 1.02, depth);
      float limb = smoothstep(-.62, .65, lens.y);
      float body = inside * (.25 + .75 * limb) * exp(-pow((along + width * .45) / (width * 1.76), 2.));
      float sheen = exp(-pow((depth - .88) * 4.5, 2.)) * inside * limb;
      vec3 auraTint = mix(cool, hot, .18 + rise * .28);
      pigment = brush * (1. - .12 * charge) + auraTint * charge * (body * .78 + sheen * u_glow * .52);
    }
  }
  vec3 energy = carried + pigment * emission;
  float white = max(energy.r - .96, 0.) * (1. - u_colorMix);
  energy = clamp(energy + vec3(0., white, white) * .36, 0., 1.);
  float alpha = max(energy.r, max(energy.g, energy.b));
  return vec4(alpha > .001 ? energy / alpha : vec3(0.), alpha);
}

vec4 fxRevisedMain(vec2 uv) { return trailBrush(uv, 4); }`);

  const revolving = nextVisualRevision({
    ...brush,
    frag: brush.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV4')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV4'),
  }, 'vec4 fxRevisedMain(vec2 uv) { return trailBrush(uv, 5); }');

  const crescent = nextVisualRevision({
    ...revolving,
    frag: revolving.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV5')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV5'),
  }, 'vec4 fxRevisedMain(vec2 uv) { return trailBrush(uv, 6); }');

  const shield = nextVisualRevision({
    ...crescent,
    frag: crescent.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV6')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV6'),
  }, 'vec4 fxRevisedMain(vec2 uv) { return trailBrush(uv, 7); }');

  const litCrescent = nextVisualRevision({
    ...shield,
    frag: shield.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV7')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV7'),
  }, `
vec4 fxRevisedMain(vec2 uv) {
  float dt = uDeltaTime;
  if (dt <= 0.) return texture(uHistory, uv);
  if (u_persistence <= .001) return trailBrush(uv, 6);

  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  bool automatic = u_auto > .5;
  vec2 head = automatic ? trailAuto(uTime) : trailPointer(uMouse);
  vec2 previous = automatic ? trailAuto(uTime - dt) : trailPointer(uPreviousMouse);
  vec2 displacement = head - previous;
  vec2 motion = automatic ? displacement / dt : trailPointer(.5 + uHistoryMotion.xy) - u_position;
  vec2 velocity = motion * aspect;
  float speed = length(velocity);
  vec2 tangent = velocity / max(.00001, speed);
  vec2 stepVelocity = displacement * aspect;
  float stepLength = length(stepVelocity);
  vec2 heading = stepVelocity / max(.00001, stepLength);
  if (stepLength > .0001) tangent = normalize(mix(tangent, heading, .45));
  vec2 normal = vec2(tangent.y, -tangent.x);
  float turn = uHistoryTrail.x;
  if (automatic) {
    vec2 earlier = (trailAuto(uTime - .08) - trailAuto(uTime - .08 - dt)) * aspect;
    turn = -dot(earlier / max(.00001, length(earlier)), normal);
  }
  float curve = smoothstep(.04, .32, abs(turn));
  float bend = sign(turn) * curve;
  float stillTime = automatic ? 0. : uHistoryMotion.z;
  float idle = smoothstep(.020, .056, stillTime);
  float release = smoothstep(.075, .21, stillTime);
  float moving = (1. - idle) * smoothstep(.024, .48, speed);
  float strokeAge = automatic ? uTime : uHistoryTrail.y;
  float buildup = smoothstep(.018, .26, strokeAge);
  float radius = .012 + .26 * pow(u_size, 1.43);
  float width = radius * (.31 + 1.44 * min(u_persistence, .5) + .38 * max(u_persistence - .5, 0.)) * mix(.42, 1., buildup);

  // A filled, shaded limb gives the comet one continuous illuminated edge.
  float rising = smoothstep(.22, .76, tangent.y);
  vec2 offset = (uv - head) * aspect;
  vec2 p = vec2(dot(offset, tangent), dot(offset, normal)) / width;
  p += vec2(.10, (.42 - .13 * rising) * bend);
  vec2 sphere = (p - vec2(-1.62, 1.14 * bend)) * vec2(.86, 1.);
  float edge = length(sphere) - 2.28;
  float edgeAA = clamp(.9 / (uResolution.y * width), .018, .20);
  float limb = 1. - smoothstep(-edgeAA, edgeAA, edge);
  float haze = exp(-max(edge, 0.) * 6.2);
  float tailWidth = mix(.47, 2.32, smoothstep(0., .55, u_persistence));
  vec2 bodyPoint = (p - vec2(-.79, .12 * bend)) / vec2(tailWidth, 1.18 + .28 * curve);
  vec2 capPoint = (p - vec2(-.08 - .09 * curve * rising, -.12 * bend)) / vec2(.73, .82);
  float body = exp(-dot(bodyPoint, bodyPoint) * 1.35);
  float cap = exp(-dot(capPoint, capPoint) * 1.2);

  float spectral = sin(u_colorMix * 3.14159265);
  vec3 tint = mix(vec3(1., 0., 0.), u_color, u_colorMix);
  float ice = max(1. - smoothstep(-.62, .45, tangent.x), .86 * rising);
  vec3 headLight = mix(tint, mix(vec3(.94, .78, 1.), vec3(.16, 1., 1.), ice), spectral * .94);
  headLight += spectral * curve * rising * vec3(.23, .10, .03);
  float blueWake = curve * smoothstep(-.15, 1., -p.x) * (1. - rising);
  vec3 cold = mix(vec3(.015, .54, .76), vec3(.012, .25, .93), blueWake * .77);
  vec3 bodyLight = mix(tint, mix(vec3(.31, .28, .83), cold, ice), spectral * .88);
  vec3 deposit = headLight * (cap * 1.02) + bodyLight * (body * (1.02 - .48 * cap));
  deposit *= mix(limb, haze, .08 + u_glow * .32);

  vec2 flow = vec2(fxNoise2(uv * 16. + uTime * 2.2), fxNoise2(uv * 16. + 14. - uTime * 1.7)) - .5;
  vec2 coast = motion * mix(.34, mix(1.91, 2.76, rising), curve) - normal * speed * (.16 * bend) / aspect;
  vec2 advect = displacement * .49 + coast * (dt * idle);
  float scatter = (.14 * u_turbulence + radius * .38 * u_distortion) * (1. - .65 * idle);
  vec2 sourceUV = uv - advect - flow * scatter * dt / aspect;
  vec3 history = trailEnergy(sourceUV);
  // Keep the moving rim intact for the first part of its coast, then let it fade.
  float hold = idle * (1. - release);
  float loss = mix(29., mix(4.4, 16.5, release), pow(u_persistence, .22));
  vec3 wake = max(history * exp(-dt * loss * (1. - .57 * hold)) - dt * .055, 0.);
  wake *= mix(1., .38 + .62 * limb, moving * .56);
  wake.rg *= exp(-dt * mix(idle, release, .55) * spectral * vec2(7.5, 1.38));
  float refresh = (1. - exp(-dt * 29.)) * moving;
  float power = u_intensity * u_colorAlpha * (2.20 + .10 * curve + .10 * (1. - u_glow));
  vec3 energy = mix(wake, deposit * power, refresh);
  energy = clamp(energy, 0., 1.);
  float alpha = max(energy.r, max(energy.g, energy.b));
  return vec4(alpha > .001 ? energy / alpha : vec3(0.), alpha);
}`);

  const sheet = nextVisualRevision({
    ...litCrescent,
    frag: litCrescent.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV8')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV8'),
  }, `
uniform sampler2D uFluidWake;
uniform float uHasFluidWake;

vec4 trailSheet(vec2 uv, int wakeMode) {
  float dt = uDeltaTime;
  if (dt <= 0.) return texture(uHistory, uv);
  if (u_persistence <= .001) return trailBrush(uv, 6);

  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  bool automatic = u_auto > .5;
  vec2 head = automatic ? trailAuto(uTime) : trailPointer(uMouse);
  vec2 previous = automatic ? trailAuto(uTime - dt) : trailPointer(uPreviousMouse);
  vec2 stepUV = head - previous;
  vec2 motion = automatic ? stepUV / dt : trailPointer(.5 + uHistoryMotion.xy) - u_position;
  vec2 velocity = motion * aspect;
  float speed = length(velocity);
  vec2 stepVelocity = stepUV * aspect / dt;
  vec2 bearing = mix(velocity, stepVelocity, .40) + vec2(.000001, 0.);
  vec2 tangent = normalize(bearing);
  vec2 normal = vec2(tangent.y, -tangent.x);
  vec2 earlier = (trailAuto(uTime - .08) - trailAuto(uTime - .08 - dt)) * aspect;
  float turn = automatic ? -dot(earlier / max(.00001, length(earlier)), normal) : uHistoryTrail.x;
  float curve = smoothstep(.03, .37, abs(turn));
  float bend = sign(turn) * curve;
  float stillTime = automatic ? 0. : uHistoryMotion.z;
  float idle = smoothstep(.02, .060, stillTime);
  float release = smoothstep(.06, .19, stillTime);
  float slowDown = smoothstep(.14, .43, speed - length(stepVelocity))
    * (1. - smoothstep(.19, .66, length(stepVelocity)));
  float moving = (1. - idle) * smoothstep(.027, .48, max(speed, length(stepVelocity) * .41))
    * (1. - .70 * slowDown);
  float buildup = smoothstep(.012, .17, automatic ? uTime : uHistoryTrail.y);
  float tail = smoothstep(0., .53, u_persistence);
  float radius = (.012 + .26 * pow(u_size, 1.43)) * mix(.48, .96, buildup);
  float width = radius * mix(.44, 1.06, tail);
  vec2 offset = (uv - head) * aspect;
  vec2 p = vec2(dot(offset, tangent), dot(offset, normal)) / width;

  // A soft hotspot sits on the lip of the same curved sheet as the wake.
  // The inside rolls away into blue as the outside gathers into a brighter edge.
  vec2 center = vec2(-.12, .11 * bend);
  vec2 q = p - center;
  float rounding = 1. + .16 * curve;
  vec2 sheet = (q - vec2(-1.41, 1.30 * bend)) * vec2(.86, 1. / rounding);
  float edge = length(sheet) - 2.23;
  float edgeAA = max(.072, 1.2 / (uResolution.y * width));
  float skin = 1. - smoothstep(-edgeAA, edgeAA * 1.55, edge);
  float rolledSide = q.y + bend * (.16 + .21 * max(-q.x, 0.));
  float rear = smoothstep(.20, 2.55, -q.x);
  vec2 wakePoint = vec2((q.x + mix(.33, 1.08, tail)) / mix(.70, 3.08, tail),
                        rolledSide / (1.05 + .31 * curve));
  float veil = exp(-dot(wakePoint, wakePoint) * 1.34);
  vec2 capPoint = (q - vec2(-.02, -.11 * bend)) / vec2(.67, .64);
  float cap = exp(-dot(capPoint, capPoint) * 1.22);
  float spill = exp(-dot(capPoint, capPoint) * .43);

  float spectral = sin(u_colorMix * 3.14159265);
  vec3 tint = mix(vec3(1., 0., 0.), u_color, u_colorMix);
  float ice = 1. - smoothstep(.13, .91, tangent.x + .42 * tangent.y);
  float blueTurn = curve * (1. - smoothstep(.18, .86, tangent.x)) * (1. - smoothstep(.06, .88, tangent.y));
  vec3 tipLight = mix(tint, mix(vec3(1., .74, 1.), mix(vec3(.19, 1., 1.), vec3(.20, .66, 1.), blueTurn * .85), ice), spectral * .98);
  vec3 cold = mix(vec3(.035, .80, 1.), vec3(.092, .26, 1.), rear * .93);
  vec3 wakeLight = mix(tint, mix(vec3(.37, .30, 1.), cold, ice), spectral * .94);
  vec3 pigment = tipLight * cap * 1.03 + wakeLight * veil * skin * (1.10 - .70 * cap);
  pigment += mix(wakeLight, tipLight, .35) * spill * u_glow * .45;
  float power = u_intensity * u_colorAlpha * (2.23 + .10 * curve);

  if (wakeMode == 2) {
    float visible = smoothstep(.018, .44, max(speed, length(stepVelocity) * .55))
      * (1. - smoothstep(.025, .20, stillTime));
    float leading = (1. - .94 * smoothstep(.38, 2.55, -q.x)) * mix(.32, .83, buildup);
    vec3 glow = pigment * leading * power * visible;

    vec2 dye = texture(uFluidWake, uv).rg;
    vec3 violet = mix(tint, vec3(.41, .43, 1.), spectral * .90);
    vec3 blue = mix(tint, vec3(.12, .62, 1.), spectral * .89);
    vec3 smoke = (violet * dye.x + blue * dye.y) * u_intensity * u_colorAlpha * (1.52 + .70 * u_glow);
    float hotspot = max(glow.r, max(glow.g, glow.b));
    float smokeContribution = mix(.82, .28, smoothstep(.14, .72, hotspot));
    vec3 light = clamp(glow + smoke * (1. - clamp(glow, 0., 1.)) * smokeContribution, 0., 1.);
    float alpha = max(light.r, max(light.g, light.b));
    return vec4(alpha > .001 ? light / alpha : vec3(0.), alpha);
  }

  vec2 flow = vec2(fxNoise2(uv * 16. + uTime * 2.2), fxNoise2(uv * 16. + 14. - uTime * 1.7)) - .5;
  vec2 coast = motion * mix(.60, 1.88, curve) - normal * (speed * .28 * bend) / aspect;
  vec2 advect = stepUV * .98 + coast * (dt * max(idle, .64 * slowDown));
  float scatter = .14 * u_turbulence + radius * .38 * u_distortion;
  vec3 history = trailEnergy(uv - advect - flow * scatter * dt / aspect);
  float loss = mix(29., mix(4.35, 16.8, release), pow(u_persistence, .24));
  vec3 wake = max(history * exp(-dt * loss) - dt * .067, 0.);
  wake *= mix(1., .24 + .76 * skin, moving * .72);
  wake.rg *= exp(-dt * release * spectral * vec2(6.9, 1.6));
  float refresh = (1. - exp(-dt * 39.)) * moving;
  vec3 energy = clamp(mix(wake, pigment * power, refresh), 0., 1.);
  if (wakeMode == 1 && q.x < -.36) {
    float distanceBack = -q.x;
    float lengthInRadii = mix(1.4, 6.0, tail) * mix(.72, 1.10, smoothstep(.12, 1.40, speed));
    float age = clamp(distanceBack / lengthInRadii, 0., 1.);
    float rearBlend = smoothstep(.36, 1.85, distanceBack);
    float fade = (1. - smoothstep(.37, 1., age)) * rearBlend;

    // Advect the billows down the wake and let the trailing cross-section open up.
    // The two noise scales keep the curls broad while breaking up their edges.
    float turbulence = .45 + u_turbulence + .30 * u_distortion;
    float sweep = rolledSide + bend * 1.25 * age * age;
    vec2 plume = vec2(distanceBack * .74 - uTime * 2.1, sweep * .85) + head * 2.;
    float eddy = fxNoise2(plume * .88 + vec2(0., 5.1));
    float curl = turbulence * (eddy - .5) * mix(.36, 4.8, age);
    float detail = fxNoise2(plume * 2.35 + vec2(eddy * .5, curl * .8));
    float billow = smoothstep(.28, .72, eddy * .54 + detail * .46);
    float side = (sweep - curl) / mix(.63, 1.31, age);
    float density = exp(-side * side * 1.45) * mix(.17, 1., billow);
    float wispSide = (sweep + curl * .65 - .65 * bend) / mix(.38, .92, age);
    density += .44 * detail * exp(-wispSide * wispSide * 1.8) * smoothstep(.14, .48, age);

    vec3 smokeLight = mix(wakeLight, tipLight, .19 * spectral) * mix(vec3(1.), vec3(.70, .86, 1.), age);
    vec3 emission = smokeLight * (density * fade * moving * tail * power * (.52 + .24 * u_glow));

    // Leave the cooler fragments behind as the head turns, then dissipate them.
    vec3 residue = trailEnergy(uv - stepUV * .22 - flow * turbulence * radius * dt * 3. / aspect);
    float oldLight = max(residue.r, max(residue.g, residue.b));
    float dissipation = mix(13., 4.5, u_persistence) + release * 6.;
    float remnant = max(0., min(oldLight, tail * power * .22) * exp(-dt * dissipation) - dt * .27);
    float trailingSpace = rearBlend * (1. - smoothstep(2.1, 5.8, length(q)));
    energy *= 1. - rearBlend * moving * mix(.46, .22, billow);
    energy = max(energy, emission + smokeLight * remnant * trailingSpace);
    energy = min(energy, 1.);
  }
  float alpha = max(energy.r, max(energy.g, energy.b));
  return vec4(alpha > .001 ? energy / alpha : vec3(0.), alpha);
}

vec4 fxRevisedMain(vec2 uv) {
  return trailSheet(uv, 0);
}`);

  const comet = nextVisualRevision({
    ...sheet,
    frag: sheet.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV9')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV9'),
  }, `
vec4 fxRevisedMain(vec2 uv) {
  float dt = uDeltaTime;
  if (dt <= 0.) return texture(uHistory, uv);
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  bool automatic = u_auto > .5;
  vec2 head = automatic ? trailAuto(uTime) : trailPointer(uMouse);
  vec2 previous = automatic ? trailAuto(uTime - dt) : trailPointer(uPreviousMouse);
  vec2 stepDelta = (head - previous) * aspect;
  vec2 motion = automatic ? stepDelta / dt : (trailPointer(.5 + uHistoryMotion.xy) - u_position) * aspect;
  vec2 bearing = stepDelta / dt + motion * .65;
  float speed = length(bearing) / 1.65;
  vec2 tangent = bearing / max(length(bearing), .000001);
  vec2 normal = vec2(-tangent.y, tangent.x);
  float idle = automatic ? 0. : smoothstep(.025, .12, uHistoryMotion.z);
  float moving = smoothstep(.009, .16, speed) * (1. - idle);
  float radius = max(2. / uResolution.y, .012 + .108 * pow(u_size, 1.1));
  vec2 offset = (uv - head) * aspect;
  float radial = length(offset) / radius;
  float nucleus = exp(-3.8 * radial * radial);
  float coma = exp(-1.35 * radial * radial);

  // A finite-width ribbon is swept between samples. Its oldest sections contract as they cool.
  float swept = trailSegment(uv * aspect, previous * aspect, head * aspect) / radius;
  float behind = -dot(offset, tangent);
  float lateral = dot(offset, normal);
  float plumeLength = (.035 + .24 * smoothstep(.015, 1.8, speed)) * u_persistence;
  float along = clamp(behind / max(.00001, plumeLength), 0., 1.);
  float taper = 1. - along;
  float across = lateral / (radius * (.16 + .87 * taper));
  float plume = exp(-1.65 * across * across) * taper * smoothstep(-radius * .3, 0., behind);
  float path = max(exp(-1.65 * swept * swept), plume) * smoothstep(0., .14, u_persistence);

  vec3 tint = mix(vec3(1., .015, .005), u_color, clamp(2. * u_colorMix, 0., 1.));
  vec3 ion = mix(tint, tint * tint, .36);
  vec3 core = mix(tint, vec3(1.), .92 * sin(3.14159265 * u_colorMix));
  float gain = u_intensity * u_colorAlpha * moving;
  vec3 fresh = gain * (core * nucleus * 1.72 + tint * coma * (.41 + .69 * u_glow));
  vec3 ribbon = ion * path * gain * 1.55;

  // The old nucleus lives in the very same texture. Cap its energy at the deposited
  // ribbon profile near the previous head before it can leave a row of bright dots.
  vec2 flow = vec2(fxNoise2(uv * 12. + uTime * .38), fxNoise2(uv * 12. + 14. - uTime * .31)) - .5;
  vec2 source = uv + (normal * lateral * min(.09, dt * 2.25) - flow * radius * dt * (u_turbulence + u_distortion)) / aspect;
  vec3 old = trailEnergy(clamp(source, 0., 1.));
  float level = max(old.r, max(old.g, old.b));
  vec2 oldOffset = (source - previous) * aspect;
  float oldRadius = length(oldOffset) / radius;
  float oldAcross = dot(oldOffset, normal) / radius;
  float cap = u_intensity * u_colorAlpha * 1.55 * exp(-1.65 * oldAcross * oldAcross);
  level = mix(min(level, cap), level, smoothstep(1.4, 2.4, oldRadius));
  float lifetime = mix(.012, .58, u_persistence);
  float decay = exp(-dt * (1. / lifetime + 6. * idle));
  float remaining = max(0., level * decay - dt * .26);
  vec3 wakeHue = ion / max(.0001, max(ion.r, max(ion.g, ion.b)));
  vec3 energy = clamp(max(fresh, max(ribbon, wakeHue * remaining)), 0., 1.);
  float alpha = max(energy.r, max(energy.g, energy.b));
  return vec4(alpha > .001 ? energy / alpha : vec3(0.), alpha);
}`);

  const smokey = nextVisualRevision({
    ...comet,
    frag: comet.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV10')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV10'),
  }, `
vec4 fxRevisedMain(vec2 uv) {
  return trailSheet(uv, 1);
}`);

  return nextVisualRevision({
    ...smokey,
    frag: smokey.frag
      .replace(/\bfxPriorMain\b/g, 'fxTrailBeforeV11')
      .replace(/\bfxRevisedMain\b/g, 'fxTrailV11'),
  }, `
vec4 fxRevisedMain(vec2 uv) {
  return trailSheet(uv, uHasFluidWake > .5 ? 2 : 1);
}`);
}
