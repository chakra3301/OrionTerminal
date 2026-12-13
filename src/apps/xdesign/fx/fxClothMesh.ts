import type { FxLayer } from "./fxModel";
import type { FxProgram } from "./fxProgram";

export const CLOTH_MESH_VERSION = 4;

type ClothNode = { x: number; y: number; z: number; hx: number; hy: number };

/** The HTML player embeds this factory only for scenes with a mesh. Both
 * callers own the output texture and rebind their own framebuffer next. */
export function createFxClothMesh(
  gl: WebGL2RenderingContext, quad: WebGLVertexArrayObject | null, blank: WebGLTexture,
  Program: typeof FxProgram, grid: number,
) {
  const vertex = `#version 300 es
layout(location=0) in vec2 position;
layout(location=1) in vec3 normal;
uniform float grid;
out vec3 vNormal;
out vec2 vGrid;
void main(){
  int stride = int(grid) + 1;
  vGrid = vec2(gl_VertexID % stride, gl_VertexID / stride);
  vNormal = normal;
  gl_Position = vec4(position.x * 2. - 1., 1. - position.y * 2., 0., 1.);
}`;
  const fragment = `#version 300 es
precision highp float;
uniform float grid, mode, lighting, roughness;
uniform vec4 color;
uniform vec2 light;
uniform sampler2D media;
in vec3 vNormal;
in vec2 vGrid;
out vec4 result;
void main(){
  vec2 uv = vGrid / grid;
  vec2 d = max(fwidth(vGrid), vec2(1.e-5));
  vec2 edge = min(vGrid, grid - vGrid) / d;
  float alpha = smoothstep(0., .85, min(edge.x, edge.y));
  vec3 n = normalize(vNormal + vec3(0., 0., 1.e-6));
  if(mode > 2.5){
    result = vec4(n * .5 + .5, alpha);
  }else if(mode > 1.5){
    vec2 side = abs(fract(vGrid + .5) - .5) / d;
    float diagonal = vGrid.x + vGrid.y;
    float slash = abs(fract(diagonal + .5) - .5) / max(fwidth(diagonal), 1.e-5);
    float line = 1. - smoothstep(.04, .94, min(slash, min(side.x, side.y)));
    result = vec4(color.rgb, color.a * .82 * line);
  }else{
    vec4 base = mode < .5 ? texture(media, vec2(uv.x, 1. - uv.y)) : color;
    float lit = clamp(dot(n, normalize(vec3(light - .5, .85))), 0., 1.);
    float shade = 1. - lighting * (1. - lit) * .88;
    float shine = lighting * pow(lit, 8. + (1. - roughness) * 30.) * .24;
    result = vec4(mix(base.rgb * shade, vec3(1.), shine), base.a * alpha);
  }
}`;
  const vs = gl.createShader(gl.VERTEX_SHADER), fs = gl.createShader(gl.FRAGMENT_SHADER);
  const program = gl.createProgram(), vao = gl.createVertexArray();
  const vertices = gl.createBuffer(), indices = gl.createBuffer();
  type Surface = {
    framebuffer: WebGLFramebuffer; target: WebGLTexture; width: number; height: number;
    media?: WebGLTexture; asset?: TexImageSource; active: boolean;
  };
  const surfaces = new Map<string, Surface>();
  function forget(id: string) {
    const s = surfaces.get(id);
    if (!s) return;
    if (s.media) gl.deleteTexture(s.media);
    gl.deleteFramebuffer(s.framebuffer);
    surfaces.delete(id);
  }
  function dispose() {
    for (const id of surfaces.keys()) forget(id);
    gl.deleteProgram(program);
    gl.deleteBuffer(vertices);
    gl.deleteBuffer(indices);
    gl.deleteVertexArray(vao);
  }
  if (program && vs && fs) {
    gl.shaderSource(vs, vertex);
    gl.shaderSource(fs, fragment);
    gl.compileShader(vs);
    gl.compileShader(fs);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!program || !vs || !fs || !vao || !vertices || !indices || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose();
    return null;
  }
  const uniforms = new Program(gl, program);
  const stride = grid + 1;
  const data = new Float32Array(stride * stride * 5), order = new Uint16Array(grid * grid * 6);
  // Keep the old painter's order when a fold crosses another row.
  for (let y = grid - 1, j = 0; y >= 0; y--) for (let x = 0; x < grid; x++) {
    const i = y * stride + x;
    order[j++] = i; order[j++] = i + 1; order[j++] = i + stride;
    order[j++] = i + 1; order[j++] = i + stride + 1; order[j++] = i + stride;
  }
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, order, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8);
  gl.bindVertexArray(quad);

  function textureOptions() {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  function update(points: readonly ClothNode[]) {
    const centerY = (points[0]!.hy + points[points.length - 1]!.hy) * .5;
    for (let i = 0, k = 0; i < points.length; i++) {
      const q = points[i]!, x = i % stride, u = x / grid;
      const a = points[x ? i - 1 : i]!, b = points[x < grid ? i + 1 : i]!;
      const c = points[i >= stride ? i - stride : i]!, d = points[i + stride] ?? q;
      const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
      const vx = d.x - c.x, vy = d.y - c.y, vz = d.z - c.z;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.max(1e-8, Math.sqrt(nx * nx + ny * ny + nz * nz));
      data[k++] = q.x + (q.x - .5) * q.z * .3;
      data[k++] = q.y + (q.y - .5) * q.z * .3 + .02 + (q.hy - centerY) * .03 + u * (1 - u) * .072;
      data[k++] = nx / len; data[k++] = ny / len; data[k++] = nz / len;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
  }
  function draw(
    layer: FxLayer, target: WebGLTexture, asset: TexImageSource | undefined,
    width: number, height: number, rgba: (s: string) => number[] | null, advance: () => readonly ClothNode[],
  ) {
    const { id, params: p } = layer;
    let s = surfaces.get(id);
    gl.activeTexture(gl.TEXTURE0);
    if (!s || s.target !== target || s.width !== width || s.height !== height) {
      forget(id);
      const framebuffer = gl.createFramebuffer();
      if (!framebuffer) return false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.bindTexture(gl.TEXTURE_2D, target);
      textureOptions();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteFramebuffer(framebuffer);
        return false;
      }
      s = { target, framebuffer, width, height, active: true };
      surfaces.set(id, s);
    } else gl.bindFramebuffer(gl.FRAMEBUFFER, s.framebuffer);
    s.active = true;
    const mode = Number(p.mode ?? 1);
    if (mode === 0 && asset && s.asset !== asset) {
      const media = s.media ?? gl.createTexture();
      if (!media) return false;
      s.media = media;
      gl.bindTexture(gl.TEXTURE_2D, media);
      textureOptions();
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, asset); }
      finally { gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); }
      s.asset = asset;
    }
    // Don't advance the clock before the fallback path is ruled out.
    update(advance());
    gl.bindTexture(gl.TEXTURE_2D, s.media ?? blank);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(uniforms.program);
    uniforms.float("grid", grid);
    uniforms.float("mode", mode === 0 && !asset ? 1 : mode);
    uniforms.float("lighting", Number(p.lighting ?? .72));
    uniforms.float("roughness", Number(p.roughness ?? .5));
    const light = Array.isArray(p.lightPosition) ? p.lightPosition : [.275, -.75];
    uniforms.pair("light", Number(light[0]), Number(light[1]));
    uniforms.int("media", 0);
    if (uniforms.changed("color", p.color)) uniforms.vector("color", rgba(String(p.color)) ?? [.5, .5, .5, 1], 4);
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, order.length, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(quad);
    return true;
  }
  function prune() {
    for (const [id, s] of surfaces) {
      if (s.active) s.active = false;
      else forget(id);
    }
  }
  return { draw, forget, dispose, prune };
}
