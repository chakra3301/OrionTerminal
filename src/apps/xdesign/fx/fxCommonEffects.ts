import type {FxEffectSpec,FxParamSpec} from './fxModel';
import {numberParam as n,colorParam as c,choiceParam as s,vectorParam as v,boolParam as b,pointerParams,POINTER_GLSL,SPATIAL_EASES,SPATIAL_EASE_GLSL} from './fxEffectParams';
const version={key:'renderVersion',label:'Rendering version',type:'number',min:1,max:2,step:1,default:2,hidden:true} satisfies FxParamSpec;
/** Old authored scenes keep their exact pass; new layers use the expanded renderer. */
export function upgradeEffect(old:FxEffectSpec,params:FxParamSpec[],body:string,latest=2):FxEffectSpec{
 const keys=new Set(params.map(p=>p.key));
 const legacy=old.params.filter(p=>!keys.has(p.key)).map(p=>({...p,visibleWhen:{key:'renderVersion',values:[1]}}));
 return {...old,legacyParams:old.params,params:[{...version,default:latest,max:latest},...params,...legacy],frag:old.frag.replace(/fxMain\(/g,'fxLegacyMain(')+'\n'+body.replace(/fxMain\(/g,'fxModernMain(')+'\nvec4 fxMain(vec2 uv){return u_renderVersion<1.5?fxLegacyMain(uv):fxModernMain(uv);}'};
}
export function expandCommonEffect(old:FxEffectSpec):FxEffectSpec{
 switch(old.id){
 case 'gradient':return upgradeEffect(old,[v('center','Position',[.5,.5]),{key:'palette',label:'Color',type:'gradient',default:'[{"offset":0,"color":"#1b1b3a"},{"offset":1,"color":"#00e0ff"}]'},s('mode','Type',['Linear','Radial','Conical','Diamond']),n('scale','Scale',.5),n('angle','Angle',45,-180,180,1),n('phase','Phase',0),s('wrap','Wrap',['Repeat','Mirror','Clamp'],1),n('warp','Warp',0),n('warpScale','Warp scale',2.5,.1,10),n('speed','Speed',.5,0,2),...pointerParams()],`${POINTER_GLSL}
vec4 fxMain(vec2 uv){vec2 p=(uv-u_center-(fxPointer()-.5)*u_trackMouse)*vec2(uResolution.x/uResolution.y,1.)/exp2((u_scale-.5)*4.);p=fxRotate2(radians(u_angle))*p;float t=p.x+.5;if(u_mode>.5&&u_mode<1.5)t=length(p)*2.;else if(u_mode>1.5&&u_mode<2.5)t=atan(p.y,p.x)/6.2831853+.5;else if(u_mode>2.5)t=abs(p.x)+abs(p.y);t+=u_phase+uTime*(u_speed-.5)*.2+(fxFbmS(p*u_warpScale+uTime*u_speed)-.5)*u_warp;if(u_wrap<.5)t=fract(t);else if(u_wrap<1.5)t=1.-abs(mod(t,2.)-1.);return fxGradient_palette(t);}`);
 case 'adjust':return upgradeEffect(old,[n('hue','Hue',0,-180,180,1),n('saturation','Saturation',1,0,2),n('temperature','Temperature',0,-.25,.25,.005),n('tint','Tint',0,-.25,.25,.005),n('exposure','Exposure',0,-.5,.5,.005),n('brightness','Brightness',0,-1,1),n('contrast','Contrast',1,0,2),n('sharpness','Sharpness',0),s('tonemap','Tonemap',['None','Reinhard','ACES','Filmic']),n('gamma','Gamma',0,-1,1)],`
vec4 fxMain(vec2 uv){vec4 base=texture(uTex,uv);vec3 col=base.rgb;
 if(u_sharpness>0.){vec2 px=1./uResolution;vec3 blur=(texture(uTex,uv+vec2(px.x,0)).rgb+texture(uTex,uv-vec2(px.x,0)).rgb+texture(uTex,uv+vec2(0,px.y)).rgb+texture(uTex,uv-vec2(0,px.y)).rgb)*.25;col+=(col-blur)*u_sharpness*2.;}
 col=fxHueRotate(col,radians(u_hue));float lum=dot(col,vec3(.2126,.7152,.0722));col=mix(vec3(lum),col,u_saturation);
 col*=exp2(u_exposure*8.);col+=vec3(u_temperature,-u_tint,-u_temperature)*.5;col=(col-.5)*u_contrast+.5+u_brightness;
 if(u_tonemap>2.5)col=1.-exp(-max(col,0.));else if(u_tonemap>1.5)col=clamp((col*(2.51*col+.03))/(col*(2.43*col+.59)+.14),0.,1.);else if(u_tonemap>.5)col=max(col,0.)/(1.+max(col,0.));
 return vec4(pow(max(col,0.),vec3(exp2(-u_gamma*2.))),base.a);}`);
 case 'grain':return upgradeEffect(old,[v('position','Position',[.5,.5]),n('amount','Amount',.5),n('clumping','Clumping',.3),n('crush','Crush',0),n('chromatic','Chromatic',.25),n('speed','Speed',.75,0,2)],`
vec4 fxMain(vec2 uv){vec4 src=texture(uTex,uv);vec2 p=(uv+u_position-.5)*uResolution;float frame=floor(uTime*u_speed*60.);vec2 seed=vec2(frame*13.13,frame*3.17);
 float fine=fxHash21(floor(p)+seed)-.5;float clump=fxNoise2(p/mix(1.,12.,u_clumping)+seed)-.5;float mono=mix(fine,clump,u_clumping);
 vec3 rgb=vec3(fxHash21(floor(p)+seed+17.),fxHash21(floor(p)+seed+37.),fxHash21(floor(p)+seed+59.))-.5;
 vec3 grain=mix(vec3(mono),rgb,u_chromatic);float response=mix(1.,pow(max(.001,1.-dot(src.rgb,vec3(.2126,.7152,.0722))),2.),u_crush);
 return vec4(src.rgb+grain*u_amount*.45*response,src.a);}`);
 case 'transform2d':return upgradeEffect(old,[v('pivot','Pivot',[.5,.5]),v('translate','Translate',[.5,.5]),v('scaleXY','Scale',[.5,.5],.01,1),n('zoom','Zoom',.5,0,1),n('rotation','Rotation',0,-180,180,1),v('shear','Shear',[.5,.5],0,1),v('rotate3D','3D rotate',[.5,.5],0,1),n('perspective','Perspective',.5),s('repeatMode','Repeat',['Off','Repeat','Mirror']),n('pointerPivot','Pointer pivot',0),n('pointerTranslate','Pointer translate',0),n('pointer3D','Pointer 3D rotate',0),n('speed','Speed',.5,0,2),v('animateTranslate','Animated translation',[.5,.5],0,1),...pointerParams()],`${SPATIAL_EASE_GLSL}${POINTER_GLSL}
vec4 fxMain(vec2 uv){vec2 mouse=fxPointer()-.5;vec2 pivot=u_pivot+mouse*u_pointerPivot;vec2 translation=u_translate-.5+mouse*(u_pointerTranslate+(u_renderVersion>2.5?u_trackMouse:0.))+sin(uTime*u_speed)* (u_animateTranslate-.5);
 vec2 p=(uv-pivot-translation);float asp=uResolution.x/uResolution.y;p.x*=asp;p=fxRotate2(radians(u_rotation))*p;
 vec2 tilt=(u_rotate3D-.5)*2.8+mouse*u_pointer3D*2.;float z=dot(p,sin(tilt));float perspective=max(.05,1.+z*(u_perspective*3.));p*=perspective;p/=max(vec2(.05),abs(cos(tilt)));p.x/=asp;
 mat2 shear=mat2(1.,(u_shear.y-.5)*2.,(u_shear.x-.5)*2.,1.);p=shear*p;p/=max(vec2(.001),exp2((u_scaleXY-.5)*6.))*exp2((u_zoom-.5)*6.);p+=pivot;
 if(u_repeatMode>1.5)p=1.-abs(mod(p,2.)-1.);else if(u_repeatMode>.5)p=fract(p);else if(any(lessThan(p,vec2(0.)))||any(greaterThan(p,vec2(1.))))return vec4(0.);
 return texture(uTex,p);}`,3);
 case 'flowField':return upgradeEffect(old,[v('position','Position',[.5,.5]),n('amount','Amount',.5),n('fieldScale','Scale',.5),n('mix','Mix',1),n('angle','Angle',180,0,360,1),n('phase','Phase',.01),s('easing','Easing',SPATIAL_EASES),n('mixRadius','Mix radius',1),b('invert','Invert'),n('speed','Speed',.25,0,2),...pointerParams()],`${SPATIAL_EASE_GLSL}${POINTER_GLSL}
vec4 fxMain(vec2 uv){vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;vec2 p=fxRotate2(radians(u_angle))*(uv-center)*exp2(u_fieldScale*5.);float t=u_phase*6.2831853+uTime*u_speed;
 vec2 field=vec2(fxFbmS(p+vec2(t*.2,0)),fxFbmS(p+vec2(9.,t*.2)))-.5;float radius=1.-smoothstep(u_mixRadius*.1,max(.001,u_mixRadius),length(uv-center));
 radius=fxSpatialEase(u_easing,radius);
 return mix(texture(uTex,uv),texture(uTex,uv+field*u_amount*.25*(u_invert>.5?-1.:1.)*radius),u_mix);}`);
 case 'swirl':return upgradeEffect(old,[v('position','Position',[.5,.5]),n('amount','Amount',.5,-1,1),n('radius','Radius',.5,.001,2),n('pinch','Pinch',0,-1,1),n('mix','Mix',1),n('rotation','Rotation',0,-180,180,1),n('speed','Speed',.5,0,2),...pointerParams()],`${SPATIAL_EASE_GLSL}${POINTER_GLSL}
vec4 fxMain(vec2 uv){vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;vec2 p=uv-center;float aspect=uResolution.x/uResolution.y;p.x*=aspect;float d=length(p);float fall=pow(max(0.,1.-d/max(.001,u_radius)),2.);
 float angle=u_amount*6.2831853*fall+fall*(radians(u_rotation)+uTime*u_speed);p=fxRotate2(angle)*p; p*=1.+u_pinch*fall;p.x/=aspect;return mix(texture(uTex,uv),texture(uTex,center+p),u_mix);}`);
 case 'windowLight':return upgradeEffect(old,[v('position','Position',[.7,.28]),n('windowSize','Size',.48,.01,2),s('style','Style',['Six pane','Four pane','Single','Slats','Arched']),n('barWidth','Bar width',.17),n('blur','Blur',.35),n('angle','Angle',130,-180,180,1),n('sunHeight','Sun height',.15),c('lightColor','Light color','#fff6e6'),n('intensity','Intensity',.75,0,2),n('temperature','Temperature',.65),c('shadowColor','Shadow color','#b3b3b6'),n('mix','Mix',1),n('bevel','Bevel',.25),n('specular','Specular',.25),n('leafAmount','Leaves',.6),n('leafScale','Leaf scale',.6),n('leafSway','Sway',1),n('speed','Speed',.5,0,2),...pointerParams()],`${SPATIAL_EASE_GLSL}${POINTER_GLSL}
float windowMask(vec2 p){vec2 counts=u_style<.5?vec2(2.,3.):u_style<1.5?vec2(2.):u_style<2.5?vec2(1.):u_style<3.5?vec2(1.,8.):vec2(2.,3.);float aa=.003+u_blur*.065;vec2 edges=abs(p);float outer=(1.-smoothstep(.5-aa,.5+aa,edges.x))*(1.-smoothstep(.5-aa,.5+aa,edges.y));vec2 f=abs(fract((p+.5)*counts)-.5);float bar=u_barWidth*.45;float grid=(1.-smoothstep(.5-bar-aa,.5-bar+aa,f.x))*(1.-smoothstep(.5-bar-aa,.5-bar+aa,f.y));if(u_style>3.5)outer*=1.-smoothstep(.48-aa,.48+aa,length(vec2(p.x,max(0.,p.y))));return outer*grid;}
vec4 fxMain(vec2 uv){vec4 base=texture(uTex,uv);vec2 center=u_position+(fxPointer()-.5)*u_trackMouse*.5;vec2 p=uv-center;p.x*=uResolution.x/uResolution.y;p=fxRotate2(radians(u_angle))*p;p.y*=mix(.15,1.5,u_sunHeight);p/=max(.01,u_windowSize);float pane=windowMask(p);
 float leaves=fxFbmS((uv+sin(uTime*u_speed*.4)*u_leafSway*.025)*mix(3.,35.,u_leafScale));float shade=mix(1.,smoothstep(.35,.7,leaves),u_leafAmount);pane*=shade;
 vec3 warm=mix(vec3(.7,.85,1.),vec3(1.,.75,.45),u_temperature);vec3 light=u_lightColor*warm*u_intensity*pane;
 vec3 col=base.rgb*mix(u_shadowColor,vec3(1.),pane)+light*.45;
 float edge=length(vec2(dFdx(pane),dFdy(pane)))*u_bevel*15.;col+=u_lightColor*(edge*u_specular);return vec4(mix(base.rgb,col,u_mix),base.a);}`);
 case 'bloom':return {...old,params:[...old.params,c('tint','Tint','#ffffff'),n('dispersion','Dispersion',0),n('skew','Skew',0,-1,1)],frag:old.frag.replace('vec2(cos(a), sin(a)) * r * m','vec2(cos(a)*(1.+u_skew), sin(a)*(1.-u_skew)) * r * m').replace('glow /= 16.0;','glow /= 16.0; glow*=u_tint; glow=mix(glow,glow.gbr,u_dispersion);')};
 default:return old;
 }
}
export const FX_VERSIONED_EFFECTS=new Set(['gradient','adjust','grain','transform2d','flowField','swirl','windowLight']);
