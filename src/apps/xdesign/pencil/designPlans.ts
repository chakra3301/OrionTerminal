import { parseColor } from "@open-pencil/core/color";
import { getAxisAlignedWorldBounds, type Color, type SceneNode, type SceneGraph } from "@open-pencil/scene-graph";
import type { DesignPlan, PlanNode, PlanLayout, PlanImages } from "../designPlan";
import { useXDesign } from "../store";
import { assertPencilEditable, usePencilWorkspace, persistPencil } from "./runtime";
import { editPencilGraph } from "./toolExecution";
import { imageHash } from "./imageHash";

function layoutProps(value: PlanLayout | undefined): Partial<SceneNode> {
  const padding = value?.padding ?? 0;
  return {
    layoutMode: value?.mode === "vertical" ? "VERTICAL" : value?.mode === "horizontal" ? "HORIZONTAL" : "NONE",
    itemSpacing: value?.gap ?? 0,
    paddingTop: padding,
    paddingRight: padding,
    paddingBottom: padding,
    paddingLeft: padding,
    primaryAxisAlign: (value?.primaryAlign?.toUpperCase().replaceAll("-", "_") ?? "MIN") as SceneNode["primaryAxisAlign"],
    counterAxisAlign: (value?.counterAlign?.toUpperCase() ?? "MIN") as SceneNode["counterAxisAlign"],
  };
}

function sameColor(a: Color | undefined, b: Color) {
  return a && a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
}

export function placePencilPlans(graph: SceneGraph, pageId: string, plans: DesignPlan[], images: PlanImages | undefined, startX: number): string[] {
  const roots: string[] = [];
  let cursorX = startX;
  const collections = [...graph.variableCollections.values()];
  const shared = collections.find(c => c.name === "Design tokens") ?? graph.createCollection("Design tokens");
  for (const plan of plans) {
    const values = plan.tokens.colors.map(token => {
      const color = parseColor(token.value);
      if (!color) throw new Error(`Invalid color token ${token.name}`);
      return { name: token.name, color };
    });
    const sharedVariables = graph.getVariablesForCollection(shared.id);
    const hasConflict = values.some(token => {
      const existing = sharedVariables.find(variable => variable.name === token.name && variable.type === "COLOR");
      return existing && !sameColor(graph.resolveColorVariable(existing.id), token.color);
    });
    const collection = hasConflict ? graph.createCollection(`${plan.screen.name} · Design tokens`) : shared;
    const colors = new Map<string, { color: Color; variable?: string }>();
    for (const token of values) {
      const existing = !hasConflict && sharedVariables.find(variable => variable.name === token.name && variable.type === "COLOR");
      const variable = existing || graph.createVariable(token.name, "COLOR", collection.id, token.color);
      colors.set(token.name, { color: token.color, variable: variable.id });
    }

    const appearance = (value: string | undefined) => {
      if (value?.startsWith("color/")) {
        const paint = colors.get(value.slice(6));
        if (!paint) throw new Error(`Unknown color token ${value}`);
        return paint;
      }
      const color = parseColor(value ?? "#d9d9d9");
      if (!color) throw new Error("Invalid design fill");
      return { color };
    };

    const create = (input: PlanNode, parentId: string, x = 0, y = 0): string => {
      const type = input.type === "text" ? "TEXT" : input.type === "frame" ? "FRAME" : input.type === "ellipse" ? "ELLIPSE" : "RECTANGLE";
      const paint = appearance(input.fill ?? (type === "FRAME" ? "transparent" : type === "TEXT" ? "#171717" : undefined));
      const fills: SceneNode["fills"] = [{ type: "SOLID", color: paint.color, opacity: 1, visible: true }];
      // An unsized label should fit its contents. A supplied width still wraps
      // naturally, and an explicit box keeps the dimensions in the plan.
      const sizingV = input.sizingV ?? (type === "TEXT" && input.h == null ? "hug" : "fixed");
      const sizingH = input.sizingH ?? (type === "TEXT" && input.w == null && sizingV === "hug" ? "hug" : "fixed");
      const props: Partial<SceneNode> = {
        name: input.name ?? input.type,
        x, y,
        width: input.w ?? 100,
        height: input.h ?? 40,
        cornerRadius: input.radius ?? 0,
        fills,
        ...layoutProps(input.layout),
      };
      if (type === "TEXT") Object.assign(props, {
        text: input.text ?? "",
        fontFamily: input.fontFamily ?? "Inter",
        fontSize: input.fontSize ?? 16,
        fontWeight: input.fontWeight ?? 400,
        lineHeight: input.lineHeight ?? null,
        textAlignHorizontal: input.textAlign?.toUpperCase() ?? "LEFT",
        textAutoResize: sizingH === "hug" ? "WIDTH_AND_HEIGHT" : sizingV === "hug" ? "HEIGHT" : "NONE",
      });

      const image = input.type === "image" ? images?.get(input) : undefined;
      if (image) {
        const hash = imageHash(image.bytes);
        graph.images.set(hash, image.bytes);
        fills.push({
          type: "IMAGE", color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true,
          imageHash: hash, imageScaleMode: input.imageFit === "contain" ? "FIT" : "FILL",
        });
      }

      const vertical = graph.getNode(parentId)?.layoutMode === "VERTICAL";
      const horizontal = input.layout?.mode === "horizontal";
      props.primaryAxisSizing = (horizontal ? sizingH : sizingV).toUpperCase() as SceneNode["primaryAxisSizing"];
      props.counterAxisSizing = (horizontal ? sizingV : sizingH).toUpperCase() as SceneNode["counterAxisSizing"];
      props.layoutGrow = (vertical ? input.sizingV : input.sizingH) === "fill" ? 1 : 0;
      props.layoutAlignSelf = (vertical ? input.sizingH : input.sizingV) === "fill" ? "STRETCH" : "AUTO";
      props.effects = (input.effects ?? []).map(effect => ({
        type: effect.type === "inner" ? "INNER_SHADOW" : "DROP_SHADOW",
        color: parseColor(effect.color ?? "#00000040") ?? { r: 0, g: 0, b: 0, a: .25 },
        offset: { x: effect.offsetX ?? 0, y: effect.offsetY ?? 4 },
        radius: effect.blur ?? 8, spread: 0, visible: true,
      }));
      const node = graph.createNode(type, parentId, props);
      if (paint.variable) graph.bindVariable(node.id, "fills/0/color", paint.variable);
      for (const child of input.children ?? []) create(child, node.id);
      return node.id;
    };

    const { name, w, h, fill, layout, children } = plan.screen;
    roots.push(create({ type: "frame", name, w, h, fill: fill ?? "#ffffff", layout, children }, pageId, cursorX, 120));
    cursorX += w + 160;
  }
  return roots;
}

export function designPlanStart(graph: SceneGraph, pageId: string, boards: readonly { x: number; w: number }[]): number {
  const existingBounds = graph.getChildren(pageId).map(node => getAxisAlignedWorldBounds(node, graph));
  return Math.max(120, ...existingBounds.map(bounds => bounds.x + bounds.width + 160), ...boards.map(board => board.x + board.w + 160));
}

export function ingestPencilPlans(plans: DesignPlan[], images?: PlanImages): void {
  assertPencilEditable();
  const editor = usePencilWorkspace.getState().editor;
  if (!editor) throw new Error("Wait for the design canvas to load");
  const graph = editor.graph;
  const pageId = editor.state.currentPageId;
  let roots: string[] = [];
  const boards = useXDesign.getState().infinity?.boards ?? [];
  const cursorX = designPlanStart(graph, pageId, boards);
  editPencilGraph(editor, "Generate designs", () => {
    roots = placePencilPlans(graph, pageId, plans, images, cursorX);
  });
  editor.select(roots);
  editor.zoomToSelection();
  persistPencil();
  void editor.loadFontsForNodes(roots);
}
