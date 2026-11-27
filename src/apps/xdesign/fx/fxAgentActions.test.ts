import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ compile: vi.fn(), render: vi.fn() }));
vi.mock("./compositor", () => ({ validateFxShader: mocks.compile }));
vi.mock("./fxExport", () => ({ renderFxSnapshot: mocks.render }));
import { executeFxTool, executeFxToolAsync, clearFxPreviews } from "./fxAgentActions";
import { useFxStore } from "./fxStore";
import { emptyScene } from "./fxModel";
import { FX_EFFECTS, fxLayerEffect } from "./fxRegistry";
import { customConfig, FX_CUSTOM_LIBRARY_KEY } from "./fxCustom";

const run = (name: string, args: Record<string, unknown> = {}) => JSON.parse(executeFxTool(name, args));
const preview = (args: Record<string, unknown> = {}, guard?: () => void) => executeFxToolAsync("fx_preview", args, guard).then(JSON.parse);
const shader = { name: "Paper", glsl: "vec4 fxMain(vec2 uv){return vec4(uv,u_a,1.);}", controls: [{ key: "grain", label: "Grain", type: "number", min: 0, max: 1, step: .01, default: .2 }], params: { grain: .4 } };
beforeEach(() => {
  useFxStore.getState().hydrateFx({ scene: emptyScene() }); clearFxPreviews();
  localStorage.removeItem(FX_CUSTOM_LIBRARY_KEY);
  mocks.compile.mockReset().mockReturnValue(null);
  mocks.render.mockReset().mockImplementation(async () => new Blob(["fixture"], { type: "image/png" }));
});

describe("FX agent editor actions", () => {
  it("adds a configured layer as one undo and rejects invalid calls without partial changes", () => {
    expect(run("fx_add_layer", { effectId: "srcText", name: "Title", opacity: .7, params: { content: "ORION" } }).ok).toBe(true);
    expect(useFxStore.getState().past).toHaveLength(1);
    const before = useFxStore.getState().scene;
    const id = before.layers[0]!.id;
    expect(run("fx_patch_layer", { layerId: id, name: "Changed", opacity: .1, maskLayerId: "missing" }).ok).toBe(false);
    expect(useFxStore.getState().scene).toBe(before);
    expect(run("fx_set_params", { layerId: id, params: { content: "Changed", nope: 4 } }).ok).toBe(false);
    expect(useFxStore.getState().scene).toBe(before);
    useFxStore.getState().undo(); expect(useFxStore.getState().scene.layers).toEqual([]);
  });
  it("discovers controls and accepts real vector/gradient values", () => {
    for (const type of ["vector", "gradient"] as const) {
      const spec = FX_EFFECTS.find(s => s.id !== "custom" && s.params.some(p => p.type === type))!;
      const p = spec.params.find(p => p.type === type)!;
      const { layerId } = run("fx_add_layer", { effectId: spec.id });
      expect(run("fx_describe_effect", { layerId }).controls).toContainEqual(p);
      expect(run("fx_set_params", { layerId, params: { [p.key]: p.default } }).ok).toBe(true);
      expect(run("fx_set_params", { layerId, params: { [p.key]: "invalid" } }).ok).toBe(false);
    }
    expect(run("fx_list_effects", { query: "nebula" }).effects.length).toBeGreaterThan(0);
  });
  it("rejects nonfinite/wrong numeric values and preserves locked parent descendants", () => {
    const { layerId } = run("fx_add_layer", { effectId: "noiseDistort" });
    for (const strength of [NaN, Infinity, ".4"]) expect(run("fx_set_params", { layerId, params: { strength } }).ok).toBe(false);
    const shape = run("fx_add_layer", { effectId: "srcShape" }).layerId;
    const group = run("fx_group_layers", { layerIds: [shape] }).layerId;
    useFxStore.getState().patchLayer(group, { locked: true });
    expect(run("fx_patch_layer", { layerId: shape, name: "Bad" }).error).toContain("locked");
    expect(run("fx_remove_layer", { layerId: group }).ok).toBe(false);
  });
  it("groups, transforms and duplicates objects with one undo per action", () => {
    const a = run("fx_add_layer", { effectId: "srcShape" }).layerId;
    const b = run("fx_add_layer", { effectId: "srcShape" }).layerId;
    const group = run("fx_group_layers", { layerIds: [a, b], name: "Hero" }).layerId;
    expect(useFxStore.getState().scene.layers.find(l => l.id === a)!.parentId).toBe(group);
    const before = useFxStore.getState().scene;
    expect(run("fx_transform_layers", { layerIds: [group], x: .1, rotation: 12, scaleX: .8 }).ok).toBe(true);
    useFxStore.getState().undo(); expect(useFxStore.getState().scene).toBe(before);
    const copy = run("fx_duplicate_layer", { layerId: group });
    expect(copy.ok).toBe(true); expect(useFxStore.getState().scene.layers).toHaveLength(6);
    useFxStore.getState().undo(); expect(useFxStore.getState().scene.layers).toHaveLength(3);
  });
  it("sets typed hover clips and rejects invalid channels atomically", () => {
    const { layerId } = run("fx_add_layer", { effectId: "noiseDistort" });
    const event = { name: "Hover", trigger: "hover", start: 0, duration: .4, ease: "outQuart", channels: [{ key: "strength", from: 0, to: .4 }, { key: "$opacity", from: 0, to: 1 }] };
    const result = run("fx_set_events", { layerId, events: [event] });
    expect(result.ok).toBe(true); expect(result.events[0].id).toBeTruthy();
    const before = useFxStore.getState().scene;
    expect(run("fx_set_events", { layerId, events: [event, { ...event, channels: [{ key: "fake", from: 0, to: 1 }] }] }).ok).toBe(false);
    expect(useFxStore.getState().scene).toBe(before);
    expect(run("fx_set_events", { layerId, events: [] }).ok).toBe(true);
  });
  it("creates reusable variables and writes breakpoint/variation overrides without changing base", () => {
    const { layerId } = run("fx_add_layer", { effectId: "noiseDistort", params: { strength: .1 } });
    const variable = run("fx_set_variable", { name: "Intensity", type: "number", value: .2 }).variableId;
    expect(run("fx_link_variable", { layerId, param: "strength", variableId: variable }).ok).toBe(true);
    const breakpoint = run("fx_breakpoint", { name: "Phone", maxWidth: 600 }).breakpointId;
    run("fx_edit_context", { breakpointId: breakpoint });
    expect(run("fx_set_variable", { id: variable, value: .3 }).ok).toBe(true);
    expect(run("fx_set_params", { layerId, params: { strength: .4 } }).ok).toBe(true);
    const scene = run("fx_get_scene");
    expect(scene.variables[0].value).toBe(.2);
    expect(scene.resolvedLayers[0].params.strength).toBe(.3);
    expect(scene.breakpoints[0].layers[layerId].params.strength).toBe(.4);
    run("fx_edit_context", { breakpointId: null });
    const variation = run("fx_variation", { action: "capture", name: "Quiet" }).variationId;
    expect(variation).toBeTruthy();
    expect(run("fx_set_params", { layerId, params: { strength: .5 } }).ok).toBe(true);
    expect(useFxStore.getState().scene.layers[0]!.params.strength).toBe(.1);
  });
  it("summarizes embedded media rather than flooding model context with base64", () => {
    const data = `data:image/png;base64,${"A".repeat(10000)}`;
    run("fx_add_layer", { effectId: "srcImage", params: { file: data } });
    const summary = run("fx_get_scene");
    expect(summary.layers[0].params.file).toMatchObject({ characters: data.length, truncated: true });
  });
  it("keeps contextual opacity separate from global names and preserves existing variations at the limit", () => {
    const { layerId } = run("fx_add_layer", { effectId: "srcShape" });
    const breakpoint = run("fx_breakpoint", { name: "Phone", maxWidth: 600 }).breakpointId;
    run("fx_edit_context", { breakpointId: breakpoint });
    const past = useFxStore.getState().past.length;
    expect(run("fx_patch_layer", { layerId, name: "Renamed", opacity: .4, hidden: true }).ok).toBe(true);
    const scene = useFxStore.getState().scene;
    expect(scene.layers[0]).toMatchObject({ name: "Renamed", opacity: 1 });
    expect(scene.breakpoints![0]!.layers[layerId]).toMatchObject({ opacity: .4, hidden: true });
    expect(useFxStore.getState().past).toHaveLength(past + 1);
    run("fx_edit_context", { breakpointId: null });
    for (let i = 0; i < 24; i++) expect(run("fx_variation", { action: "capture", name: `Study ${i}` }).ok).toBe(true);
    const before = useFxStore.getState().scene;
    expect(run("fx_variation", { action: "capture", name: "Overflow" }).ok).toBe(false);
    expect(useFxStore.getState().scene).toBe(before);
  });
  it("removes keys and explicitly reorders siblings", () => {
    const a = run("fx_add_layer", { effectId: "noiseDistort" }).layerId;
    const b = run("fx_add_layer", { effectId: "vignette" }).layerId;
    expect(run("fx_add_keyframe", { layerId: a, param: "strength", t: .5, v: .2 }).ok).toBe(true);
    expect(run("fx_remove_keyframe", { layerId: a, param: "strength", index: -1 }).ok).toBe(true);
    expect(run("fx_reorder_layer", { layerId: a, targetId: b, position: "before" }).ok).toBe(true);
    expect(useFxStore.getState().scene.layers.at(-1)!.id).toBe(a);
  });
});

describe("FX render / inspect / commit", () => {
  it("renders a candidate without changing the scene, then commits editable controls in one undo", async () => {
    const before = useFxStore.getState().scene;
    const result = await preview({ shader, mouseX: .8, hover: 1, time: 2 });
    expect(result.ok).toBe(true); expect(result.image.mimeType).toBe("image/png");
    expect(useFxStore.getState().scene).toBe(before);
    expect(mocks.render.mock.calls[0]![4]).toMatchObject({ mouseX: .8, hover: 1, warmupFrames: 24, resolved: true });
    const commit = run("fx_commit_preview", { previewId: result.previewId });
    expect(commit.ok).toBe(true);
    const layer = useFxStore.getState().scene.layers[0]!;
    expect(layer.params.grain).toBe(.4); expect(fxLayerEffect(layer)!.params.some(p => p.key === "grain")).toBe(true);
    expect(useFxStore.getState().past).toHaveLength(1);
    useFxStore.getState().undo(); expect(useFxStore.getState().scene).toBe(before);
  });
  it("never adds shaders on compile/render failure and prevents direct code validation bypass", async () => {
    mocks.compile.mockReturnValue("syntax error");
    expect((await preview({ shader })).error).toContain("syntax error");
    expect(mocks.render).not.toHaveBeenCalled(); expect(useFxStore.getState().scene.layers).toEqual([]);
    mocks.compile.mockReturnValue(null); mocks.render.mockResolvedValue(null);
    expect((await preview({ shader })).ok).toBe(false); expect(useFxStore.getState().scene.layers).toEqual([]);
    const added = run("fx_add_custom_shader", shader);
    expect(added.ok).toBe(true);
    expect(run("fx_set_params", { layerId: added.layerId, params: { code: "bad shader" } }).ok).toBe(false);
  });
  it("rejects stale previews after edits, context changes, cancellation and expiration", async () => {
    for (const change of [() => useFxStore.getState().patchScene({ duration: 9 }), () => useFxStore.getState().setPreviewWidth(700), clearFxPreviews]) {
      const result = await preview({ shader }); expect(result.ok).toBe(true);
      change(); expect(run("fx_commit_preview", { previewId: result.previewId }).ok).toBe(false);
    }
    const result = await preview({ shader });
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 600_001);
    expect(run("fx_commit_preview", { previewId: result.previewId }).ok).toBe(false); now.mockRestore();
    expect(useFxStore.getState().scene.layers).toEqual([]);
  });
  it("does not stage a preview after a request ends during rendering", async () => {
    let release!: (blob: Blob) => void;
    mocks.render.mockImplementation(() => new Promise(resolve => { release = resolve; }));
    const pending = preview({ shader });
    await vi.waitFor(() => expect(mocks.render).toHaveBeenCalled());
    clearFxPreviews(); release(new Blob(["fixture"]));
    expect((await pending).ok).toBe(false);
    expect(useFxStore.getState().scene.layers).toEqual([]);
  });
  it("previews, commits and reuses a multipass shader with the same controls and pass settings", async () => {
    const { glsl, ...base } = shader;
    const passes = [
      { name: "Plate", resolution: .5, glsl },
      { name: "Echo", previousFrame: true, glsl: "vec4 fxMain(vec2 uv){return texture(uHistory,uv);}" },
    ];
    const result = await preview({ shader: { ...base, passes } });
    expect(result.ok).toBe(true);
    expect(mocks.compile).toHaveBeenCalledTimes(2);
    const commit = run("fx_commit_preview", { previewId: result.previewId, saveAs: "Paper echo" });
    const saved = useFxStore.getState().scene.layers[0]!;
    expect(saved).toEqual(mocks.render.mock.calls.at(-1)![0].layers[0]);
    expect(run("fx_describe_effect", { layerId: commit.layerId, pass: 2 }).source.glsl).toBe(passes[1]!.glsl);
    expect(run("fx_list_effects", { query: "Paper echo" }).reusable).toEqual([{ libraryId: commit.libraryId, name: "Paper echo", passes: 2 }]);
    useFxStore.getState().undo();
    expect(useFxStore.getState().scene.layers).toHaveLength(0);
    const reuse = await preview({ libraryId: commit.libraryId });
    expect(reuse.ok).toBe(true);
    expect(mocks.render.mock.calls.at(-1)![0].layers[0].params).toEqual(saved.params);
  });
  it("replaces the real first pass and rejects a broken secondary pass before rendering", async () => {
    const first = { name: "One", glsl: shader.glsl };
    const second = { name: "Two", glsl: "vec4 fxMain(vec2 uv){return texture(uTex,uv);}" };
    const added = run("fx_add_custom_shader", { name: "Two passes", passes: [first, second] });
    const replacement = { name: "Paper", glsl: "vec4 fxMain(vec2 uv){return vec4(0.2,0.5,0.,1.);}" };
    const edited = await preview({ layerId: added.layerId, shader: replacement });
    expect(run("fx_commit_preview", { previewId: edited.previewId }).ok).toBe(true);
    const before = useFxStore.getState().scene;
    expect(customConfig(before.layers[0]!).passes.map(p => p.code)).toEqual([replacement.glsl, second.glsl]);
    mocks.compile.mockImplementation(code => code === second.glsl ? "invalid shader" : null);
    mocks.render.mockClear();
    const rejected = await preview({ layerId: added.layerId, shader: { name: "Broken", passes: [first, second] } });
    expect(rejected.error).toContain("Pass 'Two'");
    expect(mocks.render).not.toHaveBeenCalled();
    expect(useFxStore.getState().scene).toBe(before);
  });
  it("renders the resolved variation, retains base until commit, and can sample an existing scene", async () => {
    const added = run("fx_add_custom_shader", shader);
    const variation = run("fx_variation", { action: "capture", name: "Variant" }).variationId;
    run("fx_set_params", { layerId: added.layerId, params: { grain: .9 } });
    const result = await preview(); expect(result.committable).toBe(false);
    expect(mocks.render.mock.calls[0]![0].layers[0].params.grain).toBe(.9);
    expect(useFxStore.getState().activeVariationId).toBe(variation);
    expect(useFxStore.getState().scene.layers[0]!.params.grain).toBe(.4);
  });
});
