import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createStore, useStore, type StoreApi } from "zustand";
import type { NavigatorView } from "./PhotoNavigator";
import type { TabView } from "./runtime";
import type { PhotoDocument } from "./types";
import { surfaceClient, surfaceOffset, surfaceSize, turnedSize, visibleArea, type ViewTurn } from "./viewTurn";

type Position = [number, number];
type AutoScale = "fit" | "fill";
const limit = (value: number) => Math.min(16, Math.max(.01, value));

/** Only the surface, zoom readouts and any open geometry controls depend on
 * magnification. Keep the menu tree and both docks out of continuous pinch updates. */
export function PhotoViewValue<T>({store, children, onLayout}: {
  store: StoreApi<T>;
  children: (value: T) => ReactNode;
  onLayout?: (value: T) => void;
}) {
  const value = useStore(store);
  useLayoutEffect(() => { onLayout?.(value); }, [value]);
  return children(value);
}

/** Zoom, pan and tab restoration share one image-space centre. Scrolling should
 * not re-render the editor just to remember that centre for a future tab switch. */
export function usePhotoView(doc: PhotoDocument | null | undefined, turn: ViewTurn, showNavigator: boolean) {
  const stage = useRef<HTMLDivElement>(null), image = useRef<HTMLDivElement>(null);
  const [scale] = useState(() => createStore<number>(() => 1));
  const [navigatorView] = useState(() => createStore<NavigatorView | null>(() => null));
  const getZoom = scale.getState;
  // A second wheel event can arrive before layout catches up to the requested scale.
  const displayed = useRef(1);
  const measured = useRef<{documentId: string; center: Position} | null>(null);
  const mode = useRef<AutoScale | undefined>(undefined);
  const anchor = useRef<{x: number; y: number; px: number; py: number} | null>(null);
  // WKWebView rounds scroll positions to whole pixels. Retain the exact origin
  // during a pinch, abandoning it on a pan, layout change or scroll boundary.
  const origin = useRef<{left: number; top: number; x: number; y: number; pivotX: number; pivotY: number} | null>(null);
  const pendingCenter = useRef<Position | null>(null);
  const measureFrame = useRef(0), wheelFrame = useRef(0);
  const wheelTarget = useRef<{factor: number; x: number; y: number} | null>(null);

  function measure() {
    const view = stage.current, surface = image.current;
    if (!view || !surface || !doc) return;
    const zoom = displayed.current;
    const [width, height] = surfaceSize(surface);
    const area = visibleArea(view, surface, zoom, width / zoom, height / zoom);
    const center: Position = [area.x + area.width / 2, area.y + area.height / 2];
    if (center.every(Number.isFinite)) measured.current = { documentId: doc.id, center };
    if (!showNavigator) return;
    const x = Math.max(0, area.x), y = Math.max(0, area.y);
    const w = Math.min(width / zoom, area.x + area.width) - x, h = Math.min(height / zoom, area.y + area.height) - y;
    navigatorView.setState(last => w <= 0 || h <= 0 ? null :
      last && last.x === x && last.y === y && last.width === w && last.height === h ? last : { x, y, width: w, height: h }, true);
  }
  function scheduleView() {
    if (!measureFrame.current) measureFrame.current = requestAnimationFrame(() => {
      measureFrame.current = 0;
      latest.current.measure();
    });
  }
  function centerView(x: number, y: number) {
    origin.current = null;
    const view = stage.current, surface = image.current;
    if (!view || !surface) return;
    const zoom = displayed.current;
    const frame = view.getBoundingClientRect(), [cx, cy] = surfaceClient(surface, x * zoom, y * zoom);
    view.scrollLeft += cx - (frame.left + view.clientWidth / 2);
    view.scrollTop += cy - (frame.top + view.clientHeight / 2);
    scheduleView();
  }
  function zoomToCenter(next: number, center: Position, auto?: AutoScale) {
    wheelTarget.current = null;
    mode.current = auto;
    anchor.current = null;
    pendingCenter.current = null;
    if (displayed.current === limit(next)) centerView(...center);
    else pendingCenter.current = center;
    scale.setState(limit(next));
  }
  function scaleTo(auto: AutoScale) {
    const view = stage.current;
    if (!view || !doc) return;
    const [width, height] = turnedSize(doc.width, doc.height, turn.angle);
    const next = auto === "fit"
      ? Math.min(1, (view.clientWidth - 56) / width, (view.clientHeight - 56) / height)
      : Math.max(view.clientWidth / width, view.clientHeight / height);
    zoomToCenter(next, [doc.width / 2, doc.height / 2], auto);
  }
  function restoreView(saved?: TabView | null) {
    if (saved && saved.documentId === doc?.id && !saved.auto) zoomToCenter(saved.zoom, saved.center);
    else scaleTo(saved?.documentId === doc?.id && saved?.auto === "fill" ? "fill" : "fit");
  }
  function zoomAt(next: (current: number) => number, clientX?: number, clientY?: number) {
    wheelTarget.current = null;
    mode.current = undefined;
    pendingCenter.current = null;
    const view = stage.current, surface = image.current;
    if (view && surface) {
      const zoom = displayed.current;
      const box = surface.getBoundingClientRect(), frame = view.getBoundingClientRect();
      const x = clientX ?? frame.left + view.clientWidth / 2, y = clientY ?? frame.top + view.clientHeight / 2;
      const last = origin.current;
      const same = last && last.left === view.scrollLeft && last.top === view.scrollTop
        && Math.abs(x - last.pivotX) <= 1 && Math.abs(y - last.pivotY) <= 1;
      const left = same && Math.abs(box.left - last.x) < 1 ? last.x : box.left;
      const top = same && Math.abs(box.top - last.y) < 1 ? last.y : box.top;
      anchor.current = { x, y, px: (x - left) / zoom, py: (y - top) / zoom };
    }
    const requested = limit(next(getZoom()));
    if (requested === displayed.current) anchor.current = null;
    scale.setState(requested);
  }
  const latest = useRef({ measure, scaleTo, zoomAt, centerView });
  useLayoutEffect(() => { latest.current = { measure, scaleTo, zoomAt, centerView }; });
  function applyZoom(zoom: number) {
    displayed.current = zoom;
    const point = anchor.current, center = pendingCenter.current, view = stage.current, surface = image.current;
    anchor.current = null;
    pendingCenter.current = null;
    scheduleView();
    if (center) centerView(...center);
    else if (point && view && surface) {
      const box = surface.getBoundingClientRect();
      const x = point.x - point.px * zoom, y = point.y - point.py * zoom;
      view.scrollLeft = Math.round(view.scrollLeft + box.left - x);
      view.scrollTop = Math.round(view.scrollTop + box.top - y);
      origin.current = {left: view.scrollLeft, top: view.scrollTop, x, y, pivotX: point.x, pivotY: point.y};
    }
  }
  useLayoutEffect(() => {
    if (mode.current) scaleTo(mode.current);
    else scheduleView();
  }, [doc?.width, doc?.height, turn.angle]);
  useEffect(() => { if (showNavigator) scheduleView(); }, [showNavigator]);
  useEffect(() => {
    const view = stage.current;
    if (!view) return;
    let width = view.clientWidth, height = view.clientHeight, resizeFrame = 0;
    const observer = new ResizeObserver(() => {
      if (width === view.clientWidth && height === view.clientHeight) return;
      width = view.clientWidth;
      height = view.clientHeight;
      if (!width || !height || resizeFrame) return;
      const last = measured.current;
      // Avoid mutating the observed layout while WebKit is delivering sizes.
      resizeFrame = requestAnimationFrame(() => {
        resizeFrame = 0;
        if (!width || !height) return;
        if (mode.current) latest.current.scaleTo(mode.current);
        else if (last && last.documentId === doc?.id) latest.current.centerView(...last.center);
        else scheduleView();
      });
    });
    observer.observe(view);
    scheduleView();
    // Respond to the first pinch immediately. Merge the rest of a high-rate
    // trackpad burst into a single update per frame, retaining all its deltas.
    const flush = () => {
      const target = wheelTarget.current;
      if (!target) { wheelFrame.current = 0; return; }
      latest.current.zoomAt(z => z * target.factor, target.x, target.y);
      wheelFrame.current = requestAnimationFrame(flush);
    };
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.clientHeight : 1;
      const factor = Math.exp(-event.deltaY * unit / 200);
      wheelTarget.current = { factor: (wheelTarget.current?.factor ?? 1) * factor, x: event.clientX, y: event.clientY };
      if (!wheelFrame.current) flush();
    };
    view.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(resizeFrame);
      origin.current = null;
      view.removeEventListener("wheel", wheel);
      cancelAnimationFrame(wheelFrame.current);
      cancelAnimationFrame(measureFrame.current);
      wheelFrame.current = measureFrame.current = 0;
      wheelTarget.current = null;
    };
  }, [doc?.id]);
  function turnCenter(): Position | null {
    const view = stage.current, surface = image.current;
    if (!view || !surface || mode.current) return null;
    const frame = view.getBoundingClientRect();
    const [x, y] = surfaceOffset(surface, frame.left + view.clientWidth / 2, frame.top + view.clientHeight / 2);
    return [x / displayed.current, y / displayed.current];
  }
  return { stage, image, scale, getZoom, applyZoom, mode, measured, restoreView, zoomAt, zoomToCenter, centerView, turnCenter, scheduleView,
    navigatorView, fit: () => scaleTo("fit"), fill: () => scaleTo("fill") };
}
