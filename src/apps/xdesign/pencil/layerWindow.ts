import { useLayoutEffect, useRef, useState } from "react";

const rowHeight = 32;
const buffer = 6;

export function layerRange(count: number, top: number, height: number) {
  if (count <= 64) return { start: 0, end: count };
  const start = Math.min(count, Math.max(0, Math.floor(top / rowHeight) - buffer));
  return { start, end: Math.max(start, Math.min(count, Math.ceil((top + height) / rowHeight) + buffer)) };
}

/** The layer list shares a scroll container with Pages and Instances. Track
 * its origin inside that scroller, even when the preceding sections resize. */
export function useLayerWindow(count: number, selectedIndex: number, selectedId?: string) {
  const root = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState(() => layerRange(count,0,640));
  const focus = useRef<string | null>(null);
  useLayoutEffect(() => {
    const list = root.current;
    const scroller = list?.closest<HTMLElement>(".xd-editor-panel-scroll");
    if (!list || !scroller) return;
    let reveal = selectedIndex >= 0;
    const measure = () => {
      if (!scroller.clientHeight) return;
      const height = scroller.clientHeight;
      let top = scroller.getBoundingClientRect().top - list.getBoundingClientRect().top;
      if (reveal) {
        reveal = false;
        const y = selectedIndex * rowHeight;
        const by = y < top ? y - top : Math.max(0, y + rowHeight - top - height);
        if (by) {
          const old = scroller.scrollTop;
          scroller.scrollTop += by;
          top += scroller.scrollTop - old;
        }
      }
      const next = layerRange(count, top, height);
      setRange(prev => prev.start === next.start && prev.end === next.end ? prev : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    for (const section of scroller.children) observer.observe(section);
    if (count > 64) scroller.addEventListener("scroll", measure, {passive:true});
    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", measure);
    };
  }, [count, selectedId, selectedIndex]);
  useLayoutEffect(() => {
    if (!focus.current || !root.current) return;
    const target = Array.from(root.current.querySelectorAll<HTMLElement>("[data-layer-id]"))
      .find(row => row.dataset.layerId === focus.current);
    if (target) {
      focus.current = null;
      target.querySelector<HTMLButtonElement>(".xd-pencil-layer-row")?.focus({preventScroll:true});
    }
  });
  const {start,end} = count <= 64 ? {start:0,end:count} : range;
  return {root, focus, start, end, rowHeight, windowed:count > 64};
}
