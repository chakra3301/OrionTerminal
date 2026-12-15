import { useContext, useEffect, useRef, type RefObject } from "react";
import { useVisualActivity } from "@/components/effects/useVisualActivity";
import { WindowOcclusionContext } from "@/shell/WindowOcclusionContext";
import markFallback from "./orion-chrome-mark.png";
import type { mountBrowserMark } from "./browserMarkRenderer";

export function BrowserMark({ surface }: { surface: RefObject<HTMLDivElement | null> }) {
  const occluded = useContext(WindowOcclusionContext);
  const { ref, active } = useVisualActivity<HTMLCanvasElement>(!occluded);
  const mark = useRef<Awaited<ReturnType<typeof mountBrowserMark>>>(undefined);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const lifetime = new AbortController();
    const { signal } = lifetime;
    void import("./browserMarkRenderer").then(async ({ mountBrowserMark }) => {
      if (signal.aborted) return;
      const renderer = await mountBrowserMark(canvas, signal);
      if (!signal.aborted) mark.current = renderer;
    }).catch(() => undefined);
    return () => {
      mark.current = undefined;
      lifetime.abort();
    };
  }, [ref]);

  useEffect(() => {
    const page = surface.current;
    const canvas = ref.current;
    if (!active || !page || !canvas) return;
    const move = (event: PointerEvent) => {
      const bounds = canvas.getBoundingClientRect();
      const x = (event.clientX - bounds.left - bounds.width / 2) / page.clientWidth;
      const y = (event.clientY - bounds.top - bounds.height / 2) / page.clientHeight;
      mark.current?.aim(x, y);
    };
    const leave = () => mark.current?.aim(0, 0);
    page.addEventListener("pointermove", move, { passive: true });
    page.addEventListener("pointerleave", leave);
    return () => {
      page.removeEventListener("pointermove", move);
      page.removeEventListener("pointerleave", leave);
      mark.current?.reset();
    };
  }, [active, ref, surface]);

  return <div className="orion-browser-mark" aria-hidden="true">
    <canvas ref={ref} />
    <img src={markFallback} alt="" draggable={false} />
  </div>;
}
