import { useEffect, useRef, useState } from "react";
import { useWindowVisible } from "@/shell/WindowOcclusionContext";
import type { FxScene } from "./fxModel";
import { fxLayerEffect } from "./fxRegistry";
import { createCompositor } from "./compositor";
import { rasterizeSource, sourceRasterKey } from "./fxRaster";
import { isFxVideoLayer } from "./fxMediaClock";
import { FxPlayback } from "./fxPlayback";
import { createPreviewResolver, fxRuntime } from "./fxRuntime";
import { drawVideoFrame, dropVideo, ensureVideo, renderVideoStill, syncVideoTime } from "./fxVideo";
import { PREVIEW_TIME, previewNeedsHistory, previewPointer, THUMB_H, THUMB_W } from "./fxDemoScene";
import { usesFxScroll, wheelScrollProgress } from "./fxBindings";

export function FxLivePreview({ scene, renderWidth, startTime = PREVIEW_TIME }: { scene: FxScene; renderWidth?: number; startTime?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const [painted, setPainted] = useState(false);
  const windowVisible = useWindowVisible();
  const syncVisibility = useRef<((value: boolean) => void) | null>(null);
  useEffect(() => { syncVisibility.current?.(windowVisible); }, [windowVisible]);
  useEffect(() => {
    setPainted(false);
    const current = ++generation.current;
    const canvas = ref.current;
    if (!canvas) return;
    const comp = createCompositor(canvas);
    if (!comp) return;
    const width = renderWidth ?? THUMB_W;
    const height = renderWidth ? Math.max(1, Math.round(width * scene.height / scene.width)) : THUMB_H;
    let stopped = false, loading = false, prepared = false, raf = 0, manual = false, visible = false;
    let time = startTime, last: number | null = null, mouseSpeed = 0;
    let hostVisible = windowVisible, nextFrame = 0, step = 0;
    const steps = startTime > 0 && previewNeedsHistory(scene) ? 36 : 1;
    const interval = 1000 / 30;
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
      if (canDraw() && e.isPrimary) readPointer(e, windowPointer ??= [.5, .5]);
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
    const resolve = createPreviewResolver();
    const keys = new Map<string, string>(), videos = new Set<string>();
    const prefix = `preview-${Math.random().toString(36).slice(2)}-`;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    if (wheelEnabled) canvas.addEventListener("wheel", wheel, { passive: false });
    function draw(dt: number, warmup = false) {
      const resolved = resolve(scene, renderWidth ? scene.width : canvas!.clientWidth || THUMB_W);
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
              if (stopped || keys.get(layer.id) !== key) return;
              if (image) comp!.updateSource(layer.id, image);
              else comp!.dropSource(layer.id);
              if (motion.matches) resume();
            }).catch(() => { if (keys.get(layer.id) === key) keys.delete(layer.id); });
          }
        }
      }
      comp!.render(resolved, { time, mouse: cursor, pointerTarget: pointer,
        windowPointer: tracksWindowPointer ? windowPointer : undefined, mouseSpeed, delta: dt }, width, height, overrides);
      previous = [...pointer];
    }
    function canDraw() {
      return !stopped && hostVisible && visible && !document.hidden && !(renderWidth && motion.matches);
    }
    function frame(now: number) {
      raf = 0;
      if (!canDraw()) return;
      if (step < steps) {
        // A history preview needs all 36 samples. Leave the card's poster in
        // place while a long simulation yields to scrolling and pointer input.
        const deadline = performance.now() + 7;
        do {
          time = steps === 1 ? startTime : startTime * step / (steps - 1);
          draw(step ? startTime / (steps - 1) : 0, true);
          step++;
        } while (step < steps && performance.now() < deadline);
        if (step < steps) {
          raf = requestAnimationFrame(frame);
          return;
        }
        setPainted(true);
        last = now;
        nextFrame = now + interval;
      } else if (last === null || now + .75 >= nextFrame) {
        const dt = motion.matches || last === null ? 0 : Math.min(.1, (now - last) / 1000);
        // Retain the fractional time between display refreshes. Restarting
        // from "now" skips every third frame on some 60 Hz displays.
        nextFrame = last === null || now - nextFrame >= interval ? now + interval : nextFrame + interval;
        time += dt;
        last = now;
        draw(dt);
      }
      if (!motion.matches) raf = requestAnimationFrame(frame);
    }
    async function prepare() {
      loading = true;
      for (const layer of scene.layers) {
        if (!fxLayerEffect(layer)?.source) continue;
        const source = isFxVideoLayer(layer)
          ? await renderVideoStill(layer, time, width, height)
          : await rasterizeSource(layer, width, height);
        if (stopped) return;
        if (source) comp!.updateSource(layer.id, source);
        if (!isFxVideoLayer(layer)) keys.set(layer.id, sourceRasterKey(layer, width, height));
      }
      prepared = true;
      resume();
    }
    function resume() {
      cancelAnimationFrame(raf);
      raf = 0;
      last = null;
      if (stopped) return;
      if (!canDraw()) {
        for (const layer of scene.layers.filter(isFxVideoLayer)) syncVideoTime({ ...layer, id: prefix + layer.id }, time, false);
      } else if (prepared) raf = requestAnimationFrame(frame);
      else if (!loading) {
        void prepare().catch(error => {
          loading = false;
          if (!stopped) console.warn("FX live preview unavailable", error);
        });
      }
    }
    syncVisibility.current = value => { hostVisible = value; resume(); };
    motion.addEventListener("change", resume);
    const observer = new IntersectionObserver(entries => {
      visible = entries.at(-1)?.isIntersecting ?? false;
      resume();
    });
    observer.observe(canvas);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      syncVisibility.current = null;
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
