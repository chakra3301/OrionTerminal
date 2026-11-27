import type { VeinFrame } from "./veins";

type Curve = {
  ia: number; ib: number; ax: number; ay: number; qx: number; qy: number;
  bx: number; by: number; len: number;
  at(u: number): [number, number];
};
type Random = (a: number, b: number) => number;
const STRIDE = 10;
const vertexSource = `#version 300 es
precision highp float;
layout(location=0) in vec2 position;
layout(location=1) in vec2 surface;
layout(location=2) in vec2 normal;
layout(location=3) in vec4 material;
uniform vec2 viewport;
out vec2 uv;
out vec2 side;
out vec4 body;
void main(){
  gl_Position=vec4(position/viewport*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
  uv=surface; side=normal; body=material;
}`;
const fragmentSource = `#version 300 es
precision highp float;
in vec2 uv;
in vec2 side;
in vec4 body;
uniform vec3 ink;
uniform vec3 cool;
uniform float dark;
out vec4 color;
float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
void main(){
  float width=body.x, alpha=body.y, seed=body.z, kind=body.w;
  if(kind>0.5){
    vec2 p=uv;
    float r=length(p);
    float aa=max(fwidth(r),.015);
    float mask=1.-smoothstep(1.-aa,1.,r);
    if(mask<.002) discard;
    float z=sqrt(max(0.,1.-r*r));
    vec3 n=normalize(vec3(p,z));
    float glint=pow(max(0.,dot(n,normalize(vec3(-.4,-.55,.8)))),48.);
    float rim=pow(r,6.);
    float caustic=exp(-pow((r-.79)*13.,2.))*(.4+.6*max(0.,p.y));
    vec3 tint=mix(cool,ink,.45);
    vec3 rgb=mix(ink*.7,tint*(.13+.45*rim+.55*caustic)+ink*glint,dark);
    float opacity=(.16+.48*rim+.55*glint+.25*caustic)*alpha*mask;
    color=vec4(rgb*opacity,opacity);
    return;
  }
  float v=uv.y;
  float aa=max(fwidth(v),.012);
  float mask=1.-smoothstep(1.-aa,1.,abs(v));
  if(mask<.002) discard;
  vec2 p=vec2(uv.x, v*width);
  float grain=noise(p*3.2+seed*87.);
  float tissue=noise(p*vec2(.23,.9)+seed*43.);
  float ridge=noise(p*vec2(.4,2.8)+seed*97.);
  float z=sqrt(max(.001,1.-v*v));
  vec3 n=normalize(vec3(side*v,z));
  n=normalize(n+vec3((grain-.5)*.06,(ridge-.5)*.08,0));
  vec3 light=normalize(vec3(-.45,-.65,.8));
  vec3 halfLight=normalize(light+vec3(0,0,1));
  float diffuse=max(0.,dot(n,light));
  float spec=pow(max(0.,dot(n,halfLight)),mix(28.,75.,grain));
  float fresnel=pow(1.-z,2.7);
  float streak=pow(ridge,5.)*.7;
  float pore=0., lip=0., cavityShade=0.;
  if(width>1.35){
    vec2 cell=(p+vec2(noise(p*.27+seed)*1.2,noise(p*.31+seed+9.)*.8))/vec2(5.3,3.3);
    vec2 id=floor(cell), local=fract(cell);
    vec2 centre=vec2(.25+.5*hash(id+seed),.25+.5*hash(id+seed+29.));
    vec2 delta=(local-centre)*vec2(1.,1.15+hash(id+seed+4.)*1.2);
    float d=length(delta);
    float size=.08+.22*hash(id+seed+53.);
    float visible=smoothstep(1.35,3.2,width);
    pore=(1.-smoothstep(size-.025,size+.035,d))*visible;
    lip=exp(-pow((d-size-.035)*22.,2.))*visible;
    cavityShade=lip*max(0.,dot(normalize(delta+vec2(.0001)),vec2(-.5,-.86)));
  }
  float roughness=.84+.16*grain;
  vec3 tint=mix(cool,ink,.22+.46*diffuse);
  vec3 rgb=tint*(.52+.5*diffuse)+ink*(spec*.95+fresnel*.48+lip*.55+streak*.13)-cool*cavityShade*.22;
  float opacity=(.38+.24*diffuse+spec*.4+fresnel*.2+lip*.15)*roughness;
  opacity*=mix(.85,1.15,tissue)*(1.-pore*.86)*mask*alpha;
  rgb=mix(ink*.55,rgb,dark);
  color=vec4(rgb*opacity,opacity);
}`;

type Renderer = {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  buffer: WebGLBuffer;
  vertices: Float32Array;
  uniforms: { viewport: WebGLUniformLocation | null; ink: WebGLUniformLocation | null; cool: WebGLUniformLocation | null; dark: WebGLUniformLocation | null };
};
const renderers = new WeakMap<CanvasRenderingContext2D, Renderer | null>();

function createRenderer(): Renderer | null {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true, depth: false, stencil: false });
  if (!gl) return null;
  const program = gl.createProgram();
  const buffer = gl.createBuffer();
  if (!program || !buffer) return null;
  const shaders: WebGLShader[] = [];
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { gl.deleteShader(shader); gl.deleteProgram(program); gl.deleteBuffer(buffer); return null; }
    shaders.push(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  for (const shader of shaders) gl.deleteShader(shader);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); gl.deleteBuffer(buffer); return null; }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const [location, size, offset] of [[0, 2, 0], [1, 2, 2], [2, 2, 4], [3, 4, 6]]) {
    gl.enableVertexAttribArray(location!);
    gl.vertexAttribPointer(location!, size!, gl.FLOAT, false, STRIDE * 4, offset! * 4);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return { canvas, gl, program, buffer, vertices: new Float32Array(STRIDE * 6 * 4096), uniforms: { viewport: gl.getUniformLocation(program, "viewport"), ink: gl.getUniformLocation(program, "ink"), cool: gl.getUniformLocation(program, "cool"), dark: gl.getUniformLocation(program, "dark") } };
}

/** A single shaded surface follows each real curve; the old 2D material remains the no-WebGL fallback. */
export function drawWetFibres(f: VeinFrame, curve: (f: VeinFrame, e: number) => Curve, random: Random): boolean {
  if (!renderers.has(f.ctx)) renderers.set(f.ctx, createRenderer());
  const renderer = renderers.get(f.ctx);
  if (!renderer || renderer.gl.isContextLost()) return false;
  const { canvas, gl, program, buffer, uniforms } = renderer;
  const w = f.cx * 2, h = f.cy * 2;
  if (w <= 0 || h <= 0) return false;
  if (canvas.width !== f.ctx.canvas.width || canvas.height !== f.ctx.canvas.height) {
    canvas.width = f.ctx.canvas.width; canvas.height = f.ctx.canvas.height;
  }
  const scale = Math.max(.65, Math.min(1.8, Math.pow(f.zoom ?? 1, .32)));
  const roots = new Float32Array(f.net.n);
  for (const node of f.nodes) roots[node.i] = node.root;
  let count = 0;
  const vertex = (...values: number[]) => {
    if (count + STRIDE > renderer.vertices.length) {
      const next = new Float32Array(renderer.vertices.length * 2); next.set(renderer.vertices); renderer.vertices = next;
    }
    renderer.vertices.set(values, count); count += STRIDE;
  };
  let dewBudget = 360;
  for (const vein of f.veins) {
    const c = curve(f, vein.e);
    if (c.len < 3) continue;
    const margin = Math.max(roots[c.ia]!, roots[c.ib]!) * 4 + 12;
    if (Math.max(c.ax, c.bx, c.qx) < -margin || Math.min(c.ax, c.bx, c.qx) > w + margin || Math.max(c.ay, c.by, c.qy) < -margin || Math.min(c.ay, c.by, c.qy) > h + margin) continue;
    const seed = random(c.ia * 19, c.ib * 43);
    const depth = Math.max(.35, Math.min(1.5, (f.proj[c.ia * 3 + 2]! + f.proj[c.ib * 3 + 2]!) / 2));
    const alpha = Math.min(1, vein.alpha) * (.48 + depth * .34);
    const rootA = roots[c.ia]!, rootB = roots[c.ib]!;
    const steps = Math.max(16, Math.min(80, Math.ceil(c.len / 5)));
    const at = (u: number) => {
      const [x, y] = c.at(u);
      const tx = (1 - u) * (c.qx - c.ax) + u * (c.bx - c.qx);
      const ty = (1 - u) * (c.qy - c.ay) + u * (c.by - c.qy);
      const len = Math.hypot(tx, ty) || 1;
      const root = rootA / Math.pow(1 + u * c.len / (24 * scale), 1.65) + rootB / Math.pow(1 + (1 - u) * c.len / (24 * scale), 1.65);
      const core = (1.05 + seed * .9) * (.65 + depth * .35) * scale;
      const radius = core * (.9 + .12 * Math.sin(u * 63 + seed * 12) + .06 * Math.sin(u * 153 + seed * 8)) + root * 1.05;
      return { x, y, nx: -ty / len, ny: tx / len, radius, u };
    };
    const edge = (p: ReturnType<typeof at>, side: number) => vertex(p.x + p.nx * p.radius * side, p.y + p.ny * p.radius * side, p.u * c.len / scale, side, p.nx, p.ny, p.radius / scale, alpha, seed, 0);
    let a = at(0);
    for (let i = 1; i <= steps; i++) {
      const b = at(.5 - .5 * Math.cos(Math.PI * i / steps));
      edge(a, -1); edge(a, 1); edge(b, -1); edge(b, -1); edge(a, 1); edge(b, 1);
      a = b;
    }
    const drops = Math.min(18, Math.floor(360 / Math.max(1, f.veins.length)), Math.floor(c.len / 16), dewBudget);
    dewBudget -= drops;
    for (let j = 0; j < drops; j++) {
      const p = at(.025 + random(vein.e * 59 + 31, j * 17 + 1) * .95);
      const r = (.38 + Math.pow(random(vein.e + 7, j), 2) * 1.6) * scale * depth;
      const offset = (random(vein.e * 7, j + 19) - .5) * p.radius * 1.4;
      const x = p.x + p.nx * offset, y = p.y + p.ny * offset;
      const shimmer = .9 + .1 * Math.sin(f.t * .65 * f.sway + seed * 6.28 + j * 2);
      for (const [dx, dy] of [[-1,-1],[1,-1],[-1,1],[-1,1],[1,-1],[1,1]]) vertex(x + dx! * r, y + dy! * r, dx!, dy!, 0, 0, r, alpha * shimmer, seed, 1);
    }
  }
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(program);
  gl.uniform2f(uniforms.viewport, w, h);
  const rgb = (s: string) => s.split(",").map(Number).map(n => n / 255);
  gl.uniform3fv(uniforms.ink, rgb(f.ink));
  gl.uniform3fv(uniforms.cool, rgb(f.cool ?? f.ink));
  gl.uniform1f(uniforms.dark, f.additive ? 1 : 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, renderer.vertices.subarray(0, count), gl.DYNAMIC_DRAW);
  gl.drawArrays(gl.TRIANGLES, 0, count / STRIDE);
  f.ctx.globalCompositeOperation = "source-over";
  f.ctx.drawImage(canvas, 0, 0, w, h);
  return true;
}
