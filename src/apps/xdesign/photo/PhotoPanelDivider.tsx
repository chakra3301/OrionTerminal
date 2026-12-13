import { useLayoutEffect, useRef, type PointerEvent } from "react";

// Choose the nearest gap between actual controls. Some layers omit Transform
// entirely and text layers can insert Typography before Align and Distribute.
function automaticHeight(panel: HTMLElement, target: number, min: number, max: number): number {
  const body = panel.querySelector<HTMLElement>(".xd-editor-panel-scroll");
  if (!body) return target;
  const origin = panel.getBoundingClientRect().top - body.scrollTop;
  const rows = Array.from(body.querySelectorAll(
    ".xd-editor-section > summary, .xd-photo-transform > div, .xd-photo-align > div, .xd-photo-action-list > button:nth-child(odd)",
  ), row => row.getBoundingClientRect()).filter(row => row.height > 0);
  const hit = rows.findIndex(row => row.top - origin <= target && row.bottom - origin + 2 > target);
  if (hit < 0) return target;
  // A title and its first button can touch. Keep them together.
  let first = hit, last = hit;
  while (first && rows[first]!.top - rows[first - 1]!.bottom < 3) first--;
  while (last + 1 < rows.length && rows[last + 1]!.top - rows[last]!.bottom < 3) last++;
  const before = Math.floor(rows[first]!.top - origin) - 1;
  const after = Math.ceil(rows[last]!.bottom - origin) + 3;
  if (before >= min && (after > max || target - before < after - target)) return before;
  return after <= max ? after : target;
}

type Range = { panel: HTMLElement; border: number; available: number; min: number; max: number; height: number; weight: number };
type Drag = { pointer: number; y: number; from: number; previous: number | null };

/** Only this divider changes while dragging. The split follows available space
 * across window sizes, without changing the document or its undo history. */
export function PhotoPanelDivider({ active, controls }: { active: boolean; controls: string }) {
  const handle = useRef<HTMLDivElement>(null);
  const split = useRef<number | null>(null);
  const range = useRef<Range | null>(null);
  const drag = useRef<Drag | null>(null);

  const apply = (fraction: number | null) => {
    const limits = range.current;
    if (!limits || !handle.current) return;
    const { panel, border, available, min, max, weight } = limits;
    const clamp = (value: number) => Math.max(min, Math.min(max, value));
    const height = fraction === null
      ? automaticHeight(panel, clamp(available / (1 + weight)), min, max)
      : clamp(Math.round(fraction * available));
    // Preserve both panels' CSS minimums, including the Layers action strip.
    panel.style.flexGrow = String(weight * (height - border) / (available - height));
    limits.height = height;
    handle.current.setAttribute("aria-valuenow", String(Math.round(height)));
  };
  const resize = (height: number) => {
    const r = range.current;
    if (!r) return;
    split.current = Math.max(r.min, Math.min(r.max, height)) / r.available;
    apply(split.current);
  };
  const reset = () => { split.current = null; apply(null); };
  const cancel = () => {
    const start = drag.current;
    if (!start) return;
    drag.current = null;
    split.current = start.previous;
    apply(split.current);
    const el = handle.current;
    if (el?.hasPointerCapture(start.pointer)) el.releasePointerCapture(start.pointer);
  };

  useLayoutEffect(() => {
    const el = handle.current;
    if (!el || !active) return;
    const panel = el.previousElementSibling as HTMLElement, layers = el.nextElementSibling as HTMLElement;
    const groups = el.parentElement!, color = panel.previousElementSibling!;
    const measure = () => {
      const available = Math.round(panel.getBoundingClientRect().height + layers.getBoundingClientRect().height);
      const layerStyle = getComputedStyle(layers);
      const min = parseFloat(layerStyle.getPropertyValue("--xd-properties-min")), max = available - parseFloat(layerStyle.minHeight);
      const weight = parseFloat(layerStyle.flexGrow);
      if (!(max > min && weight > 0)) {
        el.hidden = true;
        for (const name of ["aria-valuemin", "aria-valuemax", "aria-valuenow"]) el.removeAttribute(name);
        range.current = null;
        panel.style.removeProperty("flex-grow");
        return;
      }
      range.current = { panel, border: panel.offsetHeight - panel.clientHeight, available, min, max, weight, height: 0 };
      el.hidden = false;
      el.setAttribute("aria-valuemin", String(min));
      el.setAttribute("aria-valuemax", String(max));
      apply(split.current);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(groups);
    observer?.observe(color);
    const body = panel.querySelector(".xd-editor-panel-scroll");
    const sections = new MutationObserver(measure);
    if (body) sections.observe(body, { childList: true });
    panel.addEventListener("toggle", measure, true);
    return () => {
      observer?.disconnect();
      sections.disconnect();
      panel.removeEventListener("toggle", measure, true);
      panel.style.removeProperty("flex-grow");
      if (drag.current) split.current = drag.current.previous;
      drag.current = null;
      range.current = null;
    };
  }, [active]);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || event.pointerId !== start.pointer) return;
    const delta = event.clientY - start.y;
    if (delta) resize(start.from + delta);
    else { split.current = start.previous; apply(split.current); }
  };
  return active ? <div ref={handle} className="xd-ps-divider" role="separator" tabIndex={0}
    aria-orientation="horizontal" aria-controls={controls} aria-label="Resize Properties and Layers"
    title="Drag to resize Properties and Layers. Double-click to reset."
    onDoubleClick={reset}
    onPointerDown={event => {
      if (event.button !== 0 || !range.current || drag.current) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { pointer: event.pointerId, y: event.clientY, from: range.current.height, previous: split.current };
    }}
    onPointerMove={move}
    onPointerUp={event => {
      if (drag.current?.pointer !== event.pointerId) return;
      move(event);
      drag.current = null;
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }}
    onLostPointerCapture={event => { if (drag.current?.pointer === event.pointerId) cancel(); }}
    onPointerCancel={event => { if (drag.current?.pointer === event.pointerId) cancel(); }}
    onKeyDown={event => {
      const r = range.current;
      if (!r || (event.key === "Escape" && !drag.current) || !["ArrowUp","ArrowDown","Home","End","Enter","Escape"].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      if (event.key === "Escape") { cancel(); return; }
      if (drag.current) return;
      if (event.key === "Enter") { reset(); return; }
      const step = event.shiftKey ? 32 : 8;
      resize(event.key === "Home" ? r.min : event.key === "End" ? r.max : r.height + (event.key === "ArrowDown" ? step : -step));
    }}/> : null;
}
