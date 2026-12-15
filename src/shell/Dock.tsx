import { developmentDaw } from "@/plugins/developmentApps";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { Search, SlidersHorizontal, type LucideIcon } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { DOCK_REACH, useShell } from "@/shell/store/useShell";
import { useAppDescriptors, type AppId } from "@/plugins/appRegistry";
import { useRosie } from "@/features/rosie/rosieStore";
import { useControlPanel } from "@/store/controlPanelStore";
import { ThemeBorder } from "@/components/effects/ThemeBorder";
import { DockIcon } from "./dock/DockIcon";
import { RosieOrb } from "./dock/RosieOrb";
import { useWindowXRosieCurve } from "./dock/useWindowXRosieCurve";
import { decodeName, dockApps, dockLabel, fixedDockAccent, magnifyScale, pickLifted } from "./dock/logic";
import { appGlyph } from "@/identity/appGlyph";

type Item = { id: string; name: string; color: string; Icon?: LucideIcon; glyph?: string; shortcut?: string; coachId?: string; utility?: boolean; orb?: boolean; active?: boolean; onClick: () => void };
const colorStyle = (color: string) => ({ "--dock-color": color }) as CSSProperties;

function placeName(dock: HTMLElement, label: HTMLDivElement, id: string, inRail: boolean) {
  const item = [...dock.querySelectorAll<HTMLButtonElement>("[data-dock-id]")].find((el) => el.dataset.dockId === id);
  if (!item) return;
  const r = item.getBoundingClientRect(), dk = dock.getBoundingClientRect(), wrap = dock.parentElement!.getBoundingClientRect(), width = label.offsetWidth;
  if (inRail) {
    const rail = label.parentElement!.getBoundingClientRect();
    label.style.transform = `translate(${rail.width + 6}px, ${r.top - rail.top + (r.height - label.offsetHeight) / 2}px)`;
    return;
  }
  const top = id === "rosie" ? r.top + r.height / 2 + 15 * (r.width / 64) + 2 : r.bottom + 1;
  const left = Math.min(Math.max(r.left + r.width / 2 - width / 2, dk.left + 10), dk.right - 10 - width);
  label.style.transform = `translate(${left - wrap.left}px, ${top - wrap.top}px)`;
}

function DockName({ item, visible, reduced, dockRef, labelRef, inRail = false }: { item: Item | undefined; visible: boolean; reduced: boolean; dockRef: RefObject<HTMLElement | null>; labelRef: RefObject<HTMLDivElement | null>; inRail?: boolean }) {
  useLayoutEffect(() => {
    const label = labelRef.current, dock = dockRef.current;
    if (!item || !label || !dock || !visible) return;
    let frame = 0;
    const since = performance.now();
    const draw = (now: number) => {
      const elapsed = now - since;
      label.textContent = decodeName(item.name, elapsed, reduced);
      placeName(dock, label, item.id, inRail);
      if (!reduced && elapsed < 90 + (Array.from(item.name).length - 1) * 30) frame = requestAnimationFrame(draw);
    };
    draw(since);
    return () => cancelAnimationFrame(frame);
  }, [item?.id, item?.name, visible, reduced, dockRef, labelRef, inRail]);
  return <div ref={labelRef} className={`ot-dock-label${visible ? " on" : ""}`} style={colorStyle(item?.color ?? "var(--dock-utility)")} aria-hidden="true" />;
}

export const Dock = memo(function Dock({ placement = "bottom" }: { placement?: "bottom" | "rail" }) {
  const inRail = placement === "rail";
  const rosieOpen = useRosie((s) => inRail && s.open);
  const openApp = useShell((s) => s.openApp), minimizeWindow = useShell((s) => s.minimizeWindow), openSpotlight = useShell((s) => s.openSpotlight);
  const visibleApps = useShell(useShallow(s => s.windows.filter(w => !w.minimized).map(w => w.app)));
  const currentApp = useShell(s => s.windows.find(w => !w.minimized && w.id === s.focusedWindowId)?.app);
  const descriptors = useAppDescriptors();
  const apps = useMemo(() => dockApps(descriptors), [descriptors]);
  const dockRef = useRef<HTMLDivElement>(null), railRef = useRef<HTMLElement>(null);
  const labelRef = useRef<HTMLDivElement>(null), liftedRef = useRef<string | null>(null);
  useWindowXRosieCurve(inRail, railRef);
  const [liftedId, setLiftedId] = useState<string | null>(null), [lastId, setLastId] = useState<string | null>(null);
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)"), change = () => setReduced(media.matches);
    media.addEventListener("change", change); return () => media.removeEventListener("change", change);
  }, []);

  const handleDockClick = (app: AppId) => {
    const { windows, focusedWindowId } = useShell.getState();
    const visible = windows.find((w) => w.app === app && !w.minimized);
    if (!inRail && visible && visible.id === focusedWindowId) { minimizeWindow(visible.id); return; }
    openApp(app);
  };
  const activeIds = new Set(visibleApps);
  const items: Item[] = [
    ...apps.map((app) => ({
      id: app.id, name: app.name, Icon: app.dock.Icon, coachId: `app-${app.id}`,
      // Browser supplies its own silhouette for the canvas mask.
      glyph: app.id === "browser" || (developmentDaw && app.id === "daw") ? undefined : appGlyph(app.id),
      color: app.id === "browser" ? "var(--dock-crimson)" : fixedDockAccent(app.accent),
      active: activeIds.has(app.id), onClick: () => handleDockClick(app.id),
    })),
    { id: "rosie", name: "R.O.S.I.E", color: inRail ? "var(--ui-accent)" : "var(--dock-cyan)", shortcut: "⌘L", coachId: "rosie", orb: true, onClick: () => useRosie.getState().togglePanel() },
    { id: "spotlight", name: "Spotlight", color: "var(--dock-utility)", shortcut: "⌘K", coachId: "spotlight", utility: true, Icon: Search, onClick: () => openSpotlight() },
    { id: "control", name: "Control Panel", color: "var(--dock-utility)", shortcut: "⌘,", utility: true, Icon: SlidersHorizontal, onClick: () => useControlPanel.getState().show() },
  ];

  const reduceRailMotion = inRail && reduced;
  useEffect(() => {
    const dock = inRail ? railRef.current : dockRef.current;
    if (!dock) return;
    let pointer: number | null = null, focusId: string | null = null;
    const apply = () => {
      const buttons = [...dock.querySelectorAll<HTMLButtonElement>("[data-dock-id]")];
      const metrics = buttons.map((button) => {
        const r = button.getBoundingClientRect();
        return inRail ? { id: button.dataset.dockId!, center: r.top + r.height / 2, width: r.height }
          : { id: button.dataset.dockId!, center: r.left + r.width / 2, width: r.width };
      });
      const cursor = focusId ? metrics.find((m) => m.id === focusId)?.center ?? null : pointer;
      for (const [i, button] of buttons.entries()) {
        const { id, center } = metrics[i]!;
        const art = inRail ? button.querySelector<HTMLElement>(".ot-windowx-dock-art")! : button;
        const tracking = cursor != null;
        const scale = tracking && !reduceRailMotion ? magnifyScale(Math.abs(cursor - center), id === "rosie" ? 1.2 : 1.55) : 1;
        art.style.transition = tracking || reduceRailMotion ? "none" : "transform .25s ease";
        // WindowX scales in place; only accent growth shifts the rail column.
        const lift = inRail ? "" : `translateY(${-12 * 1.6 * (scale - 1)}px) `;
        art.style.transform = `${lift}scale(${scale.toFixed(3)})`;
      }
      const next = focusId ?? pickLifted(metrics, cursor);
      if (next !== liftedRef.current) {
        liftedRef.current = next; setLiftedId(next); if (next) setLastId(next);
      }
      if (next && labelRef.current) placeName(dock, labelRef.current, next, inRail);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      let inside = e.target instanceof Element && dock.contains(e.target);
      if (!inRail) {
        const r = dock.getBoundingClientRect();
        inside = e.clientY >= r.top - DOCK_REACH && e.clientY <= r.bottom + DOCK_REACH && e.clientX >= r.left - DOCK_REACH && e.clientX <= r.right + DOCK_REACH;
      }
      if (!inside && pointer == null) return;
      pointer = inside ? (inRail ? e.clientY : e.clientX) : null; apply();
    };
    const leave = () => { pointer = null; apply(); };
    const focus = (e: FocusEvent) => {
      const button = (e.target as Element).closest<HTMLButtonElement>("[data-dock-id]");
      if (button?.matches(":focus-visible")) { focusId = button.dataset.dockId!; apply(); }
    };
    const blur = () => { focusId = null; apply(); };
    window.addEventListener("pointermove", move); window.addEventListener("mouseleave", leave);
    window.addEventListener("resize", leave); dock.addEventListener("focusin", focus); dock.addEventListener("focusout", blur);
    if (inRail) {
      dock.addEventListener("pointerleave", leave);
      dock.addEventListener("scroll", leave);
    }
    apply();
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("mouseleave", leave);
      window.removeEventListener("resize", leave);
      dock.removeEventListener("focusin", focus);
      dock.removeEventListener("focusout", blur);
      dock.removeEventListener("pointerleave", leave);
      dock.removeEventListener("scroll", leave);
    };
  }, [apps, inRail, reduceRailMotion]);

  if (inRail) {
    return <>
      <nav ref={railRef} className="ot-windowx-dock" aria-label="Studio dock">
        <div className="ot-windowx-dock-items">
          {items.map((item) => (
            <DockEntry key={item.id} item={item} lifted={liftedId === item.id} reduced={reduced} inRail
              current={item.id === currentApp} expanded={item.orb ? rosieOpen : undefined} />
          ))}
        </div>
      </nav>
      <DockName item={items.find((item) => item.id === lastId)} visible={liftedId != null} reduced={reduced} dockRef={railRef} labelRef={labelRef} inRail />
    </>;
  }

  return <div className="ot-dock-wrap">
    <div className="ot-dock ot-dock-material" ref={dockRef}>
      <ThemeBorder />
      {items.map((item) => <DockEntry key={item.id} item={item} lifted={liftedId === item.id} reduced={reduced} />)}
    </div>
    <DockName item={items.find((item) => item.id === lastId)} visible={liftedId != null} reduced={reduced} dockRef={dockRef} labelRef={labelRef} />
  </div>;
});

function DockEntry({ item, lifted, reduced, inRail = false, current, expanded }: {
  item: Item; lifted: boolean; reduced: boolean; inRail?: boolean; current?: boolean; expanded?: boolean;
}) {
  const label = dockLabel(item.name, item.shortcut);
  const art = item.orb ? <RosieOrb reduced={reduced} variant={inRail ? "rail" : "dock"} />
    : <DockIcon glyph={item.glyph} Icon={item.Icon!} utility={item.utility} lifted={lifted} reduced={reduced} />;
  const button = (
    <button type="button" className={`ot-dock-item${item.orb ? " ot-dock-orb-slot" : ""}${item.active ? " active" : ""}${lifted ? " labeled" : ""}`}
      aria-label={label} aria-current={current || undefined} aria-expanded={expanded}
      data-coach={item.coachId} data-dock-id={item.id} style={colorStyle(item.color)} onClick={item.onClick}>
      {inRail ? <span className="ot-windowx-dock-art">{art}</span> : art}
    </button>
  );
  return <>
    {item.id === "spotlight" && <div className="ot-dock-divider" aria-hidden="true" />}
    {button}
  </>;
}
