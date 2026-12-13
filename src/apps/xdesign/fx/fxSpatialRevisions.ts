import type {FxEffectSpec} from './fxModel';
import {nextVisualRevision,visualRevision} from './fxVisualRevisions';
import {polishedStripSurface,stripSurface} from './fxStripSurface';

export function reviseSpatial(old:FxEffectSpec):FxEffectSpec {
  if(old.id==='shape3d'||old.id==='strip3d') {
    const strip=old.id==='strip3d';
    let frag=old.frag
      .replace('/mix(.2,1.5,u_scale)',`/(mix(.2,1.5,u_scale)*(u_renderVersion>1.5?${strip?'1.7':'2.1'}:1.))`)
      .replace('normal.xy*u_refraction*.15','normal.xy*u_refraction*(u_renderVersion>1.5?.28:.15)')
      .replace('u_behavior>.5?.35:.12','u_behavior>.5?(u_renderVersion>1.5?.85:.35):(u_renderVersion>1.5?0.:.12)')
      .replace('p.x*u_frequency*10.','p.x*u_frequency*(u_renderVersion>1.5?2.:10.)')
      .replace('p.x*u_frequency*8.','p.x*u_frequency*(u_renderVersion>1.5?2.:8.)')
      .replace('mix(.3,1.3,u_width)','(u_renderVersion>1.5?mix(1.2,4.,u_width):mix(.3,1.3,u_width))')
      .replace('float r=mix(.12,.4,u_variation)','float r=u_renderVersion>1.5?mix(.04,.16,u_variation):mix(.12,.4,u_variation)')
      .replace('fxRotate2(.45)','fxRotate2(u_renderVersion>1.5?.15:.45)');
    if(!strip){
      frag=frag
        .replace('u_direction*uTime*u_speed','(u_renderVersion>7.5?u_direction*1.26:u_renderVersion>6.5?u_direction*1.16:u_renderVersion>5.5?u_direction*1.40:u_renderVersion>4.5?u_direction*1.22:u_renderVersion>3.5?u_direction.xzy:u_direction)*uTime*u_speed')
        .replace('u_renderVersion>1.5?2.1:1.','u_renderVersion>7.5?1.418:u_renderVersion>6.5?1.45:u_renderVersion>5.5?1.41:u_renderVersion>4.5?1.91:u_renderVersion>3.5?2.41:(u_renderVersion>1.5?2.1:1.)')
        .replace('u_renderVersion>1.5?mix(.04,.16,u_variation)','u_renderVersion>7.5?mix(.069,.295,u_variation):u_renderVersion>5.5?mix(.055,.272,u_variation):u_renderVersion>1.5?mix(.04,.16,u_variation)')
        .replace('u_renderVersion>1.5?.15:.45','u_renderVersion>3.5?0.:(u_renderVersion>1.5?.15:.45)')
        .replace('float t=0.;bool hit=false;',`float t=0.;bool hit=false;
        // The undeformed ring lies inside this exact bounding sphere for
        // every rotation. Reject rays outside it before marching the field.
        if(u_renderVersion>7.5 && u_shape<.5 && u_repeat<.5 && u_deformAmount==0.){
          float radius=.55+mix(.069,.295,u_variation)+.15*u_rounding+.005;
          float b=dot(ro,rd);
          float det=b*b-dot(ro,ro)+radius*radius;
          if(det<0.)return u_background>.5?texture(uTex,uv):vec4(0.);
          t=max(0.,-b-sqrt(det));
        }`)
        .replace('vec3 surface=u_color',`float glassThickness=0.,internalReflection=0.;
        vec2 reflectedUv=uv;
        vec3 surface=u_color`)
        .replace('vec3 surface=u_color',`if(u_renderVersion>3.5){
          vec3 bent=refract(rd,normal,1./(1.+u_refraction*(u_renderVersion>6.5?.94:1.3)));
          vec2 bend=(bent.xy/max(.25,-bent.z)-rd.xy/max(.25,-rd.z));
          vec2 cameraAspect=vec2(uResolution.y/uResolution.x,1.);
          vec2 at=uv+bend*cameraAspect*(u_renderVersion>4.5?.88:.65);
          if(u_renderVersion>5.5){
            // Follow the ray through the solid to pick up the inner wall and exit surface.
            vec3 back=pos+bent*.016;
            for(int i=0;i<22;i++){
              float inside=shapeD(back);
              if(inside>=0.)break;
              back+=bent*max(.008,-inside*.78);
            }
            vec3 exitGradient=vec3(
              shapeD(back+eps.xyy)-shapeD(back-eps.xyy),
              shapeD(back+eps.yxy)-shapeD(back-eps.yxy),
              shapeD(back+eps.yyx)-shapeD(back-eps.yyx)
            );
            vec3 exitNormal=normalize(exitGradient+vec3(.000001));
            vec3 exitRay=refract(bent,-exitNormal,1.+u_refraction*.92);
            float valid=smoothstep(.03,.38,-exitRay.z);
            vec2 projection=exitRay.xy/max(.35,-exitRay.z)-rd.xy/max(.35,-rd.z);
            at=uv+(bend*.58+(back-pos).xy*.84*u_refraction+projection*.29*valid)*cameraAspect;
            if(u_renderVersion>6.5){
              float ior=1.+u_refraction*.94;
              exitRay=refract(bent,-exitNormal,ior);
              vec3 bounce=reflect(bent,exitNormal);
              internalReflection=(1.-smoothstep(.15,.44,-exitRay.z))*u_refraction;
              glassThickness=length(back-pos);
              vec2 exitSlope=exitRay.xy/max(.47,-exitRay.z)-rd.xy/max(.47,-rd.z);
              vec2 transmission=(back-pos).xy*u_refraction*.32+exitSlope*.12;
              reflectedUv=uv+(back.xy-pos.xy+bounce.xy*.65)*cameraAspect*u_refraction;
              vec2 lens=-normal.xy*u_refraction*(u_renderVersion>7.5?vec2(.374,.121):vec2(.35,.13));
              at=uv+(lens+bend*.25+transmission*.10)*cameraAspect;
              if(u_renderVersion>7.5){
                // Reduce streaking at grazing angles. Keep the exit bend for
                // surfaces facing the camera and the reflected rim at the edge.
                float face=clamp(dot(normal,V),0.,1.);
                at=uv+(lens+bend*(.17+.11*face)+transmission*.20)*cameraAspect;
              }
            }
          }
          vec2 fringe=bend*u_dispersion*(u_renderVersion>7.5?.014:u_renderVersion>6.5?.024:.012);
          refracted=vec3(texture(uTex,at+fringe).r,texture(uTex,at).g,texture(uTex,at-fringe).b);
          if(u_renderVersion>6.5){
            float facing=max(0.,dot(normal,V));
            float curvedHighlight=exp(-pow((facing-.59)/.19,2.))*smoothstep(.06,.22,glassThickness);
            if(u_renderVersion>7.5){
              float width=mix(.095,.215,u_roughness);
              float highlight=(facing-.61)/width;
              curvedHighlight=exp(-highlight*highlight)*smoothstep(.06,.25,glassThickness);
            }
            refracted*=exp(-glassThickness*vec3(.35,.18,.04)*u_refraction);
            refracted=mix(refracted,texture(uTex,reflectedUv).rgb,internalReflection*.14);
            refracted+=u_lightColor*curvedHighlight*u_specular*mix(.07,.33,u_refraction);
          }
          if(rough>0.)refracted=mix(refracted,(texture(uTex,at+vec2(rough,0.)).rgb+texture(uTex,at-vec2(rough,0.)).rgb)*.5,u_roughness);
          float softbox=exp(-pow((normal.y-.48)/.24,2.))*max(0.,normal.z);
          float rim=pow(1.-max(0.,dot(normal,V)),2.);
          if(u_renderVersion>6.5){
            spec=spec*.08+softbox*u_specular*.10;
            fresnel=pow(1.-max(0.,dot(normal,V)),5.)*u_fresnel*.20;
          }else if(u_renderVersion>5.5){
            spec=spec*.16+softbox*u_specular*.16;
            fresnel=pow(1.-max(0.,dot(normal,V)),4.)*u_fresnel*.22;
          }else spec=spec*.55+softbox*u_specular*.6+rim*u_fresnel*.22;
        }
        vec3 surface=u_color`);
    }
    const previous=visualRevision({...old,frag},strip?{axis:[198,198,198],behavior:1}:{lightPosition:[.25,.25,-3]},'vec4 fxVisualRevision(vec2 uv){return fxBeforeVisualRevision(uv);}',strip?2:8);
    if(!strip)return previous;
    const originalStrip=nextVisualRevision(previous,stripSurface);
    const legacy=originalStrip.frag
      .replace(/\bfxPriorMain\b/g,'fxStripBeforeV3')
      .replace(/\bfxRevisedMain\b/g,'fxStripV3');
    return nextVisualRevision({...originalStrip,frag:legacy},polishedStripSurface,undefined,5);
  }
  if(old.id!=='sdf2d')return old;
  return visualRevision(old,{scale:1,size:[1,1],refraction:.75,curvature:0,dispersion:.5,magnify:0,mix:0,color:'#6619ff',speed:0},`
float vsDistance(vec2 p){
 if(u_shape<.5)return length(p)-.5;
 if(u_shape<1.5){vec2 q=abs(p)-.5;return length(max(q,0.))+min(max(q.x,q.y),0.);}
 if(u_shape<2.5)return max(abs(p.x)*.866025+p.y*.5,-p.y)-.35;
 if(u_shape<3.5)return max(abs(p.x)*.866025+abs(p.y)*.5,abs(p.y))-.45;
 if(u_shape<4.5)return length(p)-(.35+.12*cos(atan(p.y,p.x)*5.));
 if(u_shape<5.5)return abs(length(p)-.4)-.08;
 if(u_shape<6.5)return min(max(abs(p.x)-.5,abs(p.y)-.15),max(abs(p.y)-.5,abs(p.x)-.15));
 if(u_shape<7.5)return fxSvgDistance(p*2.);
 if(u_shape<8.5)return (abs(p.x)+abs(p.y)-.5)*.7071;
 if(u_shape<10.5){float sides=u_shape<9.5?5.:8.,a=atan(p.y,p.x),slice=6.2831853/sides;return cos(floor(.5+a/slice)*slice-a)*length(p)-.4;}
 if(u_shape<11.5)return max(length(p-vec2(.22,0)),length(p+vec2(.22,0)))-.5;
 if(u_shape<12.5)return max(max(abs(p.x)-.4,-p.y-.5),length(vec2(p.x,max(0.,p.y)))-.4);
 if(u_shape<13.5){p=fxRotate2(.785398)*p;return min(max(abs(p.x)-.5,abs(p.y)-.12),max(abs(p.y)-.5,abs(p.x)-.12));}
 return -.1;
}
vec4 fxVisualRevision(vec2 uv){
 vec2 aspect=vec2(uResolution.x/uResolution.y,1.),center=u_position+(fxPointer()-.5)*u_trackMouse;
 float turn=radians(u_rotation+u_angle)+(u_renderVersion>2.5?uTime*u_speed:0.);
 mat2 rotation=fxRotate2(turn);
 vec2 p=rotation*((uv-center)*aspect);
 vec2 mouse=(uv-fxPointer())*aspect;
 p+=mouse*exp(-dot(mouse,mouse)*40.)*u_mouseDistort*(u_distortType>.5?-1.:1.)*.8;
 if(u_repeat>1.)p=mod(p+.5/u_repeat,1./u_repeat)-.5/u_repeat;
 vec2 size=max(vec2(.001),u_size*u_scale);p/=size;
 float d=vsDistance(p)-u_rounding*.15;
 float aa=max(fwidth(d),u_softness*.2),mask=1.-smoothstep(-aa,aa,d);
 if(u_invert>.5)mask=1.-mask;
 vec2 epsilon=vec2(.001,0.);
 vec2 gradient=normalize(vec2(vsDistance(p+epsilon.xy)-vsDistance(p-epsilon.xy),vsDistance(p+epsilon.yx)-vsDistance(p-epsilon.yx))+vec2(.00001));
 float inward=clamp(-d*2.,0.,1.),slope=pow(1.-inward,mix(8.,.5,u_curvature));
 vec2 normal=fxRotate2(-turn)*gradient*slope;
 vec2 at=center+(uv-center)/(1.+u_magnify*3.)+normal*u_refraction*.12/aspect;
 vec3 color=texture(uTex,at).rgb;
 color.r=texture(uTex,at+normal*u_dispersion*.004/aspect).r;
 color.b=texture(uTex,at-normal*u_dispersion*.004/aspect).b;
 float edge=pow(1.-inward,12.);
 color+=edge*.03+pow(max(0.,dot(normal,normalize(vec2(-1.,1.)))),16.)*edge*.08;
 if(u_renderVersion>2.5)color*=u_fill;
 color=mix(color,u_color,u_mix);
 float outline=(1.-smoothstep(u_strokeWidth-aa,u_strokeWidth+aa,abs(d)))*step(.00001,u_strokeWidth);
 color=mix(color,u_stroke,outline);
 vec4 base=u_background>.5?texture(uTex,uv):vec4(0.);
 if(u_renderVersion>2.5&&u_background<.5)return vec4(color,mask);
 return vec4(mix(base.rgb,color,mask),max(base.a,mask));
}`,3);
}
