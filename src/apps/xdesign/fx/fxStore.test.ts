import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  useFxStore,
  snapshotFxDoc,
  emptyFxDoc,
  sanitizeScene,
} from "./fxStore";
import { emptyScene, defaultParams, type FxParamValue } from "./fxModel";
import { FX_EFFECTS, fxEffect, fxLayerEffect } from "./fxRegistry";

describe("reference revision compatibility", () => {
  it("keeps saved blends while using suggested blends only for new layers", () => {
    useFxStore.getState().addLayer("gradient");
    expect(useFxStore.getState().scene.layers[0]!.blend).toBe("add");
    const saved = sanitizeScene({...emptyScene(), layers: [
      {id:"old", effectId:"gradient", name:"Saved", opacity:1, params:{renderVersion:2}},
      {id:"explicit", effectId:"gradient", name:"Saved overlay", opacity:1, blend:"overlay", params:{renderVersion:2}},
    ]});
    expect(saved.layers.map(l=>l.blend??"normal")).toEqual(["normal","overlay"]);
  });

  it("backfills historical defaults without upgrading partially saved layers", () => {
    for (const spec of FX_EFFECTS) {
      for (const [renderVersion, previous] of [[1,spec.legacyParams],[2,spec.priorParams]] as const) {
        if (!previous) continue;
        const params:Record<string,FxParamValue> = renderVersion === 1 ? {} : {renderVersion};
        const saved = sanitizeScene({...emptyScene(),layers:[{id:"saved",effectId:spec.id,name:spec.label,opacity:1,params}]}).layers[0]!;
        expect(saved.params.renderVersion,spec.id).toBe(renderVersion);
        for (const p of previous) {
          if (p.key === "renderVersion" || spec.id === "ascii") continue;
          expect(saved.params[p.key],`${spec.id} v${renderVersion} ${p.key}`).toEqual(p.default);
        }
      }
    }
  });

  it("retains an explicitly authored current rendering version through hydration", () => {
    for (const id of ["recursiveGrid","nebula3","miniBlur","gradient"]) {
      useFxStore.getState().addLayer(id);
    }
    const before = snapshotFxDoc();
    useFxStore.getState().hydrateFx(before);
    expect(snapshotFxDoc().scene.layers.map(l=>[l.effectId,l.blend,l.params])).toEqual(before.scene.layers.map(l=>[l.effectId,l.blend,l.params]));
  });

  it("preserves authored Nebula 3 renders and gives new layers the refined mist", () => {
    const saved = [1, 2, 3].map(renderVersion => ({
      id: `saved-nebula-${renderVersion}`,
      effectId: "nebula3",
      name: "Saved Nebula 3",
      opacity: 1,
      params: { renderVersion, speed: .4, phase: .2 },
    }));
    useFxStore.getState().hydrateFx({ scene: { ...emptyScene(), layers: saved } });
    useFxStore.getState().addLayer("nebula3");
    const { layers } = snapshotFxDoc().scene;
    saved.forEach((layer, index) => expect(layers[index]?.params).toMatchObject(layer.params));
    expect(layers.at(-1)?.params).toMatchObject({ renderVersion: 4, speed: .25, phase: 0 });
  });

  it("keeps saved Noise Fill choices and exposes the new noise bases on new layers", () => {
    const old = { id: "saved-noise", effectId: "noiseFill", name: "Saved noise", opacity: 1, params: { renderVersion: 4, kind: 3 } };
    const previous = { ...old, id: "noise-v5", params: { renderVersion: 5, kind: 7 } };
    useFxStore.getState().hydrateFx({ scene: { ...emptyScene(), layers: [old, previous] } });
    useFxStore.getState().addLayer("noiseFill");
    const [saved, savedV5, added] = useFxStore.getState().scene.layers;
    expect(saved?.params).toMatchObject(old.params);
    expect(savedV5?.params).toMatchObject(previous.params);
    expect(fxLayerEffect(saved!)?.params.find(p => p.key === "kind")).toMatchObject({
      options: ["Simplex", "FBM", "Ridged", "Value", "Cellular", "Turbulence"].map((label, value) => ({ label, value })),
    });
    expect(added?.params).toMatchObject({ renderVersion: 6, kind: 0, speed: .25, drift: 0, trackMouse: 0 });
    expect(fxLayerEffect(added!)?.params.find(p => p.key === "kind")).toMatchObject({
      options: expect.arrayContaining([{ value: 6, label: "Perlin" }, { value: 7, label: "Voronoi" }]),
    });
    useFxStore.getState().resetLayer(old.id);
    useFxStore.getState().resetLayer(previous.id);
    const reset = useFxStore.getState().scene.layers;
    expect(reset[0]?.params).toMatchObject({ renderVersion: 4, kind: 0 });
    expect(reset[1]?.params).toMatchObject({ renderVersion: 5, kind: 0 });
  });

  it("preserves saved Water Caustics motion and uses the revised motion for new layers", () => {
    useFxStore.getState().hydrateFx({
      scene: {
        ...emptyScene(),
        layers: [{
          id: "previous-water",
          effectId: "caustics",
          name: "Water Caustics",
          opacity: 1,
          params: { renderVersion: 5, speed: 0.25, distortion: 0.8 },
        }],
      },
    });
    useFxStore.getState().addLayer("caustics");
    const [saved, added] = snapshotFxDoc().scene.layers;
    expect(saved?.params).toMatchObject({ renderVersion: 5, speed: 0.25, distortion: 0.8 });
    expect(added?.params).toMatchObject({ renderVersion: 6, speed: 0.5, distortion: 0.25 });
  });

  it("keeps saved Interference Field renderers when resetting their controls", () => {
    const saved = [1, 2, 3].map(renderVersion => ({
      id: `saved-interference-${renderVersion}`,
      effectId: "interference",
      name: "Interference",
      opacity: 1,
      params: { renderVersion, speed: .6 },
    }));
    useFxStore.getState().hydrateFx({ scene: { ...emptyScene(), layers: saved } });
    expect(useFxStore.getState().scene.layers.map(layer => layer.params)).toMatchObject(saved.map(layer => layer.params));
    for (const layer of saved) useFxStore.getState().resetLayer(layer.id);
    useFxStore.getState().addLayer("interference");
    const layers = useFxStore.getState().scene.layers;
    expect(layers.map(layer => layer.params.renderVersion)).toEqual([1, 2, 3, 4]);
    expect(layers.at(-1)).toMatchObject({
      name: "Interference Field",
      params: { speed: .25, blend: 1, count: 4, spacing: [.5, .5], trackMouse: 0 },
    });
  });

  it("keeps saved Light Trail renderers and uses the fluid wake for a new trail", () => {
    const versions = [3, 4, 5, 6, 7, 8, 9, 10, 11];
    useFxStore.getState().hydrateFx({
      scene: {
        ...emptyScene(),
        layers: versions.map(renderVersion => ({
          id: `saved-trail-${renderVersion}`,
          effectId: "lightTrail",
          name: "Light trail",
          blend: "add",
          opacity: 1,
          params: { renderVersion, persistence: 0.8, colorMix: 0.2 },
        })),
      },
    });
    useFxStore.getState().addLayer("lightTrail");
    const layers = snapshotFxDoc().scene.layers;
    versions.forEach((renderVersion, index) => {
      expect(layers[index]?.params).toMatchObject({ renderVersion, persistence: 0.8, colorMix: 0.2 });
    });
    expect(layers[versions.length]?.params).toMatchObject({ renderVersion: 12, persistence: 0.5, colorMix: 0.5 });
  });
});

beforeEach(() => {
  useFxStore.getState().hydrateFx({ scene: emptyScene() });
});

describe("layer CRUD", () => {
  it("addLayer appends with registry defaults and selects it", () => {
    useFxStore.getState().addLayer("gradient");
    const { scene, selectedLayerId } = useFxStore.getState();
    expect(scene.layers).toHaveLength(1);
    const l = scene.layers[0]!;
    expect(l.effectId).toBe("gradient");
    expect(l.opacity).toBe(1);
    expect(l.params).toEqual(defaultParams(fxEffect("gradient")!));
    expect(selectedLayerId).toBe(l.id);
  });

  it("addLayer ignores unknown effects", () => {
    useFxStore.getState().addLayer("does-not-exist");
    expect(useFxStore.getState().scene.layers).toHaveLength(0);
  });

  it("adds a dropped image as a selected source layer", () => {
    useFxStore.getState().addImageLayer("/app/assets/photo.png", "photo.png");
    const { scene, selectedLayerId } = useFxStore.getState();
    expect(scene.layers).toHaveLength(1);
    expect(scene.layers[0]).toMatchObject({
      effectId: "srcImage",
      name: "photo.png",
      params: { file: "/app/assets/photo.png" },
    });
    expect(selectedLayerId).toBe(scene.layers[0]!.id);
  });

  it("names duplicates uniquely", () => {
    useFxStore.getState().addLayer("gradient");
    useFxStore.getState().addLayer("gradient");
    const names = useFxStore.getState().scene.layers.map((l) => l.name);
    expect(new Set(names).size).toBe(2);
  });

  it("removeLayer drops it and clears selection", () => {
    useFxStore.getState().addLayer("gradient");
    const id = useFxStore.getState().scene.layers[0]!.id;
    useFxStore.getState().removeLayer(id);
    expect(useFxStore.getState().scene.layers).toHaveLength(0);
    expect(useFxStore.getState().selectedLayerId).toBeNull();
  });

  it("setParam patches a single param", () => {
    useFxStore.getState().addLayer("noiseDistort");
    const id = useFxStore.getState().scene.layers[0]!.id;
    useFxStore.getState().setParam(id, "strength", 0.25);
    expect(useFxStore.getState().scene.layers[0]!.params.strength).toBe(0.25);
  });

  it("moveLayer reorders within bounds and clamps at edges", () => {
    const s = useFxStore.getState();
    s.addLayer("gradient");
    s.addLayer("noiseDistort");
    const [a, b] = useFxStore.getState().scene.layers.map((l) => l.id);
    useFxStore.getState().moveLayer(a!, 1);
    expect(useFxStore.getState().scene.layers.map((l) => l.id)).toEqual([b, a]);
    // Already at top — no-op.
    useFxStore.getState().moveLayer(a!, 1);
    expect(useFxStore.getState().scene.layers.map((l) => l.id)).toEqual([b, a]);
  });
});

describe("persistence round-trip", () => {
  it("snapshot → hydrate preserves the scene", () => {
    const s = useFxStore.getState();
    s.addLayer("gradient");
    s.patchScene({ width: 640, height: 480, background: "#112233" });
    const doc = snapshotFxDoc();
    useFxStore.getState().hydrateFx({ scene: emptyScene() });
    useFxStore.getState().hydrateFx(doc);
    const scene = useFxStore.getState().scene;
    expect(scene.width).toBe(640);
    expect(scene.height).toBe(480);
    expect(scene.background).toBe("#112233");
    expect(scene.layers).toHaveLength(1);
  });

  it("hydrate resets transient state", () => {
    useFxStore.getState().addLayer("gradient");
    useFxStore.getState().setPlaying(false);
    useFxStore.getState().hydrateFx({ scene: emptyScene() });
    expect(useFxStore.getState().selectedLayerId).toBeNull();
    expect(useFxStore.getState().playing).toBe(true);
  });

  it("emptyFxDoc seeds a gradient layer", () => {
    const doc = emptyFxDoc();
    expect(doc.scene.layers).toHaveLength(1);
    expect(doc.scene.layers[0]!.effectId).toBe("gradient");
  });
});

describe("sanitizeScene", () => {
  it("drops layers with unknown effects", () => {
    const scene = emptyScene();
    scene.layers.push({
      id: "x",
      effectId: "removed-effect",
      name: "Ghost",
      opacity: 1,
      params: {},
    });
    expect(sanitizeScene(scene).layers).toHaveLength(0);
  });

  it("backfills params added after the doc was saved", () => {
    const scene = emptyScene();
    scene.layers.push({
      id: "x",
      effectId: "gradient",
      name: "Gradient",
      opacity: 1,
      params: { angle: 90 }, // stored before other params existed
    });
    const out = sanitizeScene(scene);
    expect(out.layers[0]!.params.angle).toBe(90);
    expect(out.layers[0]!.params.colorA).toBeDefined();
    expect(out.layers[0]!.params.warp).toBeDefined();
  });
});

describe("undo / redo", () => {
  const S = () => useFxStore.getState();

  it.each(["particleEmission", "srcImage", "srcVideo"])("undoes an immediate clear of %s media separately from adding it", effectId => {
    S().addLayer(effectId);
    const id = S().scene.layers[0]!.id;
    const file = effectId === "srcVideo" ? "preview.mp4" : "marker.png";
    S().setParam(id, "file", file);
    S().setParam(id, "file", "");
    S().undo();
    expect(S().scene.layers[0]!.params.file).toBe(file);
    S().redo();
    expect(S().scene.layers[0]!.params.file).toBe("");
  });

  it("undoes and redoes layer add and remove", () => {
    S().addLayer("gradient");
    const id = S().scene.layers[0]!.id;
    S().removeLayer(id);
    expect(S().scene.layers).toHaveLength(0);
    S().undo();
    expect(S().scene.layers).toHaveLength(1);
    S().undo();
    expect(S().scene.layers).toHaveLength(0);
    S().redo();
    S().redo();
    expect(S().scene.layers).toHaveLength(0);
    expect(S().future).toHaveLength(0);
  });

  it("undo/redo are no-ops on an empty stack", () => {
    const before = S().scene;
    S().undo();
    S().redo();
    expect(S().scene).toBe(before);
  });

  it("a new edit clears the redo stack", () => {
    S().addLayer("gradient");
    S().undo();
    expect(S().future).toHaveLength(1);
    S().addLayer("gradient");
    expect(S().future).toHaveLength(0);
  });

  it("selection, playback and other transient state are not history steps", () => {
    S().addLayer("gradient");
    const depth = S().past.length;
    S().selectLayer(null);
    S().setPlaying(false);
    S().restart();
    S().setScrub(0.5);
    S().setShowPerf(true);
    S().setAudioOn(true);
    S().setAudioOn(false);
    expect(S().past).toHaveLength(depth);
  });

  it("edits that change nothing do not record a step", () => {
    S().addLayer("gradient");
    const depth = S().past.length;
    S().addLayer("does-not-exist");
    S().duplicateLayer("missing");
    S().moveLayer(S().scene.layers[0]!.id, -1);
    expect(S().past).toHaveLength(depth);
  });

  it("keeps the selection when the layer still exists, otherwise clears it", () => {
    S().addLayer("gradient");
    const a = S().scene.layers[0]!.id;
    S().addLayer("gradient");
    const b = S().scene.layers[1]!.id;
    expect(S().selectedLayerId).toBe(b);
    S().undo(); // b removed
    expect(S().selectedLayerId).toBeNull();
    S().selectLayer(a);
    S().setParam(a, "speed", 3);
    S().undo();
    expect(S().selectedLayerId).toBe(a);
  });

  it("restores the exact previous scene object", () => {
    S().addLayer("gradient");
    const before = S().scene;
    S().patchScene({ background: "#123456" });
    S().undo();
    expect(S().scene).toBe(before);
  });

  it("caps history at 100 steps", () => {
    for (let i = 0; i < 130; i++) S().addLayer("gradient");
    expect(S().past).toHaveLength(100);
  });

  it("hydrateFx clears history", () => {
    S().addLayer("gradient");
    S().undo();
    S().addLayer("gradient");
    S().hydrateFx({ scene: emptyScene() });
    expect(S().past).toHaveLength(0);
    expect(S().future).toHaveLength(0);
  });

  it("changes scene identity on undo/redo so persistence subscribers fire", () => {
    S().addLayer("gradient");
    const seen: unknown[] = [];
    const off = useFxStore.subscribe((s, p) => {
      if (s.scene !== p.scene) seen.push(s.scene);
    });
    S().undo();
    S().redo();
    off();
    expect(seen).toHaveLength(2);
  });

  describe("coalescing", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(1_000_000);
      S().hydrateFx({ scene: emptyScene() });
      S().addLayer("gradient");
      vi.advanceTimersByTime(5000);
    });
    afterEach(() => vi.useRealTimers());

    const layerId = () => S().scene.layers[0]!.id;

    it("a slider drag on one param is a single step", () => {
      const before = S().scene;
      const depth = S().past.length;
      for (let i = 1; i <= 30; i++) {
        S().setParam(layerId(), "speed", i / 10);
        vi.advanceTimersByTime(16);
      }
      expect(S().past).toHaveLength(depth + 1);
      S().undo();
      expect(S().scene).toBe(before);
    });

    it("different params are separate steps", () => {
      const depth = S().past.length;
      S().setParam(layerId(), "speed", 1);
      S().setParam(layerId(), "scale", 2);
      expect(S().past).toHaveLength(depth + 2);
    });

    it("undoes rapid Video Sequence mode choices one at a time", () => {
      S().addLayer("videoSequence");
      const id = S().selectedLayerId!;
      S().setParam(id, "mode", 3);
      S().setParam(id, "mode", 4);
      S().setParam(id, "mode", 5);
      S().undo();
      expect(S().scene.layers.find(l => l.id === id)!.params.mode).toBe(4);
      S().undo();
      expect(S().scene.layers.find(l => l.id === id)!.params.mode).toBe(3);
      S().redo();
      expect(S().scene.layers.find(l => l.id === id)!.params.mode).toBe(4);
    });

    it("the same param after an idle pause starts a new step", () => {
      const depth = S().past.length;
      S().setParam(layerId(), "speed", 1);
      vi.advanceTimersByTime(5000);
      S().setParam(layerId(), "speed", 2);
      expect(S().past).toHaveLength(depth + 2);
    });

    it("undo breaks the coalescing run", () => {
      S().setParam(layerId(), "speed", 1);
      S().undo();
      const depth = S().past.length;
      S().setParam(layerId(), "speed", 2);
      expect(S().past).toHaveLength(depth + 1);
      expect(S().future).toHaveLength(0);
    });

    it("an unrelated edit between two same-param edits splits them", () => {
      const depth = S().past.length;
      S().setParam(layerId(), "speed", 1);
      S().patchLayer(layerId(), { opacity: 0.5 });
      S().setParam(layerId(), "speed", 2);
      expect(S().past).toHaveLength(depth + 3);
    });

    it("a gesture groups edits across params and pauses into one step", () => {
      const before = S().scene;
      const depth = S().past.length;
      S().beginGesture();
      S().setParam(layerId(), "x", 0.4);
      S().setParam(layerId(), "y", 0.6);
      vi.advanceTimersByTime(5000);
      S().setParam(layerId(), "x", 0.7);
      S().endGesture();
      expect(S().past).toHaveLength(depth + 1);
      S().undo();
      expect(S().scene).toBe(before);
    });

    it("a gesture with no edits records nothing, and ends cleanly", () => {
      const depth = S().past.length;
      S().beginGesture();
      S().endGesture();
      expect(S().past).toHaveLength(depth);
      S().setParam(layerId(), "speed", 1);
      expect(S().past).toHaveLength(depth + 1);
    });

    it("hydrateFx abandons an open gesture", () => {
      S().beginGesture();
      S().hydrateFx({ scene: emptyScene() });
      S().addLayer("gradient");
      S().addLayer("gradient");
      expect(S().past).toHaveLength(2);
    });
  });
});

describe("workbench edits", () => {
  const S = () => useFxStore.getState();
  it("reorders arbitrary layers with undo and ignores invalid drops", () => {
    for (const id of ['gradient','particles','grain']) S().addLayer(id);
    const before = S().scene;
    const [a,,c] = before.layers;
    S().reorderLayer(a!.id,c!.id);
    expect(S().scene.layers.map(l=>l.effectId)).toEqual(['particles','grain','gradient']);
    S().undo(); expect(S().scene).toBe(before);
    const depth=S().past.length;
    S().reorderLayer('missing',c!.id); S().reorderLayer(a!.id,a!.id);
    expect(S().past.length).toBe(depth);
  });
  it("places a dragged layer above or below either side of an adjacent row", () => {
    for (const id of ['gradient','particles','grain']) S().addLayer(id);
    const before = S().scene;
    const [a,b,c] = before.layers;
    S().reorderLayer(c!.id,b!.id,"after");
    expect(S().scene.layers.map(l=>l.id)).toEqual([a!.id,c!.id,b!.id]);
    S().undo(); expect(S().scene).toBe(before);
    S().reorderLayer(a!.id,b!.id,"before");
    expect(S().scene.layers.map(l=>l.id)).toEqual([b!.id,a!.id,c!.id]);
    S().undo(); expect(S().scene).toBe(before);
  });
  it("does not record an undo for a drop in the layer's existing slot", () => {
    for (const id of ['gradient','particles','grain']) S().addLayer(id);
    const before=S().scene, depth=S().past.length, [a,b,c]=before.layers;
    S().reorderLayer(c!.id,b!.id,"before");
    S().reorderLayer(a!.id,b!.id,"after");
    expect(S().scene).toBe(before); expect(S().past.length).toBe(depth);
    S().reorderLayer(a!.id,c!.id,"before");
    expect(S().scene.layers.map(l=>l.id)).toEqual([b!.id,c!.id,a!.id]);
    expect(S().past.length).toBe(depth+1);
    S().undo(); expect(S().scene).toBe(before);
  });
  it("replaces a scene without losing the previous document to undo", () => {
    S().addLayer('gradient'); const before=S().scene;
    S().setScrub(3); S().replaceScene({...emptyScene(), background:'#abcdef'});
    expect(S().scene.background).toBe('#abcdef'); expect(S().scrubTime).toBeNull();
    S().undo(); expect(S().scene).toBe(before);
    S().redo(); expect(S().scene.background).toBe('#abcdef');
  });
  it("moves keyframes through other keys and groups a drag into one undo", () => {
    S().addLayer('sdf3d'); const id=S().scene.layers[0]!.id;
    S().addKeyframe(id,'shape',{t:0,v:0}); S().addKeyframe(id,'shape',{t:.5,v:1});
    const before=S().scene, depth=S().past.length;
    S().beginGesture();
    S().editKeyframe(id,'shape',0,{t:.25,v:5});
    S().editKeyframe(id,'shape',0,{t:.75,ease:'linear'});
    S().endGesture();
    expect(S().scene.layers[0]!.keyframes!.shape).toEqual([{t:.5,v:1},{t:.75,v:2,ease:'linear'}]);
    expect(S().past.length).toBe(depth+1); S().undo(); expect(S().scene).toBe(before);
  });
  it("rejects nonnumeric keys and nonfinite edits; play releases a scrubbed frame", () => {
    S().addLayer('sdf3d'); const id=S().scene.layers[0]!.id;
    S().addKeyframe(id,'shape',{t:.5,v:1}); const before=S().scene;
    S().editKeyframe(id,'shape',0,{t:NaN}); S().editKeyframe(id,'colorA',0,{v:1});
    expect(S().scene).toBe(before);
    S().setPlaying(false); S().setScrub(2); expect(S().scrubTime).toBe(2);
    S().setPlaying(true); expect(S().scrubTime).toBeNull();
  });
});
