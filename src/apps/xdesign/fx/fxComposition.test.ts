import { beforeEach, describe, expect, it } from "vitest";
import { compositionPlan } from "./fxComposition";
import { defaultParams, emptyScene, type FxLayer } from "./fxModel";
import { fxEffect } from "./fxRegistry";
import { sanitizeScene, useFxStore } from "./fxStore";
import { sceneFromJson, sceneToJson } from "./fxExport";
import { unitBox } from "./fxGizmo";
import { GLYPH_DIRECTIONAL_VERSION, GLYPH_RENDER_VERSION, GLYPH_SPRITE_VERSION } from "./fxGlyph";

const layer = (id: string, effectId: string, extra: Partial<FxLayer> = {}): FxLayer => ({
  id, effectId, name: id, opacity: 1, params: defaultParams(fxEffect(effectId)!), ...extra,
});

beforeEach(() => useFxStore.getState().hydrateFx({ scene: emptyScene() }));

describe("scoped effects", () => {
  it("isolates an effect with its target even when another sibling sits between them", () => {
    const a = layer("a", "srcShape"), b = layer("b", "srcText"), c = layer("c", "srcImage");
    const e = layer("e", "ascii", { targetLayerId: "a" });
    const global = layer("g", "grain");
    const plan = compositionPlan([a, b, e, c, global]);
    expect(plan.map(n => [n.layer.id, n.effects.map(e => e.id)])).toEqual([["a", ["e"]], ["b", []], ["c", []], ["g", []]]);
  });

  it("rejects cycles and effect targets; repairs dangling targets on import", () => {
    const a = layer("a", "ascii", { targetLayerId: "b" }), b = layer("b", "blur", { targetLayerId: "a" });
    const sane = sanitizeScene({ ...emptyScene(), layers: [a, b] });
    expect(sane.layers.every(l => !l.targetLayerId)).toBe(true);
    expect(sanitizeScene({ ...emptyScene(), layers: [layer("a", "ascii", { targetLayerId: "gone" })] }).layers[0]!.targetLayerId).toBeUndefined();
  });

  it("duplicates the object with its effects, deletes them together, and undoes in one step", () => {
    const s = useFxStore.getState();
    s.replaceScene({ ...emptyScene(), layers: [layer("a", "srcShape"), layer("e", "ascii", { targetLayerId: "a" })] });
    s.duplicateLayer("a");
    const dup = useFxStore.getState().selectedLayerId!;
    expect(useFxStore.getState().scene.layers.filter(l => l.targetLayerId === dup)).toHaveLength(1);
    s.removeLayer(dup);
    expect(useFxStore.getState().scene.layers).toHaveLength(2);
    s.undo();
    expect(useFxStore.getState().scene.layers).toHaveLength(4);
  });

  it("persists target, inverted mask, transform and glyph controls through JSON", () => {
    const scene = { ...emptyScene(), layers: [layer("a", "srcShape", { params: { scaleX: 1.8, anchorX: 0.25 } }), layer("m", "srcText"), layer("e", "ascii", { targetLayerId: "a", maskLayerId: "m", maskInvert: true, params: { phase: 37, showBackground: 0, invert: 1 } })] };
    const back = sceneFromJson(sceneToJson(scene))!;
    expect(back.layers[0]!.params).toMatchObject({ scaleX: 1.8, anchorX: 0.25 });
    expect(back.layers[2]).toMatchObject({ targetLayerId: "a", maskLayerId: "m", maskInvert: true, params: { phase: 37, showBackground: 0, invert: 1 } });
  });

  it("keeps a duplicated object's self-source mask attached to the new object", () => {
    const s = useFxStore.getState();
    const keys = { gamma: [{ t: 0, v: 25, ease: "linear" as const }] };
    s.replaceScene({ ...emptyScene(), layers: [layer("a", "srcShape"), layer("e", "ascii", { targetLayerId: "a", maskLayerId: "a", maskInvert: true, keyframes: keys })] });
    const originalKeys = useFxStore.getState().scene.layers[1]!.keyframes!.gamma;
    s.duplicateLayer("a");
    const duplicate = useFxStore.getState().selectedLayerId!;
    const effect = useFxStore.getState().scene.layers.find(l => l.targetLayerId === duplicate)!;
    expect(effect).toMatchObject({ maskLayerId: duplicate, maskInvert: true, keyframes: keys });
    expect(effect.keyframes!.gamma).not.toBe(originalKeys);
    s.undo();
    expect(useFxStore.getState().scene.layers).toHaveLength(2);
  });

  it.each([
    ["reveal", 5],
    ["simpleGrain", 6],
    ["gradientMap", 6],
  ] as const)("keeps saved %s frames on their original rendering version", (effectId, current) => {
    const layers = Array.from({ length: current }, (_, version) =>
      layer(`saved-${version}`, effectId, { params: version ? { renderVersion: version } : {} }));
    layers.push(layer("fresh", effectId));
    const scene = sceneFromJson(sceneToJson({ ...emptyScene(), layers }))!;
    const restored = sanitizeScene(scene);
    expect(restored.layers.map(item => item.params.renderVersion)).toEqual(
      layers.map((_, version) => Math.max(1, version)),
    );
  });

  it("backfills old glyph scenes without replacing their ramp or color response", () => {
    const scene = sanitizeScene({ ...emptyScene(), layers: [layer("e", "ascii", { params: { ramp: " .@", cells: 80, boost: 1.7, colorMode: 0, color: "#39ff88" } })] });
    expect(scene.layers[0]!.params).toMatchObject({ preset: 0, legacy: 1, renderVersion: 1, ramp: " .@", cells: 80, boost: 1.7 });
    expect(sanitizeScene({ ...emptyScene(), layers: [layer("e", "ascii", { params: {} })] }).layers[0]!.params)
      .toMatchObject({ cells: 110, ramp: " .:-=+*?#@", colorMode: 0, color: "#39ff88", boost: 1.15 });
  });

  it("preserves all older Glyph Dither renderers while new layers use the calibrated version", () => {
    const old = layer("e", "ascii", { params: { preset: 5, glyphScale: 43, gamma: 61 } });
    const restored = sanitizeScene({ ...emptyScene(), layers: [old] }).layers[0]!;
    expect(restored.params).toMatchObject({ renderVersion: 1, preset: 5, glyphScale: 43, gamma: 61, background: "#03060a" });
    const fresh = layer("new", "ascii");
    expect(fresh.params).toMatchObject({ renderVersion: GLYPH_RENDER_VERSION, glyphScale: 50, background: "#000000", spriteColumns: 0 });
    const geometric = layer("geometric", "ascii", { params: { ...fresh.params, renderVersion: 2 } });
    const centered = layer("centered", "ascii", { params: { ...fresh.params, renderVersion: 3 } });
    const calibrated = layer("calibrated", "ascii", { params: { renderVersion: 4, sprite: "file:///previous.png" } });
    const sprite = layer("sprite", "ascii", { params: { ...fresh.params, renderVersion: GLYPH_SPRITE_VERSION, spriteColumns: 3 } });
    const detail = layer("detail", "ascii", { params: { ...fresh.params, renderVersion: 6, preset: 19 } });
    const directional = layer("directional", "ascii", { params: { ...fresh.params, renderVersion: GLYPH_DIRECTIONAL_VERSION, preset: 20 } });
    const back = sceneFromJson(sceneToJson({ ...emptyScene(), layers: [restored, geometric, centered, calibrated, sprite, detail, directional, fresh] }))!;
    expect(back.layers.map(l => l.params.renderVersion)).toEqual([1, 2, 3, 4, GLYPH_SPRITE_VERSION, 6, GLYPH_DIRECTIONAL_VERSION, GLYPH_RENDER_VERSION]);
    expect(back.layers[3]!.params.spriteColumns).toBe(16);
    expect(back.layers[4]!.params.spriteColumns).toBe(3);
  });

  it("keeps legacy Video Sequence units distinct from percentage controls", () => {
    const old = layer("legacy", "videoSequence", { params: { mode: 1, playbackRate: 1.5, progress: .62, historyTime: .4 } });
    const fresh = layer("sequence", "videoSequence", { params: { ...layer("sequence", "videoSequence").params, playbackRate: 150, progress: 62 } });
    const scene = sceneFromJson(sceneToJson({ ...emptyScene(), layers: [old, fresh] }))!;
    expect(scene.layers[0]!.params).toMatchObject({ renderVersion: 1, playbackRate: 1.5, progress: .62, historyTime: .4 });
    expect(scene.layers[1]!.params).toMatchObject({ renderVersion: 2, playbackRate: 150, progress: 62, frameRate: 15, sequenceQuality: 70 });
  });

  it("keeps pointer properties when choosing preset and sprite atlases and undoes the whole choice", () => {
    const s = useFxStore.getState();
    const original = layer("e", "ascii", { params: { ...layer("e", "ascii").params, trackMouse: 0.65, mouseAxes: 2 } });
    s.replaceScene({ ...emptyScene(), layers: [original] });
    s.setParams("e", { sprite: "file:///sprite.png", spriteColumns: 3 });
    const withSprite = useFxStore.getState().scene.layers[0]!.params;
    expect(withSprite).toMatchObject({ renderVersion: GLYPH_RENDER_VERSION, preset: 0, spriteColumns: 3, trackMouse: 0.65, mouseAxes: 2 });
    s.setParam("e", "preset", 5);
    const squares = useFxStore.getState().scene.layers[0]!.params;
    expect(squares).toMatchObject({ renderVersion: GLYPH_RENDER_VERSION, preset: 5, sprite: "", trackMouse: 0.65 });
    s.setParam("e", "preset", 18);
    s.undo();
    expect(useFxStore.getState().scene.layers[0]!.params).toEqual(squares);
    s.undo();
    expect(useFxStore.getState().scene.layers[0]!.params).toEqual(withSprite);
    s.setParam("e", "ramp", " .★");
    expect(useFxStore.getState().scene.layers[0]!.params).toMatchObject({ preset: 0, ramp: " .★", sprite: "" });
  });

  it("resets settings and motion without removing the effect target, with one undo", () => {
    const s = useFxStore.getState();
    s.replaceScene({ ...emptyScene(), layers: [layer("a", "srcShape"), layer("e", "ascii", {
      targetLayerId: "a", params: { phase: 30, gamma: 25 },
      keyframes: { phase: [{ t: 0, v: 10, ease: "linear" }] },
      bindings: { gamma: { source: "hover", amount: 0.4, smooth: 0.2 } },
    })] });
    const before = useFxStore.getState().scene.layers[1]!;
    s.resetLayer("e");
    expect(useFxStore.getState().scene.layers[1]).toMatchObject({ targetLayerId: "a", params: defaultParams(fxEffect("ascii")!) });
    expect(useFxStore.getState().scene.layers[1]!.keyframes).toBeUndefined();
    expect(useFxStore.getState().scene.layers[1]!.bindings).toBeUndefined();
    s.undo();
    expect(useFxStore.getState().scene.layers[1]).toEqual(before);
  });
});

describe("source transform bounds", () => {
  it("keeps bounds aligned with rotated, noncentral origins and independent scales", () => {
    const l = layer("a", "srcShape");
    l.params = { ...l.params, x: 0.25, y: 0.5, width: 0.2, height: 0.4, scaleX: 2, scaleY: 0.5, anchorX: 0, anchorY: 0.5, rotation: 90 };
    expect(unitBox(l, 1000, 500)).toMatchObject({ w: 0.4, h: 0.2, rot: 90 });
    expect(unitBox(l, 1000, 500)!.x).toBeCloseTo(0.25);
    expect(unitBox(l, 1000, 500)!.y).toBeCloseTo(0.9);
    l.params.flipX = 1;
    expect(unitBox(l, 1000, 500)!.y).toBeCloseTo(0.1);
  });
});
