import { describe, expect, it } from "vitest";
import {
  parseDesignPlan,
  parseDesignPlans,
  planToShapes,
  previewDesignPlans,
  resolveColorRefs,
  stripDesignPlan,
} from "./designPlan";
import type { Shape } from "./store";

const block = (json: string) =>
  "Here is a landing page.\n\n```xd-design\n" + json + "\n```";

describe("parseDesignPlan", () => {
  it("extracts and parses a fenced xd-design block", () => {
    const p = parseDesignPlan(
      block(
        '{"tokens":{"colors":[{"name":"brand","value":"#0d99ff"}]},"screen":{"name":"L","w":1440,"h":1024,"children":[]}}',
      ),
    );
    expect(p?.screen.name).toBe("L");
    expect(p?.tokens.colors[0]).toEqual({ name: "brand", value: "#0d99ff" });
  });
  it("returns null when there is no block", () => {
    expect(parseDesignPlan("just some prose")).toBeNull();
  });
  it("returns null on malformed JSON (fails soft)", () => {
    expect(parseDesignPlan(block("{ not json"))).toBeNull();
  });
  it("returns null when screen is missing", () => {
    expect(parseDesignPlan(block('{"tokens":{"colors":[]}}'))).toBeNull();
  });
  it("defaults missing tokens/children to empty", () => {
    const p = parseDesignPlan(block('{"screen":{"name":"L","w":100,"h":100}}'));
    expect(p?.tokens.colors).toEqual([]);
    expect(p?.screen.children).toEqual([]);
  });
});

describe("previewDesignPlans", () => {
  it("shows completed layers before the stream has finished the next token", () => {
    const opening = '```xd-design\n{"screen":{"name":"Landing","w":800,"h":600,"children":[{"type":"rect","name":"Hero","w":500,"h":200},';
    const draft = opening + '{"type":"text","text":"Unfinished';
    expect(parseDesignPlans(draft)).toEqual([]);
    const [plan] = previewDesignPlans(draft);
    expect(plan?.screen).toMatchObject({ name: "Landing", w: 800, h: 600 });
    expect(plan?.screen.children).toEqual([
      expect.objectContaining({ type: "rect", name: "Hero", w: 500, h: 200 }),
      { type: "text" },
    ]);
    const completed = opening + '{"type":"text","text":"Finished"}]}}\n```';
    expect(previewDesignPlans(completed)).toEqual(parseDesignPlans(completed));
  });

  it("preserves completed variations as another design streams", () => {
    const first = block('{"screen":{"name":"First","w":800,"h":600}}');
    const draft = first + '\n```xd-design\n{"screen":{"name":"Second","w":600,"h":800,';
    expect(previewDesignPlans(draft).map(plan => plan.screen.name)).toEqual(["First", "Second"]);
    expect(previewDesignPlans(first + "\n```xd-design\n{broken\n```")).toEqual(parseDesignPlans(first));
  });
});

const FULL_PLAN = parseDesignPlan(
  "x\n```xd-design\n" +
    JSON.stringify({
      tokens: { colors: [{ name: "brand", value: "#0d99ff" }] },
      screen: {
        name: "Landing",
        w: 1440,
        h: 1024,
        fill: "color/brand",
        layout: { mode: "vertical", padding: 64, gap: 48, counterAlign: "center" },
        children: [
          { type: "text", text: "Hi", fontSize: 56, fontWeight: 700, fill: "#ffffff" },
          {
            type: "frame",
            name: "Row",
            layout: { mode: "horizontal", gap: 24 },
            children: [{ type: "rect", w: 100, h: 100, fill: "color/brand", radius: 8 }],
          },
        ],
      },
    }) +
    "\n```",
)!;

describe("planToShapes", () => {
  it("creates a root frame with auto-layout fields from the screen", () => {
    let n = 0;
    const { shapes } = planToShapes(FULL_PLAN, () => `id${n++}`);
    const root = shapes[0]! as Shape & {
      layoutMode?: string;
      paddingTop?: number;
      itemSpacing?: number;
      counterAxisAlign?: string;
    };
    expect(root.kind).toBe("frame");
    expect(root.layoutMode).toBe("vertical");
    expect(root.paddingTop).toBe(64);
    expect(root.itemSpacing).toBe(48);
    expect(root.counterAxisAlign).toBe("center");
    expect(root.parentId ?? null).toBeNull();
  });

  it("wires children to their parent and keeps color refs as color/<name>", () => {
    let n = 0;
    const { shapes } = planToShapes(FULL_PLAN, () => `id${n++}`);
    const root = shapes[0]!;
    const text = shapes.find((s) => s.kind === "text") as Shape & {
      text: string;
      fontSize?: number;
    };
    expect(text.parentId).toBe(root.id);
    expect(text.text).toBe("Hi");
    expect(text.fontSize).toBe(56);
    expect(text.fill).toBe("#ffffff");
    const rect = shapes.find((s) => s.kind === "rect")!;
    const row = shapes.find((s) => s.name === "Row")!;
    expect(rect.parentId).toBe(row.id);
    expect(rect.fill).toBe("color/brand"); // ref preserved; resolved later
  });

  it("emits the color seeds", () => {
    let n = 0;
    const { variables } = planToShapes(FULL_PLAN, () => `id${n++}`);
    expect(variables).toEqual([{ name: "brand", value: "#0d99ff" }]);
  });
});

describe("resolveColorRefs", () => {
  it("rewrites color/<name> fills to var:<id> using the name→id map", () => {
    const shapes = [
      { id: "a", kind: "rect", name: "a", x: 0, y: 0, w: 1, h: 1, fill: "color/brand", stroke: "transparent", strokeWidth: 0 },
      { id: "b", kind: "rect", name: "b", x: 0, y: 0, w: 1, h: 1, fill: "#fff", stroke: "transparent", strokeWidth: 0 },
    ] as Shape[];
    const out = resolveColorRefs(shapes, new Map([["brand", "VAR1"]]));
    expect(out[0]!.fill).toBe("var:VAR1");
    expect(out[1]!.fill).toBe("#fff"); // literal untouched
  });
});

describe("parseDesignPlans", () => {
  const blk = (name: string, w = 1440) =>
    "```xd-design\n" +
    `{"screen":{"name":"${name}","w":${w},"h":900,"children":[]}}` +
    "\n```";

  it("parses multiple blocks in order", () => {
    const reply = `Direction 1:\n${blk("A")}\nDirection 2:\n${blk("B")}\nDirection 3:\n${blk("C")}`;
    const plans = parseDesignPlans(reply);
    expect(plans.map((p) => p.screen.name)).toEqual(["A", "B", "C"]);
  });

  it("skips malformed blocks but keeps valid ones", () => {
    const reply = `${blk("A")}\n\`\`\`xd-design\n{ not json\n\`\`\`\n${blk("C")}`;
    const plans = parseDesignPlans(reply);
    expect(plans.map((p) => p.screen.name)).toEqual(["A", "C"]);
  });

  it("returns [] when no blocks", () => {
    expect(parseDesignPlans("no blocks here")).toEqual([]);
  });

  it("planToShapes honors a custom origin", () => {
    const plan = parseDesignPlan(blk("A"))!;
    const { shapes } = planToShapes(plan, (() => { let i = 0; return () => `id${i++}`; })(), { x: 5000, y: 200 });
    expect(shapes[0]!.x).toBe(5000);
    expect(shapes[0]!.y).toBe(200);
  });
});

describe("stripDesignPlan", () => {
  it("removes the fenced block from visible text", () => {
    expect(stripDesignPlan(block('{"screen":{"name":"L","w":1,"h":1}}'))).toBe(
      "Here is a landing page.",
    );
  });
});
