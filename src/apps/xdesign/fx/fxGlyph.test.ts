import { describe, expect, it } from "vitest";
import { drawGlyphShape, GLYPH_PRESETS, GLYPH_RENDER_VERSION, GLYPH_SHAPE_PRESETS, glyphCellSize, glyphRamp, glyphSpriteColumns } from "./fxGlyph";

describe("glyph calibration", () => {
  it("uses the measured inverse cell-spacing progression, including its endpoints", () => {
    expect([0,25,50,75,100].map(glyphCellSize)).toEqual([50,38.75,27.5,16.25,5]);
    expect(glyphCellSize(-50)).toBe(50);
    expect(glyphCellSize(200)).toBe(5);
  });

  it("retains stable saved preset identities while covering the 21 audited choices", () => {
    expect(GLYPH_PRESETS).toHaveLength(21);
    expect(new Set(GLYPH_PRESETS.map(p=>p.value)).size).toBe(21);
    expect(GLYPH_PRESETS.find(p=>p.value===5)?.label).toBe("Squares");
    expect(GLYPH_PRESETS.find(p=>p.value===11)?.label).toBe("Diagonals");
    expect(GLYPH_SHAPE_PRESETS).toHaveLength(17);
    expect(glyphRamp(0," .☄️")).toBe(" .☄️");
  });

  it("infers square sprite frames and honors explicit sheet layout", () => {
    expect(glyphSpriteColumns(256, 64, 1, 0)).toBe(4);
    expect(glyphSpriteColumns(240, 160, 2, 0)).toBe(3);
    expect(glyphSpriteColumns(240, 160, 2, 5)).toBe(5);
    expect(glyphSpriteColumns(60, 120, 1, 0)).toBe(1);
    expect(glyphSpriteColumns(8192, 32, 1, 0)).toBe(64);
  });

  it("brightens Blue Noiseish without clearing previously filled cells", () => {
    let previous = new Set<number>();
    for (let level = 0; level < 64; level++) {
      const filled = new Set<number>();
      const ctx = { fillRect: (x: number, y: number) => filled.add(x * 4 + y * 16) } as unknown as CanvasRenderingContext2D;
      drawGlyphShape(ctx, 20, level / 63, GLYPH_RENDER_VERSION);
      for (const cell of previous) expect(filled.has(cell)).toBe(true);
      previous = filled;
    }
    expect(previous.size).toBe(12);
  });
});
