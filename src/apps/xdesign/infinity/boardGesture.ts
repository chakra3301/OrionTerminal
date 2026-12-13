import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { dragBoardRect, type BoardRect, type InfinityBoard } from "./model";
import { commitBoardLayout, useInfinity } from "./runtime";

type Preview = { board: InfinityBoard; rect: BoardRect };
type Point = Pick<PointerEvent, "clientX" | "clientY" | "shiftKey">;
type Motion = { board: InfinityBoard; resize: boolean } | { pan: (dx: number, dy: number) => void };

/** Keep motion out of autosave and history until pointer-up. Use the last
 * pointer position even when the browser delivers up before the next paint. */
export function useBoardGesture(zoom: number, suspended = false) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), [suspended]);
  const begin = (event: ReactPointerEvent<HTMLElement>, motion: Motion) => {
    if (cancel.current || suspended || event.button > 1 || !Number.isFinite(zoom) || zoom <= 0) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.currentTarget;
    const { pointerId, clientX, clientY } = event;
    const root = target.closest<HTMLElement>(".xd-infinity-surface,.xd-infinity-canvas");
    root?.focus({ preventScroll: true });
    target.setPointerCapture?.(pointerId);
    const initialProject = useInfinity.getState().projectId;
    let previousX = clientX, previousY = clientY;
    let frame = 0;
    let point: Point = event;
    const rectAt = (p: Point) => {
      if ("pan" in motion) return null;
      const x = p.clientX - clientX, y = p.clientY - clientY;
      return Math.hypot(x, y) < 3 ? null : dragBoardRect(motion.board, x / zoom, y / zoom, motion.resize, p.shiftKey);
    };
    const apply = () => {
      frame = 0;
      if ("pan" in motion) {
        const dx = point.clientX - previousX, dy = point.clientY - previousY;
        previousX = point.clientX;
        previousY = point.clientY;
        if (dx || dy) motion.pan(dx, dy);
      } else {
        const rect = rectAt(point);
        setPreview(rect ? { board: motion.board, rect } : null);
      }
    };
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      point = e;
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const stop = () => {
      cancel.current = null;
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", finish, true);
      window.removeEventListener("pointercancel", abort, true);
      target.removeEventListener("lostpointercapture", abort);
      window.removeEventListener("blur", stop);
      window.removeEventListener("keydown", key, true);
      if (target.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId);
      setPreview(null);
    };
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      stop();
      if (useInfinity.getState().projectId !== initialProject) return;
      if ("pan" in motion) { point = e; apply(); return; }
      const rect = rectAt(e);
      if (rect) commitBoardLayout(motion.board, rect);
    };
    const abort = (e: PointerEvent) => { if (e.pointerId === pointerId) stop(); };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        stop();
      }
    };
    cancel.current = stop;
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", finish, true);
    window.addEventListener("pointercancel", abort, true);
    target.addEventListener("lostpointercapture", abort);
    window.addEventListener("blur", stop);
    window.addEventListener("keydown", key, true);
  };
  return { begin, preview, active: () => !!cancel.current };
}
