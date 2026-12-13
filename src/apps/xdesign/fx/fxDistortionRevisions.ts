import type {FxEffectSpec} from './fxModel';
import {nextVisualRevision, visualRevision} from './fxVisualRevisions';
import {flowField} from './fxFlowField';

export function reviseDistortion(old:FxEffectSpec):FxEffectSpec {
  switch(old.id){
    case 'flowField':return nextVisualRevision(visualRevision(old,{phase:0},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse,aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 start=fxRotate2(radians(u_angle))*((uv-center)*aspect),p=start;
 float frequency=exp2(1.+u_fieldScale*3.),clock=u_phase*6.2831853+uTime*u_speed;
 for(int i=0;i<20;i++){
  vec2 q=p*frequency;
  vec2 velocity=vec2(sin(q.y+cos(q.x)*.8+clock),cos(q.x-sin(q.y)*.8-clock));
  p+=velocity*u_amount*.045;
 }
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.85,max(.001,u_mixRadius),length((uv-center)*aspect)));
 if(u_invert>.5)area=1.-area;
 vec2 at=center+fxRotate2(-radians(u_angle))*mix(start,p,area*u_mix)/aspect;
 return texture(uTex,at);
}`),flowField,undefined,5);
    case 'wave':return visualRevision(old,{width:.8,amplitude:.5},`
vec4 fxVisualRevision(vec2 uv){
 vec2 p=fxRotate2(radians(u_angle))*(uv-u_center);
 float wave=sin(p.y*exp2(u_scale*1.5)*6.2831853+sin(p.x*6.2831853)*.35+u_phase*6.2831853+uTime*u_speed*2.);
 wave=mix(wave,sign(wave)*pow(abs(wave),max(.05,u_width*3.)),u_easing);
 return texture(uTex,uv+fxRotate2(-radians(u_angle))*vec2(0.,wave*u_amplitude*.55));
}`);
    case 'blinds':return visualRevision(old,{count:50,amount:.5,speed:.5},`
vec4 fxVisualRevision(vec2 uv){
 if(u_renderVersion<2.5||u_style>.5)return fxBeforeVisualRevision(uv);
 vec2 center=fxCenter();
 float direction=radians(u_angle);
 vec2 p=fxRotate2(direction)*(uv-center);
 float clock=uTime*u_speed;
 float grid=p.y*u_count-clock*.55;
 float row=floor(grid),local=fract(grid)-.5;
 float twist=u_rotation*1.5+sin(clock*.9+row*.37)*u_distortion;
 float width=max(.1,abs(cos(twist))-u_gap);
 float slat=local/width;
 float offset=(slat*sin(twist)*.21+sin(row*.51+clock*1.2)*u_distortion*.18)*u_depth;
 vec2 q=vec2(p.x+offset,(row+slat+.5+clock*.55)/u_count);
 vec2 at=center+fxRotate2(-direction)*q;
 float edge=1.-smoothstep(.49-max(fwidth(slat)*.4,u_smoothing*.22),.5,abs(slat));
 vec4 base=texture(uTex,uv),strip=texture(uTex,at);
 vec2 fringe=fxRotate2(-direction)*vec2(u_dispersion*.01,0.);
 strip.r=texture(uTex,at+fringe).r;
 strip.b=texture(uTex,at-fringe).b;
 strip.rgb=mix(base.rgb*.12,strip.rgb,edge)*(.8+.2*abs(cos(twist)));
 return mix(base,strip,clamp(u_amount*1.8,0.,1.)*fxArea(uv));
}`,3);
    case 'bulge3d':return visualRevision(old,{rotation:0},`
vec4 fxVisualRevision(vec2 uv){
 vec2 epsilon=vec2(.001,0.);float height=fxSpatialEase(u_easing,relief(uv));
 vec2 gradient=vec2(relief(uv+epsilon.xy)-relief(uv-epsilon.xy),relief(uv+epsilon.yx)-relief(uv-epsilon.yx))*250.;
 vec3 normal=normalize(vec3(-gradient,1.));vec2 p=uv-fxCenter();
 if(u_renderVersion>2.5)p=fxRotate2(radians(u_rotation))*p;
 vec2 at=uv-p*height*(u_amount-.5)*2.-normal.xy*u_extrude*.15;
 vec4 source=texture(uTex,at);vec3 light=normalize(vec3(sin(radians(u_angle)),cos(radians(u_angle)),.7));
 float shade=.6+.5*max(0.,dot(normal,light));
 return vec4(source.rgb*mix(1.,shade,u_intensity),source.a);
}`,3);
    case 'ripple':return visualRevision(old,{amplitude:.5,dissipation:0},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxDetailCenter(),aspect=vec2(uResolution.x/uResolution.y,1.),p=(uv-center)*aspect,dir=vec2(cos(radians(u_angle)),sin(radians(u_angle)));
 float distance=u_direction<.5?length(p):dot(p,dir);
 float travel=u_renderVersion>3.5?3.5:5.;
 float wave=sin(distance*exp2(1.+u_frequency*3.)*6.2831853-uTime*u_speed*travel)*u_amplitude*.15*exp(-abs(distance)*u_dissipation*8.);
 if(u_direction<.5)dir=p/max(.0001,length(p));
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length(p)));
 if(u_invert>.5)area=1.-area;
 return texture(uTex,uv+dir*wave/aspect*area*u_mix);
}`,4);
    case 'sineWaves':return visualRevision(old,{amplitude:.3},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse,p=uv-center;
 float angle=u_direction*6.2831853;vec2 dir=vec2(cos(angle),sin(angle));
 float travel=u_renderVersion>2.5?8.2:3.;
 float wave=sin(dot(p,vec2(-dir.y,dir.x))*exp2(1.+u_frequency*2.)*6.2831853+u_phase*6.2831853+uTime*u_speed*travel);
 float area=fxSpatialEase(u_easing,1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length(p)));
 if(u_invert>.5)area=1.-area;
 return texture(uTex,uv+dir*wave*u_amplitude*.15*area*u_mix);
}`,3);
    case 'lens':return visualRevision({...old,frag:old.frag.replace('1.-u_amount*fall*.7','1.-u_amount*fall*(u_renderVersion>2.5?1.5:.7)').replace('length(p)/u_radius','length(p)/(u_radius*(u_renderVersion>2.5?.6:1.))')},{radius:.5,dispersion:.5,glow:.5},'vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}');
    case 'stretch':return visualRevision(old,{angle:180},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 float angle=radians(u_angle);vec2 axis=vec2(sin(angle),cos(angle)),side=vec2(axis.y,-axis.x),p=(uv-center)*aspect;
 float along=dot(p,axis),across=dot(p,side),area=fxArea(uv);
 float sideMask=u_sides<.5?step(0.,along):u_sides<1.5?step(along,0.):1.;
 float fall=exp(-across*across/max(.001,u_scale*u_scale));
 vec2 at=center+(side*(across+along*(u_skew-.5))+axis*(along/exp2(u_amount*fall*3.*sideMask)))/aspect;
 vec2 dispersion=(at-uv)*u_dispersion;
 vec4 color=texture(uTex,at);color.r=texture(uTex,at+dispersion).r;color.b=texture(uTex,at-dispersion).b;
 return mix(texture(uTex,uv),color,area);
}`);
    case 'shatter':return nextVisualRevision(visualRevision({...old,frag:old.frag
      .replace('vec2 delta=vec2(x,y)+j-f;', `
        if(u_renderVersion>2.5){
         float clock=uTime*u_speed*(u_renderVersion>3.5?21.:14.);
         vec2 phase=j*6.2831853;
         j=.5+(j-.5)*.65+.22*vec2(sin(phase.x+clock),cos(phase.y+clock*.83));
        }
        vec2 delta=vec2(x,y)+j-f;`)
      .replace('vec4 col=texture(uTex,at);', `
        if(u_renderVersion>2.5){
         vec2 direction=vec2(cos(hash*6.2831853),sin(hash*6.2831853));
         float t=uTime*u_speed*(u_renderVersion>3.5?17.:11.);
         vec2 motion=direction*sin(t+hash*31.)+direction.yx*.55*cos(t*.69+hash*19.);
         at+=motion*u_amount*.21;
        }
        vec4 col=texture(uTex,at);`)
      .replace('col.a*=mix(1.,edge,u_amount);', `
        if(u_renderVersion>1.5){
         float separation=u_amount*(u_renderVersion>2.5?1.05:.3);
         float distanceToEdge=sqrt(second)-sqrt(best);
         float softness=u_renderVersion>3.5?max(.015,fwidth(distanceToEdge)*.8):.015;
         float face=smoothstep(separation,separation+softness+u_smoothing*.1,distanceToEdge);
         vec3 backdrop=texture(uTex,uv).rgb*(u_renderVersion>2.5?.30:.06);
         col.rgb=mix(backdrop,col.rgb,face);
        }else col.a*=mix(1.,edge,u_amount);`)},
      {},'vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}',4),`
vec4 fxRevisedMain(vec2 uv){
 vec4 base=texture(uTex,uv);
 if(u_amount<=0.)return base;
 bool clustered=u_renderVersion>5.5;
 bool angular=u_renderVersion>6.5;
 bool cohesive=u_renderVersion>7.5;
 vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 float frequency=exp2((cohesive?2.64:angular?2.68:clustered?2.77:2.7)+u_scale*5.)*sqrt(u_octaves*.5);
 vec2 p=(uv-center)*aspect*frequency;
 vec2 warp=vec2(0.);
 if(cohesive){
  // Bend the fracture lines in place, keeping the sampling point aligned.
  warp=(vec2(fxNoise2(p*.74),fxNoise2(p*.89+83.))-.5)*.75;
  p+=warp;
 }
 vec2 cell=floor(p);
 float time=uTime*u_speed;
 float best=10.,second=10.,seed=0.;
 vec2 point=vec2(0.);
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
   vec2 id=cell+vec2(x,y);
   vec2 random=vec2(fxHash21(id+11.),fxHash21(id+37.));
   float phase=fxHash21(id+91.)*6.2831853;
   vec2 sway=vec2(sin(time*15.4+phase),cos(time*11.9+phase));
   vec2 at=id+.20+.60*random+sway*(cohesive?.14:.19)*min(u_amount*4.,1.);
   vec2 toPoint=p-at;
   float distance=dot(toPoint,toPoint)*mix(.76,1.24,random.x);
   if(distance<best){second=best;best=distance;point=at;seed=phase;}
   else second=min(second,distance);
 }
 vec2 axis=vec2(cos(seed),sin(seed));
 vec2 direction=fxRotate2(radians(u_angle))*normalize(point+vec2(.001));
 vec2 drift=axis*sin(time*22.2+seed)+axis.yx*.49*cos(time*15.6+seed);
 float scatter=(.5+.5*sin(seed*9.))*u_amount;
 vec2 face=fxRotate2(scatter*(axis.x+.5*sin(time*4.+seed)))*(p-point);
 if(angular){
   // Split some of the larger fragments along a nearby fracture plane.
   float fracture=dot(p-point,axis)-axis.y*.24;
   float split=step(.64,fract(seed*13.67));
   face=fxRotate2(scatter*axis.y*2.)*(p-point);
   face+=axis*sign(fracture)*split*min(1.7,u_amount*3.4);
 }
 vec2 at=center+(point+face-warp)/frequency/aspect;
 at-=(direction*.09+drift*(cohesive?.26:.55))*scatter/aspect;
 if(clustered){
   // Adjacent chips are carried by the same larger fracture field.
   vec2 group=point*.23;
   vec2 flow=vec2(fxNoise2(group+time*2.6),fxNoise2(group+19.-time*2.1))-.5;
   if(cohesive){
     // Move connected chips together while the small facets slide across
     // each other. Keep the movement local enough to retain silhouettes.
     at+=(flow*.31+drift*.116+axis.yx*sin(time*18.+seed)*.105)*u_amount/aspect;
     at-=face/(frequency*aspect)*(.16+.16*axis.y);
   }else{
     at+=(flow*(angular?.66:.29)+drift*(angular?.25:.07))*u_amount/aspect;
     at=mix(at,at-(face/frequency/aspect)*(angular?.66:.38),.55+.45*axis.y);
     if(angular)at+=vec2(axis.y,axis.x)*sin(time*23.+seed)*u_amount*.23/aspect;
   }
 }
 at.x+=u_skew*scatter*axis.y*.16+u_drift*time*.014;
 vec4 shard=texture(uTex,at);
 float edge=sqrt(second)-sqrt(best);
 float cut=u_amount*(mix(.04,.69,pow(.5+.5*axis.y,2.4))+.16*(fxNoise2(p*3.)-.5));
 float coverage=smoothstep(cut,cut+max(.013,fwidth(edge)*.65)+u_smoothing*.13,edge);
 vec3 weights=vec3(.2126,.7152,.0722);
 // Keep low-contrast shadows continuous and let the source highlights define the chips.
 float detail=smoothstep(.12,.26,max(dot(base.rgb,weights),dot(shard.rgb,weights)));
 float bright=smoothstep(.10,.47,dot(base.rgb,weights));
 vec4 gap=vec4(base.rgb*(1.-bright*.85),min(base.a,shard.a));
 if(clustered&&!angular){
   float cluster=fxNoise2(point*.31);
   cut=u_amount*mix(.008,.61,smoothstep(.37,.74,cluster));
   coverage=smoothstep(cut,cut+max(.009,fwidth(edge)*.50)+u_smoothing*.13,edge);
   // Fill the gaps with the surrounding dark field, keeping bright source
   // outlines from showing through the moving pieces.
   float fieldLuma=dot(base.rgb,weights);
   gap.rgb*=.116/max(.116,fieldLuma);
   gap.a*=1.-bright*.80;
   float value=max(dot(base.rgb,weights),dot(shard.rgb,weights));
   detail=smoothstep(.105,.192,value)*smoothstep(.081,.155,max(fieldLuma,value*.72));
   gap=mix(gap,shard,.24*smoothstep(.38,.72,cluster));
 }
 if(angular){
   // Narrow strokes should travel as bright chips without disappearing between samples.
   vec2 footprint=(.06+u_amount*(cohesive?.48:.82))/(frequency*aspect);
   vec2 across=axis.yx*vec2(-1.,1.);
   float peak=dot(shard.rgb,weights)*shard.a;
   vec4 brightest=shard;
   for(int i=0;i<4;i++){
     vec2 direction=i<2?axis:across;
     vec2 signOffset=direction*footprint*(i%2==0?1.:-1.);
     vec4 candidate=texture(uTex,at+signOffset);
     float value=dot(candidate.rgb,weights)*candidate.a;
     if(value>peak){brightest=candidate;peak=value;}
   }
   shard=mix(shard,brightest,cohesive?.54:.67);
   float fieldLuma=dot(base.rgb,weights);
   float chipLuma=dot(shard.rgb,weights);
   float separation=mix(.007,.38,smoothstep(.34,.87,fxNoise2(point*.24+8.)));
   float diagonal=abs(dot(p-point,axis)-axis.y*.24);
   if(fract(seed*13.67)>.64)edge=min(edge,diagonal+.025);
   float cutWidth=u_amount*separation*(cohesive?.32:1.);
   coverage=smoothstep(cutWidth,cutWidth+max(.008,fwidth(edge)*.58)+u_smoothing*.13,edge);
   if(cohesive){
     // Only borrow background from the moving fragment, so high-contrast
     // edges cannot leave an unmoving copy behind the fractured image.
     vec4 nearby=texture(uTex,mix(uv,at,.58));
     float luma=dot(nearby.rgb,weights);
     gap=vec4(nearby.rgb*min(1.,.115/max(luma,.001)),nearby.a);
     detail=smoothstep(.08,.17,max(fieldLuma,max(luma,chipLuma)));
     shard.rgb=mix(nearby.rgb,shard.rgb,smoothstep(.06,.115,chipLuma));
   }else{
     vec2 offset=vec2(.006,-.006)/aspect;
     vec4 surrounding=(texture(uTex,uv+offset)+texture(uTex,uv-offset)
       +texture(uTex,uv+vec2(-offset.x,offset.y))+texture(uTex,uv-vec2(-offset.x,offset.y)))*.25;
     float surroundLuma=dot(surrounding.rgb,weights);
     vec3 chippedField=surrounding.rgb*min(1.,.130/max(.130,surroundLuma));
     gap=vec4(mix(base.rgb,chippedField,smoothstep(.088,.17,fieldLuma)),base.a);
     float backgroundLuma=dot(texture(uTex,uv+(at-uv)*.28).rgb,weights);
     detail=max(smoothstep(.095,.176,max(fieldLuma,backgroundLuma)),smoothstep(.155,.28,chipLuma));
     shard.rgb=mix(base.rgb,shard.rgb,smoothstep(.055,.15,max(fieldLuma,chipLuma)));
   }
 }
 vec4 scattered=mix(gap,shard,coverage);
 float area=fxArea(uv);
 if(cohesive){
  // Keep a flat interior. A smooth fade across the whole image used to
  // double-expose the original type at the edges, even with full Mix.
  float radius=max(.0001,u_mixRadius);
  float mask=fxSpatialEase(u_easing,1.-smoothstep(.48*radius,.79*radius,length(uv-center)));
  area=u_mix*(u_invert>.5?1.-mask:mask);
 }
 return mix(base,scattered,max(detail,abs(shard.a-base.a))*area*min(1.,u_amount*6.));
}`,undefined,8);
    case 'glitch':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv) {
  vec4 base=texture(uTex,uv);
  if (u_amount<=0. || u_mix<=0.) return base;
  float clock=uTime*u_speed, seed=u_seed*293.+u_phase*31.;
  float frame=floor(clock*17.+seed);
  float scale=exp2((.5-u_size)*4.);
  float rows=mix(37.,126.,u_blocks)*scale;
  float row=floor(uv.y*rows);
  vec2 rowID=vec2(row,frame);
  float run=fxHash21(rowID+29.);
  float atX=uv.x*mix(2.2,6.8,u_blocks)*sqrt(scale)+run;
  vec2 blockID=vec2(floor(atX)+17.*row,frame);
  float choice=fxHash21(blockID+71.);
  float band=step(.65,fxHash21(vec2(floor(row/4.),floor(clock*11.+seed))))*.5;
  float gate=smoothstep(1.-u_amount*(1.23+band),1.-u_amount*.40,choice);
  float local=fract(atX);
  gate*=smoothstep(0.,.08,local)*(1.-smoothstep(.91,1.,local));
  float push=(fxHash21(blockID+11.)-.5)*u_amount*.19;
  float ripple=sin(uv.y*exp2(2.+u_frequency*7.)+clock*10.+seed)*u_waves*.019;
  vec2 shift=gate*vec2((push+ripple)*u_offsetX*2.,push*u_offsetY*.9);
  vec2 at=uv+shift;
  vec4 torn=texture(uTex,at);
  float fringe=sign(push)*gate*u_chromatic*(.002+.022*abs(push));
  torn.r=texture(uTex,at+vec2(fringe,0.)).r;
  torn.b=texture(uTex,at-vec2(fringe,0.)).b;
  torn.rgb*=1.-gate*u_dropout*.58*step(.83,fxHash21(blockID+47.));
  return mix(base,torn,u_mix);
}`);
    case 'sparkle':return visualRevision(old,{scale:.25,density:0,chroma:.25,speed:.25},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 float density=mix(4.6,33.,u_density);
 vec2 p=(uv-center)*aspect*density;
 vec2 cell=floor(p);
 float time=uTime*u_speed;
 vec3 flares=vec3(0.);
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
  vec2 id=cell+vec2(x,y);
  float seed=fxHash21(id+73.);
  vec2 offset=vec2(fxHash21(id),fxHash21(id+17.));
  vec2 at=(id+offset)/density/aspect+center;
  vec3 source=texture(uTex,at).rgb;
  float luma=dot(source,vec3(.2126,.7152,.0722));
  float emissive=mix(.42,1.,smoothstep(u_threshold,1.,luma));
  vec2 point=fxRotate2(radians(u_angle))*(p-id-offset);
  float radius=length(point);
  float flash=pow(.5+.5*cos(time*(20.+11.*seed)+seed*41.),4.);
  float size=mix(.14,.70,u_scale)*(.8+seed*.55);
  float rays=0.;
  for(int ray=0;ray<4;ray++){
   if(float(ray)>=2.+u_points)break;
   vec2 axis=fxRotate2(float(ray)*3.14159265/(2.+u_points))*point;
   rays+=exp(-abs(axis.x)/size-abs(axis.y)/max(.002,size*.022));
  }
  float halo=exp(-pow(radius/(size*.82),1.35));
  float core=exp(-pow(radius/(size*.075),2.));
  vec3 tint=mix(vec3(1.),source,u_chroma)*u_tint;
  flares+=tint*(core*2.1+rays*u_flare*1.65+halo*u_glow*1.6)*flash*emissive;
 }
 vec4 base=texture(uTex,uv);
 return vec4(base.rgb+flares,base.a);
}`,2);
    case 'noise':case 'fbm':return visualRevision(old,{scale:.2,amount:1,speed:.25,...(old.id==='fbm'?{octaves:6,drift:.5}:{})},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*aspect)*exp2(u_scale*4.-1.);
 p.x+=p.y*(u_skew-.5)*2.;
 bool continuous=u_renderVersion>2.5;
 float clock=uTime*u_speed${old.id==='fbm'?'*(continuous?.72:1.)':''};
 p+=u_phase*10.+clock*vec2(continuous?${old.id==='noise'?'.8':'.36'}:.1,u_drift);
 vec2 displacement=vec2(field(p),field(p+31.));
 if(continuous) {
  // Evolve the horizontal and vertical displacement fields independently.
  float t=clock*${old.id==='noise'?'4.8':'1.25'};
  vec2 turn=vec2(cos(t)-1.,sin(t))*.72;
  displacement=vec2(field(p+turn),field(p+31.+vec2(-turn.y,turn.x)));
 }
 displacement*=u_amount*u_amplitude;
 float radius=1.-smoothstep(u_mixRadius*.9,max(.001,u_mixRadius),length((uv-center)*aspect));
 float area=fxSpatialEase(u_easing,radius);if(u_invert>.5)area=1.-area;
 return texture(uTex,uv+displacement/aspect*u_mix*area);
}`,3);
    case 'mondrian':return visualRevision(old,{amount:.35,curve:.5,speed:.5},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*aspect);
 if(u_renderVersion>2.5){
  // A stable binary partition. Seed, depth and threshold control the
  // hierarchy, with larger tiles in areas of low contrast.
  float scale=exp2(4.9-4.*u_amount+3.*(.5-u_scale));
  vec2 at=p*scale;
  at+=vec2(sin(p.y*8.+uTime*u_speed*.2),sin(p.x*6.-uTime*u_speed*.2))*(u_curve*.13);
  vec2 lo=floor(at),hi=lo+1.;
  mat2 undo=fxRotate2(-radians(u_angle));
  for(int i=0;i<8;i++){
   if(float(i)>=u_depth)break;
   vec2 size=hi-lo,mid=(lo+hi)*.5;
   vec2 id=mid+u_seed*173.+float(i)*23.;
   if(i>=3){
    vec2 offset=undo*(size*.31)/scale/aspect;
    vec2 pos=center+undo*mid/scale/aspect;
    vec3 delta=abs(texture(uTex,pos-offset).rgb-texture(uTex,pos+offset).rgb);
    float contrast=dot(delta,vec3(.2126,.7152,.0722));
    if(contrast*2.+fxHash21(id)*.72 < u_threshold*.73)break;
   }
   vec2 axis=size.x>size.y*mix(.75,1.25,fxHash21(id+2.1))?vec2(1.,0.):vec2(0.,1.);
   float cut=dot(lo+size*(.31+.38*fxHash21(id+4.7)),axis);
   if(dot(at,axis)<cut)hi+=axis*(cut-dot(hi,axis));
   else lo+=axis*(cut-dot(lo,axis));
  }
  vec2 pos=(lo+hi)*.5;
  pos+=(vec2(fxHash21(pos+u_seed),fxHash21(pos+u_seed+31.))-.5)*(hi-lo)*u_offset;
  vec4 sampled=texture(uTex,center+undo*mix(p,pos/scale,u_strength)/aspect);
  if(u_gap>0.){
   vec2 edges=min(at-lo,hi-at)/scale;
   float edge=min(edges.x,edges.y),pixel=1./max(1.,uResolution.y);
   sampled.rgb=mix(u_gapColor,sampled.rgb,smoothstep(0.,pixel,edge-u_gap*.005));
  }
  return mix(texture(uTex,uv),sampled,u_mix*fxArea(uv));
 }
 float cells=exp2(8.-u_amount*6.);
 vec2 warped=p+vec2(sin(p.y*8.+uTime*u_speed*.2),sin(p.x*6.-uTime*u_speed*.2))*u_curve/cells;
 vec2 id=floor(warped*cells),f=fract(warped*cells);
 vec2 at=(id+.5)/cells;
 at+=vec2(fxHash21(id+u_seed),fxHash21(id+u_seed+31.))*(u_offset/cells);
 at=center+fxRotate2(-radians(u_angle))*mix(p,at,u_strength)/aspect;
 vec4 sampleColor=texture(uTex,at);
 float border=min(min(f.x,1.-f.x),min(f.y,1.-f.y));
 sampleColor.rgb=mix(u_gapColor,sampleColor.rgb,smoothstep(u_gap*.1,u_gap*.1+.01,border));
 float area=fxSpatialEase(u_easing,clamp(1.-length((uv-center)*aspect)/max(.001,u_mixRadius*2.),0.,1.));
 if(u_invert>.5)area=1.-area;
 return mix(texture(uTex,uv),sampleColor,u_mix*area);
}`,3);
    case 'bulge':return visualRevision(old,{scale:.4},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 p=fxRotate2(radians(u_rotation))*((uv-center)*aspect);
 p*=exp2(vec2(u_skew-.5,.5-u_skew)*4.);
 float d=mix(length(p),abs(p.y),u_linear)/max(.001,u_scale);
 float fall=fxSpatialEase(u_easing,pow(max(0.,1.-d),2.));
 vec2 q=p*(1.+(u_amount-.5)*4.*fall);
 q/=exp2(vec2(u_skew-.5,.5-u_skew)*4.);
 return mix(texture(uTex,uv),texture(uTex,center+fxRotate2(-radians(u_rotation))*q/aspect),u_mix);
}`);
    case 'swirl':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse,aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 p=(uv-center)*aspect;float r=length(p)/max(.001,u_radius);
 float fall=pow(max(0.,1.-r),2.);
 float angle=u_amount*12.5663706*fall+radians(u_rotation)+uTime*u_speed*fall;
 if(u_renderVersion>3.5){
  fall=pow(max(0.,1.-r*.8),2.6);
  float twist=u_amount*12.5663706*(1.+.80*sin(uTime*u_speed*2.55));
  if(u_renderVersion>4.5){
   float phase=uTime*u_speed*2.55;
   twist=-u_amount*7.32*(1.+.45*sin(phase));
   fall=pow(max(0.,1.-r),2.15);
   // Pull material into the vortex, with a smooth return at the rim.
   float ring=(r-.48)*5.2;
   p*=1.-.76*min(1.,abs(u_amount)*2.)*exp(-ring*ring)*(1.-smoothstep(0.,1.,abs(r-.5)*2.));
  }
  angle=twist*fall+radians(u_rotation);
 }
 p=fxRotate2(angle)*p*(1.+u_pinch*fall);
 return mix(texture(uTex,uv),texture(uTex,center+p/aspect),u_mix);
}`,5);
    case 'mouseLiquid':return visualRevision(old,{amplitude:.5,chromatic:0,mix:.5,skew:0,speed:.25},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxDetailCenter(),aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 p=fxRotate2(radians(u_angle))*((uv-center)*aspect)*exp2(u_frequency*4.);
 p.x+=p.y*u_skew;float time=uTime*u_speed;
 float evolution=u_renderVersion>3.5?.92:.2;
 vec2 flow=vec2(fxSimplex(p+vec2(time*evolution,u_drift*time)),fxSimplex(p+17.-time*evolution))*u_amplitude*.65;
 float area=fxSpatialEase(u_easing,clamp(1.-length((uv-center)*aspect)/max(.001,u_mixRadius*2.),0.,1.));
 if(u_invert>.5)area=1.-area;
 vec2 displacement=flow/aspect*area*u_mix;
 vec4 color=texture(uTex,uv+displacement);
 color.r=texture(uTex,uv+displacement*(1.+u_chromatic)).r;
 color.b=texture(uTex,uv+displacement*(1.-u_chromatic)).b;
 return color;
}`,4);
    case 'projection':return visualRevision(old,{},`
vec4 fxVisualRevision(vec2 uv){
 vec2 center=fxCenter(),p=(uv-center)*exp2(1.+(u_scale-.5)*4.);
 p+=uTime*u_speedXY*(u_renderVersion>3.5?.2:.1);
 float panel=fract(p.x+.5)-.5;
 if(u_renderVersion>3.5){
  float tilt=sin(uTime*u_speedXY.x*2.4)*u_warp;
  p.y+=panel*tilt*.5;
  p.x+=p.y*p.y*tilt*.25;
 }
 p.y/=max(.12,cos(panel*3.14159265*u_warp));
 p.x+=p.y*(u_skew-.5)*2.;p+=center;
 if(u_repeat<.5)p.x=fract(p.x);else if(u_repeat<1.5)p.y=fract(p.y);else if(u_repeat<2.5)p=fract(p);
 vec4 color=texture(uTex,clamp(p,vec2(.00001),vec2(.99999)));
 return mix(color,texture(uTex,uv),u_blend);
}`,4);
    case 'polar':return visualRevision(old,{},`
vec4 fxPolarRevision3(vec2 uv){
 vec2 p=(uv-fxCenter())*vec2(uResolution.x/uResolution.y,1.);
 float angle=atan(p.y,p.x)/6.2831853+.5+u_angle/360.+uTime*u_speed*.05;
 float radius=length(p)/max(.001,u_scale);
 vec2 at=vec2(fract(angle+sin(radius*6.2831853)*u_distortion*.1),radius);
 return texture(uTex,mix(uv,at,u_blend));
}
vec4 fxPolarRevision4(vec2 uv) {
  vec2 center = fxCenter()+vec2(u_distortion*.027,0.);
  vec2 aspect = vec2(uResolution.x/uResolution.y*1.0545,1.);
  vec2 p = (uv-center)*aspect;
  float radius = length(p);
  float angle = radius>.00001 ? atan(p.y,p.x)/6.2831853 : 0.;
  float turns = u_angle/360.+uTime*u_speed*.025;
  float twist = (u_distortion-.5)*radius*.28;
  vec2 sampleUV = vec2(u_distortion*.060+.947*pow(radius,1.016)/max(.001,u_scale),
                       fract(.5+angle+turns+twist));
  vec4 source = texture(uTex,uv);
  return mix(source,texture(uTex,clamp(sampleUV,0.,1.)),min(1.,u_blend*2.));
}
vec4 fxPolarRevision5(vec2 uv) {
  vec2 point = (uv - fxCenter()) * uResolution;
  float wrappedRadius = fract(length(point) * u_scale / uResolution.y);
  if (wrappedRadius > .9999998) wrappedRadius = 0.;
  float radius = pow(wrappedRadius, exp2(4. * (u_distortion - .5)));
  if (dot(point, point) < .00000001) return texture(uTex, vec2(0., 1.));
  float phase = u_angle / 360. + uTime * u_speed * (u_renderVersion > 5.5 ? .53 : .025);
  float turn = atan(point.y, point.x) / 6.2831853;
  float angle = fract(.5 + turn + phase);
  vec4 color = texture(uTex, vec2(radius, angle));
  if (u_blend > 0.) {
    float seam = min(angle, 1. - angle);
    float weight = 1. - smoothstep(0., .1 * u_blend, seam);
    color = mix(color, texture(uTex, vec2(radius, fract(angle + .5))), weight);
  }
  return color;
}
vec4 fxVisualRevision(vec2 uv) {
  if (u_renderVersion < 3.5) return fxPolarRevision3(uv);
  if (u_renderVersion < 4.5) return fxPolarRevision4(uv);
  return fxPolarRevision5(uv);
}`,6);
    default:return old;
  }
}
