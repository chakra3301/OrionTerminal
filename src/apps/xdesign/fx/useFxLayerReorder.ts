import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { canReparent } from "./fxComposition";
import { useFxStore } from "./fxStore";

type Drop = { id: string; position: "before" | "after" | "inside" };
type Drag = {
  id: string; pointerId: number; row: HTMLElement; list: HTMLDivElement;
  startX: number; startY: number; x: number; y: number; alt: boolean; active: boolean;
};

function destination(drag: Drag): Drop | null {
  const bounds = drag.list.getBoundingClientRect();
  if (drag.x < bounds.left || drag.x > bounds.right || drag.y < bounds.top || drag.y > bounds.bottom) return null;
  const rows = [...drag.list.querySelectorAll<HTMLElement>("[data-layer-id]")];
  const row = rows.find(row => drag.y <= row.getBoundingClientRect().bottom) ?? rows.at(-1);
  if (!row || row.dataset.layerId === drag.id) return null;
  const layers = useFxStore.getState().scene.layers;
  const source = layers.find(l => l.id === drag.id), target = layers.find(l => l.id === row.dataset.layerId);
  if (!source || !target) return null;
  if (drag.alt && target.effectId === "group" && canReparent(layers, source.id, target.id)) return { id: target.id, position: "inside" };
  if (source.parentId !== target.parentId || source.targetLayerId !== target.targetLayerId) return null;
  const r = row.getBoundingClientRect();
  return { id: target.id, position: drag.y < r.top + r.height / 2 ? "before" : "after" };
}

export function useFxLayerReorder() {
  const drag = useRef<Drag | null>(null), frame = useRef(0), suppressClick = useRef(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);

  const clear = () => {
    const current = drag.current;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    if (current?.row.hasPointerCapture(current.pointerId)) current.row.releasePointerCapture(current.pointerId);
    setDraggingId(null); setDrop(null);
  };
  useEffect(() => {
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("blur", clear);
      cancelAnimationFrame(frame.current);
      const current = drag.current; drag.current = null;
      if (current?.row.hasPointerCapture(current.pointerId)) current.row.releasePointerCapture(current.pointerId);
    };
  }, []);

  const tick = () => {
    const current = drag.current;
    if (!current?.active) return;
    const r = current.list.getBoundingClientRect();
    if (current.x >= r.left && current.x <= r.right && current.y >= r.top && current.y <= r.bottom) {
      const edge = Math.min(32, r.height / 4);
      const speed = current.y < r.top + edge ? -Math.ceil((r.top + edge - current.y) / 3)
        : current.y > r.bottom - edge ? Math.ceil((current.y - r.bottom + edge) / 3) : 0;
      if (speed) current.list.scrollTop += speed;
    }
    const next = destination(current);
    setDrop(old => old?.id === next?.id && old?.position === next?.position ? old : next);
    frame.current = requestAnimationFrame(tick);
  };

  return {
    draggingId, drop,
    handlers: {
      onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
        suppressClick.current = false;
        const target = e.target as HTMLElement;
        const row = target.closest<HTMLElement>("[data-layer-id]");
        const handle = target.closest(".xd-fx-layer-grip");
        if (e.button !== 0 || !row || (!handle && (e.pointerType !== "mouse" || target.closest("button,input,select,textarea,[contenteditable]")))) return;
        drag.current = { id: row.dataset.layerId!, pointerId: e.pointerId, row, list: e.currentTarget,
          startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, alt: e.altKey, active: false };
        row.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (!current || current.pointerId !== e.pointerId) return;
        current.x = e.clientX; current.y = e.clientY; current.alt = e.altKey;
        if (!current.active && Math.hypot(e.clientX - current.startX, e.clientY - current.startY) >= 5) {
          current.active = true; suppressClick.current = true;
          setDraggingId(current.id); useFxStore.getState().selectLayer(current.id);
          frame.current = requestAnimationFrame(tick);
        }
        if (current.active) e.preventDefault();
      },
      onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (!current || current.pointerId !== e.pointerId) return;
        current.x = e.clientX; current.y = e.clientY; current.alt = e.altKey;
        const next = current.active ? destination(current) : null;
        clear();
        if (next?.position === "inside") useFxStore.getState().reparentLayer(current.id, next.id);
        else if (next) useFxStore.getState().reorderLayer(current.id, next.id, next.position);
      },
      onPointerCancel: clear,
      onLostPointerCapture: clear,
      onClickCapture: (e: React.MouseEvent<HTMLDivElement>) => {
        if (!suppressClick.current) return;
        suppressClick.current = false; e.preventDefault(); e.stopPropagation();
      },
      onKeyDownCapture: (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "Escape" && drag.current) { e.preventDefault(); e.stopPropagation(); clear(); }
      },
    },
  };
}
