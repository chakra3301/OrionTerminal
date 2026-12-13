import type {FxEffectSpec} from './fxModel';
import {nextVisualRevision, visualRevision} from './fxVisualRevisions';
import {reviseAurora} from './fxAurora';
import {reviseLightTrail} from './fxLightTrail';
import {reviseNoiseFill} from './fxNoiseFill';
import {PATH_DRAW_RENDER_VERSION} from './fxSimulation';

export function reviseGenerator(old:FxEffectSpec):FxEffectSpec {
  switch(old.id) {
    // Use aspect-correct cells and a pixel footprint for the smallest stars.
    // Keep older documents on their own shader, including at export time.
    case 'starfield':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv) {
  vec2 plane=(uv-.5)*vec2(uResolution.x/uResolution.y,1.);
  vec3 color=vec3(0.);
  for(int i=0;i<3;i++){
    float z=float(i),cells=(9.+z*9.)*u_density;
    vec2 at=plane*cells+vec2(uTime*u_speed*(1.8-z*.5),z*41.7);
    vec2 id=floor(at);
    float seed=fxHash21(id+17.6*z);
    if(seed<.72)continue;
    vec2 offset=vec2(fxHash21(id+53.7),fxHash21(id-29.2))-.5;
    vec2 p=fract(at)-.5-offset*.64;
    float magnitude=smoothstep(.74,1.,seed),size=(.012+.026*magnitude)/(1.+z*.24);
    float footprint=.55*cells/max(1.,uResolution.y),radius=max(size,min(.09,footprint));
    float energy=min(1.,size/radius);
    float d=dot(p,p)/(radius*radius);
    float twinkle=1.-.44*u_twinkle*(.5+.5*cos(uTime*(2.+seed*6.)+seed*67.));
    float star=exp(-d)*2.+magnitude*.36*exp(-d*.095);
    float streak=exp(-min(abs(p.x),abs(p.y))*2.6/radius)*exp(-d*.056);
    vec3 tint=mix(vec3(.63,.8,1.),vec3(1.,.87,.67),fxHash21(id+112.));
    color+=u_color*tint*(star+streak*.65*smoothstep(.96,1.,seed))*twinkle*energy/(1.+z*.4);
  }
  float alpha=clamp(max(color.r,max(color.g,color.b)),0.,1.);
  return vec4(color/max(alpha,.00001),alpha);
}`);
    case 'bokeh':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv) {
  vec2 plane=(uv-.5)*vec2(uResolution.x/uResolution.y,1.);
  vec3 light=vec3(0.);
  for(int i=0;i<4;i++){
    float layer=float(i),depth=layer/3.,t=uTime*u_speed;
    vec2 q=plane*(2.8+layer*1.85)*u_density+vec2(.29,-.42)*(1.+layer*.24)*t+layer*34.92;
    vec2 id=floor(q);
    float seed=fxHash21(id+31.);
    if(seed<.48)continue;
    float radius=min(.394,(.082+.133*fxHash21(id+9.))*u_size);
    vec2 center=(vec2(fxHash21(id+8.2),fxHash21(id-2.4))-.5)*max(0.,.94-radius*2.2);
    float d=length(fract(q)-.5-center)/radius;
    float softness=.035+.26*abs(depth-.7);
    float disc=1.-smoothstep(1.-softness,1.+softness,d);
    float rim=exp(-pow(abs(d-.9)/(.032+softness*.48),2.));
    float pulse=.63+.37*sin(uTime*(.37+seed*.62)+seed*22.);
    vec3 tint=mix(u_color,u_color.bgr,fxHash21(id+1.91)*.72);
    light+=tint*(disc*(.67+.15*d)+rim*.36)*pulse*(1.-depth*.46);
  }
  float coverage=max(light.r,max(light.g,light.b));
  return vec4(1.-exp(-light*1.4),smoothstep(0.,.38,coverage));
}`);
    case 'particleEmission':return visualRevision(old,{count:512,emissionRate:.72,lifetime:.55,spread:.32,attraction:.1,turbulence:.32,gravity:.12,bounce:.55,size:.0045,motionBlur:.35,color:'#38adff',alpha:.9,speed:.7,trackMouse:1},'vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}',3);
    case 'particleFormation':return visualRevision(old,{count:512,scale:.35,size:.0045,motionBlur:.35,color:'#38adff'},'vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}',3);
    case 'pathDraw':return visualRevision(old,{thickness:.5,trailFade:.25,taper:.25,color:'#ffffff',momentum:0},`
vec4 fxVisualRevision(vec2 uv){
  vec4 raster=fxBeforeVisualRevision(uv);
  return u_renderVersion<${PATH_DRAW_RENDER_VERSION-.5}?raster:vec4(u_color,raster.r*u_alpha*u_colorAlpha);
}`,PATH_DRAW_RENDER_VERSION);
    case 'lightTrail':return reviseLightTrail(old);
    case 'aurora':return reviseAurora(old);
    case 'gradient':return visualRevision({...old,defaultBlend:'add'},{angle:0,speed:.25,palette:'[{"offset":0,"color":"#000000"},{"offset":1,"color":"#ffffff"}]'},`
vec4 fxVisualRevision(vec2 uv){
 vec2 p=(uv-u_center-(fxPointer()-.5)*u_trackMouse)*vec2(uResolution.x/uResolution.y,1.);
 if(u_renderVersion>4.5){
  float scale=max(.001,2.*u_scale);
  if(u_mode<.5)p=fxRotate2(-radians(u_angle))*(p/vec2(uResolution.x/uResolution.y,1.))*vec2(uResolution.x/uResolution.y,1.)/scale;
  else p=fxRotate2(-radians(u_angle))*p/scale;
 }else p=fxRotate2(radians(u_angle))*p/exp2((u_scale-.5)*4.);
 float t=p.x/(uResolution.x/uResolution.y)+.5;
 if(u_mode>.5&&u_mode<1.5)t=length(p)*2.;
 else if(u_mode>1.5&&u_mode<2.5)t=atan(p.y,p.x)/6.2831853+.5;
 else if(u_mode>2.5)t=abs(p.x)+abs(p.y);
 t+=u_phase+(uTime*u_speed*(u_renderVersion>5.5?.52:.05))+(fxFbmS(p*u_warpScale+uTime*u_speed)-.5)*u_warp;
 if(u_wrap<.5)t=fract(t);else if(u_wrap<1.5)t=1.-abs(mod(t,2.)-1.);
 if(u_renderVersion>3.5){
  vec4 previous=u_paletteColors[0];
  for(int i=1;i<8;i++){
   if(i>=u_paletteCount)break;
   float left=u_paletteOffsets[i-1],right=u_paletteOffsets[i];
   if(t<=right){
    float fraction=clamp((t-left)/max(.00001,right-left),0.,1.);
    return mix(previous,u_paletteColors[i],pow(fraction,1.35));
   }
   previous=u_paletteColors[i];
  }
  return previous;
 }
 return fxGradient_palette(t);
}`,6);
    case 'wisps':return nextVisualRevision(visualRevision({...old,defaultBlend:'add'},{threshold:0,color:'#ffffff',glow:.25,starCross:0,wander:0},`
vec4 fxVisualRevision(vec2 uv){
 vec2 p=fxRotate2(radians(u_angle))*((uv-u_center-(fxPointer()-.5)*u_trackMouse)*vec2(uResolution.x/uResolution.y,1.));
 p.x+=p.y*u_skew;p*=exp2(3.5+u_scale*3.);
 float t=uTime*u_speed;
 p+=vec2(t*.15,sin(t*.3)*.4)*u_movement;
 p-=(fxPointer()-.5)*u_attraction*u_range*8.;
 vec2 cell=floor(p),f=fract(p);float stars=0.;
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
  vec2 id=cell+vec2(x,y);float hash=fxHash21(id);
  if(hash<u_threshold)continue;
  vec2 location=vec2(fxHash21(id+11.),fxHash21(id+23.));
  if(u_style>.5&&u_style<1.5)location=vec2(.5);
  if(u_style>1.5)location.x+=sin(location.y*3.+t)*.35;
  location+=sin(vec2(hash*17.,hash*31.)+t)*u_wander*.3;
  vec2 d=f-vec2(x,y)-location;float r=length(d);
  float twinkle=1.-u_shimmer*.5+sin(t*(1.+hash*4.)+hash*70.)*u_shimmer*.5;
  float core=exp(-dot(d,d)*55.)*1.4;
  float glow=exp(-r*6.)*u_glow*.6;
  float cross=exp(-min(abs(d.x),abs(d.y))*100.-r*6.)*u_starCross;
  stars+=(core+glow+cross)*twinkle;
 }
 return vec4(u_color*stars*u_brightness*2.,1.);
}`), `
vec4 fxRevisedMain(vec2 uv) {
  vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
  vec2 p=fxRotate2(radians(u_angle))*((uv-u_center-(fxPointer()-.5)*u_trackMouse)*aspect);
  p.x+=p.y*u_skew;
  p*=exp2(3.38+u_scale*3.);
  float time=uTime*u_speed;
  bool moving=u_renderVersion>4.5;
  p+=vec2(time*(moving?3.4:.15),sin(time*(moving?1.3:.3))*.4)*u_movement;
  p-=(fxPointer()-.5)*u_attraction*u_range*8.;
  vec2 cell=floor(p);
  vec2 fraction=fract(p);
  float stars=0.;
  for (int x=-1; x<=1; x++) for (int y=-1; y<=1; y++) {
    vec2 neighbor=vec2(x,y);
    vec2 id=cell+neighbor;
    float hash=fxHash21(id);
    if (hash<u_threshold) continue;
    vec2 location=vec2(fxHash21(id+11.),fxHash21(id+23.));
    if (u_style>.5 && u_style<1.5) location=vec2(.5);
    if (u_style>1.5) location.x+=sin(location.y*3.+time)*.35;
    location+=sin(vec2(hash*17.,hash*31.)+time)*u_wander*.3;
    vec2 d=fraction-neighbor-location;
    float distance=length(d);
    float variation=mix(.58,1.4,fxHash21(id+53.));
    float twinkle=1.-u_shimmer*.5+sin(time*(moving?3.5:1.)*(1.+hash*4.)+hash*70.)*u_shimmer*.5;
    float core=exp(-dot(d,d)*(76./variation))*1.05;
    float glow=exp(-distance*4.9)*u_glow*2.2;
    float cross=exp(-min(abs(d.x),abs(d.y))*100.-distance*6.)*u_starCross;
    stars+=(core+glow+cross)*twinkle;
  }
  float haze = (.20+.095*fxSimplex(p*.17+time*.18))*u_glow;
  return vec4(u_color*(stars+haze)*u_brightness*2.,1.);
}`,undefined,5);
    case 'shapeBlocks':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec2 p=fxRotate2(radians(u_angle))*((uv-u_position)*vec2(uResolution.x/uResolution.y,1.));
 vec3 color=vec3(0.);float alpha=0.;
 for(int i=0;i<60;i++){
  if(float(i)>=u_density)break;
  float seed=float(i)+1.,depth=fxHash21(vec2(seed,91.));
  vec2 at=(vec2(fxHash21(vec2(seed,3.)),fxHash21(vec2(seed,11.)))-.5)*u_spread*2.;
  vec2 size=vec2(.12,.018)*exp2((u_size-.5)*4.)*mix(vec2(1.),vec2(.3+depth*2.,.3+fxHash21(vec2(seed,7.))*3.),u_variance);
  if(u_renderVersion>2.5){
   float extent=.5*length(vec2(uResolution.x/uResolution.y,1.))+length((u_position-.5)*vec2(uResolution.x/uResolution.y,1.));
   float span=max(extent,u_spread)*2.+max(.9,2.8*length(size));
   at.x=mod(at.x+span*.5+uTime*u_speed*(.95+depth*1.8),span)-span*.5;
  }else at.x+=sin(uTime*u_speed*.3+seed)*.06;
  vec2 q=p-at;q.x+=q.y*(u_skew-.5)*3.;
  float d=u_mode>.5&&u_mode<1.5?length(q/size)-1.:max(abs(q.x)/size.x,abs(q.y)/size.y)-1.;
  float blur=max(fwidth(d),u_depthBlur*depth*.45);
  float coverage=(1.-smoothstep(-blur,blur,d))*u_opacity*(.25+depth*.6);
  vec3 ink=mix(u_color1,u_color2,depth);
  if(u_mode>1.5)ink*=.45+.55*clamp(q.y/size.y*.5+.5,0.,1.);
  color=mix(color,ink,coverage);alpha=coverage+alpha*(1.-coverage);
 }
 return vec4(alpha>.00001?color/alpha:vec3(0.),alpha);
}`,3);
    case 'noiseFill':return reviseNoiseFill(visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*vec2(uResolution.x/uResolution.y,1.))*exp2(u_scale*5.-1.);
 p.x+=p.y*(u_skew-.5)*2.;p*=1.-u_bulgeAmount*exp(-dot(p,p)/exp2(u_bulgeScale*8.))*.7;
 p+=u_phase*20.+uTime*u_speed*vec2(.1,u_drift);
 float field=fxSimplex(p)*.5+.5;
 if(u_kind>.5&&u_kind<1.5)field=fxFbmS(p);
 else if(u_kind<2.5&&u_kind>1.5)field=fxRidge(p);
 else if(u_kind<3.5&&u_kind>2.5)field=fxNoise2(p);
 else if(u_kind<4.5&&u_kind>3.5){vec2 cell=floor(p),f=fract(p);field=1.;for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){vec2 id=cell+vec2(x,y);field=min(field,length(vec2(x,y)+vec2(fxHash21(id),fxHash21(id+17.))-f));}}
 else if(u_kind>4.5)field=abs(fxSimplex(p));
 float edge=max(.002,1.-u_threshold);
 field=smoothstep(.5-edge,.5+edge,(field-.5)*exp2((u_amplitude-.5)*4.)+.5+u_colorPosition);
 vec3 color=mix(u_colorA,u_colorB,field);
 if(u_renderVersion>3.5){
  float variation=fxSimplex(p*1.35+vec2(9.,17.));
  float blend=smoothstep(.09,.99,field+.07*variation);
  vec3 first=mix(u_colorA,vec3(dot(u_colorA,vec3(.2126,.7152,.0722))),.12);
  vec3 second=mix(u_colorB,vec3(dot(u_colorB,vec3(.2126,.7152,.0722))),.25);
  color=sqrt(mix(first*first,second*second,blend))*mix(.88,1.04,blend);
  color*=1.+variation*.055;
 }
 float lum=dot(color,vec3(.2126,.7152,.0722));
 color=mix(vec3(lum),color,u_chroma*2.);
 color+=sin(uTime*u_colorShift+field*6.+vec3(0,2,4))*u_colorShift*.1;
 return mix(texture(uTex,uv),vec4(color,1.),u_mix);
}`,4));
    case 'circle':return visualRevision(old,{color:'#6619ff',radius:.5,falloff:1,skew:.5},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxDetailCenter();
 vec2 p=(uv-center)*vec2(uResolution.x/uResolution.y,1.);
 p=fxRotate2(radians(u_renderVersion>4.5?-u_angle:u_angle))*p;
 vec3 color=u_color;
 if(u_renderVersion>4.5){
  p*=2.*vec2(u_skew,1.-u_skew);
  // The factory violet uses normalized RGB; keep its green component during the blend.
  if(all(equal(u_color,vec3(102.,25.,255.)/255.))) color.g=.1;
 }else p*=exp2(vec2(u_skew-.5,.5-u_skew)*4.);
 float d=length(p)/max(.0001,u_radius*1.5);
 float a=1.-smoothstep(max(0.,1.-u_falloff),1.,d);
 if(u_renderVersion>3.5){
  float width=max(u_renderVersion>4.5?.00025:.0001,u_radius*u_falloff*.5);
  a=1.-smoothstep(u_radius-width,u_radius+width,length(p));
 }
 vec4 base=texture(uTex,uv),source=texture(uTex,uv+(uv-center)*a*u_displace*.3);
 return vec4(mix(source.rgb,color,a*u_mix*u_colorAlpha),max(base.a,a*u_colorAlpha*u_mix));
}`,5);
    case 'interference':return nextVisualRevision(visualRevision({
      ...old,
      label: 'Interference Field',
      description: 'Traveling ripples from a ring of points combine into a moving interference pattern.',
    },{blend:1,frequency:.4,thickness:.4,feathering:1,falloff:.5,count:4,spacing:[.5,.5],stagger:0,speed:.25,color:'#ffffff'},`
vec4 fxVisualRevision(vec2 uv){
 vec2 p=fxRotate2(radians(u_rotation))*((uv-fxDetailCenter())*vec2(uResolution.x/uResolution.y,1.));
 p.x+=p.y*(u_skew-.5)*2.;
 float sum=0.,product=1.,point=0.;
 for(int i=0;i<16;i++){
  if(float(i)>=u_count)break;
  float a=float(i)/max(1.,u_count)*6.2831853;
  vec2 at=vec2(cos(a),sin(a))*u_spacing;
  float d=length(p-at),wave=.5+.5*cos(d*exp2(2.+u_frequency*5.)*6.2831853-uTime*u_speed*3.+float(i)*u_stagger*6.2831853);
  sum+=wave;product*=wave;point=max(point,1.-smoothstep(.004,.008,d));
 }
 float field=u_mode>.5?pow(product,1./max(1.,u_count)):sum/max(1.,u_count);
 float feather=max(.002,u_feathering*.32);
 float bands=smoothstep(.5-u_thickness*.5-feather,.5+u_thickness*.5+feather,field);
 bands*=exp(-length(p)*u_falloff*1.5);
 vec4 base=texture(uTex,uv);vec3 material=mix(u_color,u_color*base.rgb,u_blend*.7);
 vec3 color=mix(base.rgb,material,bands*u_amount*.95);
 color=mix(color,u_color,point*u_showPoints*u_amount);
 return vec4(color,max(base.a,bands*u_amount));
}`), `
float interferenceBand(float wave, float ridge, float feather) {
  float width = max(feather, max(fwidth(wave)*.5, .001));
  return smoothstep(ridge-width, ridge+width, wave);
}

vec4 fxRevisedMain(vec2 uv) {
  const float tau = 6.28318530718;
  vec2 aspect = vec2(uResolution.x/uResolution.y, 1.);
  vec2 center = vec2(u_center.x, 1.-u_center.y)+(fxPointer()-.5)*u_trackMouse;
  vec2 p = (uv-center)*aspect*vec2(1., -1.);
  p *= exp2(vec2(u_skew-.5, .5-u_skew)*2.);
  float count = clamp(floor(u_count+.5), 1., 16.);
  float frequency = mix(4., 200., u_frequency);
  float phase = uTime*u_speed*1.25*tau;
  float ridge = 1.-1.5*u_thickness+.12*u_falloff;
  float feather = (.70+.32*u_falloff)*u_feathering;
  mat2 rotation = fxRotate2(radians(u_rotation));
  float summedWave = 0.;
  float waveProduct = 1.;
  float separateBands = 0.;
  float points = 0.;

  for (int i=0; i<16; i++) {
    if (float(i)>=count) break;
    float index = float(i);
    float angle = (index+.5)*tau/count;
    vec2 origin = rotation*(vec2(cos(angle), sin(angle))*u_spacing*.70710678);
    float radius = length(p-origin);
    float wave = cos(radius*frequency-phase+index*u_stagger*tau)/(1.+4.*u_falloff*radius);
    summedWave += wave;
    waveProduct *= wave;
    separateBands = max(separateBands, interferenceBand(wave, ridge, feather));
    points = max(points, 1.-smoothstep(.007, .011, radius));
  }

  float product = sign(waveProduct)*pow(abs(waveProduct), min(1., 2./count));
  float combinedBands = u_mode>.5 && count>1.
    ? interferenceBand(product, ridge*.61, feather*.58)
    : interferenceBand(summedWave/count, ridge, feather);
  float bands = mix(separateBands, combinedBands, u_blend);
  return vec4(u_color, max(bands, points*u_showPoints)*u_amount);
}`);
    case 'pixelate':return visualRevision(old,{amount:.5,skew:.5},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_center+(fxPointer()-.5)*u_trackMouse,asp=vec2(uResolution.x/uResolution.y,1.);
 vec2 cell=vec2(exp2(7.-u_amount*5.))*exp2(vec2(u_skew-.5,.5-u_skew)*6.);
 vec2 p=(uv-center)*asp,q=(floor(p*cell)+.5)/cell;
 return texture(uTex,center+mix(p,q,u_mixXY)/asp);
}`);
    case 'pattern':return visualRevision({...old,frag:old.frag.replace('max(.001,u_dash)','max(.001,u_renderVersion>2.5?1.-u_dash:u_dash)').replace('exp2(1.+u_patternScale*6.)','exp2((u_renderVersion>2.5?1.5:1.)+u_patternScale*6.)')},{weight:.05,dash:0,fill:'#3333ff',speed:.25},`
vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}`);
    default:return old;
  }
}
