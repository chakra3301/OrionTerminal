import { useEffect, useMemo, useRef, useState } from "react";
import type { Editor } from "@open-pencil/core/editor";
import { computeAllLayouts } from "@open-pencil/core/layout";
import { getAxisAlignedWorldBounds, SceneGraph } from "@open-pencil/scene-graph";
import { BuildPointer, BuildStatus, useBuildTurn } from "../BuildPreview";
import { useBuildPreview } from "../buildPreviewStore";
import { computeAutoLayout } from "../autoLayout";
import { planToShapes, previewDesignPlans, type DesignPlan, type PlanImages, type PlanNode } from "../designPlan";
import { useXDesign } from "../store";
import { designPlanStart, placePencilPlans } from "./designPlans";

type Layer = {
  id: string; x: number; y: number; width: number; height: number;
  name: string; fill?: string; text?: string; fontSize?: number;
  kind?: PlanNode["type"]; image?: string; radius?: number;
};
type View = { x: number; y: number; zoom: number };
type Props = { projectId: string | null; pageId: string; view: View; editor?: Editor };

function previewLayers(plans: DesignPlan[], start: number, native: boolean, images?: PlanImages): Layer[] {
  const layers: Layer[] = [];
  let remaining = 140;
  const clean = (node: PlanNode, depth: number, sources: PlanNode[]): PlanNode[] => {
    if (remaining <= 0 || depth > 16 || !node || !["frame", "text", "rect", "ellipse", "image"].includes(node.type)) return [];
    if (node.type === "text" && typeof node.text !== "string") return [];
    remaining--;
    sources.push(node);
    return [{ ...node, children: (Array.isArray(node.children) ? node.children : []).flatMap(child => clean(child, depth + 1, sources)) }];
  };
  const drafts = plans.flatMap(plan => {
    const sources: PlanNode[] = [];
    const [screen] = clean({ type: "frame", ...plan.screen }, 0, sources);
    if (!screen) return [];
    const colors = new Map<string, string>();
    for (const token of plan.tokens.colors) {
      if (typeof token?.name === "string" && typeof token.value === "string") colors.set(token.name, token.value);
    }
    return [{ plan: { ...plan, screen: { ...plan.screen, children: screen.children ?? [] } }, sources, colors }];
  });
  const add = (box: { x: number; y: number; width: number; height: number }, id: string, colors: Map<string, string>, node?: PlanNode, fill = node?.fill) => {
    if (!node || ![box.x, box.y, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) return;
    layers.push({
      id, ...box, name: typeof node.name === "string" ? node.name : node.type,
      fill: typeof fill === "string" && fill.startsWith("color/") ? colors.get(fill.slice(6)) : fill,
      text: typeof node.text === "string" ? node.text.slice(0, 160) : undefined,
      kind: node.type, image: images?.get(node)?.dataUrl, fontSize: node.fontSize, radius: node.radius,
    });
  };
  if (native) {
    const graph = new SceneGraph();
    const pageId = graph.getPages()[0]!.id;
    const paintReady = drafts.map(({ plan, sources, colors }) => {
      // A referenced color token can be further down in the incoming JSON.
      const tokens = new Map(colors);
      for (const node of sources) {
        const fill = node.fill;
        if (typeof fill === "string" && fill.startsWith("color/") && !tokens.has(fill.slice(6))) tokens.set(fill.slice(6), "#808080");
      }
      return { ...plan, tokens: { colors: Array.from(tokens, ([name, value]) => ({ name, value })) } };
    });
    const roots = placePencilPlans(graph, pageId, paintReady, undefined, start);
    computeAllLayouts(graph, pageId);
    roots.forEach((root, planIndex) => {
      const { sources, colors } = drafts[planIndex]!;
      let index = 0;
      const walk = (id: string) => {
        const node = graph.getNode(id);
        if (!node) return;
        const at = index++;
        add(getAxisAlignedWorldBounds(node, graph), `${planIndex}:${at}`, colors, sources[at]);
        node.childIds.forEach(walk);
      };
      walk(root);
    });
  } else {
    let nextX = start;
    drafts.forEach(({ plan, sources, colors }, planIndex) => {
      let index = 0;
      const shapes = planToShapes(plan, () => String(index++), { x: nextX, y: 120 }).shapes;
      const layout = computeAutoLayout(shapes);
      for (const shape of shapes) {
        const { x, y, w, h } = layout.get(shape.id) ?? shape;
        add({ x, y, width: w, height: h }, `${planIndex}:${shape.id}`, colors, sources[Number(shape.id)], shape.fill);
      }
      nextX += plan.screen.w + 160;
    });
  }
  return layers;
}

function DesignHologram({ layers, view }: { layers: Layer[]; view: View }) {
  const project = (x: number, y: number) => ({ x: x * view.zoom + view.x, y: y * view.zoom + view.y });
  const anchors = layers.slice(-2).reverse();
  return <>
    {layers.map(layer => {
      const { x, y } = project(layer.x, layer.y);
      const width = layer.width * view.zoom, height = layer.height * view.zoom;
      const radius = layer.kind === "ellipse" ? "50%" : (layer.radius ?? 0) * view.zoom;
      return <div className="xd-build-layer" key={layer.id} data-kind={layer.kind}
        style={{ left: x, top: y, width, height, borderRadius: radius,
          backgroundColor: layer.kind === "text" ? undefined : layer.fill }} aria-hidden="true">
        {layer.image && <img src={layer.image} alt="" draggable={false} />}
        {layer.text && <span data-single-line={layer.height < (layer.fontSize ?? 16) * 2.36 || undefined}
          style={{ color: layer.fill, fontSize: Math.max(7, (layer.fontSize ?? 16) * view.zoom) }}>{layer.text}</span>}
        <svg viewBox={`0 0 ${width} ${height}`} className="xd-build-art" aria-hidden="true">
          {layer.kind === "ellipse" ? <ellipse className="xd-build-laser" cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} pathLength="1" />
            : <rect className="xd-build-laser" x="0" y="0" width={width} height={height} rx={Number(radius)} pathLength="1" />}
        </svg>
      </div>;
    })}
    {anchors.map((layer, index) => <BuildPointer key={index} {...project(layer.x + layer.width * .83, layer.y + layer.height * .24)} secondary={index > 0} />)}
  </>;
}

function ActiveDesignPreview({ label, layers, view, setting }: { label: string; layers: Layer[]; view: View; setting?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!host.current) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  const root = layers[0];
  const left = root ? root.x * view.zoom + view.x : 0;
  const top = root ? root.y * view.zoom + view.y : 0;
  const rootWidth = (root?.width ?? 0) * view.zoom, rootHeight = (root?.height ?? 0) * view.zoom;
  const visibleWidth = Math.min(size.width, left + rootWidth) - Math.max(0, left);
  const visibleHeight = Math.min(size.height, top + rootHeight) - Math.max(0, top);
  const inset = root && size.width > 0 && (visibleWidth < Math.min(size.width, rootWidth) * .8 ||
    visibleHeight < Math.min(size.height, rootHeight) * .8);
  const width = Math.min(300, size.width - 24), height = Math.min(204, size.height - 54);
  const scale = root ? Math.min((width - 24) / root.width, (height - 24) / root.height) : 1;
  return <div ref={host} className="xd-build-overlay xd-build-design">
    <BuildStatus label={label} detail={layers.at(-1)?.name} setting={setting} />
    {inset && width >= 105 && height >= 65 ? <div className="xd-build-inset" style={{ width, height }} aria-hidden="true">
      <DesignHologram layers={layers} view={{ x: (width - root.width * scale) / 2 - root.x * scale,
        y: (height - root.height * scale) / 2 - root.y * scale, zoom: scale }} />
    </div> : <DesignHologram layers={layers} view={view} />}
  </div>;
}

export function DesignBuildPreview({ projectId, pageId, view, editor }: Props) {
  const scope = JSON.stringify([projectId, pageId]);
  const turn = useBuildTurn();
  const applied = useBuildPreview(state => state.design?.canvas === scope ? state.design : null);
  const tool = useBuildPreview(state => state.designTool?.canvas === scope ? state.designTool : null);
  const current = projectId && turn?.canvas === scope && (
    !turn.target || turn.target.kind === "design" || turn.target.kind === "svg" || (turn.target.kind === "raster" && !turn.target.photo) || turn.target.kind === "html"
  ) ? turn : null;
  const content = current?.target?.kind === "design" ? current.content : "";
  const [excerpt, setExcerpt] = useState("");
  const latest = useRef(content);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    latest.current = content;
    if (pending.current === null) pending.current = setTimeout(() => {
      pending.current = null;
      setExcerpt(latest.current);
    }, 65);
  }, [content]);
  useEffect(() => () => {
    if (pending.current !== null) clearTimeout(pending.current);
    pending.current = null;
  }, []);
  const visibleExcerpt = content.startsWith(excerpt) ? excerpt : "";
  const plans = useMemo(() => applied?.plans ?? previewDesignPlans(visibleExcerpt), [applied?.plans, visibleExcerpt]);
  const boards = useXDesign(state => state.infinity?.boards);
  const layers = useMemo(() => {
    if (applied?.placement) return [{ ...applied.placement, id: "placement", kind: "image" as const }];
    if (!applied && tool?.ids.length) {
      const shapes = editor ? [] : useXDesign.getState().shapes;
      const layout = editor ? null : computeAutoLayout(shapes);
      return tool.ids.flatMap((id): Layer[] => {
        const board = boards?.find(candidate => candidate.id === id);
        if (board) return [{ id, x: board.x, y: board.y, width: board.w, height: board.h, name: board.name }];
        if (editor) {
          const node = editor.graph.getNode(id);
          if (!node || !node.visible || node.type === "CANVAS") return [];
          return [{ ...getAxisAlignedWorldBounds(node, editor.graph), id, name: node.name, kind: node.type === "ELLIPSE" ? "ellipse" : undefined }];
        }
        const shape = shapes.find(candidate => candidate.id === id);
        if (!shape || shape.hidden) return [];
        const { x, y, w, h } = layout?.get(id) ?? shape;
        return [{ id, x, y, width: w, height: h, name: shape.name ?? shape.kind, kind: shape.kind === "ellipse" ? "ellipse" : undefined }];
      });
    }
    if (!plans.length) return [];
    try {
      const start = editor ? designPlanStart(editor.graph, pageId, boards ?? []) : 120;
      return previewLayers(plans, start, !!editor, applied?.images);
    } catch {
      // The streaming draft may refer to a color or layout it has yet to finish.
      return [];
    }
  }, [plans, editor, pageId, boards, applied, tool]);
  if (!applied && !tool && !current) return null;
  const label = applied?.label ?? tool?.label ?? (layers.length ? "Building layout…" :
    current?.target?.kind === "raster" ? "Generating image…" :
    current?.target?.kind === "html" ? "Building webpage…" :
    current?.target?.kind === "svg" ? "Drawing illustration…" : "Planning design…");
  return <ActiveDesignPreview label={label} layers={layers} view={view} setting={tool?.setting} />;
}
