import type { SkiaRenderer } from "@open-pencil/core/canvas";
import { renderNodesToSVG } from "@open-pencil/core/io";
import type { SceneGraph, SceneNode } from "@open-pencil/scene-graph";

type Line = { startIndex: number; endIndex: number; baseline: number };

/** Match the canvas's UTF-16 indices, alignment, soft wrapping and hard
 * breaks. A renderer may not have loaded yet during a headless export. */
function linesOf(node: SceneNode, renderer?: SkiaRenderer | null): Line[] {
  if (renderer?.fontProvider) {
    const paragraph = renderer.buildParagraph(node);
    try {
      paragraph.layout(node.textAutoResize === "WIDTH_AND_HEIGHT" ? 1e6 : Math.max(1,node.width));
      const lines = paragraph.getLineMetrics();
      if (lines.length) {
        const space = node.height - paragraph.getHeight();
        const offset = node.textAlignVertical === "BOTTOM" ? space : node.textAlignVertical === "CENTER" ? space/2 : 0;
        return lines.map(line => ({ ...line, baseline:line.baseline+offset }));
      }
    } finally { paragraph.delete(); }
  }
  let cursor = 0;
  return node.text.split("\n").map((text,index) => {
    const startIndex = cursor, endIndex = cursor + text.length;
    cursor = endIndex+1;
    return {startIndex,endIndex,baseline:node.fontSize+index*(node.lineHeight || node.fontSize*1.2)};
  });
}

function setLineText(element: Element, node: SceneNode, line: Line, spans: Element[]) {
  const start = line.startIndex;
  const text = node.text.slice(start, line.endIndex).replace(/[\r\n]+$/, "");
  const end = start + text.length;
  const children: (string|Element)[] = [];
  let cursor = start;
  node.styleRuns.forEach((run,index) => {
    const from = Math.max(start,run.start,cursor), to = Math.min(end,run.start+run.length);
    const source = spans[index];
    if (!source || to <= from) return;
    if (cursor < from) children.push(node.text.slice(cursor,from));
    const span = source.cloneNode(false);
    span.textContent = node.text.slice(from,to);
    children.push(span as Element);
    cursor = to;
  });
  if (cursor < end) children.push(node.text.slice(cursor,end));
  element.replaceChildren(...children);
}

/** The upstream SVG writer collapses multiline text. Mark nodes in the
 * isolated export graph so repeated strings in different frames can use
 * different line metrics, then restore their original font families. */
export function designVectorElement(graph: SceneGraph, pageId: string, ids: string[],
  exported: ReadonlySet<string>, renderer?: SkiaRenderer | null) {
  const originals = new Map<string,{node:SceneNode; family:string}>();
  let source: string | null;
  try {
    for (const id of exported) {
      const node = graph.getNode(id);
      if (node?.type !== "TEXT" || !node.visible) continue;
      const marker = "xd-export-" + originals.size;
      originals.set(marker,{node,family:node.fontFamily});
      node.fontFamily = marker;
    }
    source = renderNodesToSVG(graph,pageId,ids,{xmlDeclaration:false});
  } finally {
    for (const {node,family} of originals.values()) node.fontFamily = family;
  }
  if (!source) throw new Error("Design export could not be rendered");
  const doc = new DOMParser().parseFromString(source,"image/svg+xml");
  if (doc.querySelector("parsererror")) throw new Error("The design could not be converted to SVG.");
  for (const text of doc.querySelectorAll("text")) {
    const original = originals.get(text.getAttribute("font-family") ?? "");
    if (!original) continue;
    const {node,family} = original;
    if (family) text.setAttribute("font-family",family);
    else text.removeAttribute("font-family");
    text.setAttributeNS("http://www.w3.org/XML/1998/namespace","xml:space","preserve");
    const spans = [...text.children];
    for (const line of linesOf(node,renderer)) {
      const copy = text.cloneNode(false) as Element;
      copy.setAttribute("y", String(Math.round(line.baseline*100)/100));
      setLineText(copy,node,line,spans);
      if (copy.hasChildNodes()) text.before(copy);
    }
    text.remove();
  }
  return doc.documentElement;
}

export function svgBytes(element: Element) {
  const svg = new XMLSerializer().serializeToString(element);
  return new TextEncoder().encode('<?xml version="1.0" encoding="UTF-8"?>\n' + svg);
}
