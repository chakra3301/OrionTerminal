import { Component, useEffect, useRef, type ReactNode } from 'react';
import { getAppState, setAppState } from '@/lib/db';
import { log } from '@/lib/log';
import { createDrawing } from './drawing';
import { prepareSound, type BootSound } from './sound';
import { useBootSound } from './preferences';
import { BootTimeline, bootPlan, FADE_DUR, Lifetime, LOAD_LIMIT_MS, markPlayed, pickMode, type BootMode } from './policy';
import './boot.css';

type Props = { ready: boolean; onReveal: () => void; onDone: () => void };
class BootBoundary extends Component<Props & { children: ReactNode; onFailure: (error: unknown) => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  override componentDidCatch(error: unknown) { this.props.onFailure(error); }
  override render() { return this.state.failed ? <FailedBoot {...this.props} /> : this.props.children; }
}
function FailedBoot({ ready, onReveal, onDone }: Props) {
  const element = useRef<HTMLDivElement>(null);
  const callbacks = useRef({ onReveal, onDone }); callbacks.current = { onReveal, onDone };
  useEffect(() => {
    if (!ready) return;
    callbacks.current.onReveal();
    const start = performance.now(); let frame = 0;
    const fade = (now: number) => {
      const t = Math.min(1, (now - start) / (FADE_DUR * 1000));
      if (element.current) element.current.style.opacity = String(1 - t * t * (3 - 2 * t));
      if (t >= 1) callbacks.current.onDone(); else frame = requestAnimationFrame(fade);
    };
    frame = requestAnimationFrame(fade); return () => cancelAnimationFrame(frame);
  }, [ready]);
  return <div ref={element} className="ot-boot" aria-hidden="true" />;
}
function BootCanvas({ ready, onReveal, onDone }: Props) {
  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const props = useRef({ ready, onReveal, onDone }); props.current = { ready, onReveal, onDone };
  useEffect(() => {
    const lifetime = new Lifetime(), drawingLife = new Lifetime(), soundLife = new Lifetime();
    lifetime.add(() => drawingLife.dispose()); lifetime.add(() => soundLife.dispose());
    markPlayed();
    const mountedAt = performance.now();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let mode: BootMode = 'later', timeline = new BootTimeline(bootPlan(mode, reduced));
    let drawing: ReturnType<typeof createDrawing> | undefined, sound: BootSound | null = null;
    let loaded = false, modelsReady = false, startedAt = 0, fadeAt: number | null = null;
    let failed = false, skipped = false, seen = false, lastTime = -1, frame = 0, lastFrameAt: number | null = null;
    const noteSeen = () => {
      if (seen || mode !== 'first') return;
      seen = true;
      void setAppState('boot.seen', true).catch(error => log.warn('boot.seen save failed', error));
    };
    const fail = (error: unknown) => {
      if (lifetime.disposed || failed) return;
      log.warn('boot unavailable; revealing startup', error);
      failed = true; timeline.fail(); drawingLife.dispose(); soundLife.dispose(); sound = null;
    };
    const skip = (event: Event) => {
      event.preventDefault(); event.stopImmediatePropagation();
      skipped = true; timeline.skip(); noteSeen();
    };
    window.addEventListener('keydown', skip, true);
    stage.current!.addEventListener('pointerdown', skip, true);
    const element = stage.current!;
    lifetime.add(() => { window.removeEventListener('keydown', skip, true); element.removeEventListener('pointerdown', skip, true); });
    const start = () => {
      if (lifetime.disposed || loaded || failed) return;
      loaded = true; startedAt = performance.now();
      if (fadeAt !== null) { soundLife.dispose(); sound = null; }
      if (skipped) timeline.skip();
      sound?.start(timeline.plan.start);
    };
    const deadline = setTimeout(() => {
      if (lifetime.disposed || loaded || failed) return;
      soundLife.dispose(); sound = null;
      if (modelsReady) start(); else fail(new Error('Boot assets exceeded 4 s'));
    }, LOAD_LIMIT_MS);
    lifetime.add(() => clearTimeout(deadline));
    void (async () => {
      mode = await pickMode(() => getAppState('boot.seen'));
      if (skipped) noteSeen();
      if (lifetime.disposed || failed) return;
      timeline = new BootTimeline(bootPlan(mode, reduced));
      if (skipped) { timeline.skip(); noteSeen(); }
      const fonts = Promise.all([
        document.fonts?.load('500 28px "JetBrains Mono"'), document.fonts?.load('400 20px "JetBrains Mono"'), document.fonts?.load('500 34px "JetBrains Mono"'),
      ]);
      const modelAt = performance.now();
      drawing = createDrawing(element, canvas.current!, mode, drawingLife, fail, fonts);
      const models = drawing.models.then(() => {
        if (lifetime.disposed || failed) return;
        modelsReady = true; performance.measure('boot.models', { start: modelAt });
      });
      const audio = useBootSound.getState().hydrate().then(async () => {
        if (soundLife.disposed) return;
        const prepared = await prepareSound(mode, { enabled: useBootSound.getState().enabled, reduced }, soundLife);
        if (!loaded && !soundLife.disposed) sound = prepared;
      });
      await Promise.all([models, fonts, audio]);
      start();
    })().catch(fail);
    const loop = (now: number) => {
      if (lifetime.disposed) return;
      try {
        const elapsed = loaded ? (sound ? sound.time() - timeline.plan.start : (now - startedAt) / 1000) : 0;
        const state = timeline.step(elapsed, props.current.ready);
        if ((loaded || failed || skipped) && state.fade && fadeAt === null) {
          fadeAt = now; noteSeen(); sound?.reveal(timeline.plan.fade);
          if (!loaded) { failed = true; drawingLife.dispose(); soundLife.dispose(); sound = null; }
          props.current.onReveal();
        }
        if (loaded && state.time >= timeline.plan.fade && fadeAt === null) sound?.hold();
        const progress = fadeAt === null ? 0 : Math.min(1, (now - fadeAt) / (FADE_DUR * 1000));
        const time = reduced ? timeline.plan.start : state.time + (fadeAt === null ? 0 : progress * FADE_DUR);
        if (loaded && !failed && (time !== lastTime || lastTime < 0)) {
          const drawAt = performance.now();
          drawing?.render(time);
          performance.measure('boot.frame', { start: drawAt });
          if (lastFrameAt !== null) performance.measure('boot.frame-interval', { start: lastFrameAt, end: now });
          lastFrameAt = now;
          if (lastTime < 0) performance.measure('boot.first-frame', { start: mountedAt });
          lastTime = time;
        }
        element.style.opacity = String(1 - progress * progress * (3 - 2 * progress));
        if (progress >= 1) { lifetime.dispose(); props.current.onDone(); return; }
      } catch (error) { fail(error); }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    lifetime.add(() => cancelAnimationFrame(frame));
    return () => lifetime.dispose();
  }, []);
  return <div ref={stage} className="ot-boot" aria-label="Orion Studio is starting" role="status"><canvas ref={canvas} aria-hidden="true" /></div>;
}
export function BootScreen(props: Props) {
  // The fallback shares the same readiness/reveal contract even if React cannot mount the renderer.
  return <BootBoundary {...props} onFailure={error => log.error('boot render failed', error)}><BootCanvas {...props} /></BootBoundary>;
}
