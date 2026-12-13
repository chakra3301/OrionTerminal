import { CLOTH_MESH_VERSION, createFxClothMesh } from "./fxClothMesh";
import {fxWorkPixelBudget} from "./fxQuality";
import {sceneViewRect,fxRasterRects,FX_UNIT_RECT,type FxViewRect} from "./fxViewport";
import {customConfig} from "./fxCustom";
import {createFxSimulation, PATH_DRAW_RENDER_VERSION} from "./fxSimulation";
import { fxRuntime } from "./fxRuntime";
import { LIGHT_TRAIL_FLUID_VERSION, LIGHT_TRAIL_POINTER_RATE } from "./fxLightTrail";
import { createFxFluidWake } from "./fxFluidWake";
import { FAST_BLUR_RENDER_VERSION } from "./fxBlurRevisions";
/**
 * WebGL2 ping-pong compositor — the FX render engine. Each visible layer is
 * one fullscreen pass: it reads the accumulated stack below (`uTex`), writes
 * into the other framebuffer, then the roles swap. The final texture is
 * blitted to the canvas. Programs are compiled once per effect id and
 * cached; a failed compile marks the effect broken (skipped) instead of
 * being retried every frame.
 *
 * Deliberately raw WebGL2, no three.js — keeps the future embed runtime
 * tiny (Unicorn's is ~29kb) and three quarantined to the Characters chunk.
 */

import { FxProgram } from "./fxProgram";
import {
  buildFragment,
  hexToVec3,
  uniformName,
  blendIndex,
  isUniformParam,
  fnv1a,
  customCodeOf,
  FX_CUSTOM_ID,
  FX_VERTEX_SRC,
  FX_COMPOSITE_FRAG,
  type FxLayer,
  type FxScene,
  type FxParamValue,
} from "./fxModel";
import { compositionPlan, layerPlacement, worldPlacement, type FxCompositionNode } from "./fxComposition";
import { affine, type FxAffine } from "./fxAffine";
import { fxLayerEffect, fxEffect } from "./fxRegistry";
import { log } from "@/lib/log";
import {createFxHistory} from "./fxHistory";

export type FxFrame = {
  /** Scene time in seconds (frozen while paused). */
  time: number;
  /** Smoothed pointer in uv space (0..1, y up). */
  mouse: [number, number];
  /** Unfiltered pointer for layers that apply their own response. */
  pointerTarget?: [number, number];
  /** Pointer tracked through the frame edges. Null until the first pointer event. */
  windowPointer?: [number, number] | null;
  pathPointer?: [number, number] | null;
  /** Normalized pointer speed 0..1 (0 when absent, e.g. snapshots). */
  mouseSpeed?: number;
  /** Live mic loudness 0..1 (0 when mic off / snapshots). */
  audio?: number;
  delta?:number;
  fluid?: {
    pointer?: [number, number];
    layerId?: string;
    bursts?: ReadonlyMap<string, number>;
    hold?: boolean;
  };
};

type ProgramEntry = FxProgram | null; // null = compile failed, do not retry
const IDENTITY_UV = [1,0,0,0,1,0,0,0,1];

type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer };

const COPY_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uCrop;
in vec2 vUv;
out vec4 fragColor;
void main() { fragColor = texture(uTex, uCrop.xy+vUv*uCrop.zw); }
`;

function compile(
  gl: WebGL2RenderingContext,
  type: number,
  src: string,
): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    log.warn("fx shader compile failed", gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function link(
  gl: WebGL2RenderingContext,
  frag: string,
  vertex=FX_VERTEX_SRC,
): WebGLProgram | null {
  const vs = compile(gl, gl.VERTEX_SHADER, vertex);
  const fs = compile(gl, gl.FRAGMENT_SHADER, frag);
  if (!vs || !fs) { if(vs)gl.deleteShader(vs);if(fs)gl.deleteShader(fs);return null; }
  const prog = gl.createProgram();
  if (!prog) {gl.deleteShader(vs);gl.deleteShader(fs);return null;}
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    log.warn("fx program link failed", gl.getProgramInfoLog(prog));
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

export type FxOverrideMap = Map<string, Record<string, FxParamValue>>;

export type FxCompositor = {
  /** Render one frame at the given internal resolution (scene px × dpi).
   * `overrides` (layer id → param key → value) wins over stored params —
   * used by interactivity bindings and the timeline. Returns the number of
   * shader passes drawn (layers + final blit). */
  render: (
    scene: FxScene,
    frame: FxFrame,
    pixelW: number,
    pixelH: number,
    overrides?: FxOverrideMap,
  ) => number;
  /** Upload / refresh the rasterized texture for a source layer. */
  updateSource: (layerId: string, src: TexImageSource) => void;
  /** Free a source layer's texture (layer deleted). */
  dropSource: (layerId: string) => void;
  dispose: () => void;
};

// ── Shader validation (custom GLSL editor) ────────────────────────

let validateGl: WebGL2RenderingContext | null | undefined;

/** Compile a custom fxMain body against the real wrapper. Returns the
 * compiler info log on failure, null when it compiles clean. Uses a
 * dedicated hidden context so validation never touches a live scene. */
export function validateFxShader(body: string, extra?:{controls:import("./fxModel").FxParamSpec[];vertex?:string}): string | null {
  if (validateGl === undefined) {
    validateGl = document.createElement("canvas").getContext("webgl2");
  }
  const vgl = validateGl;
  if (!vgl || vgl.isContextLost()) return "WebGL2 shader validation is unavailable; shader was not validated";
  const base=fxEffect(FX_CUSTOM_ID);
  const spec=base&&extra?{...base,params:[...base.params,...extra.controls]}:base;
  if (!spec) return null;
  if (!body.includes("fxMain")) {
    return "shader must define: vec4 fxMain(vec2 uv)";
  }
  const sh = vgl.createShader(vgl.FRAGMENT_SHADER);
  if (!sh) return "couldn't create shader";
  vgl.shaderSource(sh, buildFragment(spec, body));
  vgl.compileShader(sh);
  const ok = vgl.getShaderParameter(sh, vgl.COMPILE_STATUS) as boolean;
  const log0 = ok ? null : vgl.getShaderInfoLog(sh) || "unknown compile error";
  vgl.deleteShader(sh);
  if(log0)return log0;
  if(extra?.vertex){const vs=vgl.createShader(vgl.VERTEX_SHADER)!;vgl.shaderSource(vs,extra.vertex);vgl.compileShader(vs);const error=vgl.getShaderParameter(vs,vgl.COMPILE_STATUS)?null:vgl.getShaderInfoLog(vs);vgl.deleteShader(vs);if(error)return error;const p=link(vgl,buildFragment(spec,body),extra.vertex);if(!p)return "Vertex and fragment interfaces do not link.";vgl.deleteProgram(p);}
  return null;
}

export function createCompositor(
  canvas: HTMLCanvasElement,
  opts?: { preserveDrawingBuffer?: boolean },
): FxCompositor | null {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: opts?.preserveDrawingBuffer ?? false,
  });
  if (!gl) {
    log.warn("fx: WebGL2 unavailable");
    return null;
  }

  // Fullscreen triangle — covers the viewport with a single primitive.
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const programs = new Map<string, ProgramEntry>();
  // Constant for this context. A restored context constructs a new compositor.
  const textureLimit = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  const history=createFxHistory(gl);
  const fluidWake = createFxFluidWake(gl);
  const fluidSimulation = createFxFluidWake(gl, true, fxRuntime.rgba);
  const simulation=createFxSimulation();
  let clothMesh: ReturnType<typeof createFxClothMesh> | undefined;
  const sourceAssets=new Map<string,TexImageSource>();
  const sourceRects=new Map<string,FxViewRect>();
  let trackingTarget:Target|null=null;
  const pointerPhysics=fxRuntime.pointer();let previousFrameTime=0;
  const customTargets=new Map<string,{target:Target;w:number;h:number}>();
  const usedCustom=new Set<string>();
  let copyEntry: ProgramEntry = null;
  let compositeEntry: ProgramEntry = null;

  // Rasterized source-layer textures (uSrc), keyed by layer id. A 1×1
  // transparent placeholder keeps passes valid while rasterization is
  // in flight.
  const sourceTex = new Map<string, WebGLTexture>();
  const placeholderTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, placeholderTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  function updateSource(layerId: string, src: TexImageSource): void {sourceAssets.set(layerId,src);sourceRects.set(layerId,fxRasterRects.get(src as object)??FX_UNIT_RECT);uploadSource(layerId,src);}
  const uploadSize = new Map<string, [number, number]>();
  function uploadSource(layerId: string, src: TexImageSource): void {
    clothMesh?.forget(layerId);
    let tex = sourceTex.get(layerId);
    if (!tex) {
      const t = gl!.createTexture();
      if (!t) return;
      tex = t;
      sourceTex.set(layerId, tex);
      gl!.bindTexture(gl!.TEXTURE_2D, tex);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
      gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    } else gl!.bindTexture(gl!.TEXTURE_2D, tex);
    // Reuse storage for video and CPU simulations. Other source types may
    // expose display dimensions different from the uploaded pixel dimensions.
    const last = uploadSize.get(layerId);
    gl!.pixelStorei(gl!.UNPACK_FLIP_Y_WEBGL, true);
    try {
      if (src instanceof HTMLCanvasElement && last && last[0] === src.width && last[1] === src.height) {
        gl!.texSubImage2D(gl!.TEXTURE_2D, 0, 0, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, src);
      } else {
        gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, gl!.RGBA, gl!.UNSIGNED_BYTE, src);
        if (src instanceof HTMLCanvasElement) uploadSize.set(layerId, [src.width, src.height]);
        else uploadSize.delete(layerId);
      }
    } finally { gl!.pixelStorei(gl!.UNPACK_FLIP_Y_WEBGL, false); }
  }

  function dropSource(layerId: string): void {
    clothMesh?.forget(layerId);
    sourceAssets.delete(layerId);sourceRects.delete(layerId);uploadSize.delete(layerId);
    const tex = sourceTex.get(layerId);
    if (tex) {
      gl!.deleteTexture(tex);
      sourceTex.delete(layerId);
    }
  }

  /** Program cache key — custom layers key by code hash so edits recompile
   * while unchanged code hits the cache. Stale custom entries are dropped
   * whenever the cache grows past a small bound. */
  function programKeyFor(layer: FxLayer): string {
    return layer.effectId === FX_CUSTOM_ID
      ? `${FX_CUSTOM_ID}:${fnv1a(customCodeOf(layer)+String(layer.params.shaderConfig)+String(layer.params.$vertex))}`
      : layer.effectId;
  }

  function programFor(layer: FxLayer): ProgramEntry {
    const key = programKeyFor(layer);
    if (programs.has(key)) return programs.get(key)!;
    if (programs.size > 96) {
      for (const [k, e] of programs) {
        if (!k.startsWith(`${FX_CUSTOM_ID}:`)) continue;
        if (e) gl!.deleteProgram(e.program);
        programs.delete(k);
      }
    }
    const spec = fxLayerEffect(layer);
    const body =
      layer.effectId === FX_CUSTOM_ID ? customCodeOf(layer) : undefined;
    const prog = spec ? link(gl!, buildFragment(spec, body),String(layer.params.$vertex||FX_VERTEX_SRC)) : null;
    const entry: ProgramEntry = prog
      ? new FxProgram(gl!, prog)
      : null;
    programs.set(key, entry);
    return entry;
  }

  // Ping-pong render targets, lazily (re)created when the internal
  // resolution changes.
  let targets: [Target, Target] | null = null;
  const isolationPool: [Target, Target][] = [];
  let targetW = 0;
  let targetH = 0;

  function makeTarget(w: number, h: number): Target | null {
    const tex = gl!.createTexture();
    const fbo = gl!.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl!.deleteTexture(tex);
      if (fbo) gl!.deleteFramebuffer(fbo);
      return null;
    }
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, w, h, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fbo);
    gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, tex, 0);
    if (gl!.checkFramebufferStatus(gl!.FRAMEBUFFER) !== gl!.FRAMEBUFFER_COMPLETE) {
      gl!.deleteTexture(tex);
      gl!.deleteFramebuffer(fbo);
      return null;
    }
    return { tex, fbo };
  }

  function ensureTargets(w: number, h: number): boolean {
    if (targets && targetW === w && targetH === h) return true;
    disposeTargets();
    const a = makeTarget(w, h);
    const b = makeTarget(w, h);
    if (!a || !b) {
      for (const t of [a, b]) if (t) { gl!.deleteTexture(t.tex); gl!.deleteFramebuffer(t.fbo); }
      return false;
    }
    targets = [a, b];
    targetW = w;
    targetH = h;
    return true;
  }

  function disposeTargets(): void {
    if (!targets) return;
    for (const t of [...targets, ...isolationPool.flat()]) {
      gl!.deleteTexture(t.tex);
      gl!.deleteFramebuffer(t.fbo);
    }
    targets = null;
    isolationPool.length = 0;
  }

  function render(
    scene: FxScene,
    frame: FxFrame,
    pixelW: number,
    pixelH: number,
    overrides?: FxOverrideMap,
  ): number {
    const outW=Math.max(1,Math.round(pixelW)),outH=Math.max(1,Math.round(pixelH));
    const resolvedLayers = !overrides?.size ? scene.layers : scene.layers.map(layer => {
      const values = overrides.get(layer.id);
      if (!values) return layer;
      const opacity = typeof values.$opacity === "number" ? Math.max(0, Math.min(1, values.$opacity)) : layer.opacity;
      return { ...layer, opacity, params: { ...layer.params, ...values } };
    });
    const rect = sceneViewRect(resolvedLayers === scene.layers ? scene : { ...scene, layers: resolvedLayers });
    const quality = Math.min(1, textureLimit / Math.max(outW * rect[2], outH * rect[3]),
      Math.sqrt(fxWorkPixelBudget(scene) / (outW * outH * rect[2] * rect[3])));
    const w = Math.max(1, Math.round(outW*rect[2]*quality)),h = Math.max(1, Math.round(outH*rect[3]*quality));
    if (canvas.width !== outW) canvas.width = outW;
    if (canvas.height !== outH) canvas.height = outH;
    if (!ensureTargets(w, h)) return 0;
    let passes = 0;usedCustom.clear();

    gl!.bindVertexArray(vao);
    gl!.viewport(0, 0, w, h);
    gl!.disable(gl!.BLEND);
    gl!.disable(gl!.DEPTH_TEST);

    // Seed the ping texture with the scene background.
    let ping: 0 | 1 = 0;
    const [bgR, bgG, bgB] = hexToVec3(scene.background);
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, targets![ping].fbo);
    gl!.clearColor(bgR, bgG, bgB, 1);
    gl!.clear(gl!.COLOR_BUFFER_BIT);

    const aspect=scene.width/scene.height;
    const frameDelta=frame.delta??Math.max(0,Math.min(.1,frame.time-previousFrameTime));previousFrameTime=frame.time;
    const plan = compositionPlan(resolvedLayers);
    let usedDepth=0;
    function pairAt(depth:number): [Target,Target] | null {
      usedDepth=Math.max(usedDepth,depth+1);
      if(isolationPool[depth])return isolationPool[depth]!;
      const a=makeTarget(w,h),b=makeTarget(w,h);
      if(a&&b)return isolationPool[depth]=[a,b];
      for(const t of [a,b])if(t){gl!.deleteTexture(t.tex);gl!.deleteFramebuffer(t.fbo);}
      return null;
    }
    function maskMatrix(layer:FxLayer, world:FxAffine): number[] {
      if (!layer.maskLayerId) return IDENTITY_UV;
      return affine.uv(affine.multiply(affine.inverse(worldPlacement(resolvedLayers,layer.maskLayerId,aspect)),world));
    }
    const fluidLayers = new Set<string>();
    const simulationLayers = new Set<string>();
    function drawLayer(layer: FxLayer, input: Target, output: Target, isolatedPass: boolean, deferComposite = false, world:FxAffine=affine.identity(),renderW=w,renderH=h,internal=false): boolean {
      const config=layer.effectId===FX_CUSTOM_ID&&!internal?customConfig(layer):null;
      if(config?.passes.length){
        let read=input;
        for(const [i,pass] of config.passes.entries()){
          const key=`${layer.id}:pass:${i}`,pw=Math.max(1,Math.round(w*pass.resolution)),ph=Math.max(1,Math.round(h*pass.resolution));usedCustom.add(key);let saved=customTargets.get(key);
          if(saved&&(saved.w!==pw||saved.h!==ph)){gl!.deleteTexture(saved.target.tex);gl!.deleteFramebuffer(saved.target.fbo);customTargets.delete(key);saved=undefined;}
          if(!saved){const target=makeTarget(pw,ph);if(!target)return false;saved={target,w:pw,h:ph};customTargets.set(key,saved);}
          const sub:FxLayer={...layer,id:key,opacity:1,blend:"normal",maskLayerId:undefined,params:{...layer.params,code:pass.code,shaderConfig:JSON.stringify({controls:config.controls}),$vertex:pass.vertex,$previousFrame:pass.previousFrame?1:0,$sourceLayer:layer.id}};
          if(!drawLayer(sub,read,saved.target,true,true,world,pw,ph,true))return false;read=saved.target;
        }
        gl!.viewport(0,0,w,h);return composite({...layer,opacity:deferComposite?1:layer.opacity,blend:deferComposite?"normal":layer.blend,maskLayerId:deferComposite?undefined:layer.maskLayerId},input,read,output,affine.identity(),world);
      }
      const entry = programFor(layer), spec = fxLayerEffect(layer);
      if (!entry || !spec) return false;
      const trailVersion = spec.id === "lightTrail" ? Number(layer.params.renderVersion) : 0;
      const trailFollowRate = trailVersion >= 9 ? LIGHT_TRAIL_POINTER_RATE : 0;
      const surfaceWake = spec.id === "fluidParallaxGlitch" && Number(layer.params.flowStyle) === 3;
      const fastBlur = spec.id === "fastBlur" && Number(layer.params.renderVersion) >= FAST_BLUR_RENDER_VERSION;
      const target = surfaceWake || trailFollowRate ? frame.pointerTarget ?? frame.mouse : frame.mouse;
      const momentum = Number(layer.params.momentum) || 0;
      const spring = Number(layer.params.spring) || 0;
      const windowTarget = frame.windowPointer === undefined ? frame.pointerTarget ?? frame.mouse : frame.windowPointer;
      const outside = fxRuntime.tracksOutsideCanvas(layer.effectId, layer.params);
      const pointer = fastBlur ? pointerPhysics.fastBlur(layer.id, windowTarget, frameDelta, momentum, spring)
        : outside ? pointerPhysics.outsideCanvas(layer.id, windowTarget, frameDelta, momentum, spring)
          : surfaceWake ? pointerPhysics.surfaceWake(layer.id, target, frameDelta, momentum, spring)
          : pointerPhysics.tick(layer.id, target, frameDelta, momentum, spring, trailFollowRate);
      if(spec.simulation){
        let tracking:ImageData|undefined;
        if(spec.simulation==="blobTracking"){
          trackingTarget??=makeTarget(128,128);
          if(!copyEntry){const p=link(gl!,COPY_FRAG);copyEntry=p?new FxProgram(gl!, p):null;}
          if(trackingTarget&&copyEntry){gl!.bindFramebuffer(gl!.FRAMEBUFFER,trackingTarget.fbo);gl!.viewport(0,0,128,128);gl!.useProgram(copyEntry.program);gl!.activeTexture(gl!.TEXTURE0);gl!.bindTexture(gl!.TEXTURE_2D,input.tex);copyEntry.int("uTex", 0);copyEntry.vector("uCrop", [0,0,1,1], 4);gl!.drawArrays(gl!.TRIANGLES,0,3);const pixels=new Uint8Array(128*128*4);gl!.readPixels(0,0,128,128,gl!.RGBA,gl!.UNSIGNED_BYTE,pixels);tracking=new ImageData(new Uint8ClampedArray(pixels.buffer),128,128);passes++;}
        }
        let pathPointer: [number, number] | null | undefined;
        let simulationLayer=layer;
        if(spec.simulation === "pathDraw" && Number(layer.params.renderVersion) >= PATH_DRAW_RENDER_VERSION){
          const params=overrides?.get(layer.id);
          if(params)simulationLayer={...layer,params:{...layer.params,...params}};
          pathPointer = null;
          const rawPathPointer=frame.pathPointer === undefined ? frame.pointerTarget ?? frame.mouse : frame.pathPointer;
          if(rawPathPointer){
            const [u, v] = rawPathPointer;
            if(u >= 0 && u <= 1 && v >= 0 && v <= 1){
              const [x, y] = affine.point(affine.inverse(world), rect[0] + u * rect[2], 1 - (rect[1] + v * rect[3]));
              if(x >= 0 && x <= 1 && y >= 0 && y <= 1)pathPointer = [x, 1 - y];
            }
          }
        }
        const asset = sourceAssets.get(layer.id);
        let drawn = false;
        if (spec.simulation === "cloth" && Number(layer.params.renderVersion) >= CLOTH_MESH_VERSION) {
          if (clothMesh === undefined) clothMesh = createFxClothMesh(gl!, vao, placeholderTex!, FxProgram, simulation.grid);
          if (clothMesh) {
            const output = sourceTex.get(layer.id) ?? gl!.createTexture();
            if (output) {
              sourceTex.set(layer.id, output);
              uploadSize.delete(layer.id);
              drawn = clothMesh.draw(layer, output, asset, w, h, fxRuntime.rgba,
                () => simulation.step(layer, frame.time, pointer as [number,number], frameDelta).cloth);
            }
          }
        }
        if (drawn) passes++;
        else {
          const raster = simulation.render(simulationLayer, frame.time, pointer as [number,number], frameDelta, w, h, asset, tracking, pathPointer);
          uploadSource(layer.id, raster);
        }
      }
      const trailMomentum=trailVersion>=5;
      const previous=spec.temporal?history.prepare(layer.id,spec.temporal,frame.time,pointer,layer.params,spec.temporal==="water"?outW:renderW,spec.temporal==="water"?outH:renderH,trailMomentum):null;
      let dye: WebGLTexture | null = null;
      if (trailVersion >= LIGHT_TRAIL_FLUID_VERSION && previous) {
        fluidLayers.add(layer.id);
        dye = fluidWake.prepare(layer.id, frame.time, previous.delta, pointer, previous.previousMouse,
          layer.params, (renderW * rect[3]) / (renderH * rect[2]));
      }
      const isFluid = spec.id === "fluidSimulation";
      let fluid: ReturnType<typeof fluidSimulation.prepareSimulation> = null;
      if (isFluid) {
        simulationLayers.add(layer.id);
        const input = frame.fluid;
        let at: [number, number] | null = null;
        if (input?.pointer && (!input.layerId || input.layerId === layer.id)) {
          const [x, y] = affine.point(affine.inverse(world), rect[0] + input.pointer[0] * rect[2],
            1 - (rect[1] + input.pointer[1] * rect[3]));
          if (x >= 0 && x <= 1 && y >= 0 && y <= 1) at = [x, 1 - y];
        }
        const params = { ...layer.params, ...overrides?.get(layer.id) };
        fluid = fluidSimulation.prepareSimulation(layer.id, frame.time, at, input?.bursts?.get(layer.id) ?? 0,
          params, (renderW * rect[3]) / (renderH * rect[2]), input?.hold);
      }
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, output.fbo);
      gl!.viewport(0,0,renderW,renderH);
      gl!.useProgram(entry.program);
      gl!.activeTexture(gl!.TEXTURE3);gl!.bindTexture(gl!.TEXTURE_2D,previous?.texture??placeholderTex);entry.int("uHistory", 3);
      entry.float("uDeltaTime", previous?.delta??0);entry.vector("uPreviousMouse", previous?.previousMouse??frame.mouse, 2);
      if(trailMomentum&&previous){entry.vector("uHistoryMotion", previous.motion, 3);entry.vector("uHistoryTrail", previous.trail, 2);}
      if (trailVersion >= LIGHT_TRAIL_FLUID_VERSION) {
        gl!.activeTexture(gl!.TEXTURE4);
        gl!.bindTexture(gl!.TEXTURE_2D, dye ?? placeholderTex);
        entry.int("uFluidWake", 4);
        entry.float("uHasFluidWake", dye ? 1 : 0);
      }
      if (isFluid) {
        gl!.activeTexture(gl!.TEXTURE4);
        gl!.bindTexture(gl!.TEXTURE_2D, fluid?.dye ?? placeholderTex);
        entry.int("uFluidDye", 4);
        gl!.activeTexture(gl!.TEXTURE5);
        gl!.bindTexture(gl!.TEXTURE_2D, fluid?.lighting ?? placeholderTex);
        entry.int("uFluidLighting", 5);
        entry.float("uFluidReady", fluid ? 1 : 0);
      }
      gl!.activeTexture(gl!.TEXTURE0);
      gl!.bindTexture(gl!.TEXTURE_2D, input.tex);
      const mipmapped=spec.mipmappedInput&&Number(layer.params.renderVersion??1)>1.5;
      if(mipmapped){gl!.generateMipmap(gl!.TEXTURE_2D);gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_MIN_FILTER,gl!.LINEAR_MIPMAP_LINEAR);}
      entry.int("uTex", 0);
      if (spec.source) {
        gl!.activeTexture(gl!.TEXTURE1);
        gl!.bindTexture(gl!.TEXTURE_2D, sourceTex.get(String(layer.params.$sourceLayer||layer.id)) ?? placeholderTex);
        entry.int("uSrc", 1);
        gl!.activeTexture(gl!.TEXTURE0);
      }
      const maskTex = !deferComposite && layer.maskLayerId
        ? sourceTex.get(layer.maskLayerId)
        : undefined;
      gl!.activeTexture(gl!.TEXTURE2);
      gl!.bindTexture(gl!.TEXTURE_2D, maskTex ?? placeholderTex);
      entry.int("uMask", 2);
      entry.float("uHasMask", maskTex ? 1 : 0);
      entry.float("uMaskInvert", layer.maskInvert ? 1 : 0);
      entry.vector("uMaskTransform", maskMatrix(layer,world), 9);
      entry.float("uIsolated", isolatedPass ? 1 : 0);
      if(spec.id==="strip3d" || spec.id==="sdf2d" || spec.id==="shape3d")entry.vector("uSceneBackdrop", [bgR,bgG,bgB], 3);
      if(spec.id==="reveal")entry.vector("uRevealBackdrop", [bgR,bgG,bgB], 3);
      entry.vector("uSourceTransform", IDENTITY_UV, 9);
      gl!.activeTexture(gl!.TEXTURE0);
      entry.pair("uResolution", renderW/rect[2], renderH/rect[3]);
      entry.vector("uViewRect", rect, 4);entry.vector("uSrcRect", sourceRects.get(String(layer.params.$sourceLayer||layer.id))??FX_UNIT_RECT, 4);entry.vector("uMaskRect", sourceRects.get(layer.maskLayerId??"")??FX_UNIT_RECT, 4);entry.vector("uHistoryRect", spec.temporal==="water"?FX_UNIT_RECT:rect, 4);
      entry.pair("uSceneResolution", scene.width, scene.height);
      entry.float("uTime", frame.time);
      entry.pair("uMouse", pointer[0]!,pointer[1]!);
      entry.float("uMouseSpeed", frame.mouseSpeed ?? 0);
      entry.float("uAudio", frame.audio ?? 0);
      entry.float("uOpacity", deferComposite ? 1 : Math.min(1, Math.max(0, layer.opacity)));
      entry.float("uBlend", deferComposite ? 0 : blendIndex(layer.blend));
      const over = overrides?.get(layer.id);
      for (const p of spec.params) {
        if (!isUniformParam(p)) continue;
        const v = over?.[p.key] ?? layer.params[p.key] ?? p.default;
        const name = uniformName(p.key);
        if (p.type === "gradient") {
          if (!entry.changed(name, v)) continue;
          const g = fxRuntime.gradient(v);
          entry.vector(name+"Colors[0]", g.colors, 4);
          entry.vector(name+"Offsets[0]", g.offsets, 1);
          entry.int(name+"Count", g.count);
        } else if (p.type === "color") {
          if (!entry.changed(name, v)) continue;
          entry.vector(name, hexToVec3(String(v)), 3);
          entry.float(name+"Alpha", fxRuntime.rgba(String(v))?.[3] ?? 1);
        } else if (p.type === "vector") {
          const values = Array.isArray(v) ? v : p.default;
          entry.vector(name, values, p.default.length === 2 ? 2 : p.default.length === 3 ? 3 : 4);
        } else {
          entry.float(name, typeof v === "number" ? v : Number(v) || 0);
        }
      }
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      if(mipmapped)gl!.texParameteri(gl!.TEXTURE_2D,gl!.TEXTURE_MIN_FILTER,gl!.LINEAR);
      if(spec.temporal==="feedback")history.capture(layer.id,output.fbo);
      passes++;
      return true;
    }
    function composite(layer:FxLayer, input:Target, source:Target, output:Target, placement:FxAffine, world:FxAffine): boolean {
      if (!compositeEntry) {
        const p=link(gl!,FX_COMPOSITE_FRAG);
        compositeEntry=p?new FxProgram(gl!, p):null;
      }
      if(!compositeEntry)return false;
      const e=compositeEntry;
      gl!.bindFramebuffer(gl!.FRAMEBUFFER,output.fbo);gl!.useProgram(e.program);
      for(const [unit,name,tex] of [[0,"uTex",input.tex],[1,"uSrc",source.tex],[2,"uMask",sourceTex.get(layer.maskLayerId ?? "") ?? placeholderTex]] as const){
        gl!.activeTexture(gl!.TEXTURE0+unit);gl!.bindTexture(gl!.TEXTURE_2D,tex);e.int(name, unit);
      }
      gl!.viewport(0,0,w,h);e.vector("uViewRect", rect, 4);e.vector("uMaskRect", sourceRects.get(layer.maskLayerId??"")??FX_UNIT_RECT, 4);
      e.float("uOpacity", layer.opacity);
      e.float("uBlend", blendIndex(layer.blend));
      e.float("uHasMask", sourceTex.has(layer.maskLayerId ?? "")?1:0);
      e.float("uMaskInvert", layer.maskInvert?1:0);
      e.vector("uPlacement", affine.uv(affine.inverse(placement)), 9);
      e.vector("uMaskTransform", maskMatrix(layer,world), 9);
      const p={...layer.params,...overrides?.get(layer.id)};
      e.float("uClip", layer.effectId==="group" && p.clip?1:0);
      const x=Number(p.originX ?? .5),y=Number(p.originY ?? .5),cw=Number(p.width ?? 1)/2,ch=Number(p.height ?? 1)/2;
      e.vector("uClipRect", [x-cw,y-ch,x+cw,y+ch], 4);
      gl!.drawArrays(gl!.TRIANGLES,0,3);passes++;return true;
    }
    function renderNodes(nodes:FxCompositionNode[], pair:[Target,Target], world:FxAffine, depth:number, isLocal:boolean): 0|1 {
      let p:0|1=0;
      for(const {layer,effects,children} of nodes){
        if(layer.hidden || layer.opacity<=0)continue;
        const resolved=layer;
        const placement=layerPlacement(resolved,aspect), nodeWorld=affine.multiply(world,placement);
        const active=effects.filter(e=>!e.hidden && e.opacity>0);
        const q=(1-p) as 0|1;
        const isolatedHistory=fxLayerEffect(resolved)?.isolatedHistory&&Number(resolved.params.renderVersion??1)>1.5;
        if(layer.effectId!=="group" && !active.length && !layer.placement && !isolatedHistory){
          if(drawLayer(layer,pair[p],pair[q],isLocal,false,world))p=q;
          continue;
        }
        const localPair=pairAt(depth);if(!localPair)continue;
        gl!.bindFramebuffer(gl!.FRAMEBUFFER,localPair[0].fbo);gl!.clearColor(0,0,0,0);gl!.clear(gl!.COLOR_BUFFER_BIT);
        let local:0|1=0;
        if(layer.effectId==="group")local=renderNodes(children,localPair,nodeWorld,depth+1,true);
        else {if(!drawLayer(layer,localPair[0],localPair[1],true,true,nodeWorld))continue;local=1;}
        for(const effect of active){const next=(1-local) as 0|1;if(drawLayer(effect,localPair[local],localPair[next],true,false,nodeWorld))local=next;}
        if(composite(layer,pair[p],localPair[local],pair[q],placement,world))p=q;
      }
      return p;
    }
    ping=renderNodes(plan,targets!,affine.identity(),0,false);
    history.prune([...resolvedLayers.filter(l=>!!fxLayerEffect(l)?.temporal).map(l=>l.id),...usedCustom]);
    fluidWake.prune(fluidLayers);
    fluidSimulation.prune(simulationLayers);
    clothMesh?.prune();
    pointerPhysics.prune([...resolvedLayers.map(l=>l.id),...usedCustom]);
    for(const [key,saved] of customTargets)if(!usedCustom.has(key)){gl!.deleteTexture(saved.target.tex);gl!.deleteFramebuffer(saved.target.fbo);customTargets.delete(key);}
    simulation.prune(resolvedLayers.filter(l=>!!fxLayerEffect(l)?.simulation).map(l=>l.id));
    while(isolationPool.length>usedDepth)for(const t of isolationPool.pop()!){gl!.deleteTexture(t.tex);gl!.deleteFramebuffer(t.fbo);}

    // Blit the final texture to the canvas.
    if (!copyEntry) {
      const prog = link(gl!, COPY_FRAG);
      copyEntry = prog ? new FxProgram(gl!, prog) : null;
      if (!copyEntry) return passes;
    }
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    gl!.viewport(0, 0, outW, outH);
    gl!.useProgram(copyEntry.program);
    gl!.activeTexture(gl!.TEXTURE0);
    gl!.bindTexture(gl!.TEXTURE_2D, targets![ping].tex);
    copyEntry.int("uTex", 0);
    copyEntry.vector("uCrop", [-rect[0]/rect[2],-rect[1]/rect[3],1/rect[2],1/rect[3]], 4);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    return passes + 1;
  }

  function dispose(): void {
    fluidWake.dispose();
    fluidSimulation.dispose();
    clothMesh?.dispose();
    history.dispose();simulation.dispose();sourceAssets.clear();sourceRects.clear();if(trackingTarget){gl!.deleteTexture(trackingTarget.tex);gl!.deleteFramebuffer(trackingTarget.fbo);trackingTarget=null;}
    disposeTargets();
    for(const saved of customTargets.values()){gl!.deleteTexture(saved.target.tex);gl!.deleteFramebuffer(saved.target.fbo);}customTargets.clear();
    for (const entry of programs.values()) {
      if (entry) gl!.deleteProgram(entry.program);
    }
    programs.clear();
    for (const tex of sourceTex.values()) gl!.deleteTexture(tex);
    sourceTex.clear();uploadSize.clear();
    if (placeholderTex) gl!.deleteTexture(placeholderTex);
    if (copyEntry) gl!.deleteProgram(copyEntry.program);
    copyEntry = null;
    if (compositeEntry) gl!.deleteProgram(compositeEntry.program);
    compositeEntry = null;
    gl!.deleteBuffer(vbo);
    gl!.deleteVertexArray(vao);
  }

  return { render, updateSource, dropSource, dispose };
}
