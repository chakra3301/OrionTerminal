import type {FxEffectSpec} from './fxModel';
import {nextVisualRevision, visualRevision} from './fxVisualRevisions';

export const FAST_BLUR_RENDER_VERSION = 3;

const FAST_BLUR_GLSL = `
vec4 fxRevisedMain(vec2 uv) {
  vec4 source = texture(uTex, uv);
  vec2 aspect = vec2(uSceneResolution.x / uSceneResolution.y, 1.);
  float falloff = 1. - 4. * (1. - u_mixRadius) * length((uv - fxCenter()) * aspect);
  float spread = fxSpatialEase(u_easing, falloff);
  if (u_invert > .5) spread = max(0., .5 - spread);
  float radius = 75. * u_amount * spread;
  if (radius <= 1. || u_mix <= 0.) return source;

  // Vary the sampling kernel per pixel to retain the stippled edge as the radius moves.
  vec2 pixel = floor(uv * uResolution);
  float angle = fxHash21(pixel + vec2(27.8, 61.1)) * 1.570796327;
  float noise = fxHash21(pixel + 7.1) + fxHash21(pixel + 19.3)
    + fxHash21(pixel + 43.7) + fxHash21(pixel + 73.9);
  radius *= clamp(1.3 + .81 * (noise - 2.), 0., 2.);
  if (radius <= .5) return source;

  vec2 direction = vec2(cos(angle), sin(angle));
  vec2 stepX = direction * radius / uSceneResolution;
  vec2 stepY = vec2(-direction.y, direction.x) * radius / uSceneResolution;
  vec4 a = texture(uTex, clamp(uv + stepX, 0., 1.));
  vec4 b = texture(uTex, clamp(uv - stepX, 0., 1.));
  vec4 c = texture(uTex, clamp(uv + stepY, 0., 1.));
  vec4 d = texture(uTex, clamp(uv - stepY, 0., 1.));
  float alpha = a.a + b.a + c.a + d.a;
  vec3 color = (a.rgb * a.a + b.rgb * b.a + c.rgb * c.a + d.rgb * d.a) / max(alpha, .00001);
  return mix(source, vec4(color, alpha * .25), u_mix);
}`;

const blurs=new Set(['gaussianBlur','miniBlur','fastBlur','progressiveBlur','discBokeh','diffuse','zoomBlur','rotationalBlur','noiseBlur']);
export function reviseBlur(old:FxEffectSpec):FxEffectSpec {
 if(!blurs.has(old.id))return old;
 const kind=old.id;
 const count=kind==='miniBlur'?16:kind==='fastBlur'?24:64;
 const defaults={amount:kind==='miniBlur'||kind==='discBokeh'?.5:kind==='diffuse'||kind==='noiseBlur'?.25:.2,...(kind==='gaussianBlur'?{tiltShift:.5}:{}),...(kind==='diffuse'?{direction:.5,speed:.25}:{})};
 let radius=kind==='miniBlur'?'u_amount*.004':kind==='gaussianBlur'?'u_amount*.03':'u_amount*.14',offset='vec2(cos(angle),sin(angle))*sqrt(-2.*log(1.-f))*radius/aspect';
 if(kind==='gaussianBlur')offset='fxRotate2(radians(u_angle))*(u_kind>.5?(vec2(fract(float(i)*.618034),f)-.5)*radius*4.:vec2(cos(angle),sin(angle))*sqrt(-2.*log(1.-f))*radius)*exp2(vec2(u_skew-.5,.5-u_skew)*5.)/aspect';
 if(kind==='discBokeh'){radius='u_amount*.14';offset='vec2(cos(angle),sin(angle))*sqrt(f)*radius/aspect';}
 if(kind==='progressiveBlur')radius='u_amount*.11*clamp(u_sides>.5?(abs(projection)-.1)*2.5:max(0.,projection-.12)*2.5,0.,1.)';
 if(kind==='zoomBlur')offset='(uv-center)*f*u_amount*.4';
 if(kind==='rotationalBlur')offset='(fxRotate2((f-.5)*u_amount*2.)-mat2(1.))*(uv-center)';
 if(kind==='noiseBlur')offset='vec2((f-.5)*2.,sin(angle)*u_skew*.05)*radius/aspect';
 if(kind==='noiseBlur')radius='u_amount*(u_renderVersion>2.5?.54:.24)*fxFbmS(fxRotate2(radians(u_angle))*(uv-center)*exp2(u_scale*5.)+u_phase*10.+uTime*u_speed*(u_renderVersion>2.5?6.5:1.))';
 if(kind==='diffuse')offset='vec2(cos(angle+hash*6.2831853),sin(angle+hash*6.2831853))*sqrt(f)*radius*exp2(vec2(u_direction-.5,.5-u_direction)*3.)/aspect';
 const revised = visualRevision(old,defaults,`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 ${kind==='progressiveBlur'?'float projection=dot((uv-center)*aspect,vec2(sin(radians(u_angle)),-cos(radians(u_angle))));':''}
 float radius=${radius};
 ${kind==='noiseBlur'?`
 float drift=uTime*u_speed*(u_renderVersion>2.5?6.5:1.);
 float direction=fxFbmS((uv-center)*exp2(u_scale*5.)+u_phase*10.+drift)-.5;
 mat2 smearRotation=fxRotate2(radians(u_angle)+direction*5.);
 vec2 smearSkew=exp2(vec2(u_skew-.5,.5-u_skew)*4.);
 `:''}
 ${kind==='gaussianBlur'?'radius*=1.+(u_tiltShift-.5)*2.*(1.-exp(-pow((uv.y-center.y)*4.,2.)));':''}
 float hash=fxHash21(floor(uv*uSceneResolution)${kind==='diffuse'?'+floor(uTime*u_speed*30.)':''});
 vec4 sum=vec4(0.);float total=0.;
 for(int i=0;i<${count};i++){
  float f=(float(i)+.5)/${count}.,angle=float(i)*2.39996323${kind==='fastBlur'?'+hash*6.2831853':''};
  vec2 offset=${offset};
  ${kind==='noiseBlur'?'offset=smearRotation*offset*smearSkew;':''}
  ${kind==='diffuse'?'offset+=(vec2(fxHash21(uv*uSceneResolution+float(i)),fxHash21(uv*uSceneResolution+float(i)+17.))-.5)*u_grain*.003;':''}
  vec4 sampleColor=texture(uTex,clamp(uv+offset,0.,1.));float weight=1.;
  ${kind==='discBokeh'?'weight+=pow(max(sampleColor.r,max(sampleColor.g,sampleColor.b)),4.)*u_highlight*8.;':''}
  sum+=vec4(sampleColor.rgb*sampleColor.a,sampleColor.a)*weight;total+=weight;
 }
 vec4 result=sum/max(.001,total);if(result.a>.00001)result.rgb/=result.a;
 ${kind==='diffuse'?'vec2 randomOffset=(vec2(fxHash21(uv*uSceneResolution+hash),fxHash21(uv*uSceneResolution+hash+17.))-.5)*radius*3./aspect;result=mix(result,texture(uTex,clamp(uv+randomOffset,0.,1.)),u_grain);':''}
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length(uv-center)));
 if(u_invert>.5)area=1.-area;
 return mix(texture(uTex,uv),result,u_mix*area);
}`,kind==='noiseBlur'?3:undefined);
 if (kind === 'noiseBlur') return nextVisualRevision(revised, `
vec4 fxRevisedMain(vec2 uv) {
  vec4 base = texture(uTex, uv);
  if (u_amount <= 0. || u_mix <= 0.) return base;
  vec2 center = fxCenter();
  vec2 aspect = vec2(uResolution.x / uResolution.y, 1.);
  vec2 p = (uv - center) * aspect;
  float clock = uTime * u_speed;
  float angle = radians(u_angle);
  vec2 domain = fxRotate2(-angle) * p * exp2(.6 + u_scale * 4.);
  domain += vec2(clock * 2.95, -clock * 4.76) + u_phase * 10.;
  // A smooth, coarse flow field keeps adjacent samples in the same streak.
  float bend = fxNoise2(domain + 11.);
  float stretch = fxNoise2(domain * .8 + vec2(31., 7.));
  float heading = angle + (bend - .5) * 2.3;
  vec2 axis = vec2(cos(heading), sin(heading));
  vec2 across = vec2(-axis.y, axis.x);
  float reach = u_amount * mix(.04, .90, stretch * stretch) * exp2(2. * (u_skew - .5));
  vec4 sum = vec4(0.);
  float total = 0.;
  for (int i = 0; i < 28; i++) {
    float t = (float(i) + .5) / 28. * 2. - 1.;
    vec2 travel = (axis * t + across * t * t * (bend - .5) * .48) * reach;
    vec4 pick = texture(uTex, clamp(uv + travel / aspect, 0., 1.));
    float weight = 1. - .78 * abs(t);
    sum += vec4(pick.rgb * pick.a, pick.a) * weight;
    total += weight;
  }
  vec4 blurred = vec4(sum.rgb / max(sum.a, .00001), sum.a / total);
  float area = fxSpatialEase(u_easing, 1. - smoothstep(.9 * u_mixRadius, max(.001, u_mixRadius), length(uv-center)));
  if (u_invert > .5) area = 1. - area;
  return mix(base, blurred, area * u_mix);
}`);
 if (kind !== 'fastBlur') return revised;
 const controls = revised.params.map(param => {
   if (param.type !== 'number') return param;
   if (param.key === 'amount') return { ...param, label: 'Radius' };
   if (param.key === 'mixRadius') return { ...param, max: 1 };
   return param;
 });
 return nextVisualRevision(revised, FAST_BLUR_GLSL, controls, FAST_BLUR_RENDER_VERSION);
}
