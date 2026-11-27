import type { FxEffectSpec, FxParamSpec } from "./fxModel";

const n = (key: string, label: string, min: number, max: number, value: number, step = 0.01): FxParamSpec => ({ key, label, type: "number", min, max, default: value, step });
const color = (key: string, label: string, value: string): FxParamSpec => ({ key, label, type: "color", default: value });

export const FX_EXTRA_EFFECTS: FxEffectSpec[] = [
  {
    id: "sdf3d", label: "Sculpture", category: "generator",
    description: "A raymarched three-dimensional form with dimensional shading, metallic highlights and pointer orbit.",
    params: [color("colorA", "Shadow", "#132532"), color("colorB", "Pearl", "#c8e2e7"), n("shape", "Sphere → ring → cube", 0, 2, 1), n("roughness", "Roughness", 0.05, 1, 0.28), n("rotation", "Orbit", -3.14, 3.14, 0.3), n("speed", "Rotation speed", 0, 2, 0.2), n("mouse", "Pointer orbit", 0, 1, 0.35)],
    frag: `mat2 sculptRot(float a){return mat2(cos(a),-sin(a),sin(a),cos(a));}
float sculptD(vec3 p){p.xz=sculptRot(u_rotation+uTime*u_speed+(uMouse.x-.5)*u_mouse*3.)*p.xz;p.yz=sculptRot(.4+(uMouse.y-.5)*u_mouse*2.)*p.yz;
float sphere=length(p)-.73;float ring=length(vec2(length(p.xz)-.62,p.y))-.22;vec3 q=abs(p)-vec3(.51);float cube=length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.)-.12;
return u_shape<1.?mix(sphere,ring,u_shape):mix(ring,cube,u_shape-1.);}
vec4 fxMain(vec2 uv){vec2 p=(uv-.5)*vec2(uResolution.x/uResolution.y,1.);vec3 ro=vec3(0.,0.,3.2),rd=normalize(vec3(p*2.,-3.));float t=0.;
for(int i=0;i<64;i++){float d=sculptD(ro+rd*t);if(d<.001||t>7.)break;t+=d*.8;}
vec3 pos=ro+rd*t;if(t>7.)return vec4(u_colorA*.14,1.);
vec2 e=vec2(.001,0.);vec3 N=normalize(vec3(sculptD(pos+e.xyy)-sculptD(pos-e.xyy),sculptD(pos+e.yxy)-sculptD(pos-e.yxy),sculptD(pos+e.yyx)-sculptD(pos-e.yyx)));
vec3 L=normalize(vec3(-2.,3.,4.)),V=-rd,H=normalize(L+V);float diff=max(0.,dot(N,L));float spec=pow(max(0.,dot(N,H)),mix(150.,8.,u_roughness));float rim=pow(1.-max(0.,dot(N,V)),3.);
vec3 c=mix(u_colorA,u_colorB,.15+diff*.75)+u_colorB*(spec*.8+rim*.3);return vec4(c,1.);}`,
  },
  {
    id: "particles", label: "Particle field", category: "generator",
    description: "Depth-layered drifting particles with soft focus and pointer attraction.",
    params: [color("color", "Particles", "#b5e1e2"), n("density", "Density", 4, 32, 16, 1), n("size", "Size", 0.2, 3, 1), n("speed", "Drift", 0, 2, 0.3), n("mouse", "Pointer attraction", 0, 1, 0.35)],
    frag: `float particleHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
vec4 fxMain(vec2 uv){vec3 c=vec3(0.);float aspect=uResolution.x/uResolution.y;
for(int z=0;z<3;z++){float depth=float(z)/3.;vec2 p=(uv-.5)*vec2(aspect,1.)*u_density*(.6+depth*.7);p.y+=uTime*u_speed*(.2+depth*.4);p.x+=sin(uTime*.15+depth*4.)*.5;vec2 cell=floor(p),f=fract(p);
for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){vec2 o=vec2(float(x),float(y));float h=particleHash(cell+o+depth*71.);vec2 loc=vec2(h,particleHash(cell+o+9.));vec2 d=f-o-loc;d-=sin(vec2(h*16.,h*32.)+uTime*u_speed)*.16;
vec2 toward=(uMouse-.5)*vec2(aspect,1.);d-=toward*u_mouse*.3;float r=(.015+depth*.018)*u_size;float v=exp(-dot(d,d)/(r*r))+(1.-depth)*.12*exp(-dot(d,d)/(r*r*12.));c+=u_color*v*(.35+depth*.7);}}
return vec4(c,1.);}`,
  },
  {
    id: "flowField", label: "Flow field", category: "effect",
    description: "Advects the scene through a layered organic vector field.",
    params: [n("amount", "Displacement", 0, 1, 0.25), n("scale", "Scale", 0.5, 12, 3), n("speed", "Flow speed", 0, 2, 0.35)],
    frag: `vec4 fxMain(vec2 uv){vec2 p=uv;for(int i=0;i<4;i++){float f=float(i)+1.;p+=vec2(sin(p.y*u_scale*6.+uTime*u_speed+f),cos(p.x*u_scale*5.-uTime*u_speed+f))*(u_amount*.035/f);}return texture(uTex,clamp(p,0.,1.));}`,
  },
  {
    id: "swirl", label: "Swirl", category: "effect", description: "Twists the image around a soft, movable vortex.",
    params: [n("amount", "Twist", -4, 4, 1.2), n("radius", "Radius", 0.05, 1, 0.6), n("x", "Center X", 0, 1, 0.5), n("y", "Center Y", 0, 1, 0.5)],
    frag: `vec4 fxMain(vec2 uv){vec2 c=vec2(u_x,u_y),p=uv-c;float a=u_amount*pow(max(0.,1.-length(p)/u_radius),2.);p=mat2(cos(a),-sin(a),sin(a),cos(a))*p;return texture(uTex,clamp(c+p,0.,1.));}`,
  },
  {
    id: "transform2d", label: "Transform", category: "effect", description: "Translate, rotate, scale and repeat the complete stack below this layer.",
    params: [n("x", "Offset X", -1, 1, 0), n("y", "Offset Y", -1, 1, 0), n("rotation", "Rotation", -180, 180, 0, 1), n("scale", "Scale", 0.1, 4, 1), n("repeat", "Repeat", 0, 1, 0, 1)],
    frag: `vec4 fxMain(vec2 uv){float a=radians(u_rotation);vec2 p=(uv-.5-vec2(u_x,u_y))/u_scale;p=mat2(cos(a),-sin(a),sin(a),cos(a))*p+.5;if(u_repeat>.5)return texture(uTex,fract(p));if(any(lessThan(p,vec2(0.)))||any(greaterThan(p,vec2(1.))))return vec4(0.);return texture(uTex,p);}`,
  },
  {
    id: "radialBlur", label: "Zoom blur", category: "effect", description: "A directional lens blur spreading outward from a focal point.",
    params: [n("amount", "Strength", 0, 1, 0.25), n("x", "Focus X", 0, 1, 0.5), n("y", "Focus Y", 0, 1, 0.5)],
    frag: `vec4 fxMain(vec2 uv){vec4 c=vec4(0.);vec2 d=uv-vec2(u_x,u_y);for(int i=0;i<16;i++){float t=float(i)/15.;c+=texture(uTex,clamp(uv-d*t*u_amount*.4,0.,1.));}return c/16.;}`,
  },
  {
    id: "frost", label: "Frosted glass", category: "effect", description: "Textured translucent glass with fine surface distortion and diffusion.",
    params: [n("amount", "Diffusion", 0, 1, 0.35), n("grain", "Glass texture", 0, 1, 0.4)],
    frag: `vec4 fxMain(vec2 uv){vec2 p=floor(uv*uResolution);float h=fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);vec2 off=vec2(cos(h*6.283),sin(h*6.283))*u_amount*.035;vec4 c=vec4(0.);for(int i=0;i<8;i++){float a=float(i)*.7854;c+=texture(uTex,clamp(uv+off*u_grain+vec2(cos(a),sin(a))*u_amount*.012,0.,1.));}return c/8.;}`,
  },
  {
    id: "stipple", label: "Stipple print", category: "effect", description: "Organic ink dots whose coverage follows the image luminance.",
    params: [color("ink", "Ink", "#172123"), color("paper", "Paper", "#e0dfd4"), n("density", "Dots", 40, 400, 180, 1), n("contrast", "Contrast", 0.2, 3, 1.1)],
    frag: `vec4 fxMain(vec2 uv){vec2 p=uv*vec2(uResolution.x/uResolution.y,1.)*u_density;vec2 cell=floor(p),f=fract(p)-.5;float h=fract(sin(dot(cell,vec2(127.1,311.7)))*43758.5453);vec3 src=texture(uTex,uv).rgb;float lum=dot(src,vec3(.2126,.7152,.0722));float coverage=clamp((1.-lum)*u_contrast,0.,1.);float dotInk=1.-smoothstep(.15,.44,length(f));float ink=step(h,coverage)*dotInk;return vec4(mix(u_paper,u_ink,ink),1.);}`,
  },
  {
    id: "windowLight", label: "Window light", category: "effect", description: "Soft architectural shadows and drifting light across the scene.",
    params: [color("color", "Light", "#ead5ad"), n("amount", "Intensity", 0, 1, 0.45), n("angle", "Angle", -180, 180, -25, 1), n("scale", "Panes", 1, 12, 3, 1), n("softness", "Softness", 0.01, 0.3, 0.08), n("speed", "Drift", 0, 1, 0.06)],
    frag: `vec4 fxMain(vec2 uv){float a=radians(u_angle);vec2 p=mat2(cos(a),-sin(a),sin(a),cos(a))*(uv-.5)+.5;p.x+=uTime*u_speed;vec2 f=abs(fract(p*u_scale)-.5);float pane=(1.-smoothstep(.42-u_softness,.46,f.x))*(1.-smoothstep(.42-u_softness,.46,f.y));float fall=1.-smoothstep(.1,.9,length(uv-vec2(.3,.8)));vec4 c=texture(uTex,uv);c.rgb=c.rgb*(1.-u_amount*.35*(1.-pane))+u_color*pane*fall*u_amount*.5;return c;}`,
  },
  {
    id: "pattern", label: "Pattern", category: "generator", description: "Animated dots, grid or stripe patterns for motion graphics and masks.",
    params: [color("colorA", "Background", "#111b20"), color("colorB", "Pattern", "#c3d7d9"), n("kind", "Dots / lines / grid", 0, 2, 0, 1), n("scale", "Repeat", 2, 80, 20, 1), n("width", "Weight", 0.01, 0.48, 0.1), n("speed", "Drift", 0, 1, 0.05)],
    frag: `vec4 fxMain(vec2 uv){vec2 p=uv*vec2(uResolution.x/uResolution.y,1.)*u_scale+uTime*u_speed;vec2 f=abs(fract(p)-.5);float aa=1.5*u_scale/uResolution.y;float d=u_kind<.5?length(f):u_kind<1.5?f.x:min(f.x,f.y);float m=1.-smoothstep(u_width-aa,u_width+aa,d);return vec4(mix(u_colorA,u_colorB,m),1.);}`,
  },
];
