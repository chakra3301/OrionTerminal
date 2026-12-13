import { zoomPercent } from "./viewTurn";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

/** Keep the selected tab in the keyboard order, with arrows confined to its own group. */
export function selectAdjacentTab(event: KeyboardEvent<HTMLElement>) {
  const tab = event.target as HTMLElement;
  if (event.altKey || event.metaKey || event.ctrlKey || !tab.matches('[role="tab"]')) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(':scope > [role="tab"]'));
  const index = tabs.indexOf(tab);
  if (index < 0) return;
  const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
    : event.key === "ArrowLeft" ? (index + tabs.length - 1) % tabs.length
    : event.key === "ArrowRight" ? (index + 1) % tabs.length : null;
  if (next === null) return;
  event.preventDefault();
  event.stopPropagation();
  const target = tabs[next]!;
  if (target.getAttribute("aria-disabled") !== "true") {
    target.focus({ preventScroll: true });
    target.click();
    target.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }
}

/** Retain native horizontal scrolling and expose more options to mouse users.
 * Measure the full row against the outer width so adding arrows cannot lock them on. */
export function PhotoOptionsBar({ tool, hidden, inert, children }: {
  tool: string; hidden: boolean; inert: boolean; children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null), view = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState(false);
  const back = useRef<HTMLButtonElement>(null), forward = useRef<HTMLButtonElement>(null);
  const sync = () => {
    const area = view.current;
    if (!area) return;
    if (back.current) back.current.disabled = area.scrollLeft <= 1;
    if (forward.current) forward.current.disabled = area.scrollWidth - area.clientWidth - area.scrollLeft <= 1;
  };
  useLayoutEffect(() => {
    const bar = root.current!, area = view.current!, contents = row.current!;
    const measure = () => {
      setOverflow(contents.scrollWidth > bar.clientWidth + 1);
      sync();
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(bar);
    observer.observe(area);
    observer.observe(contents);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => { view.current!.scrollLeft = 0; sync(); }, [tool, hidden]);
  useLayoutEffect(sync, [overflow]);
  const scroll = (sign: number) => {
    const area = view.current!;
    area.scrollLeft += sign * Math.max(100, area.clientWidth - 96);
  };
  return <div ref={root} className="xd-ps-options" hidden={hidden} inert={inert} role="group" aria-label="Tool options">
    {overflow && <button type="button" ref={back} className="xd-ps-scroll" title="Previous tool options" aria-label="Previous tool options" onClick={() => scroll(-1)}><ChevronLeft size={15}/></button>}
    <div className="xd-photo-options" ref={view} onScroll={sync}>
      <div className="xd-ps-option-line" ref={row}>{children}</div>
    </div>
    {overflow && <button type="button" ref={forward} className="xd-ps-scroll" title="More tool options" aria-label="More tool options" onClick={() => scroll(1)}><ChevronRight size={15}/></button>}
  </div>;
}

export function PhotoZoomField({ zoom, disabled, change }: {
  zoom: number; disabled: boolean; change: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const percent = zoomPercent(zoom);
  if (draft === null) return <button type="button" className="xd-ps-percent" aria-label="Edit zoom percentage"
    title="Enter zoom percentage (1–1600%)" disabled={disabled} onClick={() => setDraft(String(percent))}>{percent}%</button>;
  return <input className="xd-ps-percent" aria-label="Zoom percentage" inputMode="decimal" value={draft}
    autoFocus onFocus={e => e.currentTarget.select()} onChange={e => setDraft(e.currentTarget.value)}
    onKeyDown={e => {
      e.stopPropagation();
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); }
      if (e.key === "Escape") { e.preventDefault(); setDraft(null); }
    }}
    onBlur={e => {
      const value = Number(e.currentTarget.value.trim().replace(/%$/, "").replace(",", "."));
      if (!disabled && Number.isFinite(value) && value > 0 && value !== percent) change(value / 100);
      setDraft(null);
    }}/>;
}
