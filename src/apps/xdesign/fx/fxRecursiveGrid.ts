import type { FxEffectSpec, FxParamSpec } from './fxModel';
import { numberParam as n, vectorParam as v, choiceParam as s, boolParam as b, colorParam as c } from './fxEffectParams';

const params: FxParamSpec[] = [
  v('center', 'Position', [.5, .5], -2, 3, 'Grid'),
  n('scale', 'Scale', .5, 0, 1, .01, 'Grid'),
  n('depth', 'Depth', .65, 0, 1, .01, 'Grid'),
  s('subdivision', 'Subdivision', ['2 × 2', '3 × 3', '4 × 4'], 0, 'Subdivision'),
  n('drift', 'Drift', 0, 0, 1, .01, 'Subdivision'),
  n('brightnessInfluence', 'Brightness influence', 1, 0, 1, .01, 'Subdivision'),
  b('invert', 'Invert', 1, 'Subdivision'),
  n('mix', 'Mix', 1, 0, 1, .01, 'Mix'),
  n('background', 'Background', 1, 0, 1, .01, 'Mix'),
  n('refraction', 'Refraction', .5, 0, 1, .01, 'Mix'),
  n('margin', 'Margin', .1, 0, 1, .01, 'Shape'),
  n('cornerRadius', 'Corner radius', .1, 0, 1, .01, 'Shape'),
  n('strokeThickness', 'Stroke thickness', .1, 0, 1, .01, 'Shape'),
  n('fillOpacity', 'Fill opacity', .75, 0, 1, .01, 'Shape'),
  n('labels', 'Labels', 1, 0, 1, .01, 'Shape'),
  s('colorMode', 'Color mode', ['Monochrome', 'Texture'], 1, 'Shape'),
  { ...c('color', 'Color', '#ffffff', 'Shape'), visibleWhen: { key: 'colorMode', values: [0] } },
  n('speed', 'Speed', .25, 0, 2, .01, 'Animation'),
  n('jitter', 'Jitter', .2, 0, 1, .01, 'Animation'),
];

const fragment = `
float rgDigit(vec2 p, int digit) {
  if(any(lessThan(p,vec2(0.)))||any(greaterThanEqual(p,vec2(3.,5.)))) return 0.;
  const uint digits[10]=uint[10](31599u,9362u,29671u,29391u,23497u,31183u,31215u,29257u,31727u,31695u);
  int bit=14-int(floor(p.x))-3*int(floor(p.y));
  return float((digits[clamp(digit,0,9)]>>uint(bit))&1u);
}
vec4 fxGridRevised(vec2 uv, bool preserveDetail) {
  vec4 base=texture(uTex,uv);
  if(u_mix<=0.) return base;
  float aspect=uResolution.x/uResolution.y;
  float scale=preserveDetail?u_scale+.2*u_scale*(1.-u_scale):u_scale;
  bool centered=u_renderVersion>4.5;
  float rootCount=centered ? 6.*exp2((u_scale-.5)*3.) : exp2(.5+scale*3.);
  vec2 drift=vec2(sin(uTime*u_speed*.21),cos(uTime*u_speed*.17)-1.)*u_drift*.3;
  vec2 p=(uv-u_center)*vec2(aspect,1.)+drift;
  vec2 gridOrigin=centered?vec2(.5):vec2(0.);
  vec2 lo=(floor(p*rootCount+gridOrigin)-gridOrigin)/rootCount;
  float size=1./rootCount;
  float divisions=2.+u_subdivision;
  float leafDepth=0.;
  float inheritedLuminance=0.;
  float samplingHeight=preserveDetail?uSceneResolution.y:uResolution.y;
  // All descendants use their parent's sampled center: one stable tree, one leaf per pixel.
  for(int i=0;i<8;i++) {
    vec2 sampleUV=((lo+size*.5)-drift)/vec2(aspect,1.)+u_center;
    float centerLuminance=dot(texture(uTex,sampleUV).rgb,vec3(.2126,.7152,.0722));
    float lum=centerLuminance;
    if(!centered)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 tap=sampleUV+vec2(x,y)*size*.28/vec2(aspect,1.);
      float nearby=dot(texture(uTex,tap).rgb,vec3(.2126,.7152,.0722));
      lum=max(lum,nearby*.85);
    }
    inheritedLuminance=max(inheritedLuminance,lum);
    lum=centered?centerLuminance:inheritedLuminance;
    float importance=u_invert>.5?1.-lum:lum;
    float hash=fxHash21(lo*917.3+size*71.);
    float animated=sin(uTime*u_speed*1.7+hash*19.)*u_jitter*.65;
    float wanted=u_depth*10.*mix(.6,clamp(importance,0.,1.),u_brightnessInfluence)+animated;
    if(centered)wanted=floor(u_depth*7.7*mix(.6,importance,u_brightnessInfluence)+animated*.35);
    if(float(i)>=wanted||size*samplingHeight<3.) break;
    float nextSize=size/divisions;
    lo+=clamp(floor((p-lo)/nextSize),vec2(0.),vec2(divisions-1.))*nextSize;
    size=nextSize;
    leafDepth+=1.;
  }
  vec2 leafCenter=lo+size*.5;
  vec2 local=(p-leafCenter)*uResolution.y;
  float cellPixels=size*uResolution.y;
  float inset=cellPixels*u_margin*.08;
  float halfSize=max(0.,cellPixels*.5-inset);
  float radius=halfSize*u_cornerRadius;
  vec2 q=abs(local)-vec2(max(0.,halfSize-radius));
  float distance=length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
  float aa=.7;
  float silhouette=1.-smoothstep(-aa,aa,distance);
  float thickness=u_strokeThickness*cellPixels*.12;
  float fill=silhouette*u_fillOpacity;
  float stroke=(1.-smoothstep(thickness,thickness+aa,abs(distance)))*step(.0001,u_strokeThickness);
  vec2 sampleUV=(leafCenter-drift)/vec2(aspect,1.)+u_center;
  vec4 sampleColor=texture(uTex,mix(sampleUV,uv,u_refraction*.2));
  if(preserveDetail&&!centered) {
    // Small bright marks can miss a cell center. Pick one highlight per leaf
    // so thin strokes survive without turning the fill back into the source image.
    vec4 highlight=texture(uTex,sampleUV);
    const vec3 luma=vec3(.2126,.7152,.0722);
    float centerLight=dot(highlight.rgb,luma)*highlight.a;
    float highlightLight=centerLight;
    for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
      vec2 tap=sampleUV+vec2(x,y)*size*.35/vec2(aspect,1.);
      vec4 candidate=texture(uTex,tap);
      float candidateLight=dot(candidate.rgb,luma)*candidate.a;
      if(candidateLight>highlightLight){highlight=candidate;highlightLight=candidateLight;}
    }
    float edgeLight=smoothstep(.06,.42,highlightLight-centerLight);
    sampleColor=mix(sampleColor,highlight,edgeLight*u_brightnessInfluence*.65);
  }
  if(centered)sampleColor=texture(uTex,mix(sampleUV,uv,u_refraction*u_refraction*.1));
  vec3 ink=u_colorMode>.5?sampleColor.rgb:u_color;
  float label=0.;
  if(cellPixels>23.&&u_labels>0.) {
    float dotSize=max(.75,min(1.6,cellPixels/48.));
    vec2 at=(local+vec2(halfSize)-vec2(3.5,cellPixels-11.*dotSize))/dotSize;
    if(centered){
      float inset=max(2.,cellPixels*.1);
      at=vec2(local.x+halfSize-inset,5.*dotSize-(local.y+halfSize-inset))/dotSize;
    }
    int digitIndex=int(floor(at.x/4.));
    int id=int(floor(fxHash21(leafCenter*713.3+leafDepth)*999.));
    int digit=digitIndex==0?id/100:digitIndex==1?(id/10)%10:id%10;
    if(digitIndex>=0&&digitIndex<3) label=rgDigit(vec2(mod(at.x,4.),at.y),digit)*u_labels*silhouette;
  }
  float alpha=clamp(max(fill,stroke),0.,1.)*sampleColor.a;
  vec4 result=vec4(mix(base.rgb,vec3(0.),u_background),base.a);
  result.rgb=mix(result.rgb,ink*u_fillOpacity,silhouette);
  if(centered)result.rgb=mix(result.rgb,ink*u_fillOpacity+base.rgb*(1.-u_fillOpacity)*u_refraction*.5,silhouette);
  result.rgb=mix(result.rgb,ink*(centered?.14:.7),stroke);
  result.a=max(result.a,alpha);
  vec3 labelInk=u_colorMode>.5?min(vec3(1.),ink*1.7+.12):u_color;
  result.rgb=mix(result.rgb,labelInk,label);
  result.a=max(result.a,label);
  return mix(base,result,u_mix);
}
`;

/** Preserve saved grids and apply detail sampling to freshly inserted grids. */
export function reviseRecursiveGrid(old: FxEffectSpec): FxEffectSpec {
  if(old.id!=='recursiveGrid') return old;
  const keys=new Set(params.map(p=>p.key));
  return {
    ...old,
    priorParams:old.params,
    description:'Image-driven recursive cells with stable subdivision, refracted fills, rounded borders and numeric labels.',
    params:[{key:'renderVersion',label:'Rendering version',type:'number',default:5,min:1,max:5,step:1,hidden:true},
      ...params,...old.params.filter(p=>p.key!=='renderVersion'&&!keys.has(p.key))],
    frag:old.frag.replace(/fxMain\(/g,'fxGridPrevious(')+fragment+
      '\nvec4 fxMain(vec2 uv){return u_renderVersion<2.5?fxGridPrevious(uv):fxGridRevised(uv,u_renderVersion>3.5);}',
  };
}
