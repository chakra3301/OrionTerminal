import { describe, it, expect } from "vitest";
import { sourceRasterKey, buildGlyphAtlas, GLYPH_SLOTS, DEFAULT_GLYPH_RAMP } from "./fxRaster";
import { fxEffect } from "./fxRegistry";
import type { FxLayer } from "./fxModel";

function layer(params: FxLayer["params"]): FxLayer {
  return { id: "L", effectId: "ascii", name: "G", opacity: 1, params };
}

describe("sourceRasterKey", () => {
  it.each([["depthParallax", "file"], ["beam", "svg"], ["particleFormation", "file"], ["blobTracking", "file"]])(
    "retains %s auxiliary images through slider and viewport changes", (effectId, key) => {
      const first = { ...layer({ [key]: "a", speed: 1 }), effectId };
      const next = { ...first, params: { [key]: "a", speed: 2 } };
      expect(sourceRasterKey(first, 100, 100)).toBe(sourceRasterKey(next, 200, 200));
      expect(sourceRasterKey(first, 100, 100)).not.toBe(sourceRasterKey({ ...first, params: {} }, 100, 100));
    },
  );
  it("changes when params or resolution change", () => {
    const a = sourceRasterKey(layer({ ramp: "ab" }), 100, 100);
    expect(sourceRasterKey(layer({ ramp: "ab" }), 100, 100)).toBe(a);
    expect(sourceRasterKey(layer({ ramp: "cd" }), 100, 100)).not.toBe(a);
    expect(sourceRasterKey(layer({ ramp: "ab" }), 200, 100)).not.toBe(a);
  });
});

describe("glyph atlas", () => {
  it("is one row of 16 square slots", () => {
    const atlas = buildGlyphAtlas(DEFAULT_GLYPH_RAMP, 0);
    expect(atlas.width).toBe(atlas.height * GLYPH_SLOTS);
    expect(atlas.height).toBeGreaterThan(0);
  });

  it("tolerates an empty ramp (falls back to the default)", () => {
    const atlas = buildGlyphAtlas("", 0);
    expect(atlas.width).toBe(atlas.height * GLYPH_SLOTS);
  });
});

describe("glyph dither spec wiring", () => {
  it("carries an auxiliary texture but is NOT a mask-capable source", () => {
    const spec = fxEffect("ascii")!;
    expect(spec.source).toBe(true); // atlas rides the uSrc slot
    expect(spec.category).toBe("effect"); // …but it's an effect, not a source
    expect(spec.label).toBe("Glyph dither");
  });

  it("retains legacy sampling alongside the new 64-slot procedural layout", () => {
    const spec = fxEffect("ascii")!;
    expect(spec.frag).toContain("modern ? 64.0 : 16.0");
    expect(spec.frag).toContain("/ slots");
    expect(spec.frag).toContain("texture(uSrc");
  });
});
