import { useEffect, useLayoutEffect, useRef } from "react";

const HOLD_MS = 200;
type Press = { key: string; from: string; to: string; start: number; released: boolean };

/** A tap latches the tool. Holding its shortcut borrows it until key-up.
 * Let the borrowed tool finish any active drag or multi-point gesture first. */
export function useSpringTool(tool: string, select: (id: string) => void, drawing: () => boolean, documentId?: string) {
  const press = useRef<Press | null>(null);
  const latest = useRef({ tool, drawing, select });
  function restore() {
    const held = press.current;
    if (!held || !held.released || latest.current.drawing()) return;
    press.current = null;
    if (latest.current.tool === held.to) latest.current.select(held.from);
  }
  useLayoutEffect(() => {
    latest.current = { tool, drawing, select };
    if (press.current && press.current.to !== tool) press.current = null;
    restore();
  });
  useEffect(() => {
    const release = (event: KeyboardEvent) => {
      const held = press.current;
      if (!held || held.key !== event.key.toUpperCase()) return;
      if (event.timeStamp - held.start < HOLD_MS) press.current = null;
      else { held.released = true; restore(); }
    };
    const blur = () => {
      if (press.current) { press.current.released = true; restore(); }
    };
    window.addEventListener("keyup", release, true);
    window.addEventListener("blur", blur);
    window.addEventListener("pointerup", restore);
    window.addEventListener("pointercancel", restore);
    return () => {
      press.current = null;
      window.removeEventListener("keyup", release, true);
      window.removeEventListener("blur", blur);
      window.removeEventListener("pointerup", restore);
      window.removeEventListener("pointercancel", restore);
    };
  }, [documentId]);
  return (id: string, key?: string, timeStamp = 0) => {
    press.current = key && id !== tool ? { key, from: tool, to: id, start: timeStamp, released: false } : null;
    select(id);
  };
}
