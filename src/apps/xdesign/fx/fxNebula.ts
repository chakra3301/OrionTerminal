import type { FxEffectSpec, FxParamSpec } from "./fxModel";
import { numberParam as n, colorParam as c, choiceParam as s, vectorParam as v, boolParam as b, pointerParams, POINTER_GLSL } from "./fxEffectParams";

const shaped = { key: "shape", values: [1, 2, 3] };

const volumeParams: FxParamSpec[] = [
  v("center", "Position", [.5, .5], -2, 3),
  n("scale", "Scale", .5), n("amplitude", "Amplitude", .5),
  n("skew", "Skew", 0), n("depth", "Depth", 0), n("brightness", "Brightness", .5),
  c("base", "Base", "#ff911f"), c("emission", "Emission", "#0079ff"),
  s("shape", "Shape", ["None", "Circle", "Square", "Line"], 0, "Shape"),
  ...[
    n("shapeScale", "Scale", .5, .01, 1, .01, "Shape"),
    n("shapeSkew", "Skew", 0, -1, 1, .01, "Shape"),
    n("shapeAmount", "Amount", .5, -1, 1, .01, "Shape"),
    v("offset", "Offset", [0, 0], -2, 2, "Shape"),
    n("angle", "Angle", 0, -180, 180, 1, "Shape"),
    b("depth3D", "3D depth", 1, "Shape"),
  ].map(p => ({ ...p, visibleWhen: shaped })),
  n("mix", "Mix", 1, 0, 1, .01, "Mix"),
  n("speed", "Speed", .25, 0, 2, .01, "Animation"),
  v("direction", "Direction", [0, 0, 1], -1, 1, "Animation"),
  n("phase", "Phase", 0, 0, 1, .01, "Animation"),
  ...pointerParams().map(p => p.key === "trackMouse" ? { ...p, label: "Track nebula" } : p),
  { ...n("trackShape", "Track shape", 0, 0, 1, .01, "Interactivity"), visibleWhen: shaped },
];

/** Independent volume renderer; the other two Nebula IDs retain their authored output. */
export const nebulaVolume: FxEffectSpec = {
  id: "nebula3",
  label: "Nebula 3",
  category: "generator",
  description: "Volumetric nebula — flowing blue emission, warm cloud interiors and sculpted 3D depth",
  legacyParams: [{ ...n("renderVersion", "Rendering version", 1, 1, 2, 1), hidden: true }, ...volumeParams],
  params: [{ ...n("renderVersion", "Rendering version", 4, 1, 4, 1), hidden: true }, ...volumeParams],
  frag: `${POINTER_GLSL}
float nebulaField(vec3 p) {
  float broad = dot(sin(p * vec3(.83, 1.17, .94) + p.yzx * .41),
                    cos(p.zxy * vec3(1.21, .79, 1.09) - p * .28)) / 3.;
  vec3 q = mat3(.36, -.48, .8, .8, .60, 0., -.48, .64, .60) * p * 2.07;
  q += broad * vec3(sin(p.y * 1.3), cos(p.z * 1.1), sin(p.x * 1.7)) * 1.8;
  float folded = dot(sin(q + broad * 1.9), cos(q.zxy * .91 + 1.7)) / 3.;
  vec3 r = q * 2.13 + vec3(2.9, -1.3, 4.7);
  float fine = dot(sin(r + folded * 1.2), cos(r.yzx * .87)) / 3.;
  float detail = dot(sin(r * 2.17 + fine), cos(r.zxy * 1.93 + folded)) / 3.;
  return broad * .56 + folded * .31 + fine * .19 + detail * .07;
}
float nebulaShape(vec2 uv) {
  if(u_shape < .5) return 1.;
  vec2 p = (uv - u_center - u_offset - (fxPointer() - .5) * u_trackShape)
           * vec2(uResolution.x / uResolution.y, 1.);
  p = fxRotate2(radians(u_angle)) * p;
  p /= max(vec2(.005), u_shapeScale * .7 * vec2(1. - u_shapeSkew * .5, 1. + u_shapeSkew * .5));
  float d = length(p);
  if(u_shape > 1.5) d = u_shape < 2.5 ? max(abs(p.x), abs(p.y)) : abs(p.y);
  return 1. - smoothstep(1. - mix(.04, .9, u_shapeAmount), 1. + fwidth(d), d);
}

// Fold a smooth 3D field at two scales to form irregular sheets with open pockets.
float nebulaFolds(vec3 p) {
  return dot(sin(p), cos(p.yzx)) * .67;
}

vec4 nebulaMist(vec2 uv) {
  vec4 background = texture(uTex, uv);
  float shape = nebulaShape(uv);
  float mixAmount = u_mix * shape;
  if(mixAmount <= 0. || u_amplitude <= 0.) return uIsolated > .5 ? vec4(0.) : background;

  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  vec2 view = (uv - u_center - (fxPointer() - .5) * u_trackMouse) * aspect;
  view *= exp2((u_scale - .5) * 2.) * vec2(1. - u_skew * .5, 1. + u_skew * .5);
  float time = uTime * u_speed * 5.4 + u_phase * 20.;
  vec3 origin = vec3(-1.8, 2.6, 1.4 + u_depth * 3.) + u_direction * time;
  float extent = (2.05 + u_depth * 1.2) * mix(1., .28 + .72 * shape, u_depth3D);
  const int steps = 30;
  float stepSize = extent / float(steps);
  float amplitude = u_amplitude * 2.;
  float transmission = 1.;
  vec3 light = vec3(0.);
  vec3 mist = mix(u_emission * vec3(.45, .65, .80), vec3(.27, .37, .42), .72);
  vec3 rim = mix(u_emission * vec3(.46, .88, .94), mist * 1.8, .34);
  vec3 core = mix(mist * .13, u_base * vec3(.31, .45, .60), .105);
  const mat3 turn = mat3(.36, -.48, .8, .8, .60, 0., -.48, .64, .60);
  float previousSeam = 0.;

  for(int i = 0; i <= steps; i++) {
    float slice = float(i) / float(steps);
    float z = slice * extent;
    float focus = 4. * slice * (1. - slice);
    vec3 p = origin + vec3(view * vec2(9.1, 6.6) * (1. + z * .16) + vec2(z * .18, 0.), z);
    float bend = nebulaFolds(p * .46 + vec3(1.5, -2.3, .6));
    p += .83 * vec3(bend, sin(p.z * .61 + p.x * .51), cos(p.y * .65));
    float broad = nebulaFolds(p);
    vec3 q = turn * p * 2.07 + vec3(2.8, 1.1, -4.5);
    float folds = nebulaFolds(q + broad * .68);
    float detail = nebulaFolds(q * 2.09 + folds * .48);
    float field = broad + folds * .33 + detail * .11;

    // Integrate the thin rim between samples to keep it smooth at preview speed.
    float seam = (field - .04) * mix(6.8, 15., focus);
    float invWidth = inversesqrt(1. + seam * seam);
    float span = seam - previousSeam;
    float ridge = abs(span) < .002 ? invWidth * invWidth * invWidth
      : (seam * invWidth - previousSeam * inversesqrt(1. + previousSeam * previousSeam)) / span;
    previousSeam = seam;
    if(i == 0) continue;

    float smoke = nebulaFolds(vec3(p.x * .75, p.y * 1.8, p.z * 1.23) + detail * .22 + 2.1);
    float wisps = max(0., 1. - abs(broad + folds * .60 + smoke * .76 + .34) * 2.9);
    float fog = smoothstep(-.46, .52, field);
    ridge *= .68;
    float lit = .18 + .82 * smoothstep(-.36, .58, bend + folds * .52);
    float body = smoothstep(.13, .84, field);
    float density = (fog * .84 + ridge * .12) * amplitude * (.46 + .54 * focus);
    float absorbed = 1. - exp(-density * stepSize * 2.54);
    vec3 interior = core * (.76 + .45 * smoke) + .04 * rim * smoothstep(-.3, .85, detail);
    vec3 scatter = mix(mist * (.36 + .89 * lit + smoke * .14), interior, body);
    vec3 veil = mist * (wisps * wisps * (.11 + lit * .22) + .012);
    vec3 edge = mix(mist * 1.6, rim, smoothstep(.25, .82, lit));
    light += transmission * (scatter * absorbed + (veil + edge * ridge * lit * 1.56) * stepSize * amplitude);
    transmission *= 1. - absorbed;
    if(transmission < .018) break;
  }

  float brightness = u_brightness * 2.;
  vec3 color = 1. - exp(-light * brightness * 1.94);
  // Placed layers render over a transparent target before joining the scene.
  if(uIsolated > .5 && background.a < .999) {
    float coverage = max(1. - transmission, max(color.r, max(color.g, color.b)));
    return vec4(color / max(coverage, .00001), coverage * mixAmount);
  }
  vec2 blur = (1. - transmission) * vec2(.006, .008) / aspect;
  vec3 blurred = (texture(uTex, uv + blur).rgb + texture(uTex, uv - blur).rgb
                + texture(uTex, uv + vec2(blur.x, -blur.y)).rgb
                + texture(uTex, uv + vec2(-blur.x, blur.y)).rgb) * .25;
  color += mix(background.rgb, blurred, 1. - transmission) * transmission * (1. - color);
  return mix(background, vec4(color, background.a), mixAmount);
}

vec4 cloudVolume(vec2 uv){
 vec4 background=texture(uTex,uv);
 float shape=nebulaShape(uv);
 if(u_mix<=0.||shape<=0.)return background;
 vec2 asp=vec2(uResolution.x/uResolution.y,1.);
 vec2 view=(uv-u_center-(fxPointer()-.5)*u_trackMouse)*asp;
 view*=vec2(1.-u_skew*.5,1.+u_skew*.5);
 float zoom=exp2((u_scale-.5)*2.);
 float time=uTime*u_speed*2.4+u_phase*36.;
 vec3 eye=vec3(-1.90,-1.12,-.73)+u_direction*time*.56+vec3(0.,0.,u_depth*2.);
 vec3 radiance=vec3(0.);
 float trans=1.;
 float extent=(1.+u_depth*.8)*mix(1.,.3+.7*shape,u_depth3D);
 float stepSize=extent/56.;
 float jitter=fxHash21(floor(uv*uResolution))*.16+.42;
 for(int i=0;i<56;i++){
  float z=(float(i)+jitter)*stepSize;
  vec3 q=eye+vec3(view*zoom*(1.2+z*1.31)*2.40,z*2.8);
  float broad=nebulaField(q*.78);
  float crease=sin(q.x*1.75+.75*sin(q.y*.94+q.z*.43)+broad*3.+q.z*.67);
  float field=crease*.35+broad*.73+nebulaField(q*1.85)*.22;
  float density=smoothstep(-.24,.44,field)*mix(.15,2.,u_amplitude);
  float scattering=1.-exp(-density*stepSize*6.24);
  float filaments=exp(-abs(field-.055)*7.);
  float core=smoothstep(.11,.52,field);
  float incident=.42+.58*smoothstep(-.43,.46,nebulaField(q*.71+vec3(.9,.7,-.6)));
  float upper=.42+1.45*uv.y;
  vec3 cold=mix(u_emission,vec3(1.),clamp(.08+filaments*.45,0.,1.));
  vec3 warm=u_base*vec3(.15,.19,.32)+vec3(.018,.033,.054);
  vec3 scatter=mix(cold*(.25+2.65*filaments*filaments),warm,core)*incident*upper;
  radiance+=trans*scattering*scatter;
  trans*=1.-scattering;
  if(trans<.01)break;
 }
 vec3 art=vec3(0.);
 for(int i=0;i<12;i++){
  float f=(float(i)+.5)/12.,a=float(i)*2.39996323;
  vec2 offset=vec2(cos(a),sin(a))*sqrt(-2.*log(1.-f))*(1.-trans)*.027/asp;
  art+=texture(uTex,uv+offset).rgb/12.;
 }
 vec3 energy=radiance*(.15+u_brightness*2.8)*.49;
 vec3 color=(1.-exp(-energy*(1.+energy*.7)))+art*trans;
 return mix(background,vec4(color,background.a),u_mix*shape);
}

vec4 fxMain(vec2 uv) {
  if(u_renderVersion>3.5)return nebulaMist(uv);
  if(u_renderVersion>2.5)return cloudVolume(uv);
  vec4 background = texture(uTex, uv);
  if(u_mix <= 0.) return background;
  float shape = nebulaShape(uv);
  if(shape <= 0.) return background;
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  vec2 p = (uv - u_center - (fxPointer() - .5) * u_trackMouse) * aspect;
  p *= vec2(1. - u_skew * .5, 1. + u_skew * .5);
  if(u_renderVersion>1.5)p+=vec2(.48,.12);
  vec3 ray = normalize(vec3(p, 1.));
  float frequency = mix(2., 8., u_scale);
  float clock = uTime * u_speed * 2.4 + u_phase * 36.;
  vec3 drift = u_direction * clock;
  float extent = 1. + u_depth * .8;
  float stepLength = extent / 40.;
  float depthLimit = extent * mix(1., .2 + .8 * shape * shape, u_depth3D);
  float jitter = .4 + .2 * fxHash21(floor(uv * uResolution));
  vec3 light = vec3(0.);
  float transmission = 1.;
  for(int i = 0; i < 40; i++) {
    float distance = (float(i) + jitter) * stepLength;
    if(distance > depthLimit || transmission < .008) break;
    vec3 samplePosition = vec3(.5, .5, -3.) + ray * distance;
    samplePosition.z += u_depth * 2.;
    float field;
    if(u_renderVersion>1.5){
      vec3 q=vec3(p*frequency*(.88+distance*.3),distance*2.2+u_depth*2.)+drift;
      float broad=nebulaField(q*.72+vec3(.6,-.3,1.));
      float bend=.7*sin(q.y*.88+q.z*.65)+broad*2.7;
      float fold=cos(q.x*1.7+bend+q.z*.85);
      field=.17+.29*fold+broad*.62+nebulaField(q*1.85)*.22;
    } else field=nebulaField(samplePosition * frequency + drift);
    float density = smoothstep(.03, .5, field) * mix(.3, 2.6, u_amplitude);
    density *= smoothstep(0., .3, distance) * mix(1., shape, u_depth3D);
    float edge = smoothstep(.04, .42, density) * (1. - smoothstep(.42, 1.2, density));
    float core = smoothstep(.13, .8, density);
    vec3 spectrum = .5 + .5 * cos(6.2831853 * (density * .7 + vec3(.05, .38, .7)));
    vec3 color = mix(u_emission * 1.4, u_base * .18, core) + spectrum * edge * .07 + edge * .32;
    if(u_renderVersion>1.5){
      float cloud=nebulaField(vec3(p*frequency,distance*2.)*.85+drift+vec3(1.1,.4,2.3));
      float lighting=smoothstep(-.36,.4,cloud);
      color=mix(u_base*.075+vec3(.018,.034,.055),color*(.45+1.35*lighting),.25+.75*lighting);
    }
    float absorbed = 1. - exp(-density * stepLength * 14.);
    light += color * transmission * absorbed * mix(.2, 3.9, u_brightness)
             * (.4 + edge * 1.65);
    transmission *= 1. - absorbed;
  }
  vec3 color = 1. - exp(-light * .65);
  color = pow(max(color, vec3(0.)), vec3(1.4));
  if(u_renderVersion>1.5)color*=vec3(.85,.92,.98);
  float grain = (fxHash21(floor(uv * uResolution) + 11.) - .5) / 255.;
  color = clamp(color + grain, 0., 1.);
  vec3 transmitted=vec3(0.);
  for(int i=0;i<12;i++){
    float f=(float(i)+.5)/12.,angle=float(i)*2.39996323;
    vec2 offset=vec2(cos(angle),sin(angle))*sqrt(-2.*log(1.-f))*(1.-transmission)*.012/aspect;
    if(u_renderVersion>1.5)offset=offset*2.8+vec2(sin(p.y*4.+clock),cos(p.x*3.-clock))*(1.-transmission)*.02;
    transmitted+=texture(uTex,uv+offset).rgb/12.;
  }
  if(u_renderVersion>1.5){
    float fog=1.-transmission;
    transmitted=mix(transmitted,background.rgb,transmission*transmission*.3);
    float haze=.19*u_amplitude;
    color+=transmitted*transmission*mix(vec3(1.),vec3(.7,.9,1.),fog);
    color=mix(color,vec3(.13,.22,.32)*u_brightness*2.,haze);
  }else color+=transmitted*transmission;
  return mix(background, vec4(color, background.a), shape * u_mix);
}
`,
};
