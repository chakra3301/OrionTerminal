import {upgradeEffect} from "./fxCommonEffects";
import type {FxEffectSpec} from "./fxModel";
import {numberParam as n,colorParam as c,choiceParam as select,boolParam as b,positionParams,pointerParams,POINTER_GLSL} from "./fxEffectParams";
const waterRipple: FxEffectSpec = {id:"waterRipple",label:"Water ripple",category:"effect",temporal:"water",description:"Pointer-driven, persistent water waves with a fixed-step height solver, refraction and specular highlights.",params:[n("persistence","Persistence",.8),n("strength","Strength",.45),n("radius","Brush radius",.025,.005,.15,.001),n("scale","Scale",.6),n("viscosity","Viscosity",.5),n("decay","Decay",.75),n("dispersion","Chromatic dispersion",.25),n("speed","Speed",.5,0,2),n("momentum","Momentum",0),n("propagation","Propagation",.35,.05,.48),n("refraction","Refraction",.5),n("lighting","Lighting",.4),c("highlight","Highlight","#d8f5ff"),n("mix","Mix",1)],frag:`vec4 fxMain(vec2 uv){vec2 d=1./vec2(textureSize(uHistory,0));float x=texture(uHistory,uv+vec2(d.x,0)).r-texture(uHistory,uv-vec2(d.x,0)).r,y=texture(uHistory,uv+vec2(0,d.y)).r-texture(uHistory,uv-vec2(0,d.y)).r;vec2 gradient=vec2(x,y);vec4 base=texture(uTex,uv),warped=texture(uTex,clamp(uv+gradient*u_refraction*2.,0.,1.));warped.r=texture(uTex,clamp(uv+gradient*u_refraction*(2.+u_dispersion),0.,1.)).r;warped.b=texture(uTex,clamp(uv+gradient*u_refraction*(2.-u_dispersion),0.,1.)).b;vec3 normal=normalize(vec3(-gradient*18.,1.));float shine=pow(max(0.,dot(normal,normalize(vec3(-.4,.6,1.)))),40.)*length(gradient)*30.;warped.rgb+=u_highlight*shine*u_lighting;return mix(base,warped,u_mix);}`};

const feedbackControls = [n("persistence","Persistence",.85),n("amount","Amount",.8),n("smoothing","Smoothing",.15),select("area","Area",["Full frame","Brush"]),...positionParams(),n("radius","Brush radius",.3,.01,1),n("zoom","Zoom",.01,-.2,.2),n("rotation","Rotation",0,-180,180,.1),n("drift","Drift",0,0,.1),n("angle","Drift angle",0,-180,180,.1),n("turbulence","Turbulence",0),n("scale","Turbulence scale",3,.1,20),select("style","Effect",["None","Blocks","Smear","Rings","FBM","Drip","Shatter","Ripple","Pixelate"]),n("strength","Effect strength",.2),n("size","Effect size",.4),n("chromatic","Chromatic aberration",0),c("tint","Tint","#ffffff"),n("speed","Speed",.5,0,2),...pointerParams()];

const feedbackTransforms = `${POINTER_GLSL}
 vec2 feedbackPosition(vec2 uv,vec2 center,float dt,float clock){
 float a=radians(u_rotation)*dt*.01;vec2 p=uv-center;float z=max(.1,1.+u_zoom*dt);p=mat2(cos(a),-sin(a),sin(a),cos(a))*p/z+center;
 p-=vec2(cos(radians(u_angle)),sin(radians(u_angle)))*u_drift*dt;
 p+=vec2(fxNoise2(p*u_scale+clock),fxNoise2(p*u_scale+9.-clock))*.01*u_turbulence*dt;
 if(u_style>.5&&u_style<1.5){float cells=mix(100.,8.,u_size);p=mix(p,(floor(p*cells)+.5)/cells,u_strength);}else if(u_style<2.5&&u_style>1.5)p+=sin(p.yx*20.+uTime)*u_strength*.01;else if(u_style>2.5&&u_style<3.5)p=center+(p-center)*(1.+sin(length(p-center)*80.)*u_strength*.01);
 else if(u_style<4.5&&u_style>3.5)p+=(vec2(fxFbmS(p*exp2(u_size*5.)),fxFbmS(p*exp2(u_size*5.)+17.))-.5)*u_strength*.04;
 else if(u_style<5.5&&u_style>4.5)p.y-=fxNoise2(vec2(p.x*exp2(u_size*5.),floor(uTime*u_speed*10.)))*u_strength*.03;
 else if(u_style<6.5&&u_style>5.5){vec2 id=floor(p*exp2(2.+u_size*5.));p+=(vec2(fxHash21(id),fxHash21(id+17.))-.5)*u_strength*.04;}
 else if(u_style<7.5&&u_style>6.5){vec2 q=p-center;p+=q/max(length(q),.001)*sin(length(q)*exp2(2.+u_size*5.)-uTime*u_speed)*u_strength*.01;}
 else if(u_style>7.5){float cells=exp2(3.+u_size*6.);p=mix(p,(floor(p*cells)+.5)/cells,u_strength);}
 return p;
 }`;

const feedbackV2Defaults: Record<string,number> = {
 persistence:.97, amount:.84, zoom:.019, rotation:3.6, drift:.006, angle:71,
 turbulence:.61, chromatic:.76, scale:3.6,
};

export const FX_TEMPORAL_EFFECTS:FxEffectSpec[]=[
 {id:"feedback",label:"Feedback",category:"effect",temporal:"feedback",description:"Persistent frame feedback with a transformed, turbulent history and a local brush or full-frame area.",params:feedbackControls,frag:`${feedbackTransforms}
 vec4 fxMain(vec2 uv){float dt=max(uDeltaTime,1./60.)*60.;vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 vec2 p=feedbackPosition(uv,center,dt,uTime*u_speed);
 vec2 d=(uv-center)*u_chromatic*.01;vec4 old=texture(uHistory,p);old.r=texture(uHistory,p+d).r;old.b=texture(uHistory,p-d).b;old.rgb*=u_tint;
 if(any(lessThan(p,vec2(0.)))||any(greaterThan(p,vec2(1.))))old=vec4(0.);
 vec4 current=texture(uTex,uv);float weight=pow(min(.9999,u_persistence),dt)*u_amount*old.a;
 if(u_area>.5)weight*=1.-smoothstep(u_radius*(1.-u_smoothing),u_radius,length((uv-center)*vec2(uResolution.x/uResolution.y,1.)));
 return vec4(mix(current.rgb,old.rgb,weight),max(current.a,old.a*weight));}`},
 {
  id:"feedbackV2",label:"Feedback v2",category:"effect",temporal:"feedback",
  description:"Chromatic trails from previous frames, with a crisp new exposure and smoothly drifting color.",
  params:feedbackControls.map(param=>param.type==="number"&&param.key in feedbackV2Defaults?
    {...param,default:feedbackV2Defaults[param.key]!}:param),
  frag:`${feedbackTransforms}
vec4 fxFeedbackExposure(vec2 uv) {
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))return vec4(0.);
 return texture(uHistory,uv);
}
vec4 fxMain(vec2 uv) {
 vec4 current=texture(uTex,uv);
 if(u_amount<=0.||u_speed<=0.)return current;
 float dt=max(uDeltaTime,1./60.)*60.;
 float rate=u_speed*2., clock=uTime*u_speed;
 vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 vec2 at=feedbackPosition(uv,center,dt*rate,clock);
 vec2 flow=vec2(fxNoise2(uv*u_scale+clock*2.05),fxNoise2(uv*u_scale+21.-clock*1.57))-.5;
 at+=(flow*.035+vec2(sin(clock*3.6),cos(clock*2.8))*.004)*u_turbulence*dt*rate/aspect;
 vec2 direction=uv-center+vec2(.09*cos(clock*2.),.08*sin(clock*1.7));
 vec2 fringe=direction*u_chromatic*.032*min(dt*rate,2.5);
 vec4 red=fxFeedbackExposure(at+fringe*.48);
 vec4 green=fxFeedbackExposure(at+fringe*.62);
 vec4 blue=fxFeedbackExposure(at-fringe*.82);
 vec3 trail=vec3(red.r*red.a,green.g*green.a,blue.b*blue.a)*u_tint;
 float coverage=max(red.a,max(green.a,blue.a));
 float persistence=pow(min(.999,u_persistence),dt);
 float brush=1.;
 if(u_area>.5)brush=1.-smoothstep(u_radius*(1.-max(.001,u_smoothing)),u_radius,length((uv-center)*aspect));
 float mixAmount=u_amount*brush*persistence;
 vec3 echo=max(trail-current.rgb*current.a,vec3(0.));
 vec3 color=mix(current.rgb,trail/max(coverage,.00001),mixAmount*coverage*.82);
 float violet=max(0.,echo.b-max(echo.r,echo.g));
 color+=mix(echo,vec3(dot(echo,vec3(.25,.53,.22))),.25)*mixAmount*.14;
 color.r+=violet*u_chromatic*mixAmount*.25;
 return vec4(color,max(current.a,mixAmount*coverage));
}`
 },
 upgradeEffect(waterRipple, waterRipple.params, `
vec4 fxMain(vec2 uv) {
  vec2 pixel = 1. / vec2(textureSize(uHistory, 0));
  vec2 gradient = vec2(
    texture(uHistory, uv + vec2(pixel.x, 0.)).r - texture(uHistory, uv - vec2(pixel.x, 0.)).r,
    texture(uHistory, uv + vec2(0., pixel.y)).r - texture(uHistory, uv - vec2(0., pixel.y)).r
  );
  float refraction = u_refraction * .68;
  vec2 offset = gradient * refraction;
  vec2 fringe = gradient * u_refraction * u_dispersion * .65;
  vec4 base = texture(uTex, uv);
  vec4 warped = texture(uTex, clamp(uv + offset, 0., 1.));
  warped.r = texture(uTex, clamp(uv + offset + fringe, 0., 1.)).r;
  warped.b = texture(uTex, clamp(uv + offset - fringe, 0., 1.)).b;
  vec3 normal = normalize(vec3(-gradient * 18., 1.));
  float shine = pow(max(0., dot(normal, normalize(vec3(-.4, .6, 1.)))), 40.);
  shine *= length(gradient) * 17.;
  warped.rgb += u_highlight * shine * u_lighting;
  return mix(base, warped, u_mix);
}
`),
 {id:"lightTrail",label:"Light trail",category:"generator",temporal:"feedback",description:"A luminous brush with persistent trails, thickness, turbulence and motion-sensitive brightness.",params:[{...c("color","Color","#7cceff"),alpha:true},n("persistence","Persistence",.96,.5,.999),n("size","Size",.018,.001,.15,.001),n("intensity","Intensity",1,0,4),n("glow","Glow",.5),n("turbulence","Turbulence",.2),n("speed","Speed",.5,0,2),b("auto","Automatic path",0),n("colorMix","Color Mix",1),n("distortion","Distortion",0),...positionParams(),...pointerParams().map(p=>p.key==="trackMouse"&&p.type==="number"?{...p,default:1}:p)],frag:`${POINTER_GLSL}float trailSegment(vec2 p,vec2 a,vec2 b){vec2 v=b-a;return length(p-a-v*clamp(dot(p-a,v)/max(.000001,dot(v,v)),0.,1.));}
 vec4 fxMain(vec2 uv){float dt=max(uDeltaTime,1./60.);vec2 aspect=vec2(uResolution.x/uResolution.y,1.),p=u_position+(fxPointer()-.5)*u_trackMouse,old=p+(uPreviousMouse-uMouse)*u_trackMouse;if(u_auto>.5){p=u_position+vec2(sin(uTime*u_speed),cos(uTime*u_speed*1.3))*.3;old=u_position+vec2(sin((uTime-dt)*u_speed),cos((uTime-dt)*u_speed*1.3))*.3;}float dist=trailSegment(uv*aspect,old*aspect,p*aspect),core=exp(-dist*dist/(u_size*u_size));float halo=exp(-dist/max(.001,u_size*4.))*u_glow*.3;vec2 q=uv+vec2(fxNoise2(uv*8.+uTime),fxNoise2(uv*8.+13.-uTime))*.001*u_turbulence;q-=(uMouse-uPreviousMouse)*u_distortion*.5;vec4 history=texture(uHistory,q);float decay=pow(u_persistence,dt*60.);vec3 rgb=history.rgb*decay+mix(vec3(1.),u_color,u_colorMix)*(core+halo)*u_intensity*dt*30.;return vec4(rgb,max((core+halo)*u_colorAlpha,history.a*decay));}`},
 {id:"motionBlur",label:"Motion blur",category:"effect",temporal:"feedback",description:"Temporal accumulation of moving artwork. Shutter persistence controls how much previous-frame color remains.",params:[n("persistence","Shutter persistence",.65,0,.98),n("strength","Strength",1),n("length","Length",.5),n("softness","Softness",.5),n("mix","Mix",1)],frag:`vec4 fxMain(vec2 uv){vec4 current=texture(uTex,uv),previous=vec4(0.);vec2 velocity=uDeltaTime>0.?uMouse-uPreviousMouse:vec2(0.);float total=0.;for(int i=0;i<12;i++){float t=float(i)/11.,w=mix(1.,exp(-t*t*5.),u_softness);previous+=texture(uHistory,uv-velocity*t*u_length*4.)*w;total+=w;}previous/=total;float weight=pow(u_persistence,max(1./60.,uDeltaTime)*60.)*previous.a*u_mix*u_strength;return mix(current,previous,weight);}`},
 {id:"mouseTrail",label:"Mouse trail",category:"effect",temporal:"feedback",description:"A local feedback lens that carries and fades displaced pixels behind pointer motion.",params:[n("persistence","Persistence",.9),n("radius","Radius",.2,.01,1),n("strength","Strength",.5),n("dissipation","Dissipation",.08),n("hardness","Hardness",0,0,.8),n("tail","Tail",.5),n("fluidity","Fluidity",0),n("chromatic","Chromatic aberration",.25),select("kind","Type",["None","Motion blur","Noise displace","Pixelate","Reveal background","Invert color","Shatter"]),n("scale","Scale",.5),{...c("background","Background","#000000"),alpha:true},...positionParams(),...pointerParams().map(p=>p.key==="trackMouse"&&p.type==="number"?{...p,default:1}:p),n("mix","Mix",1)],frag:`${POINTER_GLSL}
 vec4 mouseTrailSample(vec2 p,vec2 velocity,float mask){vec4 value=texture(uHistory,p);if(u_kind>.5&&u_kind<1.5)value=(value+texture(uHistory,p-velocity*u_scale*4.))*.5;else if(u_kind<2.5&&u_kind>1.5)value=texture(uHistory,p+(vec2(fxNoise2(p*40.),fxNoise2(p*40.+17.))-.5)*u_scale*.05);else if(u_kind<3.5&&u_kind>2.5){float cells=exp2(3.+u_scale*7.);value=texture(uHistory,(floor(p*cells)+.5)/cells);}else if(u_kind<4.5&&u_kind>3.5)value=vec4(u_background,u_backgroundAlpha);else if(u_kind<5.5&&u_kind>4.5)value.rgb=1.-value.rgb;else if(u_kind>5.5){vec2 id=floor(p*exp2(3.+u_scale*5.));value=texture(uHistory,p+(vec2(fxHash21(id),fxHash21(id+13.))-.5)*mask*.1);}return value;}
 vec4 fxMain(vec2 uv){vec2 pointer=u_position+(fxPointer()-.5)*u_trackMouse,velocity=uDeltaTime>0.?uMouse-uPreviousMouse:vec2(0.);vec2 d=(uv-pointer)*vec2(uResolution.x/uResolution.y,1.);float mask=pow(exp(-dot(d,d)/(u_radius*u_radius)),1.+u_hardness*8.);vec2 p=clamp(uv-velocity*u_strength*mask*3.,0.,1.);p+=vec2(fxNoise2(uv*20.+uTime),fxNoise2(uv*20.-uTime+17.))*.005*u_fluidity;vec4 base=texture(uTex,uv),old=mouseTrailSample(p,velocity,mask);old.r=mouseTrailSample(p+velocity*u_chromatic,velocity,mask).r;old.b=mouseTrailSample(p-velocity*u_chromatic,velocity,mask).b;float w=pow(min(.999,u_persistence+(u_tail-.5)*.1),max(uDeltaTime,1./60.)*60.)*old.a;return mix(base,mix(base,old,w*(1.-u_dissipation)),u_mix);}`},
];
