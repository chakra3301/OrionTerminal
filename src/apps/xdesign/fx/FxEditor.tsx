import { FxResponsiveControls } from "./FxResponsiveControls";
import {FxNumberInput} from "./FxNumberInput";
import {isFxVideoLayer} from "./fxMediaClock";
import {PATH_DRAW_RENDER_VERSION} from "./fxSimulation";
/**
 * FX scene editor — layers panel · WebGL viewport · inspector. Replaces the
 * SVG design shell when the active XDesign project is kind "fx".
 */

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import {
  Eye,
  EyeOff,
  Plus,
  Trash2,
  ChevronUp,
  ChevronDown,
  Play,
  Pause,
  RotateCcw,
  Zap,
  X,
  Diamond,
  Download,
  Activity,
  Copy,
  Dices,
  Sparkles,
  Mic,
  MicOff,
  Upload,
  Folder, Lock, Unlock, Group, Ungroup,
  Undo2, Redo2, Maximize2, Minimize2, Minus, MousePointer2, Layers3, Type, ImageIcon, Square, GripVertical, LayoutTemplate,
} from "lucide-react";
import { open as openDialog, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { ipc } from "@/lib/ipc";
import { toast, useToasts } from "@/store/toastStore";
import { log } from "@/lib/log";
import { useFileDropZone } from "@/lib/fileDrop";
import { isCanvasRecording, notifyCanvasFrame, recordCanvasToFile } from "@/apps/xdesign/recordCanvas";
import {
  sceneToJson,
  sceneFromJson,
  buildEmbedHtml,
  renderFxSnapshot,
} from "./fxExport";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { useAssetsStore } from "@/store/assetsStore";
import { useXDesign } from "@/apps/xdesign/store";
import { useXDProjects } from "@/apps/xdesign/projectsStore";
import { FxShaderModal } from "./FxShaderModal";
import { FxEffectBrowser } from "./FxEffectBrowser";
import { FxTimelineEditor } from "./FxTimelineEditor";
import { FX_ARTBOARDS, fittedScale, inspectorSections, zoomAt, type FxLibraryGroup } from "./fxWorkbench";
import { FX_PRESETS, buildPreset } from "./fxPresets";
import { compositionPlan, canReparent, layerLocked, selectionRoots, type FxCompositionNode } from "./fxComposition";
import { affine } from "./fxAffine";
import { selectionBounds } from "./fxSelection";
import { FxGlyphPreview } from "./FxGlyphPreview";

import "./fxWorkbench.css";
import { FxAssistPanel } from "./FxAssistPanel";
import { useFxAssist } from "./fxAssist";
import { FxCanvasOverlay } from "./FxCanvasOverlay";
import { FxBuildPreview, FxBuildStatus } from "./FxBuildPreview";
import { sampleAudio, startAudio, stopAudio } from "./fxAudio";
import { ensureVideo, drawVideoFrame, dropVideo, dropAllVideos, syncVideoTime, pauseAllVideos } from "./fxVideo";
import { toast as fxToast } from "@/store/toastStore";
import { FX_CUSTOM_ID, customCodeOf } from "./fxModel";
import { useFxStore } from "./fxStore";
import { fxHistoryShortcut } from "./fxHistoryKeys";
import { createCompositor, type FxCompositor } from "./compositor";
import {
  resolveDpi,
  FX_BLEND_MODES,
  FX_BIND_SOURCES,
  type FxBinding,
  type FxBindSource,
  type FxBlendMode,
  type FxLayer,
  type FxParamSpec,
} from "./fxModel";
import { easeOutCubic, FX_BIND_LABELS, usesFxScroll } from "./fxBindings";
import { FxPlayback } from "./fxPlayback";
import { fxFramePolicy, pointerSettled } from "./fxFramePolicy";
import { useWindowVisible } from "@/shell/WindowOcclusionContext";
import { createPreviewResolver, fxRuntime } from "./fxRuntime";
import { FxValueInput } from "./FxValueInput";
import { FxEventsPanel } from "./FxEventsPanel";
import { FxCustomizationPanel } from "./FxCustomizationPanel";
import { useFxLayerReorder } from "./useFxLayerReorder";

/** Mutable scene clock the viewport publishes each frame — read by the
 * timeline bar on a slow poll so React isn't re-rendered at 60fps. */
const fxClock = { time: 0 };

/** Live viewport canvas — registered so video export can captureStream it
 * (same pattern as exportXD's setExportSvgRef). */
let fxCanvasEl: HTMLCanvasElement | null = null;
const liveCapture = new WeakMap<HTMLCanvasElement, () => Promise<Blob | null>>();

/** Perf counters the render loop publishes (mutable, non-reactive — the
 * HUD polls). ms is CPU submit time; fps counts presented frames. */
const fxPerf = { ms: 0, worst: 0, fps: 0, passes: 0, w: 0, h: 0 };
import { fxLayerEffect } from "./fxRegistry";
import { FX_IMAGE_EXTENSIONS, fxImagePaths } from "./fxFiles";
import { rasterizeSource, sourceRasterKey } from "./fxRaster";
import { prepareFxEmbed } from "./fxPortable";
import {fxPreviewFrame} from "./fxPreviewFrame";

// ── Viewport ──────────────────────────────────────────────────────────────

async function addDroppedImages(paths: string[]): Promise<void> {
  const images = fxImagePaths(paths);
  if (images.length === 0) {
    toast.info("Drop an image file", {
      body: `Supported: ${FX_IMAGE_EXTENSIONS.join(", ")}`,
    });
    return;
  }

  let added = 0;
  const failures: string[] = [];
  for (const path of images) {
    try {
      const stored = await ipc.assetStoreFile(path);
      if (stored.kind !== "image") throw new Error("File is not a supported image");
      useFxStore.getState().addImageLayer(stored.filePath, stored.originalName);
      added++;
    } catch (error) {
      log.error("fx image drop", path, error);
      failures.push(path.split("/").pop() ?? path);
    }
  }

  if (added > 0) {
    toast.success(added === 1 ? "Image added to FX" : `${added} images added to FX`);
  }
  if (failures.length > 0) {
    toast.error("Some images couldn't be added", { body: failures.join(", ") });
  }
}

function PerfHud() {
  const visible = useWindowVisible();
  const [, force] = useState(0);
  useEffect(() => {
    if (!visible) return;
    const iv = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(iv);
  }, [visible]);
  const layerCount = useFxStore((s) => s.scene.layers.filter((l) => !l.hidden).length);
  return (
    <div className="xd-fx-perf">
      <span className={!fxPerf.fps ? "" : fxPerf.fps >= 55 ? "ok" : fxPerf.fps >= 30 ? "warn" : "bad"}>
        {fxPerf.fps ? fxPerf.fps+" fps" : "Idle"}
      </span>
      <span>{fxPerf.ms.toFixed(2)} ms avg · {fxPerf.worst.toFixed(1)} worst</span>
      <span>{fxPerf.passes} passes · {layerCount} layers</span>
      <span>{fxPerf.w}×{fxPerf.h}</span>
    </div>
  );
}

function FxViewport({ preview, paintLayer, fluidBursts, openLibrary }: {
  preview: boolean;
  paintLayer: string | null;
  fluidBursts: RefObject<Map<string, number>>;
  openLibrary: (group: FxLibraryGroup) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const windowVisible = useWindowVisible();
  const syncVisibility = useRef<((visible: boolean) => void) | null>(null);
  useEffect(() => { syncVisibility.current?.(windowVisible); }, [windowVisible]);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState({ w: 1, h: 1 });
  const [view, setView] = useState<{ zoom: number | null; x: number; y: number }>({ zoom: null, x: 0, y: 0 });
  const [space, setSpace] = useState(false);
  const panRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const scrollPreview = useRef(0);
  const hasScroll = useFxStore(s => usesFxScroll(s.scene));
  const empty = useFxStore(s => s.scene.layers.length === 0);
  const hasFluid = useFxStore(s => s.scene.layers.some(l => l.effectId === "fluidSimulation" && !l.hidden));
  const canPaint = Boolean(paintLayer || (preview && hasFluid));
  const fluidTool = useRef({ enabled: canPaint && !space, layerId: paintLayer });
  fluidTool.current = { enabled: canPaint && !space, layerId: paintLayer };
  const [dropOver, setDropOver] = useState(false);
  const sceneW = useFxStore((s) => s.scene.width);
  const sceneH = useFxStore((s) => s.scene.height);
  const [glStatus, setGlStatus] = useState<"unavailable" | "restoring" | null>(null);

  useFileDropZone(wrapRef, "xdesign-fx-artboard", (event) => {
    if (event.type === "enter") setDropOver(true);
    else if (event.type === "leave") setDropOver(false);
    else {
      setDropOver(false);
      void addDroppedImages(event.paths);
    }
  });

  const scale = view.zoom ?? fittedScale(sceneW, sceneH, available.w, available.h);
  const fit = { w: sceneW * scale, h: sceneH * scale };
  const resetView = () => setView({ zoom: null, x: 0, y: 0 });
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const ro = new ResizeObserver(() => setAvailable({ w: wrap.clientWidth, h: wrap.clientHeight }));
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);
  useEffect(resetView, [sceneW, sceneH, preview]);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (!wrapRef.current?.closest(".xd-fx-shell")?.contains(document.activeElement)) return;
      if ((e.target as Element)?.closest("input, textarea, select, button, [contenteditable], .monaco-editor")) return;
      if (e.code === "Space") { e.preventDefault(); setSpace(true); }
      if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "f") { e.preventDefault(); resetView(); }
      if (!e.metaKey && !e.ctrlKey && e.key === "1") { e.preventDefault(); setView({ zoom: 1, x: 0, y: 0 }); }
    };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpace(false); };
    const blur = () => { setSpace(false); panRef.current = null; };
    window.addEventListener("keydown", down); window.addEventListener("keyup", up); window.addEventListener("blur", blur);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); window.removeEventListener("blur", blur); };
  }, []);
  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = wrap.getBoundingClientRect();
      const fit = fittedScale(sceneW, sceneH, r.width, r.height);
      const anchor = { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1);
      const factor = Math.exp(-Math.max(-120, Math.min(120, pixels)) * .006);
      setView(v => zoomAt(v.zoom ?? fit, (v.zoom ?? fit) * factor, v, anchor, fit));
    };
    wrap.addEventListener("wheel", wheel, { passive: false });
    return () => wrap.removeEventListener("wheel", wheel);
  }, [sceneW, sceneH]);

  // Render loop. Reads the store imperatively each frame — React re-renders
  // are reserved for layout changes, not animation.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let compositor: FxCompositor | null = createCompositor(canvas);
    if (!compositor) {
      setGlStatus("unavailable");
      return;
    }
    const captures = new Set<(blob: Blob | null) => void>();
    liveCapture.set(canvas, () => new Promise(resolve => {
      const finish = (blob: Blob | null) => {
        clearTimeout(timeout);
        captures.delete(finish);
        resolve(blob);
      };
      const timeout = window.setTimeout(() => finish(null), 2000);
      captures.add(finish);
      schedule();
    }));

    let raf = 0;
    let last = performance.now();
    let sceneTime = 0;
    let accum = 0;
    let elapsedSinceDraw=0;
    let visible = true;
    let inView = windowVisible;
    let contextLost = false;
    let disposed = false;
    const resolveScene = createPreviewResolver();
    let previousScene: ReturnType<typeof resolveScene> | null = null;
    let policy: ReturnType<typeof fxFramePolicy> | null = null;
    let dirty = true, lastDpi = 0;
    const invalidate = () => { dirty = true; schedule(); };
    let hover = 0;
    let mouseSpeed = 0;
    let audio = 0;
    let lastRestartNonce = useFxStore.getState().restartNonce;
    const playback = new FxPlayback();
    let clicks=0;
    const mouse: [number, number] = [0.5, 0.5];
    const mouseTarget: [number, number] = [0.5, 0.5];
    const mousePrev: [number, number] = [0.5, 0.5];
    let windowPointer: [number, number] | null = null;
    let tracksWindowPointer = false;

    const frameTimes: number[] = [];
    let fpsCount = 0;
    let fpsWindowStart = performance.now();

    // Source-layer rasterization bookkeeping. Failed decodes back off before
    // retrying so a bad file can't churn the render loop.
    const rasterKeys = new Map<string, string>();
    const rasterRetries = new Map<string, { key: string; timer: number }>();
    const stopRetry = (id: string) => {
      const retry = rasterRetries.get(id);
      if (retry) window.clearTimeout(retry.timer);
      rasterRetries.delete(id);
    };
    const warnedRasterKeys = new Set<string>();
    // Store edits replace a layer. Static frames can reuse its key, including
    // large inline images, without serializing the entire asset every tick.
    const sourceKeys = new WeakMap<FxLayer, { pw: number; ph: number; key: string }>();
    const syncSources = (scene: import("./fxModel").FxScene, pw: number, ph: number, overrides?: Map<string, FxLayer["params"]>) => {
      for (const stored of scene.layers) {
        const over = overrides?.get(stored.id);
        const layer = over ? { ...stored, params: { ...stored.params, ...over } } : stored;
        // Video sources stream live (see syncVideos) — not key-cached.
        if (!fxLayerEffect(layer)?.source || isFxVideoLayer(layer)) continue;
        let saved = over ? undefined : sourceKeys.get(stored);
        if (!saved || saved.pw !== pw || saved.ph !== ph) {
          saved = { pw, ph, key: sourceRasterKey(layer, pw, ph) };
          if (!over) sourceKeys.set(stored, saved);
        }
        const { key } = saved;
        if (rasterKeys.get(layer.id) === key) continue;
        if (rasterRetries.get(layer.id)?.key === key) continue;
        stopRetry(layer.id);
        rasterKeys.set(layer.id, key);
        void rasterizeSource(layer, pw, ph)
          .then((cnv) => {
            if (disposed || rasterKeys.get(layer.id) !== key) return;
            if (cnv) compositor?.updateSource(layer.id, cnv);
            else compositor?.dropSource(layer.id);
            fxPreviewFrame.invalidate();
            invalidate();
          })
          .catch((error) => {
            if (disposed || rasterKeys.get(layer.id) !== key) return;
            rasterKeys.delete(layer.id);
            const timer = window.setTimeout(() => {
              rasterRetries.delete(layer.id);
              invalidate();
            }, 2000);
            rasterRetries.set(layer.id, { key, timer });
            log.error("fx source render", error);
            if (!warnedRasterKeys.has(key)) {
              warnedRasterKeys.add(key);
              if(warnedRasterKeys.size>48)warnedRasterKeys.delete(warnedRasterKeys.values().next().value!);
              toast.error("Image couldn't be displayed", {
                body: error instanceof Error ? error.message : String(error),
              });
            }
          });
      }
      for (const id of rasterRetries.keys()) {
        if (!scene.layers.some(layer => layer.id === id)) stopRetry(id);
      }
      for (const id of rasterKeys.keys()) {
        if (!scene.layers.some((l) => l.id === id)) {
          rasterKeys.delete(id);
          compositor?.dropSource(id);
        }
      }
    };

    // Video sources: create/point the <video>, upload the current frame
    // every tick, and prune elements for deleted layers.
    const videoIds = new Set<string>();
    const syncVideos = (scene: import("./fxModel").FxScene, pw: number, ph: number, overrides: Map<string, FxLayer["params"]>|undefined,dt:number) => {
      const live = new Set<string>();
      for (const stored of scene.layers) {
        const over = overrides?.get(stored.id);
        const layer = over ? { ...stored, params: { ...stored.params, ...over } } : stored;
        if (!isFxVideoLayer(layer)) continue;
        live.add(layer.id);
        videoIds.add(layer.id);
        ensureVideo(layer);
        syncVideoTime(layer,sceneTime,useFxStore.getState().playing&&useFxStore.getState().scrubTime===null&&!layer.hidden);
        if (layer.hidden) continue;
        const cnv = drawVideoFrame(layer, pw, ph,mouse,dt);
        if (cnv) compositor?.updateSource(layer.id, cnv);
      }
      for (const id of [...videoIds]) {
        if (!live.has(id)) {
          videoIds.delete(id);
          dropVideo(id);
          compositor?.dropSource(id);
        }
      }
    };


    let fluidPointerId: number | null = null;
    let pathPointer: [number, number] | null = null;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onPointer = (e: PointerEvent, target = mouseTarget) => {
      const r = canvas.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      target[0] = (e.clientX - r.left) / r.width;
      target[1] = 1 - (e.clientY - r.top) / r.height;
      if (policy?.pointer) invalidate();
    };
    const onWindowMove = (e: PointerEvent) => {
      if (!inView || !visible || !tracksWindowPointer || !e.isPrimary || panRef.current) return;
      onPointer(e, windowPointer ??= [.5, .5]);
    };
    const onMove = (e: PointerEvent) => {
      if (!e.isPrimary) return;
      onPointer(e);
      pathPointer = mouseTarget;
      if (e.pointerType !== "touch" && fluidTool.current.enabled && !panRef.current) {
        fluidPointerId = e.pointerId;
      }
    };
    const onEnter = (e: PointerEvent) => {
      hover = 1;
      if (!e.isPrimary) return;
      pathPointer = [.5, .5];
      onPointer(e, pathPointer);
    };
    const onLeave = () => {
      hover = 0;
      pathPointer = null;
      fluidPointerId = null;
    };
    const onFluidDown = (e: PointerEvent) => {
      if (!fluidTool.current.enabled || !e.isPrimary || e.pointerType !== "touch" || e.button !== 0) return;
      onPointer(e);
      fluidPointerId = e.pointerId;
    };
    const onFluidEnd = (e: PointerEvent) => {
      if ((e.pointerType === "touch" || e.type === "pointercancel") && e.pointerId === fluidPointerId) fluidPointerId = null;
    };
    const onBlur = () => { pathPointer = null; fluidPointerId = null; };
    const inputSurface=canvas.parentElement ?? canvas;
    inputSurface.addEventListener("pointermove", onMove);
    inputSurface.addEventListener("pointerenter", onEnter);
    inputSurface.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointerdown", onFluidDown);
    window.addEventListener("pointerup", onFluidEnd);
    window.addEventListener("pointermove", onWindowMove, { passive: true });
    window.addEventListener("pointercancel", onFluidEnd);
    window.addEventListener("blur", onBlur);
    const onClick=()=>{clicks++;};
    inputSurface.addEventListener("click",onClick);

    const onCtxLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      // All GL handles become invalid when this context is restored. Release
      // the old resources while still lost, before creating the next set.
      compositor?.dispose();
      compositor = null;
      rasterKeys.clear();
      for (const id of rasterRetries.keys()) stopRetry(id);
      schedule();
      setGlStatus("restoring");
    };
    const onCtxRestored = () => {
      compositor = createCompositor(canvas);
      playback.reset();
      contextLost = false;
      invalidate();
      setGlStatus(compositor ? null : "unavailable");
    };
    canvas.addEventListener("webglcontextlost", onCtxLost);
    canvas.addEventListener("webglcontextrestored", onCtxRestored);

    // Keep compositor, timeline and video resources alive across workspace
    // switches. An explicit capture or recording still needs rendered frames.
    const shouldDraw = () => !disposed && compositor && !contextLost && !document.hidden &&
      ((visible && inView) || captures.size > 0 || isCanvasRecording(canvas));
    const schedule = () => {
      if (!shouldDraw()) {
        cancelAnimationFrame(raf);
        raf = 0;
        pauseAllVideos();
      } else if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(tick);
      }
    };
    const tick = (now: number, initialPaint = false) => {
      if (!initialPaint) {
        raf = 0;
        if (!shouldDraw()) { pauseAllVideos(); return; }
        raf = requestAnimationFrame(tick);
      }
      let dt = initialPaint ? 0 : Math.max(0,Math.min(0.1, (now - last) / 1000));
      last = now;
      if (!compositor) return;

      const state = useFxStore.getState();
      const { playing, restartNonce, scrubTime } = state;
      const scene = resolveScene(state.scene, state.previewWidth ?? state.scene.width, state.activeVariationId ?? undefined);
      if (previousScene !== scene || !policy) {
        previousScene = scene;
        dirty = true;
        policy = fxFramePolicy(scene);
        tracksWindowPointer = scene.layers.some(layer => !layer.hidden && fxRuntime.usesWindowPointer(layer));
        if (!tracksWindowPointer) windowPointer = null;
      }
      if (restartNonce !== lastRestartNonce) {
        lastRestartNonce = restartNonce;
        sceneTime = 0;
        playback.reset();
      }
      if (scrubTime !== null) sceneTime = scrubTime;

      if (playing && scrubTime === null) sceneTime += dt;
      fxClock.time = sceneTime;
      elapsedSinceDraw+=dt;
      // FPS cap: accumulate and only draw when a frame interval elapsed.
      if (scene.fps > 0 && !initialPaint) {
        accum += dt;
        const interval = 1 / scene.fps;
        if (accum < interval) return;
        accum %= interval;
      }

      dt=elapsedSinceDraw;elapsedSinceDraw=0;
      const dpi = resolveDpi(scene.dpi);
      const running = playing && scrubTime === null;
      // Keep the playing clock live, but reuse the last presented static
      // image. Paused scenes with no work also release their RAF entirely.
      if (!initialPaint && !dirty && lastDpi === dpi && !captures.size && !isCanvasRecording(canvas) &&
          !policy.continuous && !(running && policy.clock) &&
          (!policy.pointer || pointerSettled(mouse, mouseTarget, mouseSpeed))) {
        if (!running) { cancelAnimationFrame(raf); raf = 0; }
        fxPerf.fps = fxPerf.ms = fxPerf.worst = 0;
        return;
      }
      dirty = false;
      lastDpi = dpi;
      const k = 1 - Math.exp(-dt * 8);
      mouse[0] += (mouseTarget[0] - mouse[0]) * k;
      mouse[1] += (mouseTarget[1] - mouse[1]) * k;

      // Pointer speed: normalized uv distance per second, decaying when
      // still. 2.0 uv/s ≈ a brisk sweep maps to 1.
      if (dt > 0) {
        const dx = mouseTarget[0] - mousePrev[0];
        const dy = mouseTarget[1] - mousePrev[1];
        const raw = Math.min(1, Math.hypot(dx, dy) / dt / 2.0);
        mouseSpeed = Math.max(raw, mouseSpeed * Math.exp(-dt * 4));
      }
      mousePrev[0] = mouseTarget[0];
      mousePrev[1] = mouseTarget[1];
      audio = sampleAudio();

      const overrides = playback.tick(
        scene,
        scrubTime === scene.duration ? sceneTime - 0.000001 : sceneTime,
        {
          mouseX: mouse[0],
          mouseY: mouse[1],
          mouseSpeed,
          hover,
          appear: easeOutCubic(sceneTime / 1.2),
          audio,
          scroll: scrollPreview.current,
          clicks,
        },
        dt,
        scrubTime!==null,
      );

      fxPreviewFrame.publish(state.scene,scene,overrides,sceneTime);
      const pw = Math.round(scene.width * dpi);
      const ph = Math.round(scene.height * dpi);
      syncSources(scene,pw, ph, overrides);
      syncVideos(scene,pw, ph, overrides,dt);
      const t0 = performance.now();
      if (!fluidTool.current.enabled || panRef.current) fluidPointerId = null;
      const passes = compositor.render(
        scene,
        {
          time: sceneTime, mouse, pointerTarget: mouseTarget, windowPointer, pathPointer: panRef.current ? null : pathPointer, mouseSpeed, audio, delta:dt,
          fluid: {
            pointer: fluidPointerId === null ? undefined : mouseTarget,
            layerId: fluidTool.current.layerId ?? undefined,
            bursts: fluidBursts.current,
            hold: reducedMotion.matches,
          },
        },
        pw,
        ph,
        overrides,
      );
      notifyCanvasFrame(canvas);
      fluidBursts.current.clear();
      if (captures.size) {
        const ready = [...captures];
        captures.clear();
        canvas.toBlob(blob => ready.forEach(resolve => resolve(blob)), "image/png");
      }
      const ms = performance.now() - t0;

      frameTimes.push(ms);
      if (frameTimes.length > 60) frameTimes.shift();
      fpsCount++;
      if (now - fpsWindowStart >= 1000) {
        fxPerf.fps = Math.round((fpsCount * 1000) / (now - fpsWindowStart));
        fpsCount = 0;
        fpsWindowStart = now;
      }
      fxPerf.ms = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
      fxPerf.worst = Math.max(...frameTimes);
      fxPerf.passes = passes;
      fxPerf.w = pw;
      fxPerf.h = ph;
    };
    // Native background windows can withhold RAF until focused; paint once now.
    tick(performance.now(), true);
    const unsubscribe = useFxStore.subscribe((state, previous) => {
      if (state.scene !== previous.scene || state.playing !== previous.playing ||
          state.restartNonce !== previous.restartNonce || state.scrubTime !== previous.scrubTime ||
          state.previewWidth !== previous.previewWidth || state.activeVariationId !== previous.activeVariationId) invalidate();
    });
    canvas.addEventListener("xd-recording-start", invalidate);
    document.addEventListener("visibilitychange", invalidate);
    window.addEventListener("resize", invalidate);
    syncVisibility.current = shown => { inView = shown; invalidate(); };
    const io = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      invalidate();
    });
    io.observe(canvas);
    schedule();

    return () => {
      disposed = true;
      for (const id of rasterRetries.keys()) stopRetry(id);
      syncVisibility.current = null;
      unsubscribe();
      canvas.removeEventListener("xd-recording-start", invalidate);
      document.removeEventListener("visibilitychange", invalidate);
      window.removeEventListener("resize", invalidate);
      liveCapture.delete(canvas);
      for (const resolve of captures) resolve(null);
      cancelAnimationFrame(raf);
      io.disconnect();
      inputSurface.removeEventListener("pointermove", onMove);
      inputSurface.removeEventListener("pointerenter", onEnter);
      inputSurface.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onFluidDown);
      window.removeEventListener("pointerup", onFluidEnd);
      window.removeEventListener("pointermove", onWindowMove);
      window.removeEventListener("pointercancel", onFluidEnd);
      window.removeEventListener("blur", onBlur);
      inputSurface.removeEventListener("click",onClick);
      canvas.removeEventListener("webglcontextlost", onCtxLost);
      canvas.removeEventListener("webglcontextrestored", onCtxRestored);
      dropAllVideos();
      fxPreviewFrame.clear();
      compositor?.dispose();
    };
  }, []);

  return (
    <div className="xd-fx-viewport-workspace">
      <div className={`xd-fx-viewport${dropOver ? " drop-over" : ""}${space ? " panning" : ""}`} ref={wrapRef}
        onPointerDownCapture={e => {
          if (e.button !== 1 && !(space && e.button === 0)) return;
          if ((e.target as Element).closest("button, input, select")) return;
          e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId);
          panRef.current = { x: view.x, y: view.y, px: e.clientX, py: e.clientY };
        }}
        onPointerMove={e => { const p = panRef.current; if (p) setView(v => ({ ...v, x: p.x + e.clientX - p.px, y: p.y + e.clientY - p.py })); }}
        onPointerUp={e => { panRef.current = null; if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); }}
        onPointerCancel={() => { panRef.current = null; }}
        onLostPointerCapture={() => { panRef.current = null; }}
        onDoubleClick={e => { if (e.target === e.currentTarget) resetView(); }}
      >
        {!preview && <FxBuildStatus />}
        {glStatus && <div className="xd-fx-gl-lost" role="status">{glStatus === "restoring" ? "Restoring preview…" : "WebGL2 unavailable"}</div>}
        {/* Context restoration fires on this exact canvas. Keep it mounted. */}
        <div
          className="xd-fx-canvas-holder" aria-hidden={glStatus ? true : undefined}
          style={{ width: fit.w, height: fit.h, transform: `translate(${view.x}px, ${view.y}px)` }}
        >
          <div className="xd-fx-artboard-label"><span>Scene</span><span>{sceneW} × {sceneH}</span></div>
          <canvas
            ref={(el) => {
              canvasRef.current = el;
              fxCanvasEl = el;
            }}
            className={`xd-fx-canvas${canPaint && !space ? " xd-fx-canvas-paint" : ""}`}
          />
          {!preview && !space && !canPaint && <FxCanvasOverlay fitW={fit.w} fitH={fit.h} />}
          {!preview && <FxBuildPreview width={fit.w} height={fit.h} />}
          {empty && !preview && <div className="xd-fx-stage-empty"><h2>Start with a little motion.</h2><p>Open an editable scene or build one from layers.</p><button type="button" onClick={() => openLibrary("templates")}><LayoutTemplate size={14} /> Browse templates</button><div><button type="button" onClick={() => openLibrary("featured")}>Browse effects</button>{FX_PRESETS.slice(-3).map(p => <button type="button" key={p.id} onClick={() => useFxStore.getState().replaceScene(buildPreset(p))}>{p.name} ↗</button>)}</div></div>}
        </div>
        {dropOver && (
          <div className="xd-fx-drop-overlay">
            <span className="xd-fx-drop-icon"><Upload size={20} /></span>
            <strong>Drop image into FX</strong>
            <span>A new image layer will be added to this artboard</span>
          </div>
        )}
      </div>
      <div className="xd-fx-canvas-controls">
        {hasScroll ? (
          <label className="xd-fx-scroll-preview">
            <span>Scroll preview</span>
            <input aria-label="Page scroll preview" type="range" min={0} max={1} step={0.005} defaultValue={scrollPreview.current} onChange={e => { scrollPreview.current = Number(e.target.value); }} />
          </label>
        ) : <><MousePointer2 size={12} aria-hidden="true" /><span>Space + drag to pan</span></>}
        <button type="button" aria-label="Zoom out" onClick={() => setView(v => ({ ...v, zoom: Math.max(Math.min(.1, fittedScale(sceneW, sceneH, available.w, available.h)), scale / 1.2) }))}><Minus size={13} /></button>
        <button type="button" className="xd-fx-zoom-value" aria-label="Reset artboard zoom" title="Fit artboard (F)" onClick={resetView}>{Math.round(scale * 100)}%</button>
        <button type="button" aria-label="Zoom in" onClick={() => setView(v => ({ ...v, zoom: Math.min(4, scale * 1.2) }))}><Plus size={13} /></button>
        <button type="button" title="Fit artboard (F)" onClick={resetView}>Fit</button>
      </div>
    </div>
  );
}

// ── Export ──────────────────────────────────────────────────────

async function saveBytes(
  bytes: Uint8Array,
  defaultName: string,
  filterName: string,
  ext: string,
): Promise<boolean> {
  const path = await saveDialog({
    defaultPath: defaultName,
    filters: [{ name: filterName, extensions: [ext] }],
  });
  if (!path) return false;
  await ipc.xdesignSaveBytes(path, Array.from(bytes));
  toast.success("Exported", { body: path });
  return true;
}

function exportScene(responsive=true):import("./fxModel").FxScene {
 const state=useFxStore.getState();
 if(responsive){const result=fxRuntime.resolve(state.scene,state.previewWidth??state.scene.width,state.activeVariationId??undefined);return {...result,breakpoints:undefined,variations:undefined};}
 const result=fxRuntime.resolve({...state.scene,breakpoints:undefined},state.scene.width,state.activeVariationId??undefined);return {...result,breakpoints:state.scene.breakpoints?.map(b=>({...b,layers:Object.fromEntries(Object.entries(b.layers).map(([id,p])=>[id,{...p,...(state.activeVariationId && p.placementByVariation?.[state.activeVariationId]?{placement:p.placementByVariation[state.activeVariationId]}:{}),placementByVariation:undefined}]))}))};
}

async function captureFxStill(scene: ReturnType<typeof exportScene>) {
  if (fxCanvasEl && scene.layers.some(l => !l.hidden && (l.effectId === "fluidSimulation" ||
    (l.effectId === "pathDraw" && Number(l.params.renderVersion) >= PATH_DRAW_RENDER_VERSION)))) {
    const paintedFrame = await liveCapture.get(fxCanvasEl)?.();
    if (paintedFrame) return paintedFrame;
  }
  const dpi = resolveDpi(scene.dpi);
  return renderFxSnapshot(
    scene,
    fxClock.time,
    Math.round(scene.width * dpi),
    Math.round(scene.height * dpi),
  );
}

async function exportPng(): Promise<void> {
  const blob = await captureFxStill(exportScene());
  if (!blob) {
    toast.error("PNG export failed", { body: "Couldn't render the scene offscreen." });
    return;
  }
  await saveBytes(
    new Uint8Array(await blob.arrayBuffer()),
    "fx-scene.png",
    "PNG image",
    "png",
  );
}

async function exportVideo(): Promise<void> {
  const canvas = fxCanvasEl;
  if (!canvas) {
    toast.error("No live canvas to record");
    return;
  }
  if (isCanvasRecording(canvas)) return;
  const { scene, playing, restart, setPlaying } = useFxStore.getState();
  const ms = Math.round(Math.max(1, scene.duration) * 1000);
  restart();
  setPlaying(true);
  const recId = toast.info(`Recording ${(ms / 1000).toFixed(1)}s…`, { durationMs: 0 });
  try {
    const { bytes, ext } = await recordCanvasToFile(canvas, ms);
    useToasts.getState().dismiss(recId);
    await saveBytes(bytes, `fx-scene.${ext}`, "Video", ext);
  } catch (e) {
    useToasts.getState().dismiss(recId);
    log.error("fx video export", e);
    toast.error("Video export unavailable", {
      body: e instanceof Error ? e.message : String(e),
    });
  } finally {
    setPlaying(playing);
  }
}

async function exportEmbed(): Promise<void> {
  const scene = exportScene(false);
  const {sources,resources}=await prepareFxEmbed(scene);
  const html = buildEmbedHtml(scene, sources,"Orion FX",resources);
  await saveBytes(
    new TextEncoder().encode(html),
    "fx-scene.html",
    "HTML",
    "html",
  );
}

/** Snapshot the scene to a PNG asset and drop it onto a DESIGN project's
 * canvas (creates one when the active project is this FX scene) — the
 * design↔FX bridge Unicorn doesn't have. */
async function placeInDesign(): Promise<void> {
  const scene = exportScene();
  const blob = await captureFxStill(scene);
  if (!blob) {
    toast.error("Snapshot failed");
    return;
  }
  const path = await join(await appConfigDir(), `fx-snapshot-${Date.now()}.png`);
  await ipc.xdesignSaveBytes(
    path,
    Array.from(new Uint8Array(await blob.arrayBuffer())),
  );
  const assets = await useAssetsStore.getState().ingestPaths([path]);
  const asset = assets.find((a) => a.kind === "image");
  if (!asset) {
    toast.error("Couldn't ingest the snapshot as an asset");
    return;
  }
  await useXDProjects.getState().ensureActive();
  const w = Math.min(600, scene.width);
  const h = Math.round((w / scene.width) * scene.height);
  useXDesign.getState().addShape({
    kind: "image",
    x: 500 - w / 2,
    y: 350 - h / 2,
    w,
    h,
    filePath: asset.filePath,
    assetId: asset.id,
    fill: "transparent",
    stroke: "transparent",
    strokeWidth: 0,
  });
  toast.success("Placed in design canvas");
}

async function exportJson(): Promise<void> {
  const { scene } = useFxStore.getState();
  await saveBytes(
    new TextEncoder().encode(sceneToJson(scene)),
    "fx-scene.json",
    "FX scene",
    "json",
  );
}

function ExportMenu() {
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const run = (fn: () => Promise<void>) => {
    setOpen(false);
    void fn().catch((e) => {
      log.error("fx export", e);
      toast.error("Export failed", { body: e instanceof Error ? e.message : String(e) });
    });
  };

  return (
    <div className="xd-fx-add-wrap">
      <button
        type="button"
        className="xd-fx-export xd-fx-assist-toggle"
        onClick={() => setOpen((v) => !v)}
        title="Export / import"
        aria-label="Export"
        aria-expanded={open}
      >
        <Download size={13} />
        <span>Export</span>
      </button>
      {open && (
        <>
          <div className="xd-home-menu-scrim" onClick={() => setOpen(false)} />
          <div className="xd-fx-add-menu">
            <div className="xd-fx-add-group">Export</div>
            <button type="button" onClick={() => run(exportPng)}>
              <span className="xd-fx-add-label">PNG image</span>
            </button>
            <button type="button" onClick={() => run(exportVideo)}>
              <span className="xd-fx-add-label">Video (one loop)</span>
            </button>
            <button type="button" onClick={() => run(exportEmbed)}>
              <span className="xd-fx-add-label">HTML embed (standalone)</span>
            </button>
            <button type="button" onClick={() => run(exportJson)}>
              <span className="xd-fx-add-label">Scene JSON</span>
            </button>
            <button type="button" onClick={() => run(placeInDesign)}>
              <span className="xd-fx-add-label">Place in design canvas</span>
            </button>
            <div className="xd-fx-add-group">Import</div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                fileRef.current?.click();
              }}
            >
              <span className="xd-fx-add-label">Scene JSON…</span>
            </button>
          </div>
        </>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          void f.text().then((text) => {
            const scene = sceneFromJson(text);
            if (!scene) {
              toast.error("Not a valid FX scene file");
              return;
            }
            useFxStore.getState().hydrateFx({ scene });
            toast.success("Scene imported");
          });
        }}
      />
    </div>
  );
}

// ── Toolbar ───────────────────────────────────────────────────────────────

function FxToolbar({ preview, setPreview, openTemplates }: { preview: boolean; setPreview: (value: boolean) => void; openTemplates: () => void }) {
  const scene = useFxStore((s) => s.scene);
  const playing = useFxStore((s) => s.playing);
  const patchScene = useFxStore((s) => s.patchScene);
  const showPerf = useFxStore((s) => s.showPerf);
  const audioOn = useFxStore((s) => s.audioOn);
  const assistOpen = useFxAssist((s) => s.open);
  const canUndo = useFxStore(s => s.past.length > 0);
  const canRedo = useFxStore(s => s.future.length > 0);

  const toggleAudio = () => {
    if (audioOn) {
      stopAudio();
      useFxStore.getState().setAudioOn(false);
      return;
    }
    void startAudio().then((ok) => {
      useFxStore.getState().setAudioOn(ok);
      if (!ok) {
        fxToast.error("Microphone unavailable", {
          body: "Grant mic access to drive effects with sound.",
        });
      }
    });
  };

  return (
    <div className="xd-fx-toolbar">
      <strong className="xd-fx-workbench-title">FX builder</strong>
      <button type="button" className="xd-fx-play" aria-label="Undo" title="Undo (⌘Z)" disabled={!canUndo} onClick={() => useFxStore.getState().undo()}><Undo2 size={13} /></button>
      <button type="button" className="xd-fx-play" aria-label="Redo" title="Redo (⇧⌘Z)" disabled={!canRedo} onClick={() => useFxStore.getState().redo()}><Redo2 size={13} /></button>
      <button
        type="button"
        className="xd-fx-play xd-fx-transport-play"
        onClick={() => useFxStore.getState().setPlaying(!playing)}
        title={playing ? "Pause" : "Play"}
        aria-label={playing ? "Pause" : "Play"}
      >
        {playing ? <Pause size={13} /> : <Play size={13} />}
      </button>
      <button
        type="button"
        className="xd-fx-play"
        onClick={() => useFxStore.getState().restart()}
        title="Restart (re-fires Appear bindings)"
        aria-label="Restart"
      >
        <RotateCcw size={13} />
      </button>
      <div className="xd-fx-toolbar-group">
        <FxNumberInput className="xd-fx-dim" label="Scene width" title="Scene width (px)" value={scene.width} min={16} max={4096}
          commitOnBlur onChange={width => patchScene({ width: Math.round(width) })} />
        <span className="xd-fx-dim-x">×</span>
        <FxNumberInput className="xd-fx-dim" label="Scene height" title="Scene height (px)" value={scene.height} min={16} max={4096}
          commitOnBlur onChange={height => patchScene({ height: Math.round(height) })} />
        <select
          className="xd-fx-select"
          value={String(scene.dpi)}
          onChange={(e) => {
            const v = e.target.value;
            patchScene({ dpi: v === "auto" ? "auto" : (Number(v) as 0.5 | 1 | 2) });
          }}
          aria-label="Render DPI"
        >
          <option value="auto">DPI auto</option>
          <option value="0.5">DPI 0.5×</option>
          <option value="1">DPI 1×</option>
          <option value="2">DPI 2×</option>
        </select>
        <select
          className="xd-fx-select"
          value={String(scene.fps)}
          onChange={(e) => patchScene({ fps: Number(e.target.value) as 0 | 30 | 60 })}
          aria-label="FPS cap"
        >
          <option value="0">FPS native</option>
          <option value="60">FPS 60</option>
          <option value="30">FPS 30</option>
        </select>
      </div>
      <span className="xd-fx-toolbar-spacer" />
      {!preview && <button type="button" className="xd-fx-assist-toggle xd-fx-templates-toggle" onClick={openTemplates} title="Browse FX templates" aria-label="Browse FX templates">
        <LayoutTemplate size={13} /><span>Templates</span>
      </button>}
      <button type="button" className="xd-fx-play" aria-label={preview ? "Exit preview" : "Preview scene"} title={preview ? "Exit preview (Escape)" : "Preview scene"} onClick={() => setPreview(!preview)}>{preview ? <Minimize2 size={13} /> : <Maximize2 size={13} />}</button>
      <button
        type="button"
        className={`xd-fx-play${audioOn ? " active" : ""}`}
        onClick={toggleAudio}
        title={audioOn ? "Mic reactivity on" : "React to sound (mic)"}
        aria-label="Toggle audio reactivity" aria-pressed={audioOn}
      >
        {audioOn ? <Mic size={13} /> : <MicOff size={13} />}
      </button>
      <button
        type="button"
        className={`xd-fx-assist-toggle${assistOpen ? " active" : ""}`}
        onClick={() => useFxAssist.getState().setOpen(!assistOpen)}
        title="FX Assist"
        aria-label="FX Assist" aria-pressed={assistOpen}
      >
        <Sparkles size={13} /><span>Assist</span>
      </button>
      <button
        type="button"
        className={`xd-fx-play${showPerf ? " active" : ""}`}
        onClick={() => useFxStore.getState().setShowPerf(!showPerf)}
        title="Performance HUD"
        aria-label="Performance HUD" aria-pressed={showPerf}
      >
        <Activity size={13} />
      </button>
      <ExportMenu />
    </div>
  );
}

// ── Layers panel ──────────────────────────────────────────────────────────

function AddLayerButton({ label = false }: { label?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={label ? "xd-fx-add ui-button primary" : "xd-fx-add"}
        onClick={() => setOpen(true)}
        title="Add layer"
        aria-label="Add layer"
      >
        <Plus size={14} />{label && <span>Add layer</span>}
      </button>
      {open && <FxEffectBrowser onClose={() => setOpen(false)} />}
    </>
  );
}

function LayerRow({ layer, isTop, isBottom, depth, collapsed, onCollapse, dragging, dropPosition }: { layer: FxLayer; isTop: boolean; isBottom: boolean; depth: number; collapsed?: boolean; onCollapse?: () => void; dragging?: boolean; dropPosition?: "before" | "after" | "inside" }) {
  const selected = useFxStore((s) => s.selectedLayerIds.includes(layer.id));
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(layer.name);

  const commit = () => {
    setRenaming(false);
    const name = draft.trim();
    if (name && name !== layer.name) {
      useFxStore.getState().patchLayer(layer.id, { name });
    }
  };

  return (
    <div
      className={`xd-fx-layer${selected ? " selected" : ""}${layer.hidden ? " hidden-layer" : ""}${layer.targetLayerId ? " scoped-effect" : ""}${dragging ? " dragging-layer" : ""}${dropPosition ? ` drop-${dropPosition}` : ""}`}
      style={{marginLeft:depth*12}}
      data-layer-id={layer.id}
      title={layer.effectId==="group"?"Option-drop a layer here to move it into this group":undefined}
      role="button" tabIndex={0} aria-pressed={selected}
      onKeyDown={e => { if (e.target !== e.currentTarget) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); useFxStore.getState().selectLayer(layer.id); } }}
      onClick={e => {if(e.shiftKey||e.metaKey||e.ctrlKey)useFxStore.getState().toggleLayerSelection(layer.id);else useFxStore.getState().selectLayer(layer.id);}}
      onDoubleClick={() => {
        setDraft(layer.name);
        setRenaming(true);
      }}
    >
      <button type="button" className="xd-fx-layer-grip" aria-label={`Reorder ${layer.name}`} title="Drag to reorder · ↑ / ↓" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="ArrowUp"||e.key==="ArrowDown"){e.preventDefault();e.stopPropagation();useFxStore.getState().moveLayer(layer.id,e.key==="ArrowUp"?1:-1);}}}><GripVertical size={11}/></button>
      {layer.effectId==="group"&&<button type="button" className="xd-fx-layer-collapse" aria-label={`${collapsed?"Expand":"Collapse"} ${layer.name}`} onClick={e=>{e.stopPropagation();onCollapse?.();}}>{collapsed?<ChevronDown size={11}/>:<ChevronUp size={11}/>}</button>}
      <span className="xd-fx-layer-kind">{layer.effectId === "group" ? <Folder size={13} /> : layer.effectId === "srcText" ? <Type size={13} /> : layer.effectId === "srcImage" || isFxVideoLayer(layer) ? <ImageIcon size={13} /> : fxLayerEffect(layer)?.source ? <Square size={13} /> : <Layers3 size={13} />}</span>
      <button
        type="button"
        className="xd-fx-layer-eye"
        onClick={(e) => {
          e.stopPropagation();
          useFxStore.getState().patchLayer(layer.id, { hidden: !layer.hidden });
        }}
        aria-label={layer.hidden ? "Show layer" : "Hide layer"}
      >
        {layer.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
      </button>
      {renaming ? (
        <input
          className="xd-fx-layer-rename"
          value={draft}
          autoFocus
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setRenaming(false);
          }}
        />
      ) : (
        <span className="xd-fx-layer-name" title={layer.name}>
          {layer.name}
        </span>
      )}
      <button type="button" className="xd-fx-layer-lock" aria-label={layer.locked?"Unlock layer":"Lock layer"} onClick={e=>{e.stopPropagation();useFxStore.getState().patchLayer(layer.id,{locked:!layer.locked});}}>{layer.locked?<Lock size={11}/>:<Unlock size={11}/>}</button>
      <span className="xd-fx-layer-actions">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            useFxStore.getState().duplicateLayer(layer.id);
          }}
          aria-label="Duplicate layer"
          title="Duplicate"
        >
          <Copy size={11} />
        </button>
        <button
          type="button"
          disabled={isTop}
          onClick={(e) => {
            e.stopPropagation();
            useFxStore.getState().moveLayer(layer.id, 1);
          }}
          aria-label="Move layer up"
        >
          <ChevronUp size={12} />
        </button>
        <button
          type="button"
          disabled={isBottom}
          onClick={(e) => {
            e.stopPropagation();
            useFxStore.getState().moveLayer(layer.id, -1);
          }}
          aria-label="Move layer down"
        >
          <ChevronDown size={12} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            useFxStore.getState().removeLayer(layer.id);
          }}
          aria-label="Delete layer"
        >
          <Trash2 size={12} />
        </button>
      </span>
    </div>
  );
}

function FxLayersPanel() {
  const layers = useFxStore((s) => s.scene.layers);
  const selected=useFxStore(s=>s.selectedLayerIds);
  const [collapsed,setCollapsed]=useState<Set<string>>(new Set());
  const reorder = useFxLayerReorder();
  const display=useMemo(()=>{
    const flatten=(nodes:FxCompositionNode[],depth=0):{layer:FxLayer;depth:number}[]=>[...nodes].reverse().flatMap(n=>[
      {layer:n.layer,depth},...(!collapsed.has(n.layer.id)?[
        ...[...n.effects].reverse().map(layer=>({layer,depth:depth+1})),...flatten(n.children,depth+1),
      ]:[]),
    ]);
    return flatten(compositionPlan(layers));
  },[layers,collapsed]);

  return (
    <aside className="xd-fx-layers">
      <div className="xd-fx-panel-head">
        <span>Layers</span>
        <AddLayerButton label />
      </div>
      <button type="button" className="xd-fx-scene-row" onClick={() => useFxStore.getState().selectLayer(null)}><Layers3 size={14} /> Scene <span>{layers.length} layers</span></button>
      <div className="xd-fx-layer-tools"><button type="button" disabled={!selectionRoots(layers,selected).length} onClick={()=>useFxStore.getState().groupSelection()} title="Group selection · ⌘G"><Group size={12}/> Group</button><span>Shift-click to select</span></div>
      <div className={`xd-fx-layer-list${reorder.draggingId ? " is-reordering" : ""}`} {...reorder.handlers}>
        {display.length === 0 && (
          <div className="xd-fx-empty">No layers — add a generator to start.</div>
        )}
        {display.map(({layer:l,depth}, i) => (
          <LayerRow
            key={l.id}
            layer={l}
            depth={depth}
            dragging={reorder.draggingId === l.id}
            dropPosition={reorder.drop?.id === l.id ? reorder.drop.position : undefined}
            collapsed={collapsed.has(l.id)}
            onCollapse={()=>setCollapsed(old=>{const next=new Set(old);if(next.has(l.id))next.delete(l.id);else next.add(l.id);return next;})}
            isTop={i === 0}
            isBottom={i === display.length - 1}
          />
        ))}
      </div>
    </aside>
  );
}

// ── Inspector ─────────────────────────────────────────────────────────────

function ColorControl({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <span className="xd-fx-color-value">
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      <span aria-hidden="true">{value.toUpperCase()}</span>
    </span>
  );
}

function BindingRow({
  layerId,
  paramKey,
  binding,
}: {
  layerId: string;
  paramKey: string;
  binding: FxBinding;
}) {
  const patch = (p: Partial<FxBinding>) =>
    useFxStore.getState().setBinding(layerId, paramKey, { ...binding, ...p });
  return (
    <span className="xd-fx-bind-row">
      <select
        className="xd-fx-select xd-fx-bind-src"
        aria-label="Interaction source"
        value={binding.source}
        onChange={(e) => patch({ source: e.target.value as FxBindSource })}
      >
        {FX_BIND_SOURCES.map((s) => (
          <option key={s} value={s}>
            {FX_BIND_LABELS[s]}
          </option>
        ))}
      </select>
      <input
        type="range"
        min={-1}
        max={1}
        step={0.01}
        value={binding.amount}
        title={`Amount ${Math.round(binding.amount * 100)}%`}
        aria-label="Interaction amount"
        onChange={(e) => patch({ amount: Number(e.target.value) })}
      />
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={binding.smooth ?? 0.3}
        className="xd-fx-bind-smooth"
        title={`Smoothing ${Math.round((binding.smooth ?? 0.3) * 100)}%`}
        aria-label="Interaction smoothing"
        onChange={(e) => patch({ smooth: Number(e.target.value) })}
      />
      <button
        type="button"
        className="xd-fx-bind-remove"
        onClick={() => useFxStore.getState().setBinding(layerId, paramKey, null)}
        aria-label="Remove binding"
      >
        <X size={10} />
      </button>
    </span>
  );
}

function ParamControl({
  layerId,
  spec,
  value,
  binding,
  keyframes,
}: {
  layerId: string;
  spec: FxParamSpec;
  value: FxLayer["params"][string] | undefined;
  binding?: FxBinding;
  keyframes?: { t: number; v: number }[];
}) {
  const set = (v: FxLayer["params"][string]) => useFxStore.getState().setParam(layerId, spec.key, v);

  if (spec.type === "boolean") {
    return <div className="xd-fx-field"><span>{spec.label}</span><button type="button" className="xd-fx-toggle" role="switch" aria-label={spec.label} aria-checked={Boolean(value ?? spec.default)} onClick={() => set(value ? 0 : 1)}>{value ? "On" : "Off"}<span /></button></div>;
  }

  if (spec.type === "color" || spec.type === "vector" || spec.type === "gradient") {
    return (
      <div className="xd-fx-field">
        <span>{spec.label}</span>
        <FxValueInput spec={spec} value={value??spec.default} onChange={set}/>
      </div>
    );
  }
  if (spec.type === "text") {
    return (
      <label className="xd-fx-field xd-fx-field-text">
        <span>{spec.label}</span>
        <input
          type="text"
          className="xd-fx-text"
          value={typeof value === "string" ? value : spec.default}
          onChange={(e) => set(e.target.value)}
        />
      </label>
    );
  }
  if (spec.type === "image" || spec.type === "video") {
    const isVideo = spec.type === "video";
    const file = typeof value === "string" ? value : "";
    const name = file.startsWith("data:") ? (isVideo ? "Embedded video" : "Embedded image") : file.split("/").pop();
    return (
      <div className="xd-fx-field xd-fx-field-text" role="group" aria-label={spec.label}>
        <span>{spec.label}</span>
        <div className="xd-fx-media-field">
          <button
            type="button"
            className="xd-fx-file"
            title={name || spec.label}
            onClick={() => {
              void openDialog({
                multiple: false,
                filters: isVideo
                  ? [{ name: "Video", extensions: ["mp4", "mov", "m4v", "webm"] }]
                  : [{ name: "Images", extensions: [...FX_IMAGE_EXTENSIONS] }],
              }).then(async (picked) => {
                if (typeof picked !== "string") return;
                // Copy into the app's scoped asset dir so the asset:// protocol
                // can actually load it (an arbitrary ~/Desktop path is blocked).
                try {
                  const stored = await ipc.assetStoreFile(picked);
                  if (isVideo ? stored.kind !== "video" : stored.kind !== "image") {
                    throw new Error(`Unsupported ${isVideo ? "video" : "image"} file`);
                  }
                  set(stored.filePath);
                } catch (e) {
                  log.error("fx source ingest", e);
                  toast.error("Couldn't load that file", {
                    body: e instanceof Error ? e.message : String(e),
                  });
                }
              });
            }}
          >
            {name || (isVideo ? "Choose video…" : "Choose image…")}
          </button>
          {file && <button type="button" title="Clear media" aria-label={`Clear ${spec.label}`} onClick={() => set("")}><X size={13} /></button>}
        </div>
      </div>
    );
  }
  if (spec.type === "select") {
    return (
      <label className="xd-fx-field">
        <span>{spec.label}</span>
        <select
          className="xd-fx-select"
          value={String(typeof value === "number" ? value : spec.default)}
          onChange={(e) => set(Number(e.target.value))}
        >
          {spec.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const num = typeof value === "number" ? value : spec.default;
  return (
    <div className="xd-fx-field xd-fx-field-number" role="group" aria-label={spec.label}>
      <span
        onDoubleClick={() => useFxStore.getState().resetParam(layerId, spec.key)}
        title="Double-click to reset"
      >
        {spec.label}{spec.unit ? ` (${spec.unit})` : ""}
      </span>
      <span className="xd-fx-slider-row">
        <input
          type="range"
          aria-label={`${spec.label} slider`}
          min={spec.min}
          max={spec.max}
          step={spec.step}
          value={num}
          onChange={(e) => set(Number(e.target.value))}
        />
        <FxNumberInput className="xd-fx-num" label={spec.label} min={spec.min} max={spec.max} step={spec.step} value={num} onChange={set}/>
        <button
          type="button"
          className={`xd-fx-bind-btn${binding ? " on" : ""}`}
          title={binding ? "Remove interaction binding" : "Add interaction binding"}
          aria-label={`${binding ? "Remove" : "Add"} ${spec.label} interaction`}
          aria-pressed={Boolean(binding)}
          onClick={(e) => {
            e.preventDefault();
            useFxStore
              .getState()
              .setBinding(
                layerId,
                spec.key,
                binding ? null : { source: "mouseX", amount: 0.5, smooth: 0.3 },
              );
          }}
        >
          <Zap size={10} />
        </button>
        <button
          type="button"
          className={`xd-fx-bind-btn${keyframes?.length ? " on" : ""}`}
          title="Add keyframe at the current time"
          aria-label={`Add ${spec.label} keyframe`}
          onClick={(e) => {
            e.preventDefault();
            const { scene, scrubTime } = useFxStore.getState();
            const dur = Math.max(0.1, scene.duration);
            const t01 = scrubTime !== null ? Math.min(1, Math.max(0, scrubTime / dur)) : (((fxClock.time % dur) + dur) % dur) / dur;
            useFxStore.getState().addKeyframe(layerId, spec.key, { t: t01, v: num });
          }}
        >
          <Diamond size={9} />
        </button>
      </span>
      {binding && (
        <BindingRow layerId={layerId} paramKey={spec.key} binding={binding} />
      )}
      {keyframes && keyframes.length > 0 && (
        <span className="xd-fx-keys">
          {keyframes.map((k, i) => (
            <button
              key={`${k.t}-${i}`}
              type="button"
              className="xd-fx-key-chip"
              title={`t ${(k.t * 100).toFixed(0)}% · ${k.v} — click to remove`}
              onClick={(e) => {
                e.preventDefault();
                useFxStore.getState().removeKeyframe(layerId, spec.key, i);
              }}
            >
              ◆ {(k.t * 100).toFixed(0)}%
            </button>
          ))}
        </span>
      )}
    </div>
  );
}

function MaskSelect({ layer }: { layer: FxLayer }) {
  const layers = useFxStore((s) => s.scene.layers);
  // Only true source layers (shape/text/image) make sense as masks — not
  // effects that merely carry an auxiliary texture (glyph dither's atlas).
  const candidates = layers.filter(
    (l) => l.id !== layer.id && fxLayerEffect(l)?.category === "source",
  );
  if (candidates.length === 0) return null;
  return (
    <div className="xd-fx-mask-controls"><label className="xd-fx-field">
      <span title="Mask by source layer alpha">Mask</span>
      <select
        className="xd-fx-select"
        value={layer.maskLayerId ?? ""}
        onChange={(e) =>
          useFxStore.getState().setMask(layer.id, e.target.value || null)
        }
      >
        <option value="">None</option>
        {candidates.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </label>{layer.maskLayerId && <div className="xd-fx-field"><span>Invert mask</span><button type="button" className="xd-fx-toggle" role="switch" aria-label="Invert mask" aria-checked={Boolean(layer.maskInvert)} onClick={() => useFxStore.getState().patchLayer(layer.id, { maskInvert: !layer.maskInvert })}>{layer.maskInvert ? "On" : "Off"}<span /></button></div>}</div>
  );
}

function SelectionNumber({axis,value,onCommit}:{axis:"x"|"y"|"w"|"h";value:number;onCommit:(value:number)=>void}) {
  const [draft,setDraft]=useState(String(value));
  const focused=useRef(false),cancel=useRef(false);
  useEffect(()=>{if(!focused.current)setDraft(String(value));},[value]);
  return <input type="number" aria-label={`Selection ${axis}`} step="1" min={axis==="w"||axis==="h"?.1:undefined} value={focused.current?draft:value}
    onFocus={()=>{focused.current=true;setDraft(String(value));}}
    onChange={e=>setDraft(e.target.value)}
    onBlur={()=>{focused.current=false;const next=Number(draft);if(!cancel.current&&draft.trim()&&Number.isFinite(next)&&next!==value)onCommit(next);cancel.current=false;setDraft(String(value));}}
    onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();e.currentTarget.blur();}else if(e.key==="Escape"){e.preventDefault();e.stopPropagation();cancel.current=true;e.currentTarget.blur();}}}/>;
}

function SelectionControls() {
  const scene=useFxStore(s=>s.scene),ids=useFxStore(s=>s.selectedLayerIds);
  const [linked,setLinked]=useState(true);
  const box=selectionBounds(scene,ids);
  if(!box)return null;
  const setDimension=(axis:"x"|"y"|"w"|"h",value:number)=>{
    if(!Number.isFinite(value))return;
    const center=[box.x+box.w/2,box.y+box.h/2];
    let delta;
    if(axis==="x"||axis==="y")delta=affine.translate(axis==="x"?value/scene.width-center[0]!:0,axis==="y"?value/scene.height-center[1]!:0);
    else {
      const scale=Math.max(.01,value/(axis==="w"?scene.width*box.w:scene.height*box.h));
      delta=affine.around(center[0]!,center[1]!,linked||axis==="w"?scale:1,linked||axis==="h"?scale:1,0,scene.width/scene.height);
    }
    useFxStore.getState().transformLayers(ids,delta);
  };
  return <section className="xd-fx-selection-controls" aria-label="Selection transform">
    <div className="xd-fx-selection-dimensions">{(["x","y","w","h"] as const).map(axis=><label key={axis}><span>{axis.toUpperCase()}</span><SelectionNumber axis={axis} value={Math.round((axis==="x"?box.x+box.w/2:axis==="y"?box.y+box.h/2:box[axis])*(axis==="x"||axis==="w"?scene.width:scene.height)*10)/10} onCommit={value=>setDimension(axis,value)}/></label>)}</div>
    <button type="button" className="xd-fx-ratio" aria-pressed={linked} onClick={()=>setLinked(!linked)}>{linked?"Ratio locked":"Independent width / height"}</button>
    <div className="xd-fx-align" role="group" aria-label={ids.length>1?"Align selection":"Align to artboard"}>{["Left","Center X","Right","Top","Center Y","Bottom"].map((label,index)=><button type="button" key={label} title={`Align ${label.toLowerCase()}`} aria-label={`Align ${label.toLowerCase()}`} onClick={()=>useFxStore.getState().alignLayers(index)}>{["⊢","↔","⊣","⊤","↕","⊥"][index]}</button>)}</div>
    {selectionRoots(scene.layers,ids).length>=3&&<div className="xd-fx-distribute"><button type="button" onClick={()=>useFxStore.getState().distributeLayers("x")}>Distribute X</button><button type="button" onClick={()=>useFxStore.getState().distributeLayers("y")}>Distribute Y</button></div>}
    <p>Shift: constrain / keep ratio. Option: bypass snap / resize from center.</p>
  </section>;
}

// A long slider drag should undo in one step, even after stopping to inspect a frame.
function useSliderGesture() {
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  return (event: React.PointerEvent) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.type !== "range" || target.disabled
      || event.button !== 0 || !event.isPrimary) return;
    cleanup.current?.();
    const id = event.pointerId;
    const finish = () => {
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("blur", finish);
      cleanup.current = null;
      useFxStore.getState().endGesture();
    };
    const release = (e: PointerEvent) => { if (e.pointerId === id) finish(); };
    cleanup.current = finish;
    useFxStore.getState().beginGesture();
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("blur", finish);
  };
}

function FxInspector({ paint, setPaint, onFluidBurst }: {
  paint: boolean;
  setPaint: (value: boolean) => void;
  onFluidBurst: (layerId: string) => void;
}) {
  const scene = useFxStore((s) => s.scene);
  const breakpointId=useFxStore(s=>s.editBreakpointId),previewWidth=useFxStore(s=>s.previewWidth),variationId=useFxStore(s=>s.activeVariationId);
  const [tab,setTab]=useState<"design"|"events">("design");
  const selectedId = useFxStore((s) => s.selectedLayerId);
  const selectedIds = useFxStore((s) => s.selectedLayerIds);
  const [shaderModal, setShaderModal] = useState(false);
  const [copied, setCopied] = useState<{ effectId: string; params: FxLayer["params"] } | null>(null);
  const resolved=fxRuntime.resolve(scene,previewWidth??scene.width,variationId??undefined);
  const layer = resolved.layers.find((l) => l.id === selectedId) ?? null;
  const spec = layer ? fxLayerEffect(layer) : undefined;
  const onSliderDown = useSliderGesture();
  const isFluid = spec?.id === "fluidSimulation";
  const layerFields = layer && spec ? <>
    {spec.category === "effect" && <label className="xd-fx-field"><span>Apply to</span><select className="xd-fx-select" aria-label="Effect target" value={layer.targetLayerId ?? ""} onChange={e => useFxStore.getState().patchLayer(layer.id, { targetLayerId: e.target.value || undefined })}><option value="">Stack below</option>{scene.layers.filter(l => fxLayerEffect(l)?.category !== "effect").map(l => <option value={l.id} key={l.id}>{l.name}</option>)}</select></label>}
    {spec.category !== "effect" && <>
      <SelectionControls />
      <label className="xd-fx-field"><span>Parent</span><select className="xd-fx-select" aria-label="Parent group" value={layer.parentId ?? ""} onChange={e=>useFxStore.getState().reparentLayer(layer.id,e.target.value||undefined)}><option value="">Scene</option>{scene.layers.filter(l=>l.effectId==="group"&&canReparent(scene.layers,layer.id,l.id)).map(l=><option value={l.id} key={l.id}>{l.name}</option>)}</select></label>
      {layer.placement&&<div className="xd-fx-inspector-actions"><button type="button" title="Remove the placement applied by canvas edits and reparenting" onClick={()=>useFxStore.getState().patchLayer(layer.id,{placement:undefined})}>Reset canvas placement</button></div>}
    </>}
    {layer.effectId==="group"&&<button type="button" className="xd-fx-ungroup" disabled={layer.opacity!==1||Boolean(layer.blend&&layer.blend!=="normal")||Boolean(layer.maskLayerId||layer.params.clip||layer.bindings||layer.keyframes)||scene.layers.some(l=>l.targetLayerId===layer.id)} title="Ungroup requires normal blend, full opacity and no group effects, mask, clipping or motion" onClick={()=>useFxStore.getState().ungroupLayer(layer.id)}><Ungroup size={12}/> Ungroup</button>}
    <label className="xd-fx-field">
      <span>Blend</span>
      <select
        className="xd-fx-select"
        value={layer.blend ?? "normal"}
        onChange={(e) =>
          useFxStore
            .getState()
            .patchLayer(layer.id, { blend: e.target.value as FxBlendMode })
        }
      >
        {FX_BLEND_MODES.map((m) => (
          <option key={m} value={m}>
            {m[0]!.toUpperCase() + m.slice(1)}
          </option>
        ))}
      </select>
    </label>
    <label className="xd-fx-field xd-fx-field-number xd-fx-field-opacity">
      <span>Opacity</span>
      <span className="xd-fx-slider-row">
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={layer.opacity}
          onChange={(e) =>
            useFxStore
              .getState()
              .patchLayer(layer.id, { opacity: Number(e.target.value) })
          }
        />
        <span className="xd-fx-num-label">
          {Math.round(layer.opacity * 100)}%
        </span>
      </span>
    </label>
  </> : null;

  return (
    <aside className="xd-fx-inspector">
      {selectedIds.length>1 ? <><div className="xd-fx-panel-head"><span>{selectedIds.length} selected</span></div><SelectionControls/><div className="xd-fx-inspector-actions"><button type="button" onClick={()=>useFxStore.getState().groupSelection()}>Group selection</button></div></> : layer && spec ? (
        <>
          <div className="xd-fx-panel-head">
            <span>{spec.label}</span>
            <button
              type="button"
              className="xd-fx-add"
              onClick={() => useFxStore.getState().randomizeLayer(layer.id)}
              title="Randomize parameters"
              aria-label="Randomize parameters"
            >
              <Dices size={13} />
            </button>
          </div>
          <nav className="xd-fx-inspector-tabs" aria-label="Layer inspector"><button type="button" aria-pressed={tab==="design"} onClick={()=>setTab("design")}>Design</button><button type="button" aria-pressed={tab==="events"} onClick={()=>setTab("events")}>Events{layer.events?.length?` · ${layer.events.length}`:""}</button></nav>
          {breakpointId&&<div className="xd-fx-context-notice">{scene.breakpoints?.find(b=>b.id===breakpointId)?.name} overrides <button type="button" onClick={()=>useFxStore.getState().setEditBreakpoint(null)}>Edit base</button></div>}
          {tab==="events"?<FxEventsPanel layer={layer}/>:<>
          <div className="xd-fx-inspector-actions">
            <button type="button" aria-label="Copy settings" title="Copy settings" onClick={() => setCopied({ effectId: layer.effectId, params: { ...layer.params } })}>Copy</button>
            <button type="button" disabled={copied?.effectId !== layer.effectId} onClick={() => copied && useFxStore.getState().setParams(layer.id, copied.params)}>Paste</button>
            <button type="button" onClick={() => useFxStore.getState().resetLayer(layer.id)}>Reset</button>
          </div>
          <div className="xd-fx-fields" onPointerDownCapture={onSliderDown}>
            {layer.effectId === "fluidSimulation" && (
              <div className="xd-fx-fluid-actions">
                <div className="xd-fx-inspector-actions">
                  <button type="button" aria-pressed={paint} disabled={layer.hidden || layerLocked(scene.layers, layer.id)} onClick={() => setPaint(!paint)}>Paint fluid</button>
                  <button type="button" disabled={layer.hidden || layerLocked(scene.layers, layer.id)} onClick={() => onFluidBurst(layer.id)}>Random splats</button>
                </div>
                {paint && <p>Move across the artboard to add dye. On touchscreens, swipe.</p>}
              </div>
            )}
            {layer.effectId === "ascii" && <FxGlyphPreview layer={layer} />}
            {!isFluid && layerFields}
            {layer.effectId === FX_CUSTOM_ID && (
              <button
                type="button"
                className="xd-fx-file"
                onClick={() => setShaderModal(true)}
              >
                Edit shader… (GLSL / Claude)
              </button>
            )}
            {!isFluid && <MaskSelect layer={layer} />}
            {inspectorSections(spec, layer).map(([section, params]) => (
              <details className="xd-fx-param-section" key={section} open={section !== "Advanced" && section !== "Sprite"}>
                <summary>{section}</summary>
                {params.map((p) => (
                  <ParamControl
                    key={p.key}
                    layerId={layer.id}
                    spec={p}
                    value={layer.params[p.key]}
                    binding={layer.bindings?.[p.key]}
                    keyframes={layer.keyframes?.[p.key]}
                  />
                ))}
              </details>
            ))}
            {isFluid && <details className="xd-fx-param-section"><summary>Layer</summary>{layerFields}<MaskSelect layer={layer} /></details>}
          </div>
          </>}
          {shaderModal && layer.effectId === FX_CUSTOM_ID && (
            <FxShaderModal
              layerId={layer.id}
              initialCode={customCodeOf(layer)}
              onClose={() => setShaderModal(false)}
            />
          )}
        </>
      ) : (
        <>
          <div className="xd-fx-panel-head">
            <span>Artboard</span>
          </div>
          <div className="xd-fx-fields">
            <label className="xd-fx-field"><span>Canvas size</span><select aria-label="Artboard preset" className="xd-fx-select" value={FX_ARTBOARDS.find(a => a.width === scene.width && a.height === scene.height)?.label ?? "Custom"} onChange={e => { const a = FX_ARTBOARDS.find(a => a.label === e.target.value); if (a) useFxStore.getState().patchScene({ width: a.width, height: a.height }); }}><option value="Custom">Custom</option>{FX_ARTBOARDS.map(a => <option key={a.label} value={a.label}>{a.label} · {a.width} × {a.height}</option>)}</select></label>
            <label className="xd-fx-field">
              <span>Background</span>
              <ColorControl
                label="Background"
                value={scene.background}
                onChange={(background) =>
                  useFxStore.getState().patchScene({ background })
                }
              />
            </label>
            <div className="xd-fx-inspector-guide"><h3>Build in layers.</h3><p>Generators create visuals. Effects can transform one object or the stack below them. Media layers add text, shapes, images and video.</p><p><Zap size={12} /> Bind any numeric property to the pointer, hover, entrance, page scroll or audio.</p><p><Diamond size={12} /> Set keyframes and refine their timing below.</p></div>
          </div>
        </>
      )}
      <FxCustomizationPanel layer={layer}/>
    </aside>
  );
}

// ── Shell ─────────────────────────────────────────────────────────────────

export function FxEditor({ embedded = false }: { embedded?: boolean }) {
  const [preview, setPreview] = useState(false);
  const [library, setLibrary] = useState<FxLibraryGroup | null>(null);
  const [paint, setPaint] = useState(true);
  const fluidBursts = useRef(new Map<string, number>());
  const paintableLayerId = useFxStore(s => {
    if (s.selectedLayerIds.length !== 1) return null;
    const layer = s.scene.layers.find(l => l.id === s.selectedLayerId);
    return layer?.effectId === "fluidSimulation" && !layer.hidden && !layerLocked(s.scene.layers, layer.id) ? layer.id : null;
  });
  const showPerf = useFxStore((s) => s.showPerf);
  return (
    <>
      <div
        className={`xd-fx-shell${embedded ? " embedded" : ""}${preview ? " preview-mode" : ""}`}
        // Focusable so ⌘Z works after clicking the canvas or a layer row, where
        // nothing else would hold focus. Interactive children keep their own.
        tabIndex={-1}
        style={{ outline: "none" }}
        onPointerDownCapture={(e) => {
          if (!(e.target as Element).closest("input, textarea, select, button, [contenteditable]")) {
            e.currentTarget.focus({ preventScroll: true });
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && preview) { setPreview(false); return; }
          const action = fxHistoryShortcut(e.nativeEvent);
          if (!action) return;
          e.preventDefault();
          e.stopPropagation();
          useFxStore.getState()[action]();
        }}
      >
        <FxLayersPanel />
        <div className="xd-fx-stage">
          <FxToolbar preview={preview} setPreview={setPreview} openTemplates={() => setLibrary("templates")} />
          {!preview&&<FxResponsiveControls/>}
          <div className="xd-fx-stage-body">
            <FxViewport preview={preview} paintLayer={paint && !preview ? paintableLayerId : null} fluidBursts={fluidBursts} openLibrary={setLibrary} />
            {showPerf && <PerfHud />}
          </div>
          <FxTimelineEditor clock={fxClock} defaultExpanded={!embedded} />
        </div>
        <FxInspector paint={paint && paintableLayerId !== null} setPaint={setPaint}
          onFluidBurst={id => fluidBursts.current.set(id, (fluidBursts.current.get(id) ?? 0) + 1)} />
        {library && <FxEffectBrowser initialGroup={library} onClose={() => setLibrary(null)} />}
      </div>
      <FxAssistPanel />
    </>
  );
}
