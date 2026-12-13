import { useEffect, useState, type KeyboardEvent, type RefObject } from "react";
import type { FxLibraryGroup } from "./fxWorkbench";
import type { FxLibraryEffect } from "./fxRegistry";
import { buildPreset, type FxPreset } from "./fxPresets";
import { demoSceneFor, renderThumbs } from "./fxThumbs";

type Images = Record<string, string>;
const effects: Images = {}, starters: Images = {};

/** Render only the visible rows and a small overscan. Cancel work on a filter
 * change or close. Decoded previews already paid for survive reopening. */
export function useLibraryThumbs(grid: RefObject<HTMLDivElement | null>, category: FxLibraryGroup,
  shown: FxLibraryEffect[], presets: FxPreset[]) {
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [, refresh] = useState(0);
  const thumbs = category === "presets" ? starters : effects;
  useEffect(() => {
    const host = grid.current;
    if (!host || category === "templates") return;
    host.scrollTop = 0;
    setFailed(new Set());
    const controller = new AbortController();
    const waiting = new Set<string>(), attempted = new Set<string>();
    let working = false, timer = 0;
    const render = async () => {
      if (working || controller.signal.aborted || document.hidden) return;
      const ids = [...waiting].filter(id => !thumbs[id] && !attempted.has(id));
      if (!ids.length) return;
      ids.forEach(id => attempted.add(id));
      working = true;
      try {
        const entries = category === "presets"
          ? presets.filter(p => ids.includes(p.id)).map(p => ({ id: p.id, scene: buildPreset(p) }))
          : shown.filter(p => ids.includes(p.id)).map(p => ({ id: p.id, scene: demoSceneFor(p) }));
        await renderThumbs(entries, images => {
          Object.assign(thumbs, images);
          if (!controller.signal.aborted) refresh(n => n + 1);
        }, controller.signal);
      } catch {
        // A denied WebGL context should not block adding an effect.
      } finally {
        working = false;
        if (!controller.signal.aborted) {
          const missing = ids.filter(id => !thumbs[id]);
          if (missing.length) setFailed(last => new Set([...last, ...missing]));
          if ([...waiting].some(id => !attempted.has(id))) schedule();
        }
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { void render(); }, 50);
    };
    const cards = host.querySelectorAll<HTMLButtonElement>("[data-thumb-id]");
    const observer = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLButtonElement).dataset.thumbId!;
        if (entry.isIntersecting && !thumbs[id]) waiting.add(id);
        else waiting.delete(id);
      }
      schedule();
    }, { root: host, rootMargin: "180px 0px" });
    for (const card of cards) {
      if (observer) observer.observe(card);
      else if (!thumbs[card.dataset.thumbId!]) waiting.add(card.dataset.thumbId!);
    }
    if (!observer) schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      controller.abort();
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [category, grid, presets, shown, thumbs]);
  return { thumbs, failed };
}

export function moveLibraryFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.altKey || event.metaKey || event.ctrlKey || !["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(event.key)) return;
  const cards = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-thumb-id]"));
  const index = cards.indexOf(event.target as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  event.stopPropagation();
  const row = cards.findIndex(card => card.offsetTop !== cards[0]!.offsetTop);
  const columns = row < 0 ? cards.length : row;
  const next = event.key === "Home" ? 0 : event.key === "End" ? cards.length - 1 :
    index + (event.key === "ArrowUp" ? -columns : event.key === "ArrowDown" ? columns : event.key === "ArrowRight" ? 1 : -1);
  if (next < 0 && event.key === "ArrowUp") {
    event.currentTarget.closest(".xd-fx-browser")?.querySelector<HTMLInputElement>(".xd-fx-browser-search")?.focus();
  } else cards[Math.min(cards.length - 1, Math.max(0, next))]?.focus();
}
