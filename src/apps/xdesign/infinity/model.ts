import type { FxDoc } from "../fx/fxModel";
import { fxEffect } from "../fx/fxRegistry";
import { validateHtmlArtifact, type HtmlArtifactData } from "../htmlArtifactData";
import { isDeckHtml } from "../deckToPptx";

export type InfinityBoard = {
  id: string;
  kind: "design" | "web" | "image" | "fx" | "artifact";
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  photoId?: string;
  fx?: FxDoc;
  artifact?: HtmlArtifactData;
};

export function artifactKind(html: string) {
  if (isDeckHtml(html)) return "Slides";
  return /<canvas\b/i.test(html) && !html.includes("data-orion-fx-board") ? "Motion" : "Website";
}
export type InfinityDocument = {
  version: 1;
  viewport: { x: number; y: number; zoom: number };
  boards: InfinityBoard[];
  designPreview?: string;
};

export function emptyInfinity(): InfinityDocument {
  return { version: 1, viewport: { x: 64, y: 100, zoom: 0.7 }, boards: [
    { id: "design", kind: "design", name: "Design", x: 0, y: 0, w: 720, h: 480 },
    { id: "web", kind: "web", name: "Website", x: 800, y: 0, w: 720, h: 480 },
  ] };
}

export function validateInfinity(value: InfinityDocument): void {
  const fail = () => { throw new Error("Infinity canvas data is invalid or needs a newer app. The project has not been overwritten."); };
  if (!value || value.version !== 1 || !value.viewport ||
    ![value.viewport.x, value.viewport.y, value.viewport.zoom].every(Number.isFinite) ||
    value.viewport.zoom < 0.05 || value.viewport.zoom > 4 || !Array.isArray(value.boards) || value.boards.length > 256) fail();
  if (value.designPreview !== undefined && (typeof value.designPreview !== "string" || !value.designPreview.startsWith("data:image/png;base64,") || value.designPreview.length > 8_000_000)) fail();
  const ids = new Set<string>();
  for (const b of value.boards) {
    if (!b || typeof b.id !== "string" || !b.id || ids.has(b.id) || typeof b.name !== "string" || b.name.length > 256 ||
      !["design", "web", "image", "fx", "artifact"].includes(b.kind) || ![b.x,b.y,b.w,b.h].every(n => Number.isFinite(n) && Math.abs(n) <= 1e7) || b.w < 120 || b.h < 80) fail();
    ids.add(b.id);
    if (b.kind === "image" && (typeof b.photoId !== "string" || !b.photoId)) fail();
    if (b.kind === "artifact") validateHtmlArtifact(b.artifact);
    if (b.kind === "fx") {
      const s = b.fx?.scene;
      if (!s || !Array.isArray(s.layers) || ![s.width,s.height,s.duration].every(n => Number.isFinite(n) && n > 0) ||
        typeof s.background !== "string" || s.layers.some(l => !l || typeof l.id !== "string" || !fxEffect(l.effectId))) fail();
    }
  }
}

export function zoomInfinity(viewport: InfinityDocument["viewport"], factor: number, point: {x:number;y:number}) {
  const zoom = Math.max(0.05, Math.min(4, viewport.zoom * factor));
  return { zoom, x: point.x - (point.x - viewport.x) / viewport.zoom * zoom, y: point.y - (point.y - viewport.y) / viewport.zoom * zoom };
}

export type BoardRect = Pick<InfinityBoard, "x" | "y" | "w" | "h">;

/** Reuse holes in the two-column grid. Jump past tall boards in one pass. */
export function nextBoardRect(occupied: readonly BoardRect[], size: Partial<BoardRect> = {}): BoardRect {
  const { w = 720, h = 480 } = size;
  const xs = size.x === undefined ? [0, 800] : [size.x];
  const row = (x: number) => {
    let y = 0;
    const column = occupied.filter(b => x < b.x + b.w + 80 && x + w + 80 > b.x).sort((a, b) => a.y - b.y);
    for (const b of column) {
      if (b.y >= y + h + 100) break;
      if (b.y + b.h + 100 > y) y = Math.ceil((b.y + b.h + 100) / 580) * 580;
    }
    if (y > 1e7) {
      y = 0;
      for (const b of column.reverse()) {
        if (b.y + b.h + 100 <= y) break;
        if (b.y < y + h + 100) y = Math.floor((b.y - h - 100) / 580) * 580;
      }
    }
    return { x, y: Math.max(-1e7, y), w, h };
  };
  if (size.y !== undefined) {
    const y = size.y;
    const x = xs.find(x => occupied.every(b => x >= b.x + b.w + 80 || x + w + 80 <= b.x ||
      y >= b.y + b.h + 100 || y + h + 100 <= b.y)) ?? xs[0]!;
    return { x, y, w, h };
  }
  return xs.map(row).sort((a, b) => Math.abs(a.y) - Math.abs(b.y))[0]!;
}

export function dragBoardRect(board: BoardRect, dx: number, dy: number, resize: boolean, constrain: boolean): BoardRect {
  const { x, y, w, h } = board;
  const limit = (n: number, min = -1e7) => Math.max(min, Math.min(1e7, n));
  if (!resize) {
    if (constrain) {
      if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    return { x: limit(x + dx), y: limit(y + dy), w, h };
  }
  if (constrain) {
    const scale = Math.max(120 / w, 80 / h, Math.min(1e7 / w, 1e7 / h,
      1 + (dx * w + dy * h) / (w * w + h * h)));
    return { x, y, w: limit(w * scale, 120), h: limit(h * scale, 80) };
  }
  return { x, y, w: limit(w + dx, 120), h: limit(h + dy, 80) };
}

export function canvasWheel(event: WheelEvent, height: number) {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
  return { dx: event.deltaX * unit, dy: event.deltaY * unit };
}
