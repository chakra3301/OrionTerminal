import { CLOTH_MESH_VERSION, createFxClothMesh } from "./fxClothMesh";
import { FxProgram } from "./fxProgram";
import {fxWorkPixelBudget} from "./fxQuality";
import {fxAuxiliaryKey} from "./fxAuxiliarySource";
import {sceneViewRect} from "./fxViewport";
import {createFxMediaClock,isFxVideoLayer} from "./fxMediaClock";
import {renderVideoStill} from "./fxVideo";
import {customConfig} from "./fxCustom";
import {createFxSimulation, PATH_DRAW_RENDER_VERSION} from "./fxSimulation";
import { LIGHT_TRAIL_FLUID_VERSION, LIGHT_TRAIL_POINTER_RATE } from "./fxLightTrail";
import { createFxFluidWake } from "./fxFluidWake";
import { FAST_BLUR_RENDER_VERSION } from "./fxBlurRevisions";
import fluidLicense from "../../../../THIRD_PARTY_LICENSES/WebGL-Fluid-Simulation-MIT.txt?raw";
/**
 * FX exports — JSON scene files, a fully self-contained HTML embed (its own
 * tiny WebGL2 player, no editor code, shaders prebuilt at export time), and
 * offscreen PNG snapshots (also used by "FX as frame fill" in slice 9).
 */

import {
  buildFragment,
  FX_COMPOSITE_FRAG,
  customCodeOf,
  FX_CUSTOM_ID,
  type FxScene,
  type FxParamValue,
} from "./fxModel";
import { unitBox } from "./fxGizmo";
import { compositionPlan, type FxCompositionNode } from "./fxComposition";
import { createAffineMath } from "./fxAffine";
import { fxLayerEffect } from "./fxRegistry";
import { sanitizeScene } from "./fxStore";
import { createCompositor } from "./compositor";
import { rasterizeSource } from "./fxRaster";
import { FxPlayback } from "./fxPlayback";
import { usesFxScroll, wheelScrollProgress } from "./fxBindings";
import {createFxVideoFrames} from "./fxVideoFrames";
import {createFxVideoSequence} from "./fxVideoSequence";
import { createFxRuntime, fxExportContexts, fxRuntime } from "./fxRuntime";
import { createFxSourcePainter } from "./fxSourcePainter";
import type { FxPortableResources } from "./fxPortable";
import {createFxHistory} from "./fxHistory";

// ── JSON scene files ──────────────────────────────────────────────────────

export type FxSceneFile = { kind: "orion-fx-scene"; version: 1; scene: FxScene };

export function sceneToJson(scene: FxScene): string {
  const file: FxSceneFile = { kind: "orion-fx-scene", version: 1, scene };
  return JSON.stringify(file, null, 2);
}

/** Parse + sanitize a scene file. Returns null on anything malformed. */
export function sceneFromJson(text: string): FxScene | null {
  try {
    const raw = JSON.parse(text) as Partial<FxSceneFile>;
    if (raw?.kind !== "orion-fx-scene" || !raw.scene) return null;
    const s = raw.scene as Partial<FxScene>;
    if (!Array.isArray(s.layers) || typeof s.width !== "number") return null;
    return sanitizeScene(raw.scene);
  } catch {
    return null;
  }
}

// ── Offscreen snapshot ────────────────────────────────────────────────────

/** Render one frame of a scene into a PNG blob, offscreen. Rasterizes all
 * source layers first and applies timeline keyframes at `timeSec`. */
export async function renderFxSnapshot(
  scene: FxScene,
  timeSec: number,
  pixelW: number,
  pixelH: number,
  sample: { mouseX?: number; mouseY?: number; hover?: number; scroll?: number; warmupFrames?: number; resolved?: boolean } = {},
): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  const compositor = createCompositor(canvas, { preserveDrawingBuffer: true });
  if (!compositor) return null;
  try {
    if (!sample.resolved) scene=fxRuntime.resolve(scene,scene.width);
    const mouseX = sample.mouseX ?? .5, mouseY = sample.mouseY ?? .5;
    const playback = new FxPlayback();
    const frames = Math.max(1, Math.min(60, Math.round(sample.warmupFrames ?? 1)));
    for (let frame = 0; frame < frames; frame++) {
      const time = frames === 1 ? timeSec : timeSec * frame / (frames - 1);
      const overrides = playback.tick(scene,time,{mouseX,mouseY,mouseSpeed:0,hover:sample.hover??0,appear:Math.min(1,time/1.2),audio:0,scroll:sample.scroll??0},frame===0?0:timeSec/(frames-1),true);
      for (const layer of scene.layers) {
        if (!fxLayerEffect(layer)?.source) continue;
        const over = overrides.get(layer.id);
        const resolved=over ? { ...layer, params: { ...layer.params, ...over } } : layer;
        const cnv = isFxVideoLayer(layer)?await renderVideoStill(resolved,time,pixelW,pixelH):await rasterizeSource(resolved, pixelW, pixelH);
        if (cnv) compositor.updateSource(layer.id, cnv);
      }
      compositor.render(scene, { time, mouse: [mouseX, mouseY] }, pixelW, pixelH, overrides);
    }
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
  } finally {
    compositor.dispose();
    // dispose() frees GL objects, not the context; WebKit caps live contexts
    // and evicts the oldest, which can be the open editor's.
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

// ── HTML embed ────────────────────────────────────────────────────────────

type EmbedSpec = {
  source: boolean;
  mipmappedInput?: boolean;
  isolatedHistory?: boolean;
  temporal?: "feedback" | "water";
  simulation?:string;
  params: { key: string; type: string; min?: number; max?: number; default: FxParamValue }[];
};

/** Serialized into the player. WebKit can expose an empty FontFaceSet while
 * parsing an inline board. Wait for its styles, then load just the families
 * used by this scene, including weights used later in the animation. */
export async function loadFxPlayerFonts(doc: Document, families: Set<string>): Promise<void> {
  if (!families.size) return;
  if (doc.readyState === "loading") {
    await new Promise<void>(resolve => doc.addEventListener("DOMContentLoaded", () => resolve(), { once: true }));
  }
  const faces = Array.from(doc.fonts).filter(face => families.has(face.family.replace(/^['"]|['"]$/g, "")));
  await Promise.allSettled(faces.map(face => face.load()));
}

/** The standalone player. Kept dependency-free and small — this exact
 * string ships inside every exported embed. */
const EMBED_PLAYER = String.raw`
(function () {
  var D = window.__FX_DATA__;
  var canvas = document.getElementById("fx");
  var gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!gl) { canvas.replaceWith(document.createTextNode("WebGL2 required")); return; }
  var BLENDS = ["normal","add","screen","multiply","overlay","softlight","difference","lighten","darken","subtract","colorDodge","colorBurn","linearBurn","hardlight","exclusion","linearLight","pinLight","vividLight"];
  var R=(${createFxRuntime.toString()})(); var motion=R.motion(),pointerPhysics=R.pointer();
  var mediaClock=(${createFxMediaClock.toString()})();
  var videoFrames=(${createFxVideoFrames.toString()})();
  var videoSequence=(${createFxVideoSequence.toString()})(R.pointer());
  var history=(${createFxHistory.toString()})(gl);
  var createFluid=(${createFxFluidWake.toString()});
  var fluidWake=createFluid(gl), fluidSimulation=createFluid(gl,true,R.rgba);
  var simulation=(${createFxSimulation.toString()})(${PATH_DRAW_RENDER_VERSION}),sourceAssets={},trackingTarget=null,trackingImage=null,trackingBytes=null;
  function hx(h){return R.rgba(h||"")||[0,0,0,1];}
  function sh(t,src){var s=gl.createShader(t);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){console.error(gl.getShaderInfoLog(s));}return s;}
  var VS = "#version 300 es\nlayout(location=0) in vec2 aPos; out vec2 vUv; void main(){vUv=aPos*0.5+0.5;gl_Position=vec4(aPos,0.,1.);}";
  var Program = (${FxProgram.toString()});
  var progs = {};
  for (var eid in D.shaders) {
    var p = gl.createProgram();
    var vs=sh(gl.VERTEX_SHADER,D.vertices[eid]||VS),fs=sh(gl.FRAGMENT_SHADER,D.shaders[eid]);
    gl.attachShader(p,vs);gl.attachShader(p,fs);gl.linkProgram(p);gl.deleteShader(vs);gl.deleteShader(fs);
    progs[eid] = gl.getProgramParameter(p, gl.LINK_STATUS) ? new Program(gl,p) : null;
    if(!progs[eid])gl.deleteProgram(p);
  }
  var COPY = gl.createProgram();
  gl.attachShader(COPY, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(COPY, sh(gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float;uniform sampler2D uTex;uniform vec4 uCrop;in vec2 vUv;out vec4 o;void main(){o=texture(uTex,uCrop.xy+vUv*uCrop.zw);}"));
  gl.linkProgram(COPY);
  var COMPOSITE = gl.createProgram();
  gl.attachShader(COMPOSITE, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(COMPOSITE, sh(gl.FRAGMENT_SHADER, D.compositeShader));
  gl.linkProgram(COMPOSITE);
  var compositeProgram=new Program(gl,COMPOSITE),copyProgram=new Program(gl,COPY);
  var vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  var vb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,3,-1,-1,3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  function target(w,h){var t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);var f=gl.createFramebuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);return{t:t,f:f};}
  var scene = D.scene;
  var dpi=scene.dpi==="auto"?Math.min(devicePixelRatio||1,2):scene.dpi||1;
  if(D.previewMaxEdge>0)dpi=Math.min(dpi,D.previewMaxEdge/Math.max(scene.width,scene.height));
  var outW=Math.max(1,Math.round(scene.width*dpi)),outH=Math.max(1,Math.round(scene.height*dpi)),view=D.viewRect||[0,0,1,1];
  var quality=Math.min(1,4096/Math.max(outW*view[2],outH*view[3]),Math.sqrt(D.workPixels/(outW*outH*view[2]*view[3])));
  var W=Math.max(1,Math.round(outW*view[2]*quality)),H=Math.max(1,Math.round(outH*view[3]*quality));
  canvas.width=outW;canvas.height=outH;
  var A = target(W,H), B = target(W,H);
  var isolationPool = [],customTargets={};
  var M = (${createAffineMath.toString()})();
  var byId = {}; scene.layers.forEach(function(l){byId[l.id]=l;});
  var srcTex = {},sourceRects={};
  var painter=(${createFxSourcePainter.toString()})(), painters={},mediaCache={},images=new Map(),sourceKeys=Object.create(null),sourceReady={};
  function mediaFor(path,video,id){
    var key=video?"video:"+id:path;
    var previous=video?mediaCache[key]:images.get(key);
    if(previous&&(!video||previous.mediaPath===path))return previous;
    if(previous&&video){previous.pause();previous.removeAttribute("src");previous.load();previous.remove();}
    var item=video?document.createElement("video"):new Image();
    if(video)mediaCache[key]=item;else images.set(key,item);
    if(/^https?:/.test(path))item.crossOrigin="anonymous";
    if(video){item.mediaPath=path;item.muted=true;item.playsInline=true;item.preload="auto";
      item.style.cssText="position:fixed;left:-9999px;top:0;width:1px;height:1px;pointer-events:none;opacity:0";
      document.body.appendChild(item);}
    else item.onload=function(){Object.keys(sourceKeys).forEach(function(id){delete sourceKeys[id];});};
    item.src=path.startsWith("data:")?path:(D.resources&&D.resources.media[path])||path;if(video)item.load();
    return item;
  }
  var auxiliaryKey=(${fxAuxiliaryKey.toString()});
  function syncSources(values,time,playing,delta){scene.layers.forEach(function(l){
    var resourceKey=auxiliaryKey({effectId:l.effectId,params:values[l.id]||l.params});
    if(resourceKey&&D.resources&&D.resources.atlases&&D.resources.atlases[resourceKey]){
      var image=mediaFor(D.resources.atlases[resourceKey],false);if(image.complete&&image.naturalWidth&&sourceKeys[l.id]!==resourceKey){var tex=srcTex[l.id]||(srcTex[l.id]=gl.createTexture());gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);sourceKeys[l.id]=resourceKey;}return;
    }
    if(!/^src(Shape|Text|Image|Video|SVG)$/.test(l.effectId)&&l.effectId!=="videoSequence")return;
    var p=values[l.id]||l.params,video=l.effectId==="srcVideo"||l.effectId==="videoSequence";
    if(!video&&painter.matches(sourceKeys[l.id],p))return;
    var layer=Object.assign({},l,{params:p}),media=null;
    if(l.effectId==="srcImage"||video)media=p.file?mediaFor(String(p.file),video,l.id):null;
    if(l.effectId==="srcSVG")media=mediaFor("data:image/svg+xml;charset=utf-8,"+encodeURIComponent(p.svg||""),false);
    if(video&&media&&media.readyState>=2){
      var q=mediaClock.sample(layer,time,media.duration);
      if(videoFrames.modern(layer)){if(l.hidden){media.pause();videoFrames.drop(l.id);}else videoFrames.update(layer,media,q);}
      else{media.playbackRate=q.rate;media.loop=false;
      if(!media.seeking&&Math.abs(media.currentTime-q.time)>(l.effectId==="videoSequence"?.001:playing?.12:.015))try{media.currentTime=q.time;}catch(e){}
      if(playing&&q.play&&!l.hidden)media.play().catch(function(){});else media.pause();}
    }
    var ready=!media||(video?media.readyState>=2:media.complete&&media.naturalWidth>0);
    if(!ready)return;
    var key=video?undefined:painter.snapshot(p);
    var cnv=painters[l.id]||(painters[l.id]=document.createElement("canvas")),mw=media?(video?media.videoWidth:media.naturalWidth):0,mh=media?(video?media.videoHeight:media.naturalHeight):0;
    if(video&&media&&videoFrames.modern(layer)){
      media=videoFrames.draw(layer,media,mouse,delta);
      if(media.tagName==="CANVAS"){mw=media.width;mh=media.height;}
      layer=videoSequence.place(layer,mouse,delta);
    }else if(video&&media){var sampled=videoSequence.render(layer,media,mw,mh,time,mouse,delta,!media.seeking);media=sampled.source;mw=sampled.width;mh=sampled.height;layer=sampled.layer;}
    var rect=painter.bounds(cnv.getContext("2d"),layer,outW,outH,mw,mh),q=Math.min(1,4096/Math.max(outW*rect[2],outH*rect[3]));cnv.width=Math.max(1,Math.round(outW*rect[2]*q));cnv.height=Math.max(1,Math.round(outH*rect[3]*q));sourceRects[l.id]=rect;
    painter.paint(cnv.getContext("2d"),layer,outW,outH,media,mw,mh,rect);
    var tex=srcTex[l.id]||(srcTex[l.id]=gl.createTexture());gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,cnv);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);sourceKeys[l.id]=key;sourceReady[l.id]=true;
  });}

  var clothMesh, meshFactory = __FX_CLOTH_FACTORY__;
  var blank = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, blank);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,0]));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  for (var lid in D.sources) (function(lid){
    var img = new Image();
    img.onload = function(){
      if(sourceKeys[lid]){sourceAssets[lid]=img;return;}
      if(clothMesh)clothMesh.forget(lid);
      var t = srcTex[lid]||gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      srcTex[lid] = t;sourceAssets[lid]=img;
    };
    img.src = D.sources[lid];
  })(lid);
  var mouse=[0.5,0.5], mt=[0.5,0.5], mp=[0.5,0.5], hover=0, speed=0, clicks=0, smoothed={};
  var hasFluid=D.scene.layers.some(function(l){return l.effectId==="fluidSimulation";});
  var fluidPointer=null,pathTarget=null,windowPointer=null;
  function updatePointer(e,target){target=target||mt;var r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;target[0]=(e.clientX-r.left)/r.width;target[1]=1-(e.clientY-r.top)/r.height;}
  if(D.tracksWindowPointer){
    window.addEventListener("pointermove",function(e){
      if(!e.isPrimary||!visible)return;
      windowPointer=windowPointer||[.5,.5];updatePointer(e,windowPointer);
      for(var i=0;i<2;i++)windowPointer[i]=Math.max(0,Math.min(1,windowPointer[i]));
    },{passive:true});
  }
  canvas.addEventListener("pointermove",function(e){
    if(!e.isPrimary)return;
    updatePointer(e);
    pathTarget=mt;
    if(hasFluid&&e.pointerType!=="touch")fluidPointer=e.pointerId;
  });
  canvas.addEventListener("pointerenter", function(e){hover=1;if(e.isPrimary){pathTarget=[.5,.5];updatePointer(e,pathTarget);}});
  canvas.addEventListener("pointerleave", function(){hover=0;pathTarget=null;fluidPointer=null;});
  window.addEventListener("blur",function(){pathTarget=null;fluidPointer=null;});
  if(hasFluid){
    canvas.addEventListener("pointerdown",function(e){if(e.isPrimary&&e.pointerType==="touch"&&e.button===0){updatePointer(e);fluidPointer=e.pointerId;}});
    function endFluidPointer(e){if((e.pointerType==="touch"||e.type==="pointercancel")&&e.pointerId===fluidPointer)fluidPointer=null;}
    window.addEventListener("pointerup",endFluidPointer);
    window.addEventListener("pointercancel",endFluidPointer);
  }
  // Audio reactivity: click to grant the mic, then uAudio pulses to sound.
  var audioLevel=0, an=null, ad=null;
  function startMic(){ if(an) return; try{ navigator.mediaDevices.getUserMedia({audio:true}).then(function(s){ var AC=window.AudioContext||window.webkitAudioContext; var c=new AC(); var sr=c.createMediaStreamSource(s); an=c.createAnalyser(); an.fftSize=256; an.smoothingTimeConstant=0.6; sr.connect(an); ad=new Uint8Array(an.frequencyBinCount); }); }catch(e){} }
  canvas.addEventListener("click", function(){clicks++; if(D.scene.layers.some(function(l){return Object.values(l.bindings||{}).some(function(b){return b.source==="audio";});}))startMic();});
  var visible = true;
  if (typeof IntersectionObserver !== "undefined") new IntersectionObserver(function(en){visible=en[0]?en[0].isIntersecting:true;}).observe(canvas);
  function evalKfs(kfs, t){
    if(!kfs.length) return undefined;
    if(t<=kfs[0].t) return kfs[0].v;
    var L=kfs[kfs.length-1];
    if(t>=L.t) return L.v;
    for(var i=0;i<kfs.length-1;i++){var a=kfs[i],b=kfs[i+1];if(t>=a.t&&t<=b.t){var s=b.t-a.t,f=s>0?(t-a.t)/s:1,e=b.ease||"inOut";if(e==="hold")f=0;else if(e==="inOut")f=f*f*(3-2*f);return a.v+(b.v-a.v)*f;}}
    return L.v;
  }
  function sourceMatrix(l, values){
    if(sourceReady[l.id])return[1,0,0,0,1,0,0,0,1];
    var b=D.sourceBoxes[l.id]; if(!b)return[1,0,0,0,1,0,0,0,1];
    var p=l.params; function n(obj,k,d){return typeof obj[k]==="number"?obj[k]:d;}
    var w=b.w*n(values,"scaleX",1)/n(p,"scaleX",1),h=b.h*n(values,"scaleY",1)/n(p,"scaleY",1);
    if(l.effectId==="srcShape"){w*=n(values,"width",.4)/n(p,"width",.4);h*=n(values,"height",.4)/n(p,"height",.4);}
    else {var k=l.effectId==="srcText"?"size":"scale";var ratio=n(values,k,1)/n(p,k,1);w*=ratio;h*=ratio;}
    var r=n(values,"rotation",0)*Math.PI/180,c=Math.cos(r),s=Math.sin(r),ar=scene.width/scene.height;
    var ox=(.5-n(values,"anchorX",.5))*w*(values.flipX?-1:1),oy=(.5-n(values,"anchorY",.5))*h*(values.flipY?-1:1);
    var cx=n(values,"x",.5)+ox*c-oy*s/ar,cy=1-(n(values,"y",.5)+ox*s*ar+oy*c);
    var rb=b.rot*Math.PI/180,cb=Math.cos(rb),sb=Math.sin(rb);
    var a=cb*b.w,bb=sb*b.h/ar,cc=-sb*b.w*ar,d=cb*b.h;
    var e=c*w,f=s*h/ar,g=-s*w*ar,j=c*h,det=e*j-f*g;
    if(Math.abs(det)<1e-9)return[1,0,0,0,1,0,0,0,1];
    var m00=(a*j-bb*g)/det,m01=(-a*f+bb*e)/det,m10=(cc*j-d*g)/det,m11=(-cc*f+d*e)/det;
    return[m00,m10,0,m01,m11,0,b.x-m00*cx-m01*cy,1-b.y-m10*cx-m11*cy,1];
  }
  var t0 = performance.now(), last = t0, lastDraw=t0, T = 0,stopped=false,raf=0;
  var reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  var wheelProgress=0, advanceWheel=(${wheelScrollProgress.toString()});
  function scrollExtent(){return document.documentElement.scrollHeight-window.innerHeight;}
  if(D.usesScroll)canvas.addEventListener("wheel",function(e){
    if(reduced||e.ctrlKey||e.metaKey||scrollExtent()>1)return;
    var next=advanceWheel(wheelProgress,e.deltaY,e.deltaMode,canvas.clientHeight);
    if(next===wheelProgress)return;
    wheelProgress=next;
    e.preventDefault();
  },{passive:false});
  function stop(){images.clear();videoFrames.dispose();videoSequence.dispose();stopped=true;cancelAnimationFrame(raf);Object.values(mediaCache).forEach(function(m){if(m.tagName==="VIDEO"){m.pause();m.removeAttribute("src");m.load();m.remove();}});fluidWake.dispose();fluidSimulation.dispose();if(clothMesh)clothMesh.dispose();history.dispose();simulation.dispose();[A,B].concat(isolationPool.flat(),Object.values(customTargets),trackingTarget?[trackingTarget]:[]).forEach(function(t){gl.deleteTexture(t.t);gl.deleteFramebuffer(t.f);});Object.values(srcTex).forEach(function(t){gl.deleteTexture(t);});Object.values(progs).forEach(function(p){if(p)gl.deleteProgram(p.program);});gl.deleteTexture(blank);gl.deleteProgram(COPY);gl.deleteProgram(COMPOSITE);gl.deleteBuffer(vb);gl.deleteVertexArray(vao);}
  window.addEventListener("pagehide",stop,{once:true});
  canvas.addEventListener("webglcontextlost",function(e){e.preventDefault();stopped=true;cancelAnimationFrame(raf);});
  canvas.addEventListener("webglcontextrestored",function(){location.reload();});
  function frame(now){
    if(stopped)return;raf=requestAnimationFrame(frame);
    if(!visible || document.hidden) { Object.values(mediaCache).forEach(function(m){if(m.tagName==="VIDEO")m.pause();});last = now; return; }
    var dt = Math.max(0,Math.min(0.1,(now-last)/1000)); last = now;
    if(!reduced)T += dt;
    if(scene.fps&&now-lastDraw<1000/scene.fps-.5)return;
    dt=Math.min(.1,(now-lastDraw)/1000);lastDraw=now;
    var k = 1 - Math.exp(-dt*8);
    mouse[0]+=(mt[0]-mouse[0])*k; mouse[1]+=(mt[1]-mouse[1])*k;
    if(dt>0){var raw=Math.min(1,Math.hypot(mt[0]-mp[0],mt[1]-mp[1])/dt/2);speed=Math.max(raw,speed*Math.exp(-dt*4));}
    mp[0]=mt[0]; mp[1]=mt[1];
    if(an&&ad){an.getByteFrequencyData(ad);var asum=0;for(var qi=0;qi<ad.length;qi++)asum+=ad[qi];var aav=asum/ad.length/255;audioLevel+=(Math.min(1,aav*1.9)-audioLevel)*0.3;}
    var ac=Math.min(1,T/1.2); var appear=1-Math.pow(1-ac,3);
    var extent=scrollExtent();
    var scroll=extent>1?Math.min(1,Math.max(0,window.scrollY/extent)):wheelProgress;
    scene=R.resolve(D.scene,canvas.clientWidth||scene.width); byId={};scene.layers.forEach(function(l){byId[l.id]=l;});
    var inputs={clicks:clicks,scroll:scroll,mouseX:mouse[0],mouseY:mouse[1],mouseSpeed:speed,hover:hover,appear:appear,audio:audioLevel};
    var dur=Math.max(0.1,scene.duration||6);
    var t01=((T%dur)+dur)%dur/dur;
    gl.bindVertexArray(vao);
    gl.viewport(0,0,W,H);
    var bg=hx(scene.background);
    var ping=A, pong=B;
    gl.bindFramebuffer(gl.FRAMEBUFFER,ping.f);
    gl.clearColor(bg[0],bg[1],bg[2],1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    var resolvedById={},worldById={};
    function resolve(l){
      var spec=D.layerSpecs[l.id]||D.specs[l.effectId], resolved=Object.assign({},l.params);
      for(var j=0;j<spec.params.length;j++){
        var p=spec.params[j];
        if(p.type==="text"||p.type==="image"||p.type==="video") continue;
        var v=(l.params[p.key]!==undefined?l.params[p.key]:p.default);
        if(l.keyframes&&l.keyframes[p.key]){var kv=evalKfs(l.keyframes[p.key],t01);if(kv!==undefined)v=kv;}
        if(l.bindings&&l.bindings[p.key]&&p.type==="number"){
          var b=l.bindings[p.key];
          var rawv=inputs[b.source]||0;
          var sid=l.id+":"+p.key;
          var prev=(sid in smoothed)?smoothed[sid]:rawv;
          var kk=1-Math.exp(-dt*(30-Math.min(1,Math.max(0,(b.smooth===undefined?0.3:b.smooth)))*27));
          var sm=prev+(rawv-prev)*kk;
          smoothed[sid]=sm;
          v=Math.min(p.max,Math.max(p.min,(typeof v==="number"?v:p.default)+b.amount*(p.max-p.min)*sm));
        }
        resolved[p.key]=v;
      }
      return resolved;
    }
    var baseValues=new Map();scene.layers.forEach(function(l){baseValues.set(l.id,resolve(l));});
    var eventValues=motion.tick(scene,T,inputs,dt,baseValues);
    scene.layers.forEach(function(l){var v=eventValues.get(l.id)||l.params;var spec=D.layerSpecs[l.id]||D.specs[l.effectId];spec.params.forEach(function(p){if(p.type==="number"&&typeof v[p.key]==="number")v[p.key]=Math.max(p.min,Math.min(p.max,v[p.key]));});resolvedById[l.id]=v;if(typeof v.$opacity==="number")l.opacity=Math.max(0,Math.min(1,v.$opacity));});
    syncSources(resolvedById,T,!reduced,dt);
    function localMatrix(l){return M.multiply(l.placement||M.identity(),l.effectId==="group"?M.group(resolvedById[l.id],scene.width/scene.height):M.identity());}
    function worldMatrix(id){
      if(worldById[id])return worldById[id];
      var l=byId[id];if(!l)return M.identity();
      return worldById[id]=M.multiply(l.parentId?worldMatrix(l.parentId):M.identity(),localMatrix(l));
    }
    function maskMatrix(l,world){return M.uv(M.multiply(M.inverse(worldMatrix(l.maskLayerId||"")),world));}
    var fluidLayers=new Set(), simulationLayers=new Set();
    function drawLayer(l,input,output,isolated,deferComposite,world,renderW,renderH,internal){
      renderW=renderW||W;renderH=renderH||H;
      var config=!internal&&D.customPasses[l.id];
      if(config&&config.length){var read=input;config.forEach(function(pass){var key=pass.id,pw=Math.max(1,Math.round(W*pass.resolution)),ph=Math.max(1,Math.round(H*pass.resolution)),saved=customTargets[key]||(customTargets[key]=target(pw,ph));var sub=Object.assign({},l,{id:key,opacity:1,blend:"normal",maskLayerId:undefined});resolvedById[key]=Object.assign({},resolvedById[l.id],pass.params);if(drawLayer(sub,read,saved,true,true,world,pw,ph,true))read=saved;});gl.viewport(0,0,W,H);composite(Object.assign({},l,{opacity:deferComposite?1:l.opacity,blend:deferComposite?"normal":l.blend,maskLayerId:deferComposite?undefined:l.maskLayerId}),input,read,output,M.identity(),world);return true;}

      var prog=progs[l.effectId==="custom"?("custom:"+l.id):l.effectId]||progs[l.effectId], spec=D.layerSpecs[l.id]||D.specs[l.effectId];
      if(!prog||!spec) return false;
      var trailVersion=l.effectId==="lightTrail"?Number(resolvedById[l.id].renderVersion):0;
      var trailFollowRate=trailVersion>=9?${LIGHT_TRAIL_POINTER_RATE}:0;
      var surfaceWake=l.effectId==="fluidParallaxGlitch"&&Number(resolvedById[l.id].flowStyle)===3;
      var fastBlur=l.effectId==="fastBlur"&&Number(resolvedById[l.id].renderVersion)>=${FAST_BLUR_RENDER_VERSION};
      var outside=R.tracksOutsideCanvas(l.effectId,resolvedById[l.id]);
      var momentum=Number(resolvedById[l.id].momentum)||0,spring=Number(resolvedById[l.id].spring)||0;
      var pointer=fastBlur?pointerPhysics.fastBlur(l.id,windowPointer,dt,momentum,spring)
        :outside?pointerPhysics.outsideCanvas(l.id,windowPointer,dt,momentum,spring)
        :surfaceWake?pointerPhysics.surfaceWake(l.id,mt,dt,momentum,spring)
        :pointerPhysics.tick(l.id,trailFollowRate?mt:mouse,dt,momentum,spring,trailFollowRate);
      if(spec.simulation){
        var asset=sourceAssets[l.id],params=resolvedById[l.id],tracking;
        if(params.file){var image=mediaFor(String(params.file),false);if(image.complete&&image.naturalWidth>0)asset=image;}
        if(spec.simulation==="blobTracking"){
          if(!trackingTarget){
            trackingTarget=target(128,128);
            trackingImage=new ImageData(128,128);
            trackingBytes=new Uint8Array(trackingImage.data.buffer);
          }
          gl.bindFramebuffer(gl.FRAMEBUFFER,trackingTarget.f);
          gl.viewport(0,0,128,128);
          gl.useProgram(COPY);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D,input.t);
          copyProgram.int("uTex",0);
          copyProgram.vector("uCrop",[0,0,1,1],4);
          gl.drawArrays(gl.TRIANGLES,0,3);
          gl.readPixels(0,0,128,128,gl.RGBA,gl.UNSIGNED_BYTE,trackingBytes);
          tracking=trackingImage;
        }
        var pathPointer;
        if(spec.simulation==="pathDraw"&&Number(params.renderVersion)>=${PATH_DRAW_RENDER_VERSION}){
          pathPointer=null;
          if(pathTarget&&pathTarget[0]>=0&&pathTarget[0]<=1&&pathTarget[1]>=0&&pathTarget[1]<=1){
            var pathPoint=M.point(M.inverse(world),view[0]+pathTarget[0]*view[2],1-(view[1]+pathTarget[1]*view[3]));
            if(pathPoint[0]>=0&&pathPoint[0]<=1&&pathPoint[1]>=0&&pathPoint[1]<=1)pathPointer=[pathPoint[0],1-pathPoint[1]];
          }
        }
        var simLayer=Object.assign({},l,{params:params}),st=srcTex[l.id]||(srcTex[l.id]=gl.createTexture()),drawn=false;
        if(spec.simulation==="cloth"&&meshFactory&&Number(params.renderVersion)>=${CLOTH_MESH_VERSION}){
          if(clothMesh===undefined)clothMesh=meshFactory(gl,vao,blank,Program,simulation.grid);
          if(clothMesh&&st)drawn=clothMesh.draw(simLayer,st,asset,W,H,R.rgba,function(){return simulation.step(simLayer,T,pointer,dt).cloth;});
        }
        if(!drawn){
          if(clothMesh)clothMesh.forget(l.id);
          var raster=simulation.render(simLayer,T,pointer,dt,W,H,asset,tracking,pathPointer);
          gl.bindTexture(gl.TEXTURE_2D,st);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,raster);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        }
      }
      if(!spec.simulation&&spec.source&&resolvedById[l.id].file&&!/^src/.test(l.effectId)&&l.effectId!=="videoSequence"){
        var sourceId=resolvedById[l.id].$sourceLayer||l.id;var image=mediaFor(String(resolvedById[l.id].file),false);if(image.complete&&image.naturalWidth&&sourceKeys[sourceId]!==image.src){var tex=srcTex[sourceId]||(srcTex[sourceId]=gl.createTexture());gl.bindTexture(gl.TEXTURE_2D,tex);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,true);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);sourceKeys[sourceId]=image.src;}
      }
      var trailMomentum=trailVersion>=5;
      var previous=spec.temporal?history.prepare(l.id,spec.temporal,T,pointer,resolvedById[l.id],spec.temporal==="water"?outW:renderW,spec.temporal==="water"?outH:renderH,trailMomentum):null;
      var dye=null;
      if(trailVersion>=${LIGHT_TRAIL_FLUID_VERSION}&&previous){
        fluidLayers.add(l.id);
        dye=fluidWake.prepare(l.id,T,previous.delta,pointer,previous.previousMouse,resolvedById[l.id],(renderW*view[3])/(renderH*view[2]));
      }
      var isFluid=l.effectId==="fluidSimulation",fluid=null;
      if(isFluid){
        simulationLayers.add(l.id);
        var at=null;
        if(fluidPointer!==null){
          var localPoint=M.point(M.inverse(world),view[0]+mt[0]*view[2],1-(view[1]+mt[1]*view[3]));
          if(localPoint[0]>=0&&localPoint[0]<=1&&localPoint[1]>=0&&localPoint[1]<=1)at=[localPoint[0],1-localPoint[1]];
        }
        fluid=fluidSimulation.prepareSimulation(l.id,T,at,0,resolvedById[l.id],(renderW*view[3])/(renderH*view[2]),reduced);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER,output.f);
      gl.viewport(0,0,renderW,renderH);
      gl.useProgram(prog.program);
      gl.activeTexture(gl.TEXTURE3);gl.bindTexture(gl.TEXTURE_2D,previous?previous.texture:blank);prog.int("uHistory",3);prog.float("uDeltaTime",previous?previous.delta:0);prog.vector("uPreviousMouse",previous?previous.previousMouse:mouse,2);
      if(trailMomentum&&previous){prog.vector("uHistoryMotion",previous.motion,3);prog.vector("uHistoryTrail",previous.trail,2);}
      if(trailVersion>=${LIGHT_TRAIL_FLUID_VERSION}){
        gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,dye||blank);
        prog.int("uFluidWake",4);
        prog.float("uHasFluidWake",dye?1:0);
      }
      if(isFluid){
        gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,(fluid&&fluid.dye)||blank);
        prog.int("uFluidDye",4);
        gl.activeTexture(gl.TEXTURE5);gl.bindTexture(gl.TEXTURE_2D,(fluid&&fluid.lighting)||blank);
        prog.int("uFluidLighting",5);
        prog.float("uFluidReady",fluid?1:0);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D,input.t);
      var mipmapped=spec.mipmappedInput&&Number(resolvedById[l.id].renderVersion||1)>1.5;
      if(mipmapped){gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);}
      prog.int("uTex",0);
      if(spec.source){gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,srcTex[resolvedById[l.id].$sourceLayer||l.id]||blank);prog.int("uSrc",1);}
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D,(!deferComposite&&l.maskLayerId&&srcTex[l.maskLayerId])||blank);
      prog.int("uMask",2);
      prog.float("uHasMask",(!deferComposite&&l.maskLayerId&&srcTex[l.maskLayerId])?1:0);
      prog.float("uMaskInvert",l.maskInvert?1:0);
      prog.float("uIsolated",isolated?1:0);
      if(l.effectId==="strip3d" || l.effectId==="sdf2d" || l.effectId==="shape3d")prog.vector("uSceneBackdrop",[bg[0],bg[1],bg[2]],3);
      if(l.effectId==="reveal")prog.vector("uRevealBackdrop",[bg[0],bg[1],bg[2]],3);
      gl.activeTexture(gl.TEXTURE0);
      prog.pair("uResolution",renderW/view[2],renderH/view[3]);
      prog.vector("uViewRect",view,4);prog.vector("uSrcRect",sourceRects[resolvedById[l.id].$sourceLayer||l.id]||[0,0,1,1],4);prog.vector("uMaskRect",sourceRects[l.maskLayerId]||[0,0,1,1],4);prog.vector("uHistoryRect",spec.temporal==="water"?[0,0,1,1]:view,4);
      prog.pair("uSceneResolution",scene.width,scene.height);
      prog.float("uTime",T);
      prog.vector("uMouse",pointer,2);
      prog.float("uMouseSpeed",speed);
      prog.float("uAudio",audioLevel);
      prog.float("uOpacity",deferComposite?1:l.opacity);
      prog.float("uBlend",deferComposite?0:Math.max(0,BLENDS.indexOf(l.blend||"normal")));
      prog.vector("uMaskTransform",maskMatrix(l,world),9);
      var resolved=resolvedById[l.id];
      spec.params.forEach(function(p){
        if(p.type==="text"||p.type==="image"||p.type==="video")return;
        var v=resolved[p.key];
        var name="u_"+p.key;
        if(p.type==="gradient"){
          if(!prog.changed(name,v))return;
          var g=R.gradient(v);
          prog.vector(name+"Colors[0]",g.colors,4);
          prog.vector(name+"Offsets[0]",g.offsets,1);
          prog.int(name+"Count",g.count);
        }else if(p.type==="color"){
          if(!prog.changed(name,v))return;
          var c=hx(String(v));
          prog.vector(name,c.slice(0,3),3);
          prog.float(name+"Alpha",c[3]);
        }else if(p.type==="vector"){
          var values=Array.isArray(v)?v:p.default;
          prog.vector(name,values,p.default.length);
        }else prog.float(name,typeof v==="number"?v:Number(v)||0);
      });
      prog.vector("uSourceTransform",sourceMatrix(l,resolved),9);
      gl.drawArrays(gl.TRIANGLES,0,3);
      if(mipmapped)gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
      if(spec.temporal==="feedback")history.capture(l.id,output.f);
      return true;
    }
    function composite(l,input,source,output,placement,world){
      gl.bindFramebuffer(gl.FRAMEBUFFER,output.f);gl.useProgram(COMPOSITE);
      [[0,"uTex",input.t],[1,"uSrc",source.t],[2,"uMask",srcTex[l.maskLayerId]||blank]].forEach(function(b){gl.activeTexture(gl.TEXTURE0+b[0]);gl.bindTexture(gl.TEXTURE_2D,b[2]);compositeProgram.int(b[1],b[0]);});
      gl.viewport(0,0,W,H);compositeProgram.vector("uViewRect",view,4);compositeProgram.vector("uMaskRect",sourceRects[l.maskLayerId]||[0,0,1,1],4);
      compositeProgram.float("uOpacity",l.opacity);
      compositeProgram.float("uBlend",Math.max(0,BLENDS.indexOf(l.blend||"normal")));
      compositeProgram.float("uHasMask",srcTex[l.maskLayerId]?1:0);
      compositeProgram.float("uMaskInvert",l.maskInvert?1:0);
      compositeProgram.vector("uPlacement",M.uv(M.inverse(placement)),9);
      compositeProgram.vector("uMaskTransform",maskMatrix(l,world),9);
      var p=resolvedById[l.id],x=Number(p.originX===undefined?.5:p.originX),y=Number(p.originY===undefined?.5:p.originY),w=Number(p.width||1)/2,h=Number(p.height||1)/2;
      compositeProgram.float("uClip",l.effectId==="group"&&p.clip?1:0);
      compositeProgram.vector("uClipRect",[x-w,y-h,x+w,y+h],4);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
    function renderNodes(nodes,pair,world,depth,isLocal){
      var ping=pair[0],pong=pair[1];
      nodes.forEach(function(node){
        var l=byId[node.layer];if(l.hidden||l.opacity<=0)return;
        var placement=localMatrix(l),nodeWorld=M.multiply(world,placement);
        var active=node.effects.map(function(id){return byId[id];}).filter(function(e){return !e.hidden&&e.opacity>0;});
        var isolatedHistory=(D.layerSpecs[l.id]||D.specs[l.effectId]||{}).isolatedHistory&&Number(resolvedById[l.id].renderVersion||1)>1.5;
        if(l.effectId!=="group"&&!active.length&&!l.placement&&!isolatedHistory){if(drawLayer(l,ping,pong,isLocal,false,world)){var tmp=ping;ping=pong;pong=tmp;}return;}
        var localPair=isolationPool[depth]||(isolationPool[depth]=[target(W,H),target(W,H)]);
        gl.bindFramebuffer(gl.FRAMEBUFFER,localPair[0].f);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
        var local,next;
        if(l.effectId==="group"){local=renderNodes(node.children,localPair,nodeWorld,depth+1,true);next=local===localPair[0]?localPair[1]:localPair[0];}
        else {if(!drawLayer(l,localPair[0],localPair[1],true,true,nodeWorld))return;local=localPair[1];next=localPair[0];}
        active.forEach(function(e){if(drawLayer(e,local,next,true,false,nodeWorld)){var tmp=local;local=next;next=tmp;}});
        composite(l,ping,local,pong,placement,world);
        var tmp=ping;ping=pong;pong=tmp;
      });
      return ping;
    }
    ping=renderNodes(D.plan,[A,B],M.identity(),0,false);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.viewport(0,0,outW,outH);
    gl.useProgram(COPY);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,ping.t);
    copyProgram.int("uTex",0);
    copyProgram.vector("uCrop",[-view[0]/view[2],-view[1]/view[3],1/view[2],1/view[3]],4);
    history.prune(scene.layers.filter(function(l){return !!(D.layerSpecs[l.id]||D.specs[l.effectId]||{}).temporal;}).map(function(l){return l.id;}).concat(Object.keys(customTargets)));
    fluidWake.prune(fluidLayers);
    fluidSimulation.prune(simulationLayers);
    if(clothMesh)clothMesh.prune();
    gl.drawArrays(gl.TRIANGLES,0,3);
  }
  var textFonts=new Set((D.resources&&D.resources.fontFamilies)||D.scene.layers.filter(function(l){return l.effectId==="srcText";}).map(function(l){return painter.fontFamily(l.params);}));
  (${loadFxPlayerFonts.toString()})(document,textFonts).then(function(){if(!stopped)raf=requestAnimationFrame(frame);});
})();
`;

/** Build a self-contained HTML embed. `sources` maps source-layer id →
 * PNG data URL (rasterized by the caller at scene resolution). */
export function buildEmbedHtml(
  scene: FxScene,
  sources: Record<string, string>,
  title = "Orion FX",
  resources: FxPortableResources = {media:{},fonts:""},
  previewMaxEdge?: number,
): string {
  scene=sanitizeScene(scene);
  const contexts = fxExportContexts(scene);
  const fixtures=contexts.flatMap(context=>[context,...context.layers.flatMap(l=>(l.events??[]).flatMap(e=>["from","to"].map(at=>({...context,layers:context.layers.map(n=>n.id===l.id?{...n,params:{...n.params,...Object.fromEntries(e.channels.map(c=>[c.key,c[at as "from"|"to"]]))}}:n)}))))]);
  const rects=fixtures.map(sceneViewRect),rx=Math.min(...rects.map(r=>r[0])),ry=Math.min(...rects.map(r=>r[1]));
  const viewRect=[rx,ry,Math.max(...rects.map(r=>r[0]+r[2]))-rx,Math.max(...rects.map(r=>r[1]+r[3]))-ry];
  const shaders: Record<string, string> = {};
  const specs: Record<string, EmbedSpec> = {};
  const layerSpecs:Record<string,EmbedSpec>={},vertices:Record<string,string>={},customPasses:Record<string,{id:string;resolution:number;params:Record<string,FxParamValue>}[]>={};
  for (const layer of scene.layers) {
    const spec = fxLayerEffect(layer);
    if (!spec) continue;
    // Custom layers carry their own body — one shader entry per layer.
    if (layer.effectId === FX_CUSTOM_ID) {
      shaders[`${FX_CUSTOM_ID}:${layer.id}`] = buildFragment(
        spec,
        customCodeOf(layer),
      );
    }
    if(layer.effectId===FX_CUSTOM_ID){
      vertices[`custom:${layer.id}`]=String(layer.params.$vertex||"");
      layerSpecs[layer.id]={source:true,temporal:spec.temporal,params:spec.params};
      const config=customConfig(layer);customPasses[layer.id]=config.passes.map((pass,i)=>{
        const id=`${layer.id}:pass:${i}`,key=`custom:${id}`;shaders[key]=buildFragment(spec,pass.code);vertices[key]=pass.vertex;layerSpecs[id]={source:true,temporal:pass.previousFrame?"feedback":undefined,params:spec.params};
        return{id,resolution:pass.resolution,params:{$sourceLayer:layer.id}};
      });
    }
    layerSpecs[layer.id]={source:!!spec.source,mipmappedInput:spec.mipmappedInput,isolatedHistory:spec.isolatedHistory,temporal:spec.temporal,simulation:spec.simulation,params:spec.params};
    if (shaders[layer.effectId]) continue;
    shaders[layer.effectId] = buildFragment(spec);
    specs[layer.effectId] = {
      source: !!spec.source,
      mipmappedInput:spec.mipmappedInput,
      isolatedHistory:spec.isolatedHistory,
      temporal:spec.temporal,
      simulation:spec.simulation,
      params: spec.params.map((p) => ({
        key: p.key,
        type: p.type,
        min: p.type === "number" ? p.min : undefined,
        max: p.type === "number" ? p.max : undefined,
        default: p.default,
      })),
    };
  }
  const packPlan=(nodes:FxCompositionNode[]):unknown[]=>nodes.map(n=>({layer:n.layer.id,effects:n.effects.map(l=>l.id),children:packPlan(n.children)}));
  const tracksWindowPointer = contexts.some(context => context.layers.some(fxRuntime.usesWindowPointer));
  const data = JSON.stringify({ scene, previewMaxEdge, usesScroll: usesFxScroll(scene), tracksWindowPointer, workPixels:fxWorkPixelBudget(scene),viewRect, shaders, specs, layerSpecs,vertices,customPasses,sources, resources: {media:resources.media, atlases:resources.atlases, fontFamilies:resources.fontFamilies}, compositeShader: FX_COMPOSITE_FRAG, sourceBoxes: Object.fromEntries(scene.layers.filter(l => fxLayerEffect(l)?.category === "source").map(l => [l.id, unitBox(l, scene.width, scene.height)])), plan: packPlan(compositionPlan(scene.layers)) }).replace(
    /<\/script>/gi,
    "<\\/script>",
  );
  const includesFluid = scene.layers.some(l => l.effectId === "fluidSimulation");
  const includesCloth = scene.layers.some(l => l.effectId === "clothPhysics" && Number(l.params.renderVersion) >= CLOTH_MESH_VERSION);
  const player = EMBED_PLAYER.replace("__FX_CLOTH_FACTORY__", () => includesCloth ? createFxClothMesh.toString() : "null");
  return `<!doctype html>
<!-- ${fluidLicense.trim()} -->
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title.replace(/[<>&]/g, "")}</title>
${resources.fonts ? `<style data-orion-fx-fonts>${resources.fonts}</style>` : ""}
<style>
  html, body { margin: 0; height: 100%; background: ${scene.background}; }
  body { display: grid; place-items: center; }
  #fx { max-width: 100vw; max-height: 100vh; aspect-ratio: ${scene.width} / ${scene.height}; width: 100%;${includesFluid ? " touch-action: none;" : ""} }
</style>
</head>
<body>
<canvas id="fx"></canvas>
<script>window.__FX_DATA__ = ${data};</script>
<script>${player}</script>
</body>
</html>
`;
}
