import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Editor } from "@open-pencil/core/editor";
import { computeBounds, computeVisualBounds } from "@open-pencil/scene-graph/geometry";
import type { InfinityBoard } from "../infinity/model";
import { useInfinity } from "../infinity/runtime";
import { useXDesign } from "../store";

type Rect = { x: number; y: number; width: number; height: number };
type Fit = "page" | "selection";
type Camera = { panX: number; panY: number; zoom: number };

/** Limits are in screen pixels. A board label, ruler or toolbar occupies the
 * same space at every zoom level, including in a small floating window. */
export function canvasArea(element: HTMLElement, rulers: boolean): Rect {
  const host = element.parentElement;
  const bounds = element.getBoundingClientRect();
  const width = element.clientWidth, height = element.clientHeight;
  const sx = bounds.width ? width / bounds.width : 1;
  const sy = bounds.height ? height / bounds.height : 1;
  let left = rulers ? 22 : 0, top = left, right = width, bottom = height;
  const body = host?.closest(".xd-figma-body[data-overlay=true]");
  if (body) {
    const layers = body.querySelector(".xd-figma-left:not([hidden])")?.getBoundingClientRect();
    const inspector = body.querySelector(".xd-figma-right:not([hidden])")?.getBoundingClientRect();
    if (layers) left = Math.max(left, (layers.right - bounds.left) * sx);
    if (inspector) right = Math.min(right, (inspector.left - bounds.left) * sx);
  }
  for (const chip of host?.querySelectorAll(".xd-figma-mini") ?? []) {
    top = Math.max(top, (chip.getBoundingClientRect().bottom - bounds.top) * sy);
  }
  const bar = host?.querySelector(".xd-figma-toolbar")?.getBoundingClientRect();
  if (bar?.height) bottom = Math.min(bottom, (bar.top - bounds.top) * sy);
  // Tiny overlay windows can have both side panels open at once.
  if (right - left < 100) { left = 0; right = width; }
  return { x: left, y: top, width: right - left, height: Math.max(0, bottom - top) };
}

export function workspaceBounds(editor: Editor, boards: readonly InfinityBoard[], selection?: string | null) {
  const instances = boards.filter(board => board.kind !== "design" && (selection === undefined || board.id === selection));
  const nodes = selection === undefined
    ? editor.graph.getChildren(editor.state.currentPageId).filter(node => node.visible)
    : selection ? [] : editor.getSelectedNodes();
  const rects = instances.map(b => ({ x: b.x, y: b.y, width: b.w, height: b.h }));
  if (nodes.length) rects.push(computeVisualBounds(nodes, id => editor.graph.getAbsolutePosition(id)));
  return rects.length ? { bounds: computeBounds(rects), headers: instances.length > 0 } : null;
}

export function fittedCamera(bounds: Rect, area: Rect, headers: boolean): Camera {
  const pad = Math.min(36, Math.max(8, Math.min(area.width, area.height) * .055));
  const label = headers ? 32 : 0;
  const zoom = Math.max(.02, Math.min(256, (area.width - 2 * pad) / Math.max(1, bounds.width),
    (area.height - 2 * pad - label) / Math.max(1, bounds.height)));
  return {
    zoom,
    panX: area.x + area.width / 2 - (bounds.x + bounds.width / 2) * zoom,
    panY: area.y + (area.height + label) / 2 - (bounds.y + bounds.height / 2) * zoom,
  };
}

function applyCamera(editor: Editor, camera: Camera) {
  if (camera.zoom !== editor.state.zoom) editor.setZoomAroundPoint(camera.zoom, 0, 0);
  const dx = camera.panX - editor.state.panX, dy = camera.panY - editor.state.panY;
  if (Math.abs(dx) > .001 || Math.abs(dy) > .001) editor.pan(dx, dy);
}

/** Explicit fit follows panel and window changes until the user takes control.
 * Authored views retain their magnification and center on resize. */
export function useStudioViewport(editor: Editor | null, element: RefObject<HTMLElement | null>,
  infinity: boolean, rulers: boolean, panels: { left: boolean; right: boolean; overlay: boolean }) {
  const fit = useRef<Fit | null>(null);
  const previous = useRef<Rect | null>(null);
  const selectedBoard = useInfinity(s => infinity ? s.selectedId : null);
  const priorSelection = useRef(selectedBoard);
  const adjusting = useRef(false);
  const getBounds = (mode: Fit) => workspaceBounds(editor!, infinity ? useXDesign.getState().infinity?.boards ?? [] : [],
    mode === "page" ? undefined : infinity ? useInfinity.getState().selectedId : null);
  const fitTo = (mode: Fit) => {
    if (!editor || !element.current) return;
    const area = canvasArea(element.current, rulers);
    const content = getBounds(mode);
    if (!content || !area.width || !area.height) return;
    fit.current = mode;
    previous.current = area;
    adjusting.current = true;
    try { applyCamera(editor, fittedCamera(content.bounds, area, content.headers)); }
    finally { adjusting.current = false; }
  };
  useLayoutEffect(() => {
    previous.current = null;
    fit.current = null;
    return editor?.onEditorEvent("viewport:changed", () => { if (!adjusting.current) fit.current = null; });
  }, [editor, infinity]);
  useLayoutEffect(() => {
    const el = element.current;
    if (!el || !editor) return;
    const measure = () => {
      const area = canvasArea(el, rulers);
      if (!area.width || !area.height) return;
      const old = previous.current;
      previous.current = area;
      if (!old) {
        if (!infinity) return;
        const { panX, panY, zoom } = editor.state;
        if (panX === 36 && panY === 64 && zoom === .5) { fitTo("page"); return; }
        const content = getBounds("page")?.bounds;
        if (content && panX + content.x * zoom >= 0 && panY + content.y * zoom >= 0 &&
          panX + (content.x + content.width) * zoom <= el.clientWidth &&
          panY + (content.y + content.height) * zoom <= el.clientHeight) fit.current = "page";
        return;
      }
      if (old.x === area.x && old.y === area.y && old.width === area.width && old.height === area.height) return;
      if (fit.current) { fitTo(fit.current); return; }
      const dx = area.x - old.x + (area.width - old.width) / 2;
      const dy = area.y - old.y + (area.height - old.height) / 2;
      if (dx || dy) editor.pan(dx, dy);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const chrome of el.closest(".xd-figma-body")?.querySelectorAll(".xd-figma-toolbar, .xd-figma-mini, .xd-editor-panel") ?? []) observer.observe(chrome);
    measure();
    return () => observer.disconnect();
  }, [editor, element, infinity, rulers, panels.left, panels.right, panels.overlay]);
  const revealBoard = (id: string) => {
    if (!editor || !element.current || !infinity) return;
    const board = useXDesign.getState().infinity?.boards.find(b => b.id === id);
    if (!board) return;
    const area = canvasArea(element.current, rulers);
    const { zoom, panX, panY } = editor.state;
    const x = panX + board.x * zoom, y = panY + board.y * zoom;
    if (x + board.w * zoom > area.x + 12 && x < area.x + area.width - 12 &&
        y + board.h * zoom > area.y + 12 && y < area.y + area.height - 12) return;
    editor.pan(area.x + area.width / 2 - x - board.w * zoom / 2,
      area.y + area.height / 2 - y - board.h * zoom / 2);
  };
  useLayoutEffect(() => {
    if (selectedBoard && priorSelection.current !== selectedBoard) revealBoard(selectedBoard);
    priorSelection.current = selectedBoard;
  }, [selectedBoard, editor]);
  const zoomTo = (level: number) => {
    if (!editor || !element.current) return;
    fit.current = null;
    const area = canvasArea(element.current, rulers);
    editor.setZoomAroundPoint(level, area.x + area.width / 2, area.y + area.height / 2);
  };
  return { fitPage: () => fitTo("page"), fitSelection: () => fitTo("selection"), zoomTo, revealBoard };
}

/** Only the overlaid artwork and the zoom readout need camera updates.
 * Group bursts of high-rate trackpad input into one React update per paint. */
export function ViewportOverlays({ editor, children }: { editor: Editor; children: () => ReactNode }) {
  const [, redraw] = useState(0);
  useLayoutEffect(() => {
    let frame = 0;
    const stop = editor.onEditorEvent("viewport:changed", () => {
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; redraw(n => n + 1); });
    });
    return () => { stop(); if (frame) cancelAnimationFrame(frame); };
  }, [editor]);
  return children();
}

export function ViewportPercent({ editor }: { editor: Editor | null }) {
  return editor ? <ViewportOverlays editor={editor}>{() => Math.round(editor.state.zoom * 100) + "%"}</ViewportOverlays> : "100%";
}
