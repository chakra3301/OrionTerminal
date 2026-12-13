import type {FxEffectSpec} from './fxModel';
import {nextVisualRevision, visualRevision} from './fxVisualRevisions';

function bloomRevision(old:FxEffectSpec):FxEffectSpec {
  const fast=old.id==='fastBloom';
  return visualRevision({...old,mipmappedInput:true},{radius:.5,intensity:.5,threshold:.5,...(!fast?{skew:.5}:{})},`
vec3 vrHighlight(vec2 uv,float lod){
 vec4 sampleColor=textureLod(uTex,clamp(uv,0.,1.),lod);
 float value=max(sampleColor.r,max(sampleColor.g,sampleColor.b));
 float bright=smoothstep(0.,max(.01,u_threshold),value);
 return mix(sampleColor.rgb,vec3(value),.5)*sampleColor.a*bright;
}
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec3 glow=vrHighlight(uv,0.)*.12;
 float lod=max(0.,log2(max(1.,u_radius*uResolution.y*.09))-${fast?'.5':'1.'});
 vec2 aspect=vec2(uResolution.y/uResolution.x,1.);
 ${fast?'vec2 skew=vec2(1.);':'vec2 skew=exp2(vec2(u_skew-.5,.5-u_skew)*5.);'}
 for(int i=0;i<${fast?32:64};i++){
  float f=(float(i)+.5)/${fast?32:64}.,angle=float(i)*2.39996323;
  float radius=sqrt(-2.*log(max(.001,1.-f)))*u_radius*.09;
  vec2 offset=vec2(cos(angle),sin(angle))*aspect*skew*radius;
  vec3 highlight=vrHighlight(uv+offset,lod);
  highlight.r=vrHighlight(uv+offset*(1.+u_dispersion*.5),lod).r;
  highlight.b=vrHighlight(uv+offset*(1.-u_dispersion*.5),lod).b;
  glow+=highlight/${fast?32:64}.;
 }
 vec3 color=base.rgb+u_tint*(glow*3.5+vrHighlight(uv,0.)*.8)*u_intensity;
 return vec4(color,base.a);
}`);
}

export function reviseFinishing(old:FxEffectSpec):FxEffectSpec {
  if(old.id==='bloom'||old.id==='fastBloom')return bloomRevision(old);
  switch(old.id){
    case 'outline':return visualRevision(old,{fill:0,threshold:.5,softness:.5,intensity:.5,width:1.6},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 float brush=exp(-dot(uv-center,uv-center)/max(.0001,u_radius*u_radius));
 vec2 pixel=max(.01,u_width+u_pointerWidth*brush*8.)/uSceneResolution;
 float a=edgeLum(uv+pixel*vec2(-1,1)),b=edgeLum(uv+pixel*vec2(0,1)),c=edgeLum(uv+pixel),
 d=edgeLum(uv+pixel*vec2(-1,0)),e=edgeLum(uv+pixel*vec2(1,0)),f=edgeLum(uv-pixel),
 g=edgeLum(uv+pixel*vec2(0,-1)),h=edgeLum(uv+pixel*vec2(1,-1));
 float gradient=length(vec2(-a-2.*d-f+c+2.*e+h,-f-2.*g-h+a+2.*b+c));
 float edge=smoothstep(u_threshold*.9,u_threshold*.9+u_softness*.25+.001,gradient)*u_intensity*2.;
 vec4 base=texture(uTex,uv);
 return vec4(mix(base.rgb,mix(base.rgb*u_fill,u_color,clamp(edge,0.,1.)),u_mix),base.a);
}`);
    case 'triLight':return visualRevision(old,{},`
float vtHeight(vec2 uv){vec4 sampleColor=texture(uTex,uv);return dot(sampleColor.rgb,vec3(.2126,.7152,.0722))*sampleColor.a;}
vec4 fxVisualRevision(vec2 uv){
 vec2 pixel=vec2(1.5)/uSceneResolution;
 vec2 gradient=vec2(vtHeight(uv+vec2(pixel.x,0))-vtHeight(uv-vec2(pixel.x,0)),vtHeight(uv+vec2(0,pixel.y))-vtHeight(uv-vec2(0,pixel.y)));
 float edge=length(gradient);vec2 normal=gradient/max(.00001,edge);edge=max(0.,edge-.035);
 float angle=radians(u_angle)+(u_position.x-.5)*6.2831853+(fxPointer().x-.5)*u_trackMouse*3.;
 normal=fxRotate2(angle)*normal;
 vec3 color=u_color1*max(0.,dot(normal,vec2(1.,0.)))+u_color2*max(0.,dot(normal,vec2(-.5,.866025)))+u_color3*max(0.,dot(normal,vec2(-.5,-.866025)));
 vec4 base=texture(uTex,uv);
 vec3 result=color*clamp(edge*8.,0.,1.)*u_strength*2.+base.rgb*u_ambient*.1;
 result*=exp2((u_position.y-.35)*2.);
 return vec4(mix(base.rgb,result,u_mix),base.a);
}`);
    case 'godRays':return visualRevision(old,{density:.5,decay:.985,exposure:.5},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 vec2 stepUV=(uv-center)*(.2+u_density*1.4)/max(1.,u_samples),at=uv;
 vec3 glow=vec3(0.);float attenuation=1.;
 for(int i=0;i<64;i++){
  if(float(i)>=u_samples)break;
  at-=stepUV;vec4 sampleColor=texture(uTex,at);
  float luminance=dot(sampleColor.rgb,vec3(.2126,.7152,.0722));
  glow+=sampleColor.rgb*sampleColor.a*smoothstep(u_threshold,min(1.,u_threshold+.15),luminance)*attenuation;
  attenuation*=u_decay;
 }
 return vec4(base.rgb+glow/max(1.,u_samples)*u_exposure*1.8*u_tint,base.a);
}`);
    case 'light2d':return nextVisualRevision(visualRevision({...old,label:'2D Light',mipmappedInput:true},{center:[.35,.25],scale:.55,intensity:.65,shadow:.55,ambient:.45,edgeSensitivity:.55},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 light=vec2(u_center.x,1.-u_center.y)+(fxPointer()-.5)*u_trackMouse;
 vec2 aspect=vec2(uResolution.x/uResolution.y,1.),delta=(uv-light)*aspect;
 float distance=length(delta),height=heightAt(uv),occlusion=0.;
 for(int i=1;i<=48;i++){
  float fraction=float(i)/48.;vec2 at=mix(uv,light,fraction);
  float obstacle=heightAt(at)-height-fraction*(.25+u_scale*.3);
  occlusion=max(occlusion,obstacle);
 }
 float shadow=clamp(occlusion*(8.+u_edgeSensitivity*24.),0.,1.)*u_shadow;
 float falloff=exp(-distance*distance/max(.005,u_scale*u_scale*.45));
 vec3 ambient=base.rgb*(.35+u_ambient*.8);
 vec3 illumination=base.rgb*falloff*u_intensity*(1.-shadow)*1.2;
 float haze=falloff*u_intensity*.9*(1.-shadow);
 float source=exp(-pow(distance/max(.002,u_scale*.035),2.))*u_intensity*2.;
 return vec4(ambient+u_color*(illumination+haze+source),base.a);
}`),`
float fxSoftLightShadow(vec2 uv, vec2 emitter, float surface) {
 float occlusion=0.;
 for(int i=1;i<=18;i++){
  float fraction=pow(float(i)/18.,1.55);
  float lod=1.+1.9*fraction;
  vec3 sampleColor=textureLod(uTex,mix(uv,emitter,fraction),lod).rgb;
  float obstacle=dot(sampleColor,vec3(.2126,.7152,.0722))-surface;
  float elevation=(.15+.42*u_scale)*fraction;
  occlusion=max(occlusion,smoothstep(elevation+.023,elevation+.16,obstacle));
 }
 return occlusion;
}
float fxContactLightShadow(vec2 uv,vec2 emitter,vec2 aspect,float surface){
 float occlusion=0.;
 float reach=length((emitter-uv)*aspect);
 if(u_renderVersion>4.5){
  // A widening source footprint retains contact near an obstacle. Farther
  // out, combine fine features into a soft penumbra with fewer ray samples.
  float pixelScale=uResolution.y;
  for(int i=1;i<=15;i++){
   float fraction=float(i)/15.;
   fraction*=.32+.68*fraction;
   float distance=reach*fraction;
   float lod=clamp(log2(2.7+distance*pixelScale*.088),0.,4.5);
   vec4 sampleColor=textureLod(uTex,mix(uv,emitter,fraction),lod);
   float height=dot(sampleColor.rgb,vec3(.2126,.7152,.0722))*sampleColor.a;
   float rise=distance*mix(2.28,1.12,u_scale);
   float contact=smoothstep(.046,.291,(height-surface-rise)*mix(.65,1.7,u_edgeSensitivity));
   occlusion=max(occlusion,contact*exp(-distance*3.9));
  }
  return occlusion;
 }
 for(int i=1;i<=26;i++){
  float fraction=pow(float(i)/26.,1.65);
  float distance=reach*fraction;
  float lod=clamp(log2(1.95+distance*uResolution.y*.074),0.,4.3);
  vec4 sampleColor=textureLod(uTex,mix(uv,emitter,fraction),lod);
  float height=dot(sampleColor.rgb,vec3(.2126,.7152,.0722))*sampleColor.a;
  float rise=distance*mix(2.55,1.10,u_scale);
  float contact=smoothstep(.024,.21,(height-surface-rise)*mix(.65,1.7,u_edgeSensitivity));
  occlusion=max(occlusion,contact*exp(-distance*4.4));
 }
 return occlusion;
}
vec4 fxRevisedMain(vec2 uv) {
 vec4 base=texture(uTex,uv);
 vec2 light=vec2(u_center.x,1.-u_center.y)+(fxPointer()-.5)*u_trackMouse;
 vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 fromLight=(uv-light)*aspect;
 float distance=length(fromLight);
 vec2 sideways=vec2(-fromLight.y,fromLight.x)/max(distance,.001)/aspect;
 if(u_renderVersion>3.5){
  float strength=u_intensity;
  float radius=max(.002,u_scale*.043);
  float influence=exp(-pow(distance/max(.02,u_scale*.72),1.69));
  float brightness=dot(base.rgb,vec3(.2126,.7152,.0722));
  float occlusion=0.;
  if(u_shadow>0.&&strength>0.){
   float surface=brightness*base.a;
   vec2 spread=sideways*radius*.51;
   occlusion=.54*fxContactLightShadow(uv,light,aspect,surface);
   occlusion+=.23*fxContactLightShadow(uv,light+spread,aspect,surface);
   occlusion+=.23*fxContactLightShadow(uv,light-spread,aspect,surface);
  }
  if(u_renderVersion>4.5){
   float visibility=1.-min(1.,occlusion*u_shadow*1.21);
   float ambient=.46+u_ambient*1.10;
   float halo=exp(-distance/(radius*5.6));
   float source=exp(-pow(distance/(radius*1.31),2.25));
   vec3 material=base.rgb*ambient*(1.-strength*influence*.73)*mix(1.,visibility,strength*.09);
   float haze=strength*(.067+influence*1.06+halo*.26)*visibility;
   return vec4(mix(material,u_color,clamp(haze,0.,.96))+u_color*source*strength*1.15,base.a);
  }
  float visibility=1.-min(1.,occlusion*u_shadow*1.92);
  float contactShade=mix(1.,visibility,strength*.30);
  float ambient=.45+u_ambient*1.14;
  float halo=exp(-distance/(radius*5.4));
  float source=exp(-pow(distance/radius,3.6));
  vec3 material=base.rgb*ambient*contactShade*(1.-strength*influence*.56);
  // Fill light also reaches surfaces outside the emitter's main pool.
  float haze=strength*(.079+influence*1.03+halo*.28)*visibility;
  vec3 color=mix(material,u_color,clamp(haze,0.,.96))+u_color*source*strength*1.15;
  return vec4(color,base.a);
 }
 float sourceSize=max(.002,u_scale*.032);
 float spread=sourceSize*(.55+distance*.8);
 float surface=heightAt(uv);
 float occlusion=0.;
 if(u_shadow>0.&&u_intensity>0.){
  occlusion=.42*fxSoftLightShadow(uv,light,surface);
  occlusion+=.29*fxSoftLightShadow(uv,light+sideways*spread,surface);
  occlusion+=.29*fxSoftLightShadow(uv,light-sideways*spread,surface);
 }
 float shadow=clamp(occlusion*u_shadow*mix(.78,1.50,u_edgeSensitivity),0.,1.);
 float falloff=exp(-pow(distance/max(.025,u_scale*.78),1.69));
 float ambient=.32+u_ambient*1.12;
 float core=exp(-pow(distance/(sourceSize*1.12),2.8));
 float halo=exp(-distance/(sourceSize*3.7));
 float haze=(falloff*.75+halo*.31)*(1.-shadow);
 vec3 lit=base.rgb*ambient+u_color*u_intensity*(base.rgb*falloff*.29*(1.-shadow)+haze+core*1.45);
 return vec4(lit,base.a);
}`,undefined,5);
    case 'lineHalftone':return nextVisualRevision(visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 p=fxRotate2(radians(u_angle))*((uv-u_position)*uSceneResolution);
 float period=exp2(1.+u_scale*4.);
 float wave=abs(fract(p.x/period)-.5)*2.;
 float grain=fxHash21(floor(uv*uSceneResolution/exp2(u_ditherSize*3.)))-.5;
 float luminance=dot(base.rgb,vec3(.2126,.7152,.0722));
 float coverage=clamp(.32+luminance*.68+(u_threshold-.5),0.,1.);
 float aa=max(fwidth(wave),u_softness*.035);
 float paper=1.-smoothstep(coverage-aa,coverage+aa,wave+grain*u_dither*.04);
 vec3 color=u_style>.5?base.rgb*paper:mix(u_ink,u_paper,paper);
 color+=grain*u_grain*.035;
 return vec4(mix(base.rgb,color,u_amount),base.a);
}`), `
vec4 fxRevisedMain(vec2 uv) {
  vec4 source = texture(uTex, uv);
  vec2 position = (uv-u_position)*uSceneResolution;
  float period = 7.377*exp2((u_scale-.5)*4.);
  float stripe = (fxRotate2(radians(u_angle))*position).x/period;
  float profile = abs(fract(stripe+.5)-.5)*2.;
  float luminance = dot(source.rgb, vec3(.2126,.7152,.0722));
  float coverage = clamp(.404+.869*pow(clamp(luminance,0.,1.),1.642)+(.5-u_threshold),0.,1.);
  vec2 grainCell = floor(uv*uSceneResolution/exp2(u_ditherSize*3.));
  float noise = fxHash21(grainCell)-.5;
  float edge = profile+noise*u_dither*.032;
  float softness = max(fwidth(stripe),u_softness*.60);
  float paper = 1.-smoothstep(coverage-softness,coverage+softness,edge);
  vec3 color = u_style>.5 ? source.rgb*paper : mix(u_ink,u_paper,paper);
  color += noise*u_grain*.020;
  return vec4(mix(source.rgb,color,u_amount),source.a);
}`);
    case 'halftone':return visualRevision(old,{scale:.75,softness:.5,gamma:0},`
float vhScreen(vec2 uv,float angle,float value){
 vec2 p=fxRotate2(angle)*((uv-u_center)*uSceneResolution);
 float period=exp2(4.6-u_scale*3.);
 float d=length(fract(p/period)-.5),radius=sqrt(clamp(value,0.,1.))*.72;
 float aa=max(fwidth(d)*.55,u_softness*.04);
 return 1.-smoothstep(radius-aa,radius+aa,d);
}
float vhPrintDot(vec2 uv,float angle,int separation,float gamma){
 float period=exp2(4.6-u_scale*3.);
 vec2 grid=fxRotate2(angle)*((uv-u_center)*uSceneResolution)/period;
 // All fragments in a cell share one ink amount so the whole dot can print across edges.
 vec2 center=u_center+fxRotate2(-angle)*(floor(grid)+.5)*period/uSceneResolution;
 vec3 ink=1.-pow(clamp(texture(uTex,center).rgb,0.,1.),vec3(gamma));
 float black=min(ink.r,min(ink.g,ink.b));
 float amount=separation==3?black:(ink[min(separation,2)]-black)/max(.0001,1.-black);
 float radius=sqrt(clamp(amount,0.,1.))*.72;
 float distanceToCenter=length(fract(grid)-.5);
 float edge=max(.045,fwidth(distanceToCenter)*.60)+u_softness*.08;
 return (1.-smoothstep(radius-edge,radius+edge,distanceToCenter))*smoothstep(0.,.035,amount);
}
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);float gamma=1.5*exp2(-u_gamma*3.);vec3 rgb=pow(max(base.rgb,0.),vec3(gamma));
 float angle=radians(u_rotation);vec3 color;
 if(u_style>.5&&u_style<1.5){float luminance=dot(rgb,vec3(.2126,.7152,.0722));color=vec3(vhScreen(uv,angle,luminance));}
 else if(u_style>1.5){
  float r=vhScreen(uv,angle+.261799,rgb.r),g=vhScreen(uv,angle+1.308997,rgb.g),b=vhScreen(uv,angle,rgb.b);
  color=vec3(r,g,b)*mix(vec3(1.),rgb,.45);
 }else if(u_sampling>.5){
  vec3 cmy=vec3(vhPrintDot(uv,angle+.261799,0,gamma),vhPrintDot(uv,angle+1.308997,1,gamma),vhPrintDot(uv,angle,2,gamma));
  color=(1.-cmy)*(1.-vhPrintDot(uv,angle+.785398,3,gamma));
 }else{
  vec3 ink=1.-rgb;float black=min(ink.r,min(ink.g,ink.b));
  vec3 cmy=(ink-black)/max(.0001,1.-black);
  color=(1.-vec3(vhScreen(uv,angle+.261799,cmy.r),vhScreen(uv,angle+1.308997,cmy.g),vhScreen(uv,angle,cmy.b)))*(1.-vhScreen(uv,angle+.785398,black));
 }
 return vec4(mix(base.rgb,color,u_mix),base.a);
}`);
    default:return old;
  }
}
