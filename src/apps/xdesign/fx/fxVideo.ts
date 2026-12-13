import {createFxVideoFrames} from "./fxVideoFrames";
import {createFxVideoSequence} from "./fxVideoSequence";
import {fxRuntime} from "./fxRuntime";
import {fxRasterRects} from "./fxViewport";
/**
 * Video source layers — a live <video> whose current frame is drawn into a
 * scene-sized canvas each frame (same placement/scale/rotation as image
 * sources) and uploaded as `uSrc`, so the whole effect stack can distort,
 * mask, blend, and grade it. Unlike static sources this can't be cached by
 * key — the frame changes every tick — so it has its own per-frame path.
 */

import {fxMediaClock,isFxVideoLayer} from "./fxMediaClock";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { FxLayer } from "./fxModel";
import { fxSourcePainter } from "./fxSourcePainter";
import { setSourceAspect } from "./fxSourceInfo";
import { toast } from "@/store/toastStore";
import { log } from "@/lib/log";

/** Human-readable reason for a HTMLMediaElement error. */
function mediaErrorReason(v: HTMLVideoElement): string {
  const c = v.error?.code;
  if (c === 4) {
    return "the macOS webview can't decode this file. It's likely HEVC/H.265 or ProRes — re-export as H.264 (.mp4 or .mov).";
  }
  if (c === 3) return "the video is corrupt or uses an unsupported codec (try H.264 .mp4).";
  if (c === 2) return "a network/read error occurred loading the file.";
  return v.error?.message || "unknown video error.";
}

// One error toast per file path so a stuck frame doesn't spam.
const warned = new Set<string>();

type Entry = {
  video: HTMLVideoElement;
  src: string;
  canvas: HTMLCanvasElement;
  frames: Map<number,HTMLCanvasElement>;
  time: number;
  sceneTime: number;
};

const entries = new Map<string, Entry>();
const sequence=createFxVideoSequence(fxRuntime.pointer());
const frames = createFxVideoFrames();

function resolveUrl(p: string): string {
  return /^(https?:|data:|blob:|asset:|tauri:|\/assets\/|\/@fs\/)/.test(p) ? p : convertFileSrc(p);
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/** Create / re-point the <video> for a layer when its file changes. Muted +
 * looped so autoplay is allowed without a gesture. */
export function ensureVideo(layer: FxLayer): void {
  const file = typeof layer.params.file === "string" ? layer.params.file : "";
  const existing = entries.get(layer.id);
  if (!file) {
    if (existing) dropVideo(layer.id);
    return;
  }
  if (existing && existing.src === file) return;

  const video = existing?.video ?? document.createElement("video");
  // Flags BEFORE src so muted-autoplay is allowed. No crossOrigin: the
  // asset:// protocol sends no CORS headers, so requesting CORS would fail
  // the load outright (same-origin images already draw untainted).
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.autoplay = false;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  // WKWebView (and others) often won't decode/advance a <video> that isn't
  // in the document. Park it off-screen, hidden, 1px.
  if (!video.isConnected) {
    video.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none;";
    document.body.appendChild(video);
  }
  video.onerror = () => {
    const reason = mediaErrorReason(video);
    log.error("fx video: failed to load", reason, file);
    if (!warned.has(file)) {
      warned.add(file);
      if(warned.size>48)warned.delete(warned.values().next().value!);
      toast.error("Video won't play", { body: reason });
    }
  };
  frames.drop(layer.id);
  video.preload = "auto";
  if(/^https?:/.test(file))video.crossOrigin="anonymous";else video.removeAttribute("crossorigin");
  video.src = resolveUrl(file);
  video.load();

  entries.set(layer.id, {
    video,
    src: file,
    frames:new Map(),
    time:0,
    sceneTime:0,
    canvas: existing?.canvas ?? document.createElement("canvas"),
  });
}

/** Draw the current frame into a scene-sized canvas with placement; returns
 * it when a frame is decodable, else null (still loading). */
export function drawVideoFrame(
  layer: FxLayer,
  pw: number,
  ph: number,
  mouse:number[]=[.5,.5],
  dt=0,
): HTMLCanvasElement | null {
  const e = entries.get(layer.id);
  if (!e) return null;
  const v = e.video;
  if (v.readyState < 2 || v.videoWidth === 0) return null;
  setSourceAspect(layer.id, v.videoWidth / v.videoHeight);

  const canvas = e.canvas;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  let source:CanvasImageSource=v,sw=v.videoWidth,sh=v.videoHeight;
  if(!frames.modern(layer)&&layer.effectId==='videoSequence'&&num(layer.params.mode,0)<2){
   const fps=num(layer.params.frameRate,24),frame=Math.round(e.time*fps),cached=e.frames.get(frame);
   if(cached){source=cached;sw=cached.width;sh=cached.height;}
   else if(!v.seeking&&Math.abs(v.currentTime-e.time)<1/fps*.5){
    const limit=num(layer.params.quality,1024),ratio=Math.min(1,limit/Math.max(sw,sh)),copy=document.createElement('canvas');copy.width=Math.max(1,Math.round(sw*ratio));copy.height=Math.max(1,Math.round(sh*ratio));copy.getContext('2d')!.drawImage(v,0,0,copy.width,copy.height);e.frames.set(frame,copy);
    const max=Math.min(300,Math.max(2,Math.floor(48*1024*1024/(copy.width*copy.height*4))));while(e.frames.size>max)e.frames.delete(e.frames.keys().next().value!);source=copy;sw=copy.width;sh=copy.height;
   }
  }
  const sampled = frames.modern(layer)
    ? { source: frames.draw(layer, v, mouse, dt), width: sw, height: sh, layer: sequence.place(layer, mouse, dt) }
    : sequence.render(layer, source, sw, sh, e.sceneTime, mouse, dt, !v.seeking);
  source = sampled.source;
  if (source instanceof HTMLCanvasElement) { sw = source.width; sh = source.height; }
  else { sw = sampled.width; sh = sampled.height; }
  const rect=fxSourcePainter.bounds(ctx,sampled.layer,pw,ph,sw,sh),ratio=Math.min(1,4096/Math.max(pw*rect[2],ph*rect[3]));
  // paint clears the previous frame and restores its transform. Setting either
  // dimension, even to the same value, discards the canvas backing store.
  const width=Math.max(1,Math.round(pw*rect[2]*ratio)),height=Math.max(1,Math.round(ph*rect[3]*ratio));
  if(canvas.width!==width)canvas.width=width;
  if(canvas.height!==height)canvas.height=height;
  fxSourcePainter.paint(ctx,sampled.layer,pw,ph,source,sw,sh,rect);fxRasterRects.set(canvas,rect);
  return canvas;
}

/** Scene time controls playback, seeking and trims in both paused and running previews. */
export function syncVideoTime(layer:FxLayer,time:number,playing:boolean):void {
 const e=entries.get(layer.id),v=e?.video;if(!e||!v||!Number.isFinite(v.duration)||v.duration<=0)return;
 const q=fxMediaClock.sample(layer,time,v.duration);e.time=q.time;e.sceneTime=time;
 if (frames.modern(layer)) {
  if (layer.hidden) { frames.drop(layer.id); v.pause(); }
  else frames.update(layer, v, q);
  return;
 }
 frames.drop(layer.id);
 v.playbackRate=q.rate;v.loop=false;
 if(!v.seeking&&Math.abs(v.currentTime-q.time)>(isFxVideoLayer(layer)&&layer.effectId==='videoSequence'?.001:playing?.12:.015))v.currentTime=q.time;
 if(playing&&q.play){if(v.paused)void v.play().catch(()=>{});}else v.pause();
}
export function pauseAllVideos():void {for(const e of entries.values())e.video.pause();}

export function dropVideo(id: string): void {
  const e = entries.get(id);
  if (!e) return;
  e.video.pause();
  e.video.removeAttribute("src");
  e.video.load();
  e.video.remove();
  entries.delete(id);
  sequence.drop(id);
  frames.drop(id);
}

export function dropAllVideos(): void {
  for (const id of [...entries.keys()]) dropVideo(id);
}

/** Independent decoder so snapshots do not seek or pause the editor's video. */
export async function renderVideoStill(layer:FxLayer,time:number,w:number,h:number):Promise<HTMLCanvasElement|null>{
 const file=String(layer.params.file||'');if(!file)return null;const video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='auto';video.style.cssText='position:fixed;width:1px;height:1px;left:-9999px;opacity:0';document.body.append(video);
 const wait=(event:string)=>new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{clean();reject(new Error('Video decode timed out'));},15000);const done=()=>{clean();resolve();},fail=()=>{clean();reject(new Error(mediaErrorReason(video)));},clean=()=>{clearTimeout(timer);video.removeEventListener(event,done);video.removeEventListener('error',fail);};video.addEventListener(event,done,{once:true});video.addEventListener('error',fail,{once:true});});
 const history=createFxVideoSequence(fxRuntime.pointer());
 const bank = createFxVideoFrames();
 try{
  const loaded=wait('loadeddata');if(/^https?:/.test(file))video.crossOrigin='anonymous';video.src=resolveUrl(file);video.load();await loaded;
  let sampled: ReturnType<typeof history.render> | undefined;
  if (bank.modern(layer)) {
    const sample = fxMediaClock.sample(layer, time, video.duration);
    const deadline = performance.now() + 15000;
    while (!bank.update(layer, video, sample)) {
      if (performance.now() > deadline) throw new Error("Video sequence frames could not be decoded in time");
      if (video.seeking) await wait("seeked");
      else if (video.readyState < 2) await wait("canplay");
      else await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
    const source = bank.draw(layer, video, [.5, .5]);
    sampled = {
      source, width: source instanceof HTMLCanvasElement ? source.width : video.videoWidth,
      height: source instanceof HTMLCanvasElement ? source.height : video.videoHeight,
      layer: history.place(layer, [.5, .5], 0),
    };
  } else {
  const temporal=layer.effectId==='videoSequence'&&num(layer.params.mode,0)>=2,window=Math.min(4,Math.max(.05,num(layer.params.historyTime,1))),start=temporal?Math.max(0,time-window):time;
  const count=temporal?Math.min(31,Math.ceil((time-start)*Math.min(30,num(layer.params.frameRate,24)))):0;
  for(let i=0;i<=count;i++){
   const t=count?start+(time-start)*i/count:time,q=fxMediaClock.sample(layer,t,video.duration);
   if(Math.abs(video.currentTime-q.time)>.0001){const seeked=wait('seeked');video.currentTime=q.time;await seeked;}
   sampled=history.render(layer,video,video.videoWidth,video.videoHeight,t,[.5,.5],count?(time-start)/count:0,true);
  }
  }
  const frame=sampled!,canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')!,rect=fxSourcePainter.bounds(ctx,frame.layer,w,h,frame.width,frame.height),ratio=Math.min(1,4096/Math.max(w*rect[2],h*rect[3]));
  canvas.width=Math.max(1,Math.round(w*rect[2]*ratio));canvas.height=Math.max(1,Math.round(h*rect[3]*ratio));fxSourcePainter.paint(ctx,frame.layer,w,h,frame.source,frame.width,frame.height,rect);fxRasterRects.set(canvas,rect);return canvas;
 }
 finally{history.dispose();bank.dispose();video.pause();video.removeAttribute('src');video.load();video.remove();}
}
