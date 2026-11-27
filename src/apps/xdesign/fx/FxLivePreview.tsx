import { useEffect, useRef, useState } from "react";
import type { FxScene } from "./fxModel";
import { fxLayerEffect } from "./fxRegistry";
import { createCompositor } from "./compositor";
import { rasterizeSource, sourceRasterKey } from "./fxRaster";
import { isFxVideoLayer } from "./fxMediaClock";
import { FxPlayback } from "./fxPlayback";
import { fxRuntime } from "./fxRuntime";
import { drawVideoFrame, dropVideo, ensureVideo, renderVideoStill, syncVideoTime } from "./fxVideo";
import { PREVIEW_TIME, previewNeedsHistory, previewPointer, THUMB_H, THUMB_W } from "./fxDemoScene";
import { usesFxScroll, wheelScrollProgress } from "./fxBindings";

export function FxLivePreview({ scene, renderWidth, startTime = PREVIEW_TIME }: { scene: FxScene; renderWidth?: number; startTime?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    setPainted(false);
    const current = ++generation.current;
    const canvas = ref.current;
    if (!canvas) return;
    const comp = createCompositor(canvas);
    if (!comp) return;
    const width = renderWidth ?? THUMB_W;
    const height = renderWidth ? Math.max(1, Math.round(width * scene.height / scene.width)) : THUMB_H;
    let stopped = false, ready = false, raf = 0, manual = false, visible = true;
    let time = startTime, last = 0, mouseSpeed = 0;
    const wheelEnabled = !!renderWidth && usesFxScroll(scene);
    const tracksWindowPointer = !!renderWidth && fxRuntime.resolve(scene, scene.width).layers.some(fxRuntime.usesWindowPointer);
    let scroll = wheelEnabled ? 0 : .5;
    const center: [number, number] = [.5, .5];
    let previous = renderWidth ? center : previewPointer(time);
    const target: [number, number] = [...previous];
    const mouse: [number, number] = [...previous];
    let windowPointer: [number, number] | null = null;
    const readPointer = (e: PointerEvent, point: [number, number]) => {
      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height) return;
      point[0] = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width));
      point[1] = Math.max(0, Math.min(1, 1 - (e.clientY - box.top) / box.height));
    };
    const move = (e: PointerEvent) => {
      readPointer(e, target);
      if (renderWidth && !manual) {
        previous = [...target];
        mouse[0] = target[0];
        mouse[1] = target[1];
      }
      manual = true;
    };
    const windowMove = (e: PointerEvent) => {
      if (visible && e.isPrimary) readPointer(e, windowPointer ??= [.5, .5]);
    };
    const leave = () => { manual = false; mouseSpeed = 0; previous = center; };
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || motion.matches) return;
      const next = wheelScrollProgress(scroll, event.deltaY, event.deltaMode, canvas.clientHeight);
      if (next === scroll) return;
      scroll = next;
      event.preventDefault();
    };
    canvas.addEventListener("pointerenter", move);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    if (tracksWindowPointer) window.addEventListener("pointermove", windowMove, { passive: true });
    const playback = new FxPlayback();
    const keys = new Map<string, string>(), videos = new Set<string>();
    const prefix = `preview-${Math.random().toString(36).slice(2)}-`;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (wheelEnabled) canvas.addEventListener("wheel", wheel, { passive: false });
    function draw(dt: number, warmup = false) {
      const resolved = fxRuntime.resolve(scene, renderWidth ? scene.width : canvas!.clientWidth || THUMB_W);
      const pointer = manual ? target : renderWidth ? center : previewPointer(time);
      const smooth = 1 - Math.exp(-dt * 8);
      mouse[0] += (pointer[0] - mouse[0]) * smooth;
      mouse[1] += (pointer[1] - mouse[1]) * smooth;
      const cursor = renderWidth ? mouse : pointer;
      if (dt > 0) {
        const speed = Math.hypot(pointer[0] - previous[0], pointer[1] - previous[1]) / dt;
        mouseSpeed = renderWidth ? Math.max(Math.min(1, speed / 2), mouseSpeed * Math.exp(-dt * 4)) : speed;
      }
      const hover = manual || !renderWidth ? 1 : 0;
      const overrides = playback.tick(resolved, time, { mouseX: cursor[0], mouseY: cursor[1], mouseSpeed, hover, appear: 1, audio: 0, scroll }, dt);
      if (!warmup) for (const stored of resolved.layers) {
        const layer = { ...stored, params: { ...stored.params, ...overrides.get(stored.id) } };
        if (isFxVideoLayer(layer)) {
          const videoLayer = { ...layer, id: prefix + layer.id }; videos.add(videoLayer.id);
          ensureVideo(videoLayer); syncVideoTime(videoLayer, time, !motion.matches && !layer.hidden);
          const image = drawVideoFrame(videoLayer, width, height, cursor, dt);
          if (image) comp!.updateSource(layer.id, image);
        } else if (fxLayerEffect(layer)?.source) {
          const key = sourceRasterKey(layer, width, height);
          if (keys.get(layer.id) !== key) {
            keys.set(layer.id, key);
            void rasterizeSource(layer, width, height).then(image => {
              if (!stopped && keys.get(layer.id) === key && image) comp!.updateSource(layer.id, image);
            }).catch(() => { if (keys.get(layer.id) === key) keys.delete(layer.id); });
          }
        }
      }
      comp!.render(resolved, { time, mouse: cursor, pointerTarget: pointer,
        windowPointer: tracksWindowPointer ? windowPointer : undefined, mouseSpeed, delta: dt }, width, height, overrides);
      previous = [...pointer];
    }
    function frame(now: number) {
      raf = 0;
      if (stopped || !visible || document.hidden) { last = 0; return; }
      if (!last || now - last >= 1000 / 30) {
        const dt = motion.matches ? 0 : last ? Math.min(.1, (now - last) / 1000) : 0;
        time += dt; last = now; draw(dt);
      }
      if (!motion.matches) raf = requestAnimationFrame(frame);
    }
    function resume() {
      cancelAnimationFrame(raf); raf = 0; last = 0;
      if (!ready || stopped) return;
      if (!visible || document.hidden) {
        for (const layer of scene.layers.filter(isFxVideoLayer)) syncVideoTime({ ...layer, id: prefix + layer.id }, time, false);
      } else raf = requestAnimationFrame(frame);
    }
    document.addEventListener("visibilitychange", resume);
    motion.addEventListener("change", resume);
    const observer = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? false; resume(); });
    observer.observe(canvas);
    void (async () => {
      for (const layer of scene.layers) {
        if (!fxLayerEffect(layer)?.source) continue;
        const source = isFxVideoLayer(layer)
          ? await renderVideoStill(layer, time, width, height)
          : await rasterizeSource(layer, width, height);
        if (stopped) return;
        if (source) comp.updateSource(layer.id, source);
        if (!isFxVideoLayer(layer)) keys.set(layer.id, sourceRasterKey(layer, width, height));
      }
      const steps = previewNeedsHistory(scene) ? 36 : 1;
      for (let i = 0; i < steps && !stopped; i++) {
        time = steps === 1 ? startTime : startTime * i / (steps - 1);
        draw(i ? startTime / (steps - 1) : 0, true);
      }
      if (stopped) return;
      ready = true; setPainted(true); resume();
    })().catch(error => console.warn("FX live preview unavailable", error));
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      document.removeEventListener("visibilitychange", resume);
      motion.removeEventListener("change", resume);
      canvas.removeEventListener("pointerenter", move);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      if (tracksWindowPointer) window.removeEventListener("pointermove", windowMove);
      if (wheelEnabled) canvas.removeEventListener("wheel", wheel);
      for (const id of videos) dropVideo(id);
      comp.dispose();
      // A new setup can reuse this canvas during a scene change or a Strict Mode replay.
      queueMicrotask(() => {
        if (generation.current === current) canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
      });
    };
  }, [scene, renderWidth, startTime]);
  return <canvas ref={ref} className="xd-fx-live-preview" data-ready={painted} aria-label={renderWidth ? "Live scene preview" : "Live effect preview"} />;
}
