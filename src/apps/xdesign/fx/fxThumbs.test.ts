import { describe, it, expect } from "vitest";
import { demoSceneFor, THUMB_W, THUMB_H } from "./fxThumbs";
import { FX_LIBRARY_EFFECTS, fxEffect, fxLibraryEffect } from "./fxRegistry";
import { defaultParams, emptyScene } from "./fxModel";
import { sanitizeScene } from "./fxStore";
import { isFxVideoLayer } from "./fxMediaClock";

describe("demoSceneFor", () => {
  it.each(["bokeh", "starfield"])("keeps old %s layers on the original shader", effectId => {
    const params = defaultParams(fxEffect(effectId)!);
    expect(params.renderVersion).toBe(2);
    delete params.renderVersion;
    const layer = { id: "old", name: effectId, effectId, opacity: 1, params };
    expect(sanitizeScene({ ...emptyScene(), layers: [layer] }).layers[0]?.params.renderVersion).toBe(1);
  });

  it("enables pointer input for new depth scenes and preserves explicit zeroes", () => {
    const effectId = "depthParallax";
    const params = defaultParams(fxEffect(effectId)!);
    expect(params.trackMouse).toBe(1);
    const layer = { id: "old", name: effectId, effectId, opacity: 1, params: { ...params, trackMouse: 0 } };
    expect(sanitizeScene({ ...emptyScene(), layers: [layer] }).layers[0]?.params.trackMouse).toBe(0);
  });
  it("builds a valid demo scene for every registry effect", () => {
    for (const spec of FX_LIBRARY_EFFECTS) {
      const scene = demoSceneFor(spec);
      expect(scene.width).toBe(THUMB_W);
      expect(scene.height).toBe(THUMB_H);
      expect(scene.layers.length).toBeGreaterThan(0);
      expect(scene.layers.some(l => l.effectId === (spec.variantOf ?? spec.id))).toBe(true);
      for (const l of scene.layers) {
        const s = fxEffect(l.effectId);
        expect(s, `${spec.id} demo uses unknown ${l.effectId}`).toBeDefined();
        // Params must be complete (defaults + demo tweaks only).
        for (const key of Object.keys(defaultParams(s!))) {
          expect(l.params[key], `${spec.id}: missing ${key}`).toBeDefined();
        }
      }
    }
  });

  it("gives filters and refractive generators detailed source artwork", () => {
    const gen = demoSceneFor(fxEffect("nebula")!);
    expect(gen.layers).toHaveLength(1);
    const eff = demoSceneFor(fxEffect("bloom")!);
    expect(eff.layers).toHaveLength(2);
    expect(eff.layers[0]!.effectId).toBe("srcImage");
    expect(eff.layers[0]!.params.file).toContain("data:image/svg+xml");
    expect(demoSceneFor(fxEffect("shape3d")!).layers[0]!.effectId).toBe("srcImage");
  });

  it("supplies decodable sample inputs instead of empty image/video cards", () => {
    for (const id of ["srcImage", "srcVideo", "videoSequence", "videoLegacy", "clothPhysics", "depthParallax"]) {
      const spec = fxLibraryEffect(id)!;
      const target = demoSceneFor(spec).layers.find(l => l.effectId === (spec.variantOf ?? id))!;
      expect(target.params.file, id).toBeTruthy();
      if (isFxVideoLayer(target)) expect(target.params.file).toContain("preview-motion.mp4");
    }
  });

  it("keeps demo settings isolated from defaults and subsequent previews", () => {
    for (const spec of FX_LIBRARY_EFFECTS) {
      const before = structuredClone(defaultParams(spec));
      const scene = demoSceneFor(spec);
      const target = scene.layers.find(l => l.effectId === (spec.variantOf ?? spec.id))!;
      target.params.previewSentinel = 123;
      expect(defaultParams(spec)).toEqual(before);
      expect(demoSceneFor(spec).layers.some(l => l.params.previewSentinel)).toBe(false);
    }
  });
});
