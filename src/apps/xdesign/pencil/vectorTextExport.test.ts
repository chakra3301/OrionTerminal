import { it, expect, vi } from "vitest";
import { SceneGraph } from "@open-pencil/scene-graph";
import type { SkiaRenderer } from "@open-pencil/core/canvas";
import { designVectorElement, svgBytes } from "./vectorTextExport";

it("keeps lines, blank paragraphs, XML text and inline styles editable", () => {
  const graph = new SceneGraph(), page = graph.getPages()[0]!;
  const node = graph.createNode("TEXT",page.id,{
    text:"A & B\n\n<next> ↗", width:180, height:90, fontSize:20, lineHeight:24,
    fontFamily:"Inter",styleRuns:[{start:2,length:10,style:{fontWeight:700}}],
  });
  const root = designVectorElement(graph,page.id,[node.id],new Set([node.id]));
  const text = [...root.querySelectorAll("text")];
  expect(text.map(t=>t.textContent)).toEqual(["A & B","<next> ↗"]);
  expect(text.map(t=>t.getAttribute("y"))).toEqual(["20","68"]);
  expect(text[0]?.querySelector("tspan")?.textContent).toBe("& B");
  expect(text[1]?.querySelector("tspan")?.textContent).toBe("<next");
  expect(new TextDecoder().decode(svgBytes(root))).not.toContain("xd-export-");
  expect(node.fontFamily).toBe("Inter");
});
it("resolves soft wraps and vertical alignment by node, releasing each paragraph", () => {
  const graph = new SceneGraph(), page = graph.getPages()[0]!;
  const node = graph.createNode("TEXT",page.id,{text:"Hello orion",width:70,height:80,textAlignVertical:"CENTER"});
  const dispose = vi.fn();
  const renderer = {fontProvider:{},buildParagraph:()=>({ layout:vi.fn(),delete:dispose,getHeight:()=>40,
    getLineMetrics:()=>[{startIndex:0,endIndex:5,baseline:15},{startIndex:6,endIndex:11,baseline:35}],
  })} as unknown as SkiaRenderer;
  const root = designVectorElement(graph,page.id,[node.id],new Set([node.id]),renderer);
  expect([...root.querySelectorAll("text")].map(t=>[t.getAttribute("y"),t.textContent])).toEqual([["35","Hello"],["55","orion"]]);
  expect(dispose).toHaveBeenCalledOnce();
});
