import type { FxEffectSpec } from './fxModel';
import { numberParam } from './fxEffectParams';
import { nextVisualRevision, visualRevision } from './fxVisualRevisions';

export function reviseAurora(old: FxEffectSpec): FxEffectSpec {
  const previous = visualRevision(old,{spacing:.5,iterations:24,smoothing:.6,blur:0,base:'#8ec600',colorScale:.25,variance:0,brightness:1,bloom:.75},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_center+(fxPointer()-.5)*u_trackMouse;
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*vec2(uResolution.x/uResolution.y,1.))/exp2((u_scale-.5)*3.);
 float time=uTime*u_speed+u_phase*6.2831853;
 float coordinate=atan(p.y,p.x),distance=length(p);
 if(u_shape>.5&&u_shape<1.5){coordinate=p.x*5.;distance=p.y+.48;}
 else if(u_shape>1.5&&u_shape<2.5)distance=max(abs(p.x),abs(p.y));
 else if(u_shape>2.5&&u_shape<3.5){float slice=6.2831853/6.;distance=cos(floor(.5+coordinate/slice)*slice-coordinate)*length(p);}
 else if(u_shape>3.5&&textureSize(uSrc,0).x>1){vec4 packed=texture(uSrc,p+.5);distance=((packed.r*255.*256.+packed.g*255.)/65535.-.5)*4.+.48;}
 vec3 premultiplied=vec3(0.);float alpha=0.;
 for(int i=0;i<32;i++){
  if(float(i)>=u_iterations)break;
  float f=(float(i)+.5)/max(1.,u_iterations),offset=f-.5;
  float wave=sin(coordinate*floor(2.+u_frequency*6.)+time*.7+f*4.)*u_amplitude*.10;
  wave+=sin(coordinate*7.-time*.3+f*9.)*u_variance*.035;
  float d=abs(distance-(.48+offset*u_spacing*.32+wave));
  float width=max(fwidth(d)*.5,.004+u_smoothing*.014+u_blur*.025);
  float filament=exp(-pow(d/width,2.));
  float haze=exp(-d/(.005+u_blur*.03))*u_bloom;
  float opacity=(filament*.18+haze*.08)*sin(f*3.14159265)*u_brightness;
  vec3 ink=clamp(fxHueRotate(u_base,(f-u_colorPosition)*u_colorScale*24.+1.8+sin(coordinate)*.18),0.,1.);
 ink=pow(ink,vec3(.7));
  premultiplied+=ink*opacity*(1.-alpha);alpha+=opacity*(1.-alpha);
 }
 return vec4(alpha>.00001?premultiplied/alpha:vec3(0.),alpha);
}`);
  const params = previous.params.map(param => param.key === 'iterations' && param.type === 'number'
    ? { ...param, max: 36 }
    : param);
  return nextVisualRevision({
    ...previous,
    description: 'Translucent ribbons with bright, flowing folds.',
  }, AURORA_RIBBON, [
    ...params,
    numberParam('mouseAmplitude', 'Mouse amplitude', 0, 0, 1, .01, 'Interactivity'),
  ]);
}

const AURORA_RIBBON = `
const float auroraTau = 6.2831853;

vec3 auroraHue(float hue, float saturation) {
  vec3 ramp = clamp(abs(fract(hue + vec3(0., 2./3., 1./3.))*6.-3.)-1., 0., 1.);
  return mix(vec3(1.), ramp, saturation);
}

float auroraBaseHue(vec3 color) {
  float delta = max(color.r, max(color.g, color.b))-min(color.r, min(color.g, color.b));
  if (delta < .001) return .2138;
  if (color.r >= max(color.g, color.b)) return (color.g-color.b)/(6.*delta);
  if (color.g >= color.b) return (2.+(color.b-color.r)/delta)/6.;
  return (4.+(color.r-color.g)/delta)/6.;
}

vec2 auroraComplexProduct(vec2 a, vec2 b) {
  return vec2(a.x*b.x-a.y*b.y, a.x*b.y+a.y*b.x);
}

vec2 auroraFolds(float angle, float clock) {
  // Counter-propagating waves let the folds cross and change width in place.
  struct Wave { ivec2 frequency; vec4 radius; };
  const Wave waves[40] = Wave[40](
    Wave(ivec2(0, 2), vec4(-.0056, -.0072, .0032, .0075)),
    Wave(ivec2(0, 4), vec4(-.0008, .0013, .0006, -.0005)),
    Wave(ivec2(1, -2), vec4(.0036, -.0076, .0007, 0.)),
    Wave(ivec2(1, -1), vec4(-.0094, .0023, .003, -.0035)),
    Wave(ivec2(1, 1), vec4(.009, -.0017, -.0025, .0014)),
    Wave(ivec2(1, 2), vec4(-.0098, -.0066, .0007, -.0025)),
    Wave(ivec2(2, -3), vec4(-.0044, -.0066, .0042, .0017)),
    Wave(ivec2(2, -2), vec4(-.0039, .0046, .0069, -.0031)),
    Wave(ivec2(2, -1), vec4(.005, -.0039, .0025, .0037)),
    Wave(ivec2(2, 0), vec4(-.0288, -.0233, .0369, .0183)),
    Wave(ivec2(2, 1), vec4(.0035, -.001, -.0004, .0043)),
    Wave(ivec2(2, 2), vec4(-.004, -.0029, -.0018, .005)),
    Wave(ivec2(2, 3), vec4(.0085, .0024, -.0047, -.0025)),
    Wave(ivec2(3, -2), vec4(-.0062, .0048, .0038, -.0021)),
    Wave(ivec2(3, -1), vec4(.0093, .0078, -.0002, -.0034)),
    Wave(ivec2(3, 0), vec4(.0151, -.0118, -.0016, .0034)),
    Wave(ivec2(3, 1), vec4(-.0076, -.0072, -.0065, .0009)),
    Wave(ivec2(3, 2), vec4(.0018, .0083, -.0004, -.0024)),
    Wave(ivec2(4, -2), vec4(-.0037, -.0031, .0056, .0022)),
    Wave(ivec2(4, -1), vec4(-.0203, -.0012, .0074, -.0027)),
    Wave(ivec2(4, 0), vec4(.0047, .0064, -.0084, .0052)),
    Wave(ivec2(4, 1), vec4(-.0136, -.0084, .0067, .0064)),
    Wave(ivec2(4, 2), vec4(.0051, -.0068, -.0043, .0021)),
    Wave(ivec2(4, 4), vec4(-.0016, .0009, -.0005, -.0016)),
    Wave(ivec2(5, -3), vec4(.0024, .0014, -.0025, .0031)),
    Wave(ivec2(5, -1), vec4(-.0088, -.0167, .0069, .0078)),
    Wave(ivec2(5, 0), vec4(-.0005, -.0075, -.0021, .0014)),
    Wave(ivec2(5, 1), vec4(.0011, .0135, .0069, -.0127)),
    Wave(ivec2(6, -2), vec4(-.0026, .002, -.0019, -.005)),
    Wave(ivec2(6, -1), vec4(.0093, -.0002, -.0032, .0006)),
    Wave(ivec2(6, 0), vec4(.0034, -.0148, -.0001, .0063)),
    Wave(ivec2(6, 1), vec4(.0032, .0028, -.0034, -.0013)),
    Wave(ivec2(6, 2), vec4(-.0038, -.0039, .0017, .0001)),
    Wave(ivec2(7, -2), vec4(-.0044, .0034, -.0032, -.0036)),
    Wave(ivec2(7, -1), vec4(.0051, .0059, -.0043, -.0032)),
    Wave(ivec2(7, 1), vec4(-.0007, -.0071, -.0012, .006)),
    Wave(ivec2(7, 2), vec4(.0043, .004, -.0036, .0016)),
    Wave(ivec2(8, 2), vec4(-.0044, .0004, .0045, -.0032)),
    Wave(ivec2(9, -2), vec4(.0069, .0038, .0012, -.0011)),
    Wave(ivec2(9, 2), vec4(.0023, -.0065, -.0006, .0009))
  );
  vec2 angleRotation = vec2(cos(angle), sin(angle));
  vec2 clockRotation = vec2(cos(clock), sin(clock));
  vec2 angles[10];
  vec2 times[5];
  angles[0] = times[0] = vec2(1., 0.);
  for (int i = 1; i < 10; i++) angles[i] = auroraComplexProduct(angles[i-1], angleRotation);
  for (int i = 1; i < 5; i++) times[i] = auroraComplexProduct(times[i-1], clockRotation);

  vec2 folds = vec2(.002, -.0012);
  for (int i = 0; i < 40; i++) {
    ivec2 frequency = waves[i].frequency;
    vec2 travel = times[abs(frequency.y)];
    if (frequency.y < 0) travel.y = -travel.y;
    vec2 point = auroraComplexProduct(angles[frequency.x], travel);
    folds += vec2(dot(waves[i].radius.xy, point), dot(waves[i].radius.zw, point));
  }
  return folds;
}

vec4 fxRevisedMain(vec2 uv) {
  vec2 aspect = vec2(uResolution.x/uResolution.y, 1.);
  vec2 mouse = fxPointer()-.5;
  vec2 p = fxRotate2(-radians(u_angle))*((uv-u_center-mouse*u_trackMouse)*aspect);
  p /= exp2((u_scale-.5)*3.);
  float angle = atan(p.y,p.x+.000001);
  float distance = length(p);
  float radius = .493;
  if (u_shape > .5 && u_shape < 1.5) {
    angle = p.x*8.;
    distance = p.y;
    radius = 0.;
  } else if (u_shape > 1.5 && u_shape < 2.5) {
    distance = max(abs(p.x), abs(p.y));
  } else if (u_shape > 2.5 && u_shape < 3.5) {
    float sector = auroraTau/6.;
    distance *= cos(round(angle/sector)*sector-angle);
  } else if (u_shape > 3.5 && textureSize(uSrc, 0).x > 1) {
    vec2 sourceUv = p+.5;
    if (any(lessThan(sourceUv, vec2(0.))) || any(greaterThan(sourceUv, vec2(1.)))) return vec4(0.);
    vec2 packed = texture(uSrc, sourceUv).rg;
    distance = ((packed.r*65280.+packed.g*255.)/65535.-.5)*4.;
    radius = 0.;
  }

  float clock = fract(uTime*u_speed*(3./auroraTau)+u_phase)*auroraTau;
  float pixel = max(fwidth(distance), .0005);

  float a = angle+.24*(u_frequency-.5)*sin(4.*angle+clock);
  vec2 folds = auroraFolds(a, clock);
  float span = mix(.1, 1.9, u_spacing)*2.*u_amplitude;
  float sway = dot(normalize(p+vec2(.000001)), mouse)*u_mouseAmplitude*.22;
  float drift = .01*u_variance*sin(7.*angle-clock)*cos(3.*angle+clock);
  float warm = radius+folds.x*span+sway+drift;
  float cool = radius+folds.y*span+sway-drift;
  float low = min(warm, cool);
  float high = max(warm, cool);
  float margin = .15+.13*u_blur;
  if (distance < low-margin || distance > high+margin) return vec4(0.);

  float softness = .004+.018*u_smoothing+.04*u_blur;
  float edge = max(pixel*.75, softness);
  float extent = high-low;
  float separation = cool-warm;
  float midpoint = (warm+cool)*.5;
  float t = clamp(.5+(distance-midpoint)*separation/max(extent*extent,.0021), 0., 1.);
  float tint = auroraBaseHue(u_base)-.2138+(u_colorPosition-.5)*.72;
  float facing = smoothstep(-.055,.065,separation);
  float crossing = 1.-smoothstep(.012,.07,extent);
  float warmHue = .953+.045*facing+.044*sin(2.*angle-clock)+.035*cos(4.*angle+clock);
  float coolHue = .55+.044*crossing+.017*cos(3.*angle-clock)+.017*sin(5.*angle+clock);
  float hue = mix(warmHue,coolHue,smoothstep(0.,1.,t-.084*t*(1.-t)));
  float spread = 4.*u_colorScale;
  float chroma = max(u_base.r,max(u_base.g,u_base.b))-min(u_base.r,min(u_base.g,u_base.b));
  float saturation = .62+.36*chroma;
  vec3 silk = auroraHue(.78+(hue-.78)*spread+tint, saturation);
  vec3 warmRim = auroraHue(.78+(warmHue-.78)*spread+tint, saturation*.85);
  vec3 coolRim = auroraHue(.78+(coolHue-.78)*spread+tint, saturation*.85);

  // Grazing light softens across the face and gathers at the two creases.
  float veil = smoothstep(low-edge*1.75,low+edge*.65,distance)
    *(1.-smoothstep(high-edge*.65,high+edge*1.75,distance));
  // Add one lit band per iteration. Distant bands blend into the sheet.
  float iterations = clamp(round(u_iterations),1.,36.);
  float bend = .13*sin(3.*angle+clock);
  float across = t+bend*sin(auroraTau*.5*t);
  float bandPhase = across*iterations;
  float band = 1.-smoothstep(.15,.46,abs(fract(bandPhase)-.5));
  float resolvedBands = 1.-smoothstep(.22,.62,fwidth(bandPhase));
  float contrast = mix(.96,.25,smoothstep(5.,24.,iterations))+.18*u_variance;
  float density = .42+.58*(iterations-1.)/23.;
  float shimmer = .98+.02*cos(4.*angle-clock*.58);
  float sheetOpacity = veil*.278*density*shimmer*(1.+(band-.5)*contrast*resolvedBands);

  vec2 d = abs(distance-vec2(warm,cool));
  vec2 sharp = exp(-pow(d/(edge*.8),vec2(2.)));
  float warmFacing = (distance-mix(warm,midpoint,.31))/(.017+extent*.082);
  float coolFacing = (distance-mix(cool,midpoint,.27))/(.018+extent*.097);
  float warmFace = exp(-warmFacing*warmFacing);
  float coolFace = exp(-coolFacing*coolFacing);
  vec2 glow = exp(-d/(.023+.022*u_smoothing+u_blur*.028));
  float warmLight = sharp.x*.031+warmFace*.058+glow.x*u_bloom*.153;
  float coolLight = sharp.y*.062+coolFace*.078+glow.y*u_bloom*.179;
  float creaseWidth = max(pixel*.65, .0026+.007*u_smoothing+.035*u_blur);
  vec2 creases = exp(-pow(d/creaseWidth,vec2(2.)));
  float warmHighlight = creases.x*(.064+.105*facing);
  float coolHighlight = creases.y*(.088+.081*facing);
  float coolFaceDistance = (cool-distance)*sign(separation);
  float rimFalloff = smoothstep(-creaseWidth,0.,coolFaceDistance)
    *exp(-max(0.,coolFaceDistance)/(.012+extent*.28+u_blur*.05));
  coolHighlight += rimFalloff*(1.-crossing)*(.068+.055*facing);
  float warmGlint = warmHue+.047*facing;
  float coolGlint = mix(coolHue,.527,.57);
  vec3 warmInk = auroraHue(.78+(warmGlint-.78)*spread+tint,saturation*.77);
  vec3 coolInk = auroraHue(.78+(coolGlint-.78)*spread+tint,saturation*.89);

  float rimDensity = mix(.76,1.,density);
  float alpha = sheetOpacity+(warmLight+coolLight+warmHighlight+coolHighlight)*rimDensity;
  vec3 rimInk = warmRim*warmLight+coolRim*coolLight+warmInk*warmHighlight+coolInk*coolHighlight;
  vec3 ink = (silk*sheetOpacity+rimInk*rimDensity)/max(alpha,.0001);
  float edgeFade = 1.-smoothstep(margin*.75,margin,max(low-distance,distance-high));
  return vec4(ink, min(1.,alpha*u_brightness*u_baseAlpha)*edgeFade);
}
`;
