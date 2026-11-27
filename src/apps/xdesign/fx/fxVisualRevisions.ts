import type { FxEffectSpec, FxParamSpec, FxParamValue } from './fxModel';
import {upgradeEffect} from './fxCommonEffects';
import {WATER_CAUSTICS_GLSL, WATER_CAUSTICS_RENDER_VERSION} from './fxWaterCaustics';

export function visualRevision(old:FxEffectSpec,defaults:Record<string,FxParamValue>,body:string,version?:number):FxEffectSpec {
  if(!old.params.some(p=>p.key==='renderVersion')){
    const params=old.params.map(p=>p.key in defaults?{...p,default:defaults[p.key]} as typeof p:p);
    const upgraded=upgradeEffect(old,params,body.replace(/fxVisualRevision\(/g,'fxMain(').replace(/fxBeforeVisualRevision\(/g,'fxLegacyMain('));
    if(version===undefined||version<=2)return upgraded;
    return {...upgraded,params:upgraded.params.map(p=>p.key==='renderVersion'&&p.type==='number'?{...p,default:version,max:version}:p)};
  }
  return {...old,
    priorParams:old.params,
    params:old.params.map(p=>p.key==='renderVersion'&&p.type==='number'?{...p,default:version??3,max:version??3}:p.key in defaults?{...p,default:defaults[p.key]} as typeof p:p),
    frag:old.frag.replace(/fxMain\(/g,'fxBeforeVisualRevision(')+body+
      '\nvec4 fxMain(vec2 uv){return u_renderVersion<2.5?fxBeforeVisualRevision(uv):fxVisualRevision(uv);}',
  };
}

export function nextVisualRevision(previous: FxEffectSpec, body: string, params: FxParamSpec[] = previous.params, version?: number): FxEffectSpec {
  const versionControl = previous.params.find(param => param.key === 'renderVersion');
  const priorVersion = versionControl?.type === 'number' ? versionControl.default : 2;
  const nextVersion = version ?? priorVersion + 1;
  return {
    ...previous,
    priorParams: priorVersion === 2 ? previous.params : previous.priorParams,
    params: params.map(param => param.key === 'renderVersion' && param.type === 'number'
      ? { ...param, default: nextVersion, max: nextVersion }
      : param),
    frag: previous.frag.replace(/\bfxMain\(/g, 'fxPriorMain(') + body +
      `\nvec4 fxMain(vec2 uv){return u_renderVersion<${priorVersion + .5}?fxPriorMain(uv):fxRevisedMain(uv);}`,
  };
}

export function reviseVisualEffect(old:FxEffectSpec):FxEffectSpec {
  switch(old.id) {
    case 'beam':return visualRevision({...old,defaultBlend:'add'},{color:'#6619ff',chroma:0,thickness:.5,phase:.5,skew:.5,speed:.25},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_center+(fxPointer()-.5)*u_trackMouse;
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*vec2(uResolution.x/uResolution.y,1.));
 p/=exp2((u_scale-.5)*4.);
 p.x+=p.y*(u_skew-.5)*2.;
 float d=abs(p.y),along=p.x;
 if(u_type>.5&&u_type<1.5){d=abs(length(p)-.25);along=atan(p.y,p.x)*.25;}
 else if(u_type<2.5&&u_type>1.5){float a=atan(p.y,p.x);d=abs(length(p)-(.22+.055*cos(a*5.)));along=a*.25;}
 else if(u_type>2.5&&u_type<3.5){d=min(abs(p.x),abs(p.y));along=max(abs(p.x),abs(p.y));}
 else if(u_type>3.5&&textureSize(uSrc,0).x>1){vec4 packed=texture(uSrc,p+.5);d=abs(((packed.r*255.*256.+packed.g*255.)/65535.-.5)*4.);}
 float width=.0005+u_thickness*.003;
 float core=exp(-pow(d/max(width,fwidth(d)*.6),2.));
 float halo=exp(-d/max(.001,.008+u_thickness*.027));
 float outer=exp(-d/max(.001,.025+u_thickness*.055));
 float centerOfLight=0.;
 if(u_renderVersion>3.5) {
  // Only the light travels. The beam is still anchored to its axis.
  float reach=max(1.,uResolution.x/uResolution.y)*1.43;
  centerOfLight=mod(uTime*u_speed*4.1+reach,reach*2.)-reach;
 }
 float envelope=exp(-pow(abs(along-centerOfLight)/.64,4.));
 float focus=exp(-pow((along-centerOfLight)/.35,2.));
 float pulse=.85+.15*sin(uTime*u_speed*2.+u_phase*6.2831853);
 vec3 spectral=.5+.5*cos(along*3.+vec3(0.,2.1,4.2)+u_phase*6.2831853);
 vec3 color=mix(u_color,spectral,u_chroma);
 vec3 emission=(vec3(core)*(1.+focus*1.4)+color*(halo*(1.+focus*2.8)+outer*focus*.8))*envelope*pulse;
 return vec4(emission,1.);
}`,4);
    case 'caustics': {
      const previous = nextVisualRevision(visualRevision(old,{light:'#99b2e5',water:'#000000'},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 center=u_center+(fxPointer()-.5)*u_trackMouse;
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*aspect)*exp2(1.5+u_scale*3.);
 p.x+=p.y*u_skew;float time=uTime*u_speed;
 p+=time*u_drift*vec2(1.,-.5);
 p+=vec2(fxSimplex(p*.6+time*.13),fxSimplex(p*.6+17.-time*.11))*u_distortion*2.;
 float xx=0.,yy=0.,xy=0.;vec2 slope=vec2(0.);
 for(int i=0;i<16;i++){
  if(float(i)>=u_iterations*2.)break;
  float f=float(i),angle=f*2.39996323+.3;
  vec2 direction=vec2(cos(angle),sin(angle));
  float frequency=1.7+f*.47,phase=dot(p,direction)*frequency+time*(.6+f*.13)+f*3.7;
  float strength=(.65+u_amplitude)*sin(phase)/max(1.,sqrt(u_iterations*2.));
  xx+=direction.x*direction.x*strength;yy+=direction.y*direction.y*strength;xy+=direction.x*direction.y*strength;
  slope+=direction*cos(phase)/max(1.,u_iterations);
 }
 float focus=(1.+xx*2.)*(1.+yy*2.)-xy*xy*4.;
 float width=mix(.6,.07,u_sharpness);
 float intensity=exp(-abs(focus)/width)+exp(-abs(focus)/(.7+width))*.16;
 vec4 source=texture(uTex,uv+slope*u_refraction*.02/aspect);
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length((uv-center)*aspect)));
 if(u_invert>.5)area=1.-area;
 vec3 color=source.rgb*(1.+u_ambient*.2)+u_light*intensity*u_brightness*1.3+u_water*.15;
 return mix(base,vec4(color,source.a),area*u_mix);
}`), `
vec4 fxRevisedMain(vec2 uv) {
  vec4 base = texture(uTex,uv);
  vec2 aspect = vec2(uResolution.x/uResolution.y,1.);
  vec2 center = u_center+(fxPointer()-.5)*u_trackMouse;
  vec2 delta = (uv-center)*aspect;
  vec2 p = fxRotate2(radians(u_angle))*delta*exp2(1.35+u_scale*3.);
  p.x += p.y*u_skew;
  float time = uTime*u_speed;
  p += time*u_drift*vec2(1.,-.5);
  vec2 warp = vec2(fxSimplex(p*.52+time*.13),fxSimplex(p*.52+17.-time*.11));
  p += warp*u_distortion*1.45;
  float xx=0., yy=0., xy=0.;
  vec2 slope=vec2(0.);
  for (int i=0; i<16; i++) {
    if (float(i)>=u_iterations*2.) break;
    float f=float(i);
    vec2 direction=vec2(cos(f*2.39996323+.3),sin(f*2.39996323+.3));
    float phase=dot(p,direction)*(1.7+f*.47)+time*(.6+f*.13)+f*3.7;
    float strength=(.65+u_amplitude)*sin(phase)/max(1.,sqrt(u_iterations*2.));
    xx+=direction.x*direction.x*strength;
    yy+=direction.y*direction.y*strength;
    xy+=direction.x*direction.y*strength;
    slope+=direction*cos(phase)/max(1.,u_iterations);
  }
  float focus=abs((1.+xx*2.)*(1.+yy*2.)-xy*xy*4.);
  float sharpness=exp2((u_sharpness-.5)*3.);
  float ridge=exp(-pow(focus*1.65*sharpness,1.4));
  float scatter=exp(-focus*.63*sharpness);
  vec4 source=texture(uTex,uv+(slope*.012+warp*.010)*u_refraction/aspect);
  float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length(delta)));
  if (u_invert>.5) area=1.-area;
  vec3 color=source.rgb*(.90+u_ambient*.36)+u_light*(.035+ridge*.56+scatter*.20)*u_brightness*1.42+u_water*.15;
  return mix(base,vec4(color,source.a),area*u_mix);
}`);
      const legacyShader = previous.frag
        .replace(/\bfxPriorMain\b/g, 'fxCausticsBeforeV4')
        .replace(/\bfxRevisedMain\b/g, 'fxCausticsV4');
      const water = nextVisualRevision({ ...previous, label: 'Water Caustics', frag: legacyShader }, WATER_CAUSTICS_GLSL);
      return {
        ...water,
        params: water.params.map(param => param.key === 'renderVersion' && param.type === 'number'
          ? { ...param, default: WATER_CAUSTICS_RENDER_VERSION, max: WATER_CAUSTICS_RENDER_VERSION }
          : param),
      };
    }
    case 'windowLight':return visualRevision(old,{},`
float vlWindow(vec2 p){
 vec2 count=u_style<.5?vec2(2.,3.):u_style<1.5?vec2(2.):u_style<2.5?vec2(1.):u_style<3.5?vec2(1.,8.):vec2(2.,3.);
 float aa=.008+u_blur*.15;
 vec2 edge=abs(p);float outer=(1.-smoothstep(.5-aa,.5+aa,edge.x))*(1.-smoothstep(.5-aa,.5+aa,edge.y));
 vec2 pane=abs(fract((p+.5)*count)-.5);
 float width=u_barWidth*.35;
 float inside=(1.-smoothstep(.5-width-aa,.5-width+aa,pane.x))*(1.-smoothstep(.5-width-aa,.5-width+aa,pane.y));
 if(u_style>3.5)outer*=1.-smoothstep(.48,.52,length(vec2(p.x,max(0.,p.y))));
 return outer*inside;
}
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);
 vec2 center=vec2(u_position.x,1.-u_position.y)+(fxPointer()-.5)*u_trackMouse*.5;
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*vec2(uResolution.x/uResolution.y,1.));
 p.y*=max(.035,u_sunHeight*.9);
 p/=max(.01,u_windowSize*1.35);
 float pane=0.,total=0.;
 for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
   float weight=float(2-abs(x))*float(2-abs(y));
   pane+=vlWindow(p+vec2(x,y)*u_blur*.08)*weight;total+=weight;
 }
 pane/=total;
 vec2 wind=vec2(sin(uTime*u_speed*.5),cos(uTime*u_speed*.37))*u_leafSway*.02;
 float foliage;
 if(u_renderVersion>3.5){
   float time=uTime*u_speed*.75;
   vec2 leaves=fxRotate2(radians(u_angle))*uv*mix(3.,10.,u_leafScale);
   leaves+=vec2(time*.85,sin(time*.6)*.45)*u_leafSway;
   foliage=fxFbmS(leaves);
   pane*=mix(1.,smoothstep(.19,.85,foliage),u_leafAmount*.85);
 } else {
   foliage=fxNoise2((uv+wind)*mix(2.,9.,u_leafScale));
   pane*=mix(1.,smoothstep(.12,.88,foliage),u_leafAmount*.6);
 }
 vec3 warmth=mix(vec3(.76,.86,1.),vec3(1.,.8,.6),u_temperature);
 vec3 color=base.rgb*mix(u_shadowColor,vec3(1.),pane)+u_lightColor*warmth*pane*u_intensity*.48;
 float edge=length(vec2(dFdx(pane),dFdy(pane)));
 color+=u_lightColor*edge*u_bevel*u_specular;
 return vec4(mix(base.rgb,color,u_mix),base.a);
}`,4);
    default:return old;
  }
}
