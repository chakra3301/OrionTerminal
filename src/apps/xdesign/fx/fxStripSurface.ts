/** The strip's centerline and face are independent waves. Their intersection with
 * the camera ray determines the two edges, including at steep viewing angles. */
export const stripSurface = `
vec3 stripLocal(vec3 p, vec3 axisScale){
 vec3 axis=radians(u_axis-180.)*axisScale;
 axis.xy+=(fxPointer()-.5)*u_pointerTilt*3.;
 axis+=(u_direction-vec3(0.,1.,0.))*uTime*u_speed;
 p.xy=fxRotate2(axis.z)*p.xy;
 p.xz=fxRotate2(-axis.y)*p.xz;
 p.yz=fxRotate2(axis.x)*p.yz;
 p.xz=fxRotate2(p.y*u_twist.x*4.)*p.xz;
 p.yz=fxRotate2(p.x*u_twist.y*4.)*p.yz;
 float spacing=mix(.8,3.,u_spacing);
 if(u_repeat>.5&&u_repeat<1.5)p.x=mod(p.x+.5*spacing,spacing)-.5*spacing;
 if(u_repeat>1.5&&u_repeat<2.5)p.y=mod(p.y+.5*spacing,spacing)-.5*spacing;
 if(u_repeat>2.5&&u_repeat<3.5)p.z=mod(p.z+.5*spacing,spacing)-.5*spacing;
 if(u_repeat>3.5)p=mod(p+.5*spacing,spacing)-.5*spacing;
 return p;
}
float stripDistance(vec3 world){
 vec3 p=stripLocal(world,vec3(2.61,1.61,1.32));
 float width=.029+.377*u_width;
 float waveScale=exp2((u_frequency-.5)*4.);
 float phase=uTime*u_speed*(u_speed-.5)*4.;
 float amplitude=u_amplitude*.094;
 float center=u_amplitude*(.106*sin(p.x*5.12*waveScale+.54+phase)-.05);
 float across=(p.y-center)/width;
 float height=amplitude*sin(p.x*8.12*waveScale-.365+phase+across*width*mix(1.5,5.06,u_variation));
 vec3 q=abs(vec3(p.x,p.y-center,p.z-height))-vec3(2.6,width,max(.0004,u_thickness*.025));
 return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-u_rounding*.04;
}
vec4 fxRevisedMain(vec2 uv){
 if(u_deformType>.5||u_textureAmount>0.)return fxPriorMain(uv);
 vec4 base=texture(uTex,uv);
 vec2 aspect=vec2(uResolution.x/uResolution.y,1.);
 vec2 center=u_position+(fxPointer()-.5)*u_trackMouse;
 vec2 p=(uv-center)*aspect/exp2((u_scale-.5)*3.);
 vec3 eye=vec3(0.,0.,2.71),ray=normalize(vec3(p,-eye.z));
 float travel=0.;
 bool hit=false;
 for(int i=0;i<80;i++){
   float distance=stripDistance(eye+travel*ray);
   if(distance<.00065){hit=true;break;}
   travel+=max(.0003,distance*.65);
   if(travel>6.)break;
 }
 if(!hit)return u_background>.5?base:vec4(0.);
 vec3 pos=eye+ray*travel;
 vec2 e=vec2(.0008,0.);
 vec3 normal=normalize(vec3(stripDistance(pos+e.xyy)-stripDistance(pos-e.xyy),
   stripDistance(pos+e.yxy)-stripDistance(pos-e.yxy),stripDistance(pos+e.yyx)-stripDistance(pos-e.yyx)));
 vec3 bent=refract(ray,normal,1./(1.+u_refraction));
 vec2 at=u_behavior<.5?uv+(bent.xy-ray.xy)*.75/aspect:uv+u_refraction*(vec2(-.044,.127)-(.875*normal.xy/(.677+max(0.,normal.z))+.342*p)/aspect);
 vec2 fringe=normal.xy*u_dispersion*.009/aspect,blur=vec2(u_roughness*.02,0.);
 vec3 surface=vec3(texture(uTex,at+fringe).r,texture(uTex,at).g,texture(uTex,at-fringe).b);
 if(u_roughness>0.)surface=mix(surface,.5*(texture(uTex,at+blur).rgb+texture(uTex,at-blur).rgb),u_roughness);
 vec3 light=normalize(vec3((u_lightPosition.xy-.5)*4.,-u_lightPosition.z)-pos);
 float lightDot=max(0.,dot(normal,light)),rim=pow(1.-max(0.,dot(normal,-ray)),3.);
 float gloss=pow(max(0.,dot(normal,normalize(light-ray))),mix(180.,8.,u_roughness));
 if(u_behavior>1.5)surface=u_color*(.15+.7*lightDot);
 surface=mix(surface,u_color*(.15+.7*lightDot),u_opaqueness);
 surface+=u_lightColor*(u_specular*(.16+.086*max(0.,normal.z)+gloss*.15)+rim*u_fresnel*.12+lightDot*u_lightOpacity);
 return u_background>.5?vec4(mix(base.rgb,surface,u_mix),base.a):vec4(surface,1.);
}
`;

/** A rounded glass slab with a polished sidewall. The body and the rim sample
 * the same scene through different directions as the strip bends. */
export const polishedStripSurface = `
vec3 glassStripLocal(vec3 world) {
  vec3 p = stripLocal(world,vec3(2.61,1.85,1.36));
  float amount = u_deformAmount*.2;
  if (u_deformType > .5 && u_deformType < 1.5) {
    p.xy += sin(p.yx*5.)*amount;
  } else if (u_deformType > 1.5 && u_deformType < 2.5) {
    p.x += sin(p.y*6.)*amount;
  } else if (u_deformType > 2.5 && u_deformType < 3.5) {
    p.y += sin(p.x*6.)*amount;
  } else if (u_deformType > 3.5 && u_deformType < 4.5) {
    p += sin(p.yzx*6.)*amount;
  } else if (u_deformType > 4.5) {
    p *= 1.+sin(u_deformType > 5.5 ? atan(p.y,p.x)*6. : length(p)*8.)*amount;
  }
  return p;
}

float glassStripCenterWave(float wave, float phase) {
  return wave*5.47+.394+phase;
}

vec3 glassStripProfile(vec3 p, float frequency, float phase) {
  float wave = p.x*frequency;
  float centerWave = glassStripCenterWave(wave,phase);
  p.y -= u_amplitude*(.156*sin(centerWave)-.0627-.00358*sin(2.*centerWave)-.00516*cos(2.*centerWave));
  float faceWave = wave*6.773-.197+phase+p.y*mix(1.5,6.286,u_variation);
  float roll = -.25-.10*cos(centerWave)-.139*sin(centerWave)+.109*sin(faceWave);
  p.z -= u_amplitude*(.1595*sin(faceWave)+.0158*sin(2.*faceWave)+2.*p.y*roll);
  return p;
}

float glassStripDistance(vec3 world, vec3 halfSize, float bevel, float frequency, float phase) {
  vec3 q = abs(glassStripProfile(glassStripLocal(world),frequency,phase))-halfSize+bevel;
  return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-bevel;
}

vec3 glassStripNormal(vec3 hit, vec3 halfSize, float bevel, float frequency, float phase) {
  vec2 e = vec2(.00055,0.);
  return normalize(vec3(
    glassStripDistance(hit+e.xyy,halfSize,bevel,frequency,phase)-glassStripDistance(hit-e.xyy,halfSize,bevel,frequency,phase),
    glassStripDistance(hit+e.yxy,halfSize,bevel,frequency,phase)-glassStripDistance(hit-e.yxy,halfSize,bevel,frequency,phase),
    glassStripDistance(hit+e.yyx,halfSize,bevel,frequency,phase)-glassStripDistance(hit-e.yyx,halfSize,bevel,frequency,phase)));
}

float glassStripTexture(vec2 p) {
  p *= exp2(2.+u_textureScale*6.);
  if (u_textureType < .5) return sin(p.y);
  if (u_textureType < 1.5) return fxFbmS(p*.4)-.5;
  if (u_textureType < 2.5) return 1.-smoothstep(.16,.44,length(fract(p*.2)-.5));
  if (u_textureType < 3.5) return sin(p.x)*sin(p.y);
  if (u_textureType < 4.5) return sin(p.y+sin(p.x*.5)*1.6);
  if (u_textureType < 5.5) return cos(length(fract(p*.2)-.5)*6.);
  if (u_textureType < 6.5) return abs(sin(p.x+p.y))+abs(sin(p.x-p.y))-1.;
  return fxFbmS(p*.75+fxNoise2(p)*3.)-.5;
}

// Project the transmitted ray from the wave's local frame onto the image plane.
vec2 glassStripProjection(vec2 uv, float x, float across, vec3 normal, float wave) {
  vec2 plane = vec2(.3897,.1966)+uv.x*vec2(.0209,.1928)+uv.y*vec2(-.0653,.9361);
  vec2 angle = mat3x2(-.1815,-.0513,-.1337,-.147,.0338,-.0219)*normal;
  vec2 curvature = x*vec2(.3694,-.1074)+x*x*vec2(.0349,-.0135)
    +x*across*vec2(.0469,-.0397)+across*across*vec2(.399,-.0438)
    +sin(wave)*vec2(.0517,-.0008)+cos(wave)*vec2(-.084,-.0328);
  return plane+angle+curvature;
}

vec3 glassStripColor(vec2 at, vec2 fringe, vec2 aspect) {
  vec3 color = vec3(fxSceneSample(uTex,at+fringe).r,fxSceneSample(uTex,at).g,fxSceneSample(uTex,at-fringe).b);
  if (u_roughness > 0.) {
    vec2 blur = vec2(.026*u_roughness)/aspect;
    vec3 soft = (fxSceneSample(uTex,at+vec2(blur.x,0.)).rgb+fxSceneSample(uTex,at-vec2(blur.x,0.)).rgb
      +fxSceneSample(uTex,at+vec2(0.,blur.y)).rgb+fxSceneSample(uTex,at-vec2(0.,blur.y)).rgb)*.25;
    color = mix(color,soft,u_roughness);
  }
  return color;
}

vec4 fxRevisedMain(vec2 uv) {
  if (u_mix <= 0.) return vec4(0.);
  vec2 aspect = vec2(uResolution.x/uResolution.y,1.);
  float scale = exp2((u_scale-.5)*3.);
  vec2 center = u_position+(fxPointer()-.5)*u_trackMouse;
  vec2 p = (uv-center)*aspect/scale;
  vec3 eye = vec3(0.,0.,3.95), ray = normalize(vec3(p,-eye.z));
  float thickness = max(.001,u_thickness*.062)*exp2((u_extrude-.25)*2.);
  vec3 halfSize = vec3(2.6,.01+.32*u_width,thickness)+u_rounding*.04;
  float bevel = max(.0003,min(halfSize.z*mix(.75,1.25,u_smoothing),halfSize.y*.35));
  float pixel = 1./(uResolution.y*scale);
  float frequency = exp2((u_frequency-.5)*4.);
  float phase = uTime*u_speed*(u_speed-.5)*4.;
  float travel = 0., nearest = 6., nearTravel = 0.;
  for (int i=0; i<80; ++i) {
    float distance = glassStripDistance(eye+travel*ray,halfSize,bevel,frequency,phase);
    if (distance < nearest) { nearest = distance; nearTravel = travel; }
    if (distance < .00045 || travel > 6.) break;
    travel += max(.00025,distance*.63);
  }
  if (nearest > max(.00052,pixel*.6)) return vec4(0.);
  float coverage = 1.-smoothstep(.00045,max(.00051,pixel*.6),nearest);
  vec3 pos = eye+nearTravel*ray;
  vec3 local = glassStripLocal(pos);
  vec3 profile = glassStripProfile(local,frequency,phase);
  float wave = glassStripCenterWave(local.x*frequency,phase);
  vec3 normal = glassStripNormal(pos,halfSize,bevel,frequency,phase);
  if (u_textureAmount > 0.) {
    float textureValue = glassStripTexture(local.xy);
    normal = normalize(normal+vec3(textureValue,-textureValue,0.)*u_textureAmount*.26);
  }

  float facing = clamp(dot(normal,-ray),0.,1.);
  float edgeDistance = min(halfSize.x-abs(profile.x),halfSize.y-abs(profile.y));
  float edgeWidth = min(halfSize.y*.65,.014+thickness*2.8)+pixel;
  float polished = (1.-smoothstep(edgeWidth*.78,edgeWidth,edgeDistance))
    *(1.-smoothstep(-halfSize.y*.3,halfSize.y*.2,profile.y));
  float fresnel = pow(1.-facing,3.);
  vec3 light = normalize(vec3((u_lightPosition.xy-.5)*4.,-u_lightPosition.z)-pos);
  float diffuse = max(0.,dot(normal,light));
  vec3 reflectDir = reflect(ray,normal);
  float gloss = pow(max(0.,dot(reflectDir,light)),mix(100.,5.,u_roughness));
  vec3 solid = u_color*(.15+.7*diffuse);
  vec3 surface = solid;
  if (u_behavior < 1.5 && u_opaqueness < 1.) {
    vec3 bent = refract(ray,normal,1./(1.+u_refraction));
    vec2 bend = (bent.xy-ray.xy)/aspect;
    vec2 faceUv = p/aspect+.5;
    vec2 projectedOffset = (glassStripProjection(faceUv,local.x,profile.y,normal,wave)-faceUv)*scale;
    vec2 at = u_behavior < .5 ? uv+bend*.75 : uv+projectedOffset*u_refraction*2.;
    vec2 prism = u_dispersion*(bend*.082+vec2(.021,-.024)*u_refraction);
    vec3 transmitted = glassStripColor(at,prism,aspect);
    if (u_behavior > .5 && polished > 0.) {
      // The sidewall catches a second, compressed view just below the refracted face.
      vec2 rimAt = mat2(.9464,-.1192,-.1118,.9728)*uv+vec2(.1718,.024);
      rimAt = mix(uv,rimAt,u_refraction*2.);
      vec2 lipPrism = (reflectDir.xy-ray.xy)*u_dispersion*.012/aspect;
      transmitted = mix(transmitted,glassStripColor(rimAt,lipPrism,aspect),polished*smoothstep(0.,.12,u_refraction));
    }
    surface = mix(transmitted,solid,u_opaqueness);
  }

  float faceLight = .1735+dot(normal,vec3(-.0349,.0365,-.0616))
    +.0058*local.x*local.x+.1115*profile.y+.0212*profile.y*profile.y+.0185*cos(wave);
  vec2 broadHighlight = vec2((local.x-.86+light.x*.14+.07)*7.,
    (profile.y-.135+light.y*.1+.04)*mix(9.,4.,u_roughness));
  faceLight += .093*exp(-dot(broadHighlight,broadHighlight));
  float seamWidth = max(pixel*.6,thickness*.08);
  float seam = exp(-pow((edgeDistance-edgeWidth*.77)/seamWidth,2.));
  float lipLight = (.008+.032*fresnel+seam*.095)*(1.-u_roughness*.75);
  surface += u_lightColor*(u_specular*(2.*mix(faceLight,lipLight,polished)+gloss*.19)
    +fresnel*(u_fresnel-.5)*.18+diffuse*u_lightOpacity);
  // Map the optional SVG onto the curved face in local strip coordinates.
  if (u_renderVersion>4.5 && textureSize(uSrc,0).x>1) {
    vec2 tile=profile.xy/max(.001,halfSize.y)*1.12;
    tile.x=mod(tile.x+1.25,2.5)-1.25;
    float d=fxSvgDistance(tile);
    float feather=max(.002,pixel/max(.001,halfSize.y));
    float ink=1.-smoothstep(-feather,feather,d);
    surface=mix(surface,solid+u_lightColor*.18,ink*(1.-polished)*.85);
  }
  return vec4(surface,coverage*(u_background>.5 ? u_mix : 1.));
}
`;
