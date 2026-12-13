import { CLOTH_MESH_VERSION } from "./fxClothMesh";
import type {FxEffectSpec,FxParamSpec} from './fxModel';
import {numberParam as n,colorParam as c,choiceParam as s,vectorParam as v,boolParam as b,positionParams,pointerParams} from './fxEffectParams';
const image:FxParamSpec={key:'file',label:'Media / SVG',type:'image',default:'',section:'Source'};
const raster='vec4 fxMain(vec2 uv){return texture(uSrc,uv);}';
const appearance=()=>[s('shape','Particle shape',['Square','Cube','Sphere','Glow','Streak','ASCII','Triangle','Custom'],0,'Appearance'),n('size','Size',.008,.001,.15,.001,'Appearance'),n('motionBlur','Motion blur',0,0,1,.01,'Appearance'),c('color','Color','#d9e4ee','Appearance'),n('lighting','Lighting',.5,0,1,.01,'Appearance'),n('alpha','Opacity',1,0,1,.01,'Appearance')];
const clothParams=(version:number):FxParamSpec[]=>{
 const modern=version>=2;
 return [
 {...n('renderVersion','Rendering version',version,1,CLOTH_MESH_VERSION,1),hidden:true},
 image,...positionParams(),n('size','Size',modern?.62:.65,.05,2),
 n('deformation','Deformation',modern?.6:.5),n('tension','Tension',modern?.6:.5),
 n('weight','Weight',modern?.6:.5),n('damping','Damping',.6),n('mix','Mix',1),
 b('pinned','Pinned top',1),s('mode','Surface',['Media','Solid','Wireframe','Liquid glass'],1),
 c('color','Color',modern?'#7f7f7f':'#b4c4d8'),
 v('lightPosition','Light position',modern?[.275,-.75]:[.25,.75],modern?-2:0,modern?2:1),
 n('lighting','Lighting',modern?.72:.5),n('roughness','Roughness',.5),
 n('speed','Speed',modern?.65:.5,0,2),n('wind','Wind',modern?.5:.4),
 s('force','Force',['Repel','Attract']),n('strength','Strength',modern?.7:.5),
 n('radius','Radius',modern?.35:.25,.01,1),
 ...pointerParams().map(param=>modern&&param.key==='trackMouse'&&param.type==='number'?{...param,default:1}:param),
];
};
export const FX_SIMULATION_EFFECTS:FxEffectSpec[]=[
{id:'particleEmission',label:'Particle emission',category:'generator',source:true,simulation:'particleEmission',description:'Persistent particles with lifetimes, emitter movement, turbulence, gravity, orbit and boundary collisions.',params:[image,...positionParams(),s('emission','Emission',['Constant','Movement']),n('count','Count',1000,1,6000,1),n('emissionRate','Emission rate',.5),n('lifetime','Lifetime',.5),s('dynamics','Dynamics',['Burst','Trail','Orbit']),n('spread','Spread',.5),n('attraction','Attraction',0),n('turbulence','Turbulence',.15),s('gravityType','Gravity',['Fall','Attractor']),n('gravity','Gravity amount',.1,-1,1),n('bounce','Bounce',.5),b('keepInBounds','Keep in bounds',1),...appearance(),n('speed','Speed',.5,0,2),...pointerParams()],frag:raster},
{id:'particleFormation',label:'Particle formation',category:'generator',source:true,simulation:'particleFormation',description:'Particles sampled from an image/SVG silhouette or primitive, with persistent displacement, return forces and steering.',params:[image,...positionParams(),n('count','Particle count',2000,1,6000,1),s('formationShape','Formation',['Circle','Rectangle','Custom']),n('scale','Scale',.6,.01,2),...appearance(),n('speed','Speed',.5,0,2),n('turbulence','Turbulence',.08),n('positionFollow','Position follow',0),n('strength','Strength',.5),s('force','Force',['Repel','Attract','Off']),n('radius','Radius',.25,.01,1),n('returnSpeed','Return speed',.25),n('steering','Steering',.5),...pointerParams()],frag:raster},
{id:'clothPhysics',label:'Cloth physics',category:'generator',source:true,simulation:'cloth',description:'A persistent Verlet cloth mesh with structural/shear constraints, pins, wind, damping, gravity and pointer force.',params:clothParams(CLOTH_MESH_VERSION),priorParams:clothParams(2),legacyParams:clothParams(1),frag:`
vec4 clothNormal(vec2 uv){
 vec4 sampleValue=texture(uSrc,uv);
 return vec4(sampleValue.rgb*sampleValue.a,sampleValue.a);
}
vec4 fxMain(vec2 uv){
 vec4 cloth=texture(uSrc,uv),below=texture(uTex,uv);
 bool modern=u_renderVersion>1.5;
 if(u_mode<2.5)return modern?vec4(cloth.rgb,cloth.a*u_mix):mix(below,cloth,u_mix);
 if(modern&&cloth.a<=0.)return vec4(0.);
 if(u_renderVersion>2.5){
  // Feather the faceted normal field across neighboring mesh triangles.
  vec2 pixel=1./vec2(textureSize(uSrc,0));
  vec2 span=max(pixel*2.,vec2((u_size+.25)/46.));
  vec4 average=clothNormal(uv)*4.;
  average+=clothNormal(uv+vec2(span.x,0.))+clothNormal(uv-vec2(span.x,0.));
  average+=clothNormal(uv+vec2(0.,span.y))+clothNormal(uv-vec2(0.,span.y));
  average+=.5*(clothNormal(uv+span)+clothNormal(uv-span)+clothNormal(uv+vec2(span.x,-span.y))+clothNormal(uv+vec2(-span.x,span.y)));
  vec3 normal=normalize(average.rgb/max(.001,average.a)*2.-1.);
  vec3 light=normalize(vec3(u_lightPosition-.5,.85));
  vec2 slope=vec2(normal.x,-normal.y);
  vec2 at=uv+slope*mix(.032,.081,u_deformation);
  vec2 spread=slope*u_roughness*.012;
  vec3 refraction=texture(uTex,at).rgb*.5
                 +(texture(uTex,at+spread).rgb+texture(uTex,at-spread).rgb)*.25;
  float facing=max(0.,dot(normal,light));
  float shading=1.-u_lighting*(.61-facing*.37);
  float gloss=pow(facing,mix(90.,10.,u_roughness))*u_lighting*.16;
  float reflection=pow(1.-max(0.,normal.z),3.)*.14;
  vec3 surface=refraction*shading*mix(vec3(1.),u_color,.025)+gloss+reflection;
  float coverage=smoothstep(0.,.67,cloth.a);
  return vec4(surface,coverage*u_mix);
 }
 vec3 normal=normalize(cloth.rgb*2.-1.);
 vec2 at=uv+normal.xy*.06*u_deformation;
 float rough=u_roughness*.012;
 vec3 refract=(texture(uTex,at).rgb*2.+texture(uTex,at+vec2(rough,0.)).rgb+texture(uTex,at-vec2(rough,0.)).rgb)*.25;
 vec3 light=normalize(modern?vec3(u_lightPosition-.5,.85):vec3((u_lightPosition-.5)*2.,1.));
 float highlight=pow(max(0.,dot(normal,light)),mix(100.,6.,u_roughness))*u_lighting;
 float rim=pow(1.-abs(normal.z),3.);
 vec3 surface=refract*mix(vec3(1.),u_color,.12)+highlight*.4+rim*.2;
 return modern?vec4(surface,cloth.a*u_mix):mix(below,vec4(surface,cloth.a),u_mix);
}`},
{id:'pathDraw',label:'Path draw',category:'generator',source:true,simulation:'pathDraw',description:'A continuous brush stroke that follows the pointer and fades.',params:[n('thickness','Thickness',.1),n('decay','Decay',.5),n('trailFade','Trail fade',.5),n('taper','Taper',.5),c('color','Color','#e5edf4'),n('alpha','Opacity',1),n('momentum','Momentum',.5)],frag:raster},
{id:'blobTracking',label:'Blob tracking',category:'effect',source:true,simulation:'blobTracking',description:'Connected-component tracking of scene luminance with stable IDs, temporal persistence, bounds, labels and connectors.',params:[n('maxBlobs','Max blobs',8,1,32,1),n('mix','Mix',1),b('background','Background',1),n('smoothing','Smoothing',.5),n('threshold','Threshold',.5),n('persistence','Persistence',.25),s('style','Style',['Box','Ellipse','Cross','Dashed Box','Dotted Box','X Box','Corners','Dot Point','Square Point','Custom']),{...image,visibleWhen:{key:'style',values:[9]}},n('size','Size',1,.1,2),n('fill','Fill',0),c('color','Color','#d4e5ef'),n('lineWidth','Line width',.1),s('label','Labels',['None','Size','ID','Position'],1),n('labelScale','Label scale',.25),s('connectors','Connectors',['None','Straight','Curved','Elbow','Loop Straight','Loop Curved']),s('stroke','Stroke',['Solid','Dashed','Dotted']),n('maxDistance','Max distance',.5)],frag:'vec4 fxMain(vec2 uv){vec4 base=texture(uTex,uv),marks=texture(uSrc,uv);vec3 bg=u_background>.5?base.rgb:vec3(0.);return vec4(mix(base.rgb,mix(bg,marks.rgb,marks.a),u_mix),base.a);}'}
];
