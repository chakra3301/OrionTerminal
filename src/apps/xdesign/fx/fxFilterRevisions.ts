import type {FxEffectSpec} from './fxModel';
import {nextVisualRevision,visualRevision} from './fxVisualRevisions';

export function reviseFilter(old:FxEffectSpec):FxEffectSpec {
  switch(old.id){
    case 'hologram':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 p=fxRotate2(radians(u_angle))*uv;
 float luminance=dot(base.rgb,vec3(.2126,.7152,.0722));
 bool cycling=u_renderVersion>2.5;
 float phase=(p.x+p.y*.3)*u_frequency*(cycling?1.3:3.14159265)
             +luminance*(cycling?14.:4.)+uTime*u_speed*(cycling?22.:1.);
 vec3 rainbow=.5+.5*cos(phase+vec3(0.,2.094395,4.18879));
 vec3 color=cycling?base.rgb*(.65+rainbow*.83)+rainbow*.50:base.rgb*(.8+rainbow*.8)+rainbow*.3;
 return vec4(mix(base.rgb,color,u_mix),base.a);
}`,3);
    case 'vhs':return visualRevision(old,{chromatic:.3,grain:.2,jitter:.5,scan:.5,gamma:0},`
vec4 fxVisualRevision(vec2 uv){
 float time=floor(uTime*u_speed*30.),line=floor((uv.y-u_center.y+.5)*uSceneResolution.y);
 float tear=step(.97,fxHash21(vec2(floor(line/12.),time)));
 bool strongerNoise=u_renderVersion>3.5;
 vec2 p=uv+vec2((fxHash21(vec2(line,time))-.5)*u_jitter*(strongerNoise?.008:.006)+tear*u_jitter*.025,0.);
 vec4 source=texture(uTex,p);vec2 d=vec2(u_chromatic*(strongerNoise?.016:.008),0.);
 vec3 a=texture(uTex,p+d).rgb,b=texture(uTex,p-d).rgb;
 vec3 color=u_colorMode<.5?vec3(a.r,source.g,b.b):u_colorMode<1.5?vec3(source.r,a.g,b.b):vec3(a.r,b.g,source.b);
 color=pow(max(color,0.),vec3((strongerNoise?1.37:1.8)*exp2(-u_gamma)));
 color*=1.-u_scan*(.5+.5*sin(line*3.14159265))*.25;
 vec2 seed=floor(uv*uSceneResolution)+time;
 if(strongerNoise){
  vec3 grain=vec3(fxHash21(seed),fxHash21(seed+vec2(17.,31.)),fxHash21(seed-vec2(17.,31.)))-.5;
  color+=grain*u_grain*1.87;
 }else color+=(fxHash21(seed)-.5)*u_grain*.7;
 return mix(texture(uTex,uv),vec4(color,source.a),u_mix);
}`,4);
    case 'spotlight': {
      const previous=visualRevision(old,{scale:.5,intensity:.5,ambient:.5,tint:'#f91ee2'},'vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}');
      const params=previous.params.map(param=>param.key==='center'&&param.type==='vector'?{...param,default:[.46,.53]}:param);
      return nextVisualRevision(previous,`
vec4 fxRevisedMain(vec2 uv) {
 vec4 base=texture(uTex,uv);
 vec2 center=vec2(u_center.x,1.-u_center.y)+(fxPointer()-.5)*u_trackMouse;
 vec2 distance=(uv-center)*vec2(uResolution.x/uResolution.y,1.);
 float radius=max(.002,u_scale*.67);
 float shape=mix(5.,1.35,u_diffusion);
 float light=exp(-pow(length(distance)/radius,shape));
 float ambient=u_ambient*.94;
 vec3 tint=mix(vec3(1.),u_tint,.74);
 const vec3 luma=vec3(.2126,.7152,.0722);
 float value=dot(base.rgb,luma);
 vec2 edgeStep=1.5/uResolution;
 float edge=max(0.,value-dot(texture(uTex,uv-edgeStep).rgb,luma));
 float highlight=smoothstep(.18,.75,value)*pow(light,1.55)*u_specular*(.15+.85*smoothstep(.02,.45,edge));
 vec3 lit=base.rgb*ambient+tint*(base.rgb*light*u_intensity*.91+highlight*u_intensity*.65);
 return vec4(lit,base.a);
}`,params);
    }
    case 'reveal': {
      const previous=visualRevision(old,{},`
uniform vec3 uRevealBackdrop;
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 float field=fxSimplex((uv-center)*exp2(1.+u_scale*4.))*.5+.5;
 if(u_renderVersion>3.5){
  vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
  field=.5+.5*fxSimplex((uv-center)*aspect*exp2(1.+u_scale*4.));
 }
 if(u_motion>.5&&u_motion<1.5)field=uv.x-center.x+.5;
 else if(u_motion>1.5&&u_motion<2.5)field=length(uv-center)*1.41421356;
 else if(u_motion>2.5)field=fxHash21(floor(uv*exp2(u_scale*7.)));
 if(u_direction>.5)field=1.-field;
 float soft=max(.0001,u_softness*.5),transitioning=step(.00001,u_progress)*(1.-step(.99999,u_progress));
 float mask=1.-smoothstep(u_progress-soft,u_progress+soft,field);
 mask*=step(.00001,u_progress);mask=mix(mask,1.,step(.99999,u_progress));
 if(u_renderVersion>3.5&&transitioning>.5){
  soft=max(.0001,u_softness);
  mask=1.-smoothstep(u_progress-soft,u_progress+soft,field);
 }
 vec2 p=uv;
 if(u_style>.5&&u_style<1.5)p+=(1.-mask)*vec2(field-.5)*.1;
 else if(u_style>1.5){float cells=mix(4.,512.,mask);p=(floor(p*cells)+.5)/cells;}
 vec4 source=texture(uTex,p);
 float edge=exp(-pow((field-u_progress)/max(.001,soft*1.75),2.))*transitioning;
 if(u_renderVersion>3.5){
  float rim=exp(-pow((field-u_progress)/max(.0001,soft*1.12),2.))*u_glow*transitioning;
  float alpha=max(mask,rim)*source.a;
  vec3 lit=source.rgb*mask+u_color*rim;
  if(uIsolated>.5)return vec4(alpha>.00001?lit*source.a/alpha:vec3(0.),alpha);
  return vec4(uRevealBackdrop*(1.-alpha)+lit*source.a,1.);
 }
 return vec4(source.rgb*mask+u_color*edge*u_glow*3.,source.a);
}`,4);
      return nextVisualRevision(previous,`
vec4 fxRevisedMain(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 float field;
 if(u_motion>2.5)field=fxHash21(floor(uv*exp2(u_scale*7.)));
 else if(u_motion>1.5)field=length(uv-center)*1.41421356;
 else if(u_motion>.5)field=uv.x-center.x+.5;
 else {
  // Two scales keep the dissolve irregular on wide artboards.
  vec2 cell=(uv-center)*vec2(uResolution.x/uResolution.y,1.)*exp2(1.+u_scale*4.);
  field=.5+.5*(fxSimplex(cell*.7)+.25*fxSimplex(cell*1.65+11.));
 }
 if(u_direction>.5)field=1.-field;

 // A soft or offset wipe can extend past the viewport at either endpoint.
 float soft=max(.0001,u_softness);
 float fade=clamp(soft*.5,.02,.15);
 float start=smoothstep(0.,fade,u_progress),end=smoothstep(0.,fade,1.-u_progress);
 float mask=1.-smoothstep(u_progress-soft,u_progress+soft,field);
 mask=mix(1.,mask*start,end);
 vec2 p=uv;
 if(u_style>1.5){
  float cells=mix(4.,512.,mask);
  p=mix((floor(p*cells)+.5)/cells,uv,smoothstep(.85,1.,mask));
 }else if(u_style>.5)p+=(1.-mask)*vec2(field-.5)*.1;

 vec4 source=texture(uTex,p);
 float distanceToEdge=abs(field-u_progress)/(soft*1.2);
 float rim=(1.-smoothstep(.15,1.42,distanceToEdge))*u_glow*2.*start*end;
 float alpha=min(1.,max(mask,rim))*source.a;
 vec3 lit=source.rgb*mask+u_color*rim;
 if(uIsolated>.5)return vec4(alpha>.00001?lit*source.a/alpha:vec3(0.),alpha);
 return vec4(uRevealBackdrop*(1.-alpha)+lit*source.a,1.);
}`);
    }
    case 'vignette':return visualRevision(old,{radius:.5,falloff:1,skew:.5},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_center+(fxPointer()-.5)*u_trackMouse,p=fxRotate2(radians(u_renderVersion>4.5?-u_angle:u_angle))*((uv-center)*vec2(uResolution.x/uResolution.y,1.));
 p*=u_renderVersion>4.5?2.*vec2(u_skew,1.-u_skew):exp2(vec2(u_skew-.5,.5-u_skew)*3.);
 float distance=length(p)/max(.001,u_radius*1.45);
 float edge=smoothstep(max(0.,1.-u_falloff),1.,distance);
 if(u_renderVersion>3.5){
  float width=max(.0001,u_radius*u_falloff*.5);
  edge=u_renderVersion>4.5&&u_falloff==0.?step(u_radius,length(p)):smoothstep(u_radius-width,u_radius+width,length(p));
 }
 vec4 base=texture(uTex,uv),source=texture(uTex,uv+(uv-center)*edge*u_displace*.08);
 return vec4(mix(source.rgb,u_color,edge*u_mix*u_colorAlpha),base.a);
}`,5);
    case 'analogPrint':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 p=fxRotate2(radians(u_direction))*((uv-u_position)*uSceneResolution);
 p/=exp2((u_size-.5)*3.);p+=u_seed*917.+floor(uTime*u_speed*12.);
 float fine=fxHash21(floor(p/exp2(1.+u_grainScale*3.)))-.5;
 float mottle=fxNoise2(p*.02)-.5;
 float lum=dot(base.rgb,vec3(.2126,.7152,.0722));
 vec3 ink=u_useInk>.5?mix(u_ink,u_paper,pow(clamp(lum,0.,1.),exp2((u_density-.5)*3.))):base.rgb;
 ink=(ink-.5)*(.5+u_contrast)+.5;
 ink+=fine*u_grainAmount*.7*(.2+lum*.8)+mottle*u_mottle*.2;
 float column=floor(p.x*.22),line=abs(fract(p.x*.22)-.5);
 float broken=step(.55,fxNoise2(vec2(column*7.,p.y*.035)));
 float scratch=step(.985-u_scratches*.035,fxHash21(vec2(column,27.)))*(1.-smoothstep(.015,.06,line))*broken;
 float dust=step(1.-u_dust*.0015,fxHash21(floor(p*.7)));
 float fiber=pow(max(0.,sin(p.x*.8+fxNoise2(vec2(p.x*.08,p.y*.003))*8.)),48.)*u_fibers*.06;
 float voids=step(1.-u_voids*.005,fxHash21(floor(p*.3)))*lum;
 float streak=step(.997-u_streaks*.004,fxHash21(vec2(floor(p.x*.1),3.)))*u_fibrous*.07;
 if(u_renderVersion>2.5){
  // The paper grain and ink streaks are independent even on small prints.
  float threads=fxNoise2(p*vec2(.41,.012))-.5;
  fiber+=threads*u_fibrous*.16;
  float band=smoothstep(.55,.91,fxNoise2(p*vec2(.083,.005)));
  streak=u_streaks*band*(.045+.10*broken);
 }
 vec3 color=ink+(scratch*.6+dust*.4+fiber+streak+voids*.4)*(u_tone+.5);
 color=mix(color,(color+texture(uTex,uv+vec2(.001,0.)).rgb)*.5,u_bleed*.25);
 return vec4(mix(base.rgb,color,u_mix),base.a);
}`,3);
    case 'stipple':return visualRevision({...old,defaultBlend:'overlay'},{mix:.5,scale:.3,color:'#000000'},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 p=uv*uSceneResolution/exp2(u_scale*3.);
 vec2 id=floor(p),q=fract(p)-.5;
 float luminance=dot(base.rgb,vec3(.2126,.7152,.0722));
 vec2 jitter=(vec2(fxHash21(id),fxHash21(id+13.))-.5)*.1;
 float radius=sqrt(max(0.,1.-luminance))*.52;
 float dotInk=1.-smoothstep(radius-.04,radius+.04,length(q+jitter));
 return vec4(mix(vec3(.5),u_color,dotInk*u_mix),base.a);
}`);
    case 'fog':return nextVisualRevision(visualRevision({...old,mipmappedInput:true},{},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*aspect)*exp2(u_scale*4.);
 p.x+=p.y*u_skew;
 float time=uTime*u_speed;
 bool flowing=u_renderVersion>2.5;
 p+=time*vec2(u_drift,.1)*(flowing?2.8:1.);
 float field=0.,amplitude=.5,total=0.;
 for(int i=0;i<10;i++){
  if(float(i)>=u_octaves)break;
  field+=fxSimplex(p)*amplitude;total+=amplitude;
  p=fxRotate2(.6)*p*2.03+19.;amplitude*=.5;
 }
 field=field/max(.001,total)*.5+.5;
 if(flowing)field=clamp(field+.23*(sin(time*3.5+fxSimplex(p*.55)*3.)-sin(fxSimplex(p*.55)*3.)),0.,1.);
 float radius=u_diffusion*u_density*(.025+field*u_turbulence*(flowing?.089:.045));
 vec3 diffuse=vec3(0.);
 for(int i=0;i<32;i++){
  float f=(float(i)+.5)/32.,angle=float(i)*2.39996323;
  vec2 offset=vec2(cos(angle),sin(angle))*sqrt(-2.*log(1.-f))*radius/aspect;
  vec3 sampleColor=texture(uTex,uv+offset).rgb;
  sampleColor.r=texture(uTex,uv+offset*(1.+u_dispersion*.2)).r;
  sampleColor.b=texture(uTex,uv+offset*(1.-u_dispersion*.2)).b;
  diffuse+=sampleColor/32.;
 }
 vec3 color=mix(base.rgb,diffuse,clamp(u_diffusion+u_density,0.,1.));
 if(flowing)color=mix(color,u_tint*.53,field*u_scatter*1.35);
 float light=dot(diffuse,vec3(.2126,.7152,.0722));
 color+=diffuse*u_luminance*u_density*.5+u_tint*light*u_scatter*.3;
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length(uv-center)));
 if(u_invert>.5)area=1.-area;
 return vec4(mix(base.rgb,color,u_mix*area),base.a);
}`,3),`
vec4 fxRevisedMain(vec2 uv) {
 vec4 base=texture(uTex,uv);
 if(u_density<=0.||u_mix<=0.)return base;
 vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*aspect)*exp2(u_scale*3.);
 p.x+=p.y*u_skew;
 float clock=uTime*u_speed;
 p+=vec2(u_drift*2.35+.30,-.72)*clock;
 vec2 current=vec2(fxSimplex(p+7.),fxSimplex(p+29.));
 float cloud=0., amplitude=.62;
 for(int i=0;i<10;i++){
  if(float(i)>=u_octaves)break;
  cloud+=fxSimplex(p)*amplitude;
  p=fxRotate2(.55)*p*1.93+17.;
  amplitude*=.39;
 }
 float veil=clamp(.51+cloud*u_turbulence*.63,0.,1.);
 float radius=u_diffusion*u_density*(.035+.118*veil);
 vec2 drift=current*(radius*1.35*u_turbulence);
 float lod=max(0.,log2(max(1.,radius*uResolution.y*.44)));
 const vec3 luma=vec3(.2126,.7152,.0722);
 vec3 average=vec3(0.), glow=vec3(0.);
 for(int i=0;i<16;i++){
  float f=(float(i)+.5)/16., angle=float(i)*2.39996323;
  vec2 offset=(vec2(cos(angle),sin(angle))*sqrt(-2.*log(1.-f))*radius+drift)/aspect;
  vec4 sampleColor=textureLod(uTex,clamp(uv+offset,0.,1.),lod);
  vec3 hue=sampleColor.rgb;
  vec2 fringe=offset*u_dispersion*.14;
  hue.r=textureLod(uTex,clamp(uv+offset+fringe,0.,1.),lod).r;
  hue.b=textureLod(uTex,clamp(uv+offset-fringe,0.,1.),lod).b;
  average+=hue*sampleColor.a;
  glow+=hue*sampleColor.a*smoothstep(.16,.76,dot(hue,luma));
 }
 float soften=clamp(u_density*u_diffusion*(1.35+veil*1.5),0.,1.);
 float transmission=1.-u_density*veil*.35;
 vec3 core=textureLod(uTex,uv,max(0.,lod-.95)).rgb;
 vec3 color=mix(core,average/16.,soften)*transmission;
 color+=glow/16.*u_tint*u_density*(u_luminance*1.63+u_scatter*1.85);
 color+=u_tint*veil*u_scatter*u_density*.31;
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length(uv-center)));
 if(u_invert>.5)area=1.-area;
 return vec4(mix(base.rgb,color,u_mix*area),base.a);
}`);
    case 'chromab':return visualRevision(old,{amount:.2,speed:.25},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_center+(fxPointer()-.5)*u_trackMouse,p=uv-center;
 vec2 direction=vec2(sin(radians(u_angle)),cos(radians(u_angle)));
 if(u_direction>.5)direction=u_direction>1.5?vec2(-p.y,p.x):p;
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length(p)));
 if(u_invert>.5)area=1.-area;
 float phase=uTime*u_speed;
 float pulse=u_renderVersion>3.5?1.+.9*sin(phase*14.):1.+sin(phase)*.1;
 vec2 offset=direction*u_amount*(u_renderVersion>3.5?.059:.018)*area*pulse;
 vec4 base=texture(uTex,uv);vec3 a=texture(uTex,uv+offset).rgb,b=texture(uTex,uv-offset).rgb;
 vec3 color=vec3(a.r,base.g,b.b);
 if(u_colorMode>.5&&u_colorMode<1.5)color=vec3(b.r,a.g,b.b);else if(u_colorMode>1.5)color=vec3(a.r,a.g,b.b);
 if(u_channelBlend>.5)color=max(color,base.rgb);
 return vec4(mix(base.rgb,color,u_mix),base.a);
}`,4);
    case 'crt':return visualRevision(old,{fuzziness:.5,vignette:.25,flicker:.5,speed:.25},`
vec4 fxPhosphor(vec2 uv){
 vec2 p=uv-fxDetailCenter();
 p*=(1.-.24*u_barrel)*(1.+dot(p,p)*u_barrel*.9);
 vec2 at=p+fxDetailCenter();
 vec2 boundsMin=uIsolated>.5?uViewRect.xy:vec2(0.);
 vec2 boundsMax=uIsolated>.5?uViewRect.xy+uViewRect.zw:vec2(1.);
 vec2 distanceToEdge=min(at-boundsMin,boundsMax-at)*uSceneResolution;
 float screen=smoothstep(0.,1.,min(distanceToEdge.x,distanceToEdge.y));
 vec4 source=texture(uTex,at);
 vec2 pixel=at*uSceneResolution;
 vec2 pitch=exp2((u_scale-.5)*3.)*vec2(16.5);
 vec2 lattice=pixel/pitch;
 vec3 wave=.5+.5*cos(6.2831853*lattice.x-vec3(0.,2.094395,4.18879));
 vec3 grille=smoothstep(vec3(.23),vec3(.88),wave)*vec3(1.59,1.8,2.04);
 float scan=smoothstep(.014,.095,abs(fract(lattice.y+.5)-.5));
 if(u_style>.5&&u_style<1.5)grille=vec3(.9+.1*cos(lattice.y*3.14159265));
 else if(u_style>1.5&&u_style<2.5)grille*=.82+.18*cos((lattice.y+floor(lattice.x)*.5)*6.2831853);
 else if(u_style>2.5&&u_style<3.5)grille=vec3(.31,1.2,.46);
 else if(u_style>3.5)grille=vec3(1.14,.91,.60);
 float resolved=1.-smoothstep(.35,1.,max(fwidth(lattice.x),fwidth(lattice.y)));
 float levels=exp2(u_quantize+2.);
 vec3 color=pow(max(source.rgb,0.),vec3(exp2((.5-u_gamma)*2.)));
 color*=mix(vec3(1.),grille*scan,resolved);
 color*=1.-u_flicker*(.5+.5*sin(uTime*u_speed*47.))*.08;
 color+=(fxHash21(floor(pixel)+floor(uTime*u_speed*30.))-.5)*u_fuzziness*.065;
 color*=screen*(1.-smoothstep(.2,.8,length(p))*u_vignette);
 color=floor(clamp(color,0.,1.)*levels+.5)/levels;
 return vec4(color,uIsolated>.5?source.a*screen:source.a);
}
vec4 fxVisualRevision(vec2 uv){
 if(u_renderVersion>3.5)return mix(texture(uTex,uv),fxPhosphor(uv),u_mix);
 vec2 center=fxDetailCenter(),p=uv-center;
 p*=1.+dot(p,p)*u_barrel*.6;vec2 at=p+center;
 vec4 base=texture(uTex,uv),sampleColor=texture(uTex,at);
 if(any(lessThan(at,vec2(0.)))||any(greaterThan(at,vec2(1.))))sampleColor=vec4(0.);
 float period=exp2(.5+u_scale*2.),column=floor(at.x*uSceneResolution.x/period),row=at.y*uSceneResolution.y/period;
 vec3 grille=vec3(.12);grille[int(mod(column,3.))]=2.7;
 float scan=.75+.25*cos(row*6.2831853);
 if(u_style>.5&&u_style<1.5)grille=vec3(.85+.15*sin(row*3.14159265));
 else if(u_style>1.5&&u_style<2.5)grille*=.6+.4*step(.5,fract(row));
 else if(u_style>2.5&&u_style<3.5)grille=vec3(.3,1.2,.4);
 else if(u_style>3.5)grille=vec3(1.15,.85,.45);
 float levels=exp2(min(24.,exp2(u_quantize+2.)))-1.;
 vec3 color=floor(pow(max(sampleColor.rgb,0.),vec3(2.2*exp2((u_gamma-.5)*2.)))*levels+.5)/levels;
 color*=grille*scan*(1.-u_flicker*(.5+.5*sin(uTime*u_speed*47.))*.08);
 color+=(fxHash21(floor(at*uSceneResolution)+floor(uTime*u_speed*30.))-.5)*u_fuzziness*.08;
 color*=1.-smoothstep(.2,.8,length(p))*u_vignette;
 return mix(base,vec4(color,sampleColor.a),u_mix);
}`,4);
    case 'duotone':return visualRevision(old,{shadow:'#000000',highlight:'#ff00ff'},`
vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}`);
    case 'gradientMap':return visualRevision(old,{palette:'[{"offset":0,"color":"#000000"},{"offset":1,"color":"#ffffff"}]',phase:.25,wrap:2,speed:.5},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);
 float t=dot(pow(max(base.rgb,0.),vec3(2.2)),vec3(.2126,.7152,.0722));
 if(u_renderVersion>3.5){
  float luma=dot(base.rgb,vec3(.299,.587,.114));
  t=smoothstep(0.,1.,luma);
  if(u_renderVersion<5.5)t=pow(t,1.35);
 }
 t*=exp2((u_scale-.5)*4.);
 float travel=u_renderVersion>4.5?u_speed*.62:(u_speed-.5)*.2;
 if(u_renderVersion>5.5)travel=-travel;
 t+=(u_phase-.25)*2.+uTime*travel+(u_center.x-.5)+(u_center.y-.5);
 if(u_wrap>1.5)t=1.-abs(mod(t,2.)-1.);else if(u_wrap>.5)t=fract(t);
 // Shape the wrapped coordinate so the shadows move with the gradient.
 if(u_renderVersion>5.5)t=pow(clamp(t,0.,1.),1.35);
 return vec4(mix(base.rgb,fxGradient_palette(t).rgb,u_mix),base.a);
}`,6);
    case 'posterize':return visualRevision(old,{smoothness:.5,interpolation:0},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);float count=max(2.,u_levels)-1.;
 vec3 source=clamp(base.rgb,0.,1.);
 vec3 value=pow(source,vec3(2.2))*count,cell=floor(value),fraction=fract(value);
 float width=max(.0001,u_smoothness*.15);
 vec3 phase=smoothstep(vec3(.5-width),vec3(.5+width),fraction);
 vec3 stepped=pow(clamp((cell+phase)/count,0.,1.),vec3(1./2.2));
 vec3 color=mix(stepped,source,u_interpolation);
 return vec4(color,base.a);
}`);
    case 'simpleGrain':return visualRevision({...old,defaultBlend:'add'},{},`
float fxGrainSample(uvec2 pixel,uint frame){
 uint bits=pixel.x*1597334677u ^ pixel.y*3812015801u ^ frame*277803737u;
 bits=(bits^(bits>>16u))*2246822519u;
 bits=(bits^(bits>>13u))*3266489917u;
 return float((bits^(bits>>16u))>>8u)/16777215.;
}
vec4 fxVisualRevision(vec2 uv){
 vec2 p=floor((uv+u_position-.5)*uSceneResolution/exp2(u_scale*5.));
 float frame=floor(uTime*u_speed*60.);
 if(u_renderVersion>4.5){
  uvec2 cell=uvec2(ivec2(p));
  uint seed=uint(int(frame));
  float mono=fxGrainSample(cell,seed);
  vec3 grain=u_rgb>.5?vec3(mono,fxGrainSample(cell,seed^127u),fxGrainSample(cell,seed^511u)):vec3(mono);
  return vec4(grain*u_amount*(u_renderVersion>5.5?1.:1.35),1.);
 }
 p+=frame*vec2(13.13,31.7);
 float mono=fxHash21(p);
 vec3 grain=u_rgb>.5?vec3(mono,fxHash21(p+17.),fxHash21(p+53.)):vec3(mono);
 return vec4(grain*u_amount*(u_renderVersion>3.5?1.:.6),1.);
}`,6);
    case 'grain':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 p=(uv+u_position-.5)*uSceneResolution;
 vec2 seed=floor(uTime*u_speed*60.)*vec2(13.13,3.17);
 float fine=fxHash21(floor(p)+seed)-.5;
 float clump=fxNoise2(p/exp2(u_clumping*3.)+seed)-.5;
 vec3 rgb=vec3(fxHash21(floor(p)+seed+17.),fxHash21(floor(p)+seed+37.),fxHash21(floor(p)+seed+59.))-.5;
 vec3 grain=mix(vec3(mix(fine,clump,u_clumping)),rgb,u_chromatic);
 float response=mix(1.,pow(max(.001,1.-dot(base.rgb,vec3(.2126,.7152,.0722))),2.),u_crush);
 return vec4(base.rgb+grain*u_amount*.2*response,base.a);
}`);
    case 'pixelStretch':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse,p=uv;
 float crossAxis=u_direction<.5?uv.y:uv.x;
 float count=exp2(2.+u_bands*8.);
 float clock=uTime*u_speed*(u_renderVersion>2.5?.45:1.);
 float scan=(floor(crossAxis*count+clock)+.5-clock)/count;
 if(u_direction<.5)p=vec2(center.x,scan);else p=vec2(scan,center.y);
 float gap=step(u_gaps,fract(crossAxis*count));
 float delta=u_direction<.5?uv.x-center.x:uv.y-center.y;
 float mask=gap*exp(-abs(delta)*u_falloff*12.);
 if(u_crop>.5&&u_crop<1.5)mask*=step(0.,delta);else if(u_crop>1.5)mask*=step(delta,0.);
 vec2 dispersion=(uv-center)*u_dispersion*.02;
 vec4 color=texture(uTex,p);color.r=texture(uTex,p+dispersion).r;color.b=texture(uTex,p-dispersion).b;
 return mix(texture(uTex,uv),color,mask*u_mix);
}`,3);
    case 'guilloche':return nextVisualRevision(visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);
 vec2 p=fxRotate2(radians(u_angle))*((uv-u_position)*uSceneResolution);
 float period=exp2(5.-u_scale*4.);
 float time=uTime*u_speed;
 float evolution=u_renderVersion>3.5?time*18.:u_renderVersion>2.5?time*12.:time;
 float phase=sin(p.y/uSceneResolution.y*(2.+u_frequency*28.)+evolution)*u_amplitude*period;
 float wave=abs(sin((p.x+phase)/period*3.14159265));
 if(u_style<.5)wave=max(wave,abs(sin((p.y+sin(p.x/uSceneResolution.x*12.-(u_renderVersion>2.5?evolution*.8:0.))*u_amplitude*period)/period*3.14159265)));
 if(u_style>1.5)wave=abs(sin(length(p)/period*3.14159265+phase));
 float lum=dot(base.rgb,vec3(.2126,.7152,.0722));
 float aa=max(fwidth(wave)*.5,.005);
 float ink=1.-smoothstep(.75+lum*.2-aa,.75+lum*.2+aa,wave);
 vec3 color=base.rgb*mix(0.,1.8,ink)*smoothstep(.12,.24,lum);
 if(u_renderVersion>2.5){
   float y=p.y/period;
   float engraving=(p.x+phase)/period+sin(y*.64+evolution*.45)*u_amplitude*.8+lum*1.45;
   if(u_style>1.5)engraving=length(p)/period+phase/period+lum;
   vec3 grooves=abs(sin(3.14159265*(engraving+vec3(0.,.13,.25))));
   if(u_style<.5)grooves=min(grooves,vec3(wave));
   float pressure=smoothstep(.13,.58,lum);
   float softness=max(.035,fwidth(engraving)*.55);
   vec3 inkGlint=1.-smoothstep(vec3(pressure*.71-softness),vec3(pressure*.71+softness),grooves);
   color=base.rgb*inkGlint*pressure*1.95;
 }
 return vec4(mix(base.rgb,color,u_mix),base.a);
}`,4),`
vec4 fxRevisedMain(vec2 uv){
 vec4 base=texture(uTex,uv);
 vec2 p=fxRotate2(radians(u_angle))*((uv-u_position)*uSceneResolution);
 vec2 q=p/exp2(5.-u_scale*4.);
 float time=uTime*u_speed;
 float luminance=dot(base.rgb,vec3(.2126,.7152,.0722));
 float carrier=exp2(u_frequency*3.);
 float bend=sin(q.x*carrier*.042+time*6.2)*u_amplitude;
 float phase=q.y+bend+luminance*.55+time*12.8;
 if(u_style>1.5){
   float radius=length(q);
   float ringWarp=radius>.001?sin(atan(q.y,q.x)*carrier):0.;
   phase=radius+ringWarp*u_amplitude*.55+luminance*.55+time*12.8;
 }
 float groove=abs(fract(phase+.5)-.5);
 float detail=smoothstep(.09,.48,luminance);
 float width=mix(.09,.31,detail);
 float aa=clamp(fwidth(phase)*.42,.016,.22);
 float ink=1.-smoothstep(width-aa,width+aa,groove);
 if(u_style<.5){
   float crossing=q.x*.91+sin(q.y*.46-time*3.4)*u_amplitude*.18;
   float thread=abs(fract(crossing+.5)-.5);
   float crossAA=clamp(fwidth(crossing)*.4,.016,.19);
   ink=max(ink,(1.-smoothstep(.20-crossAA,.20+crossAA,thread))*.92);
 }
 // Modulate source luminance with the engraving and retain the source hue.
 vec3 source=base.rgb*mix(.085,1.36,detail);
 float contrast=mix(.18,1.,smoothstep(.10,.26,luminance));
 vec3 color=source*mix(1.,mix(.25,1.3,ink),contrast);
 return vec4(mix(base.rgb,color,u_mix),base.a);
}`);
    case 'reflectiveSurface':return nextVisualRevision(visualRevision({...old,mipmappedInput:true},{},`
vec4 fxVisualRevision(vec2 uv){
 vec4 base=texture(uTex,uv);vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
 float angle=radians(u_angle);vec2 p=fxRotate2(angle)*((uv-u_position)*aspect);
 if(p.y>=0.)return base;
 float depth=-p.y;
 vec2 reflected=vec2(p.x+depth*(u_skew-.5)*2.,depth*exp2((.5-u_stretch)*3.));
 vec2 at=fxRotate2(-angle)*reflected/aspect+u_position;
 float radius=u_diffuseness*depth*.12;
 vec4 accumulation=vec4(0.);float weight=0.;
 for(int i=0;i<32;i++){
  float f=(float(i)+.5)/32.,a=float(i)*2.39996323;
  vec2 offset=vec2(cos(a),sin(a))*sqrt(-2.*log(1.-f))*radius/aspect;
  vec4 sampleColor=texture(uTex,clamp(at+offset,0.,1.));
  accumulation+=vec4(sampleColor.rgb*sampleColor.a,sampleColor.a);weight+=1.;
 }
 accumulation/=weight;vec3 reflection=accumulation.a>.00001?accumulation.rgb/accumulation.a:vec3(0.);
 float fade=exp(-depth*(2.+u_diffuseness*5.))*u_reflectivity;
 return vec4(mix(u_tint,reflection,fade),max(base.a,accumulation.a));
}`),`
vec4 fxRevisedMain(vec2 uv) {
 vec4 base=texture(uTex,uv);
 vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
 float angle=radians(u_angle);
 vec2 p=fxRotate2(angle)*((uv-u_position)*aspect);
 if(p.y>=0.)return base;
 float depth=-p.y;
 vec2 reflection=vec2(p.x+depth*(u_skew-.5)*2.,depth*exp2((.5-u_stretch)*3.));
 float radius=u_diffuseness*depth*.25;
 float lod=max(0.,log2(max(1.,radius*uResolution.y*.83)));
 vec4 sum=vec4(0.);
 for(int i=0;i<16;i++){
  float f=(float(i)+.5)/16., heading=float(i)*2.39996323;
  vec2 offset=vec2(cos(heading)*.75,sin(heading)*1.25)*sqrt(-2.*log(1.-f))*radius;
  vec2 at=reflection+offset;
  at.y=max(.001,at.y);
  vec4 pick=textureLod(uTex,clamp(u_position+fxRotate2(-angle)*at/aspect,0.,1.),lod);
  sum+=vec4(pick.rgb*pick.a,pick.a);
 }
 vec3 reflected=sum.rgb/max(sum.a,.00001);
 float fade=exp(-depth*(1.75+u_diffuseness*2.2));
 float gloss=clamp(u_reflectivity*(.38+1.35*fade),0.,1.);
 return vec4(mix(u_tint,reflected,gloss),max(base.a,sum.a/16.));
}`);
    case 'depthParallax':return visualRevision(old,{amount:.5,trackMouse:1},`
vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}`);
    default:return old;
  }
}
