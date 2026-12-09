import { useEffect, useRef } from "react";
import { useVisualActivity } from "@/components/effects/useVisualActivity";
import { orbModel, particlePhysics } from "./orbModel";
import { drawOrb, type OrbCanvas } from "./orbCanvas";

const MODEL = orbModel();
const ACTIVITY_SIZE = 44;

export function RosieMark({ size, animate = true }: { size: number; animate?: boolean }) {
  const { ref, active } = useVisualActivity<HTMLSpanElement>(animate);
  return <span ref={ref} className="ot-rosie-mark" aria-hidden="true">
    <RosieOrb variant="activity" size={size} reduced={!active} />
  </span>;
}

export function RosieOrb({ reduced, variant = "dock", size }: { reduced: boolean; variant?: "dock" | "activity" | "rail"; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const inline = variant === "activity";
  const inRail = variant === "rail";
  const canvasSize = inline ? size ?? ACTIVITY_SIZE : 96;
  useEffect(() => {
    const cv = ref.current, x = cv?.getContext("2d");
    if (!cv || !x) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2) * 1.25;
    const P = Math.round(canvasSize * pixelRatio);
    const q = pixelRatio * (inline ? 0.56 * canvasSize / ACTIVITY_SIZE : 1);
    const style = getComputedStyle(cv);
    cv.width = cv.height = P;
    const orb: OrbCanvas = { x, P, R: 25 * q, q, model: MODEL,
      color: style.getPropertyValue("--dock-cyan").trim(), coreColor: style.getPropertyValue("--dock-orb-core").trim(), m: null, last: null,
      st: { shell: particlePhysics(MODEL.shell), nodes: particlePhysics(MODEL.nodes), spikes: particlePhysics(MODEL.spikes), core: particlePhysics(MODEL.core) },
      nodeXY: new Float32Array(MODEL.nodes.pts.length * 3) };
    // Theme previews rewrite the root accent live. Recolor the canvas without
    // restarting its particle motion; the rail junction consumes the same token in CSS.
    const syncAccent = () => {
      const accent = getComputedStyle(cv).getPropertyValue("--ui-accent").trim();
      if (/^#[0-9a-f]{6}$/i.test(accent)) orb.color = orb.coreColor = accent;
      if (reduced) drawOrb(orb, 0, true);
    };
    let accentObserver: MutationObserver | undefined;
    if (inRail) {
      syncAccent();
      accentObserver = new MutationObserver(syncAccent);
      accentObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-theme"] });
    }
    if ((inline || inRail) && reduced) {
      if (!inRail) drawOrb(orb, 0, true);
      return () => accentObserver?.disconnect();
    }
    const leave = () => { orb.m = orb.last = null; };
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch" || (inline && event.buttons !== 0)) { leave(); return; }
      const r = cv.getBoundingClientRect();
      if (!r.width || !r.height || event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) {
        leave();
        return;
      }
      orb.m = { x: (event.clientX - r.left) * P / r.width, y: (event.clientY - r.top) * P / r.height };
    };
    let frame = 0;
    const start = performance.now();
    const speed = inline ? 1.65 : 1;
    const draw = (now: number) => {
      drawOrb(orb, (now - start) / 1000 * speed, reduced);
      frame = requestAnimationFrame(draw);
    };
    const visibility = () => {
      cancelAnimationFrame(frame); leave();
      if (!document.hidden) frame = requestAnimationFrame(draw);
    };
    const pointerTarget: GlobalEventHandlers = inline ? cv : window;
    const leaveEvent = inline ? "pointerleave" : "mouseleave";
    pointerTarget.addEventListener("pointermove", move);
    pointerTarget.addEventListener(leaveEvent, leave);
    pointerTarget.addEventListener("pointercancel", leave);
    document.addEventListener("visibilitychange", visibility);
    visibility();
    return () => {
      cancelAnimationFrame(frame);
      accentObserver?.disconnect();
      pointerTarget.removeEventListener("pointermove", move);
      pointerTarget.removeEventListener(leaveEvent, leave);
      pointerTarget.removeEventListener("pointercancel", leave);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [canvasSize, inline, inRail, reduced]);
  return <canvas ref={ref} className={inline ? "ot-rosie-activity-orb" : "ot-dock-orb"}
    data-reactive={inline && !reduced ? "true" : undefined}
    style={inline && size !== undefined ? { width: size, height: size } : undefined} aria-hidden="true" />;
}
