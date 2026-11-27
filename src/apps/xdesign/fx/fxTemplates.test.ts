import { describe, expect, it } from "vitest";
import { fxLayerEffect } from "./fxRegistry";
import { buildPreset } from "./fxPresets";
import { sanitizeParam } from "./fxProperties";
import { FX_TEMPLATES } from "./fxTemplates";
import { FxPlayback } from "./fxPlayback";
import { FAST_BLUR_RENDER_VERSION } from "./fxBlurRevisions";

describe("FX template scenes", () => {
  it.each(FX_TEMPLATES)("keeps the editable controls and timing of $name", template => {
    const scene = buildPreset(template);
    expect(scene.layers).toHaveLength(template.layers.length);
    expect(scene.duration).toBe(template.duration);
    expect(scene.layers.map(layer => layer.id)).not.toEqual(buildPreset(template).layers.map(layer => layer.id));
    for (const [index, layer] of scene.layers.entries()) {
      const specs = fxLayerEffect(layer)!.params;
      const target = template.layers[index]!.targetLayerIndex;
      if (target !== undefined) expect(layer.targetLayerId).toBe(scene.layers[target]?.id);
      for (const [key, value] of Object.entries(template.layers[index]!.params ?? {})) {
        const spec = specs.find(param => param.key === key);
        expect(spec, `${layer.name} · ${key}`).toBeDefined();
        if (spec?.type === "gradient") expect(JSON.parse(String(sanitizeParam(spec, value)))).toEqual(JSON.parse(String(value)));
        else if (spec) expect(sanitizeParam(spec, value), `${layer.name} · ${key}`).toEqual(value);
      }
      for (const [key, keys] of Object.entries(layer.keyframes ?? {})) {
        const spec = specs.find(param => param.key === key);
        expect(spec?.type).toBe("number");
        for (const frame of keys) expect(sanitizeParam(spec!, frame.v)).toBe(frame.v);
      }
    }
  });

  it("plays Aerial’s entrance once and allows it to replay after a restart", () => {
    const scene = buildPreset(FX_TEMPLATES.find(template => template.id === "aerial")!);
    const portrait = scene.layers.find(layer => layer.name === "Pixel reveal")!;
    const title = scene.layers.find(layer => layer.name === "Print reveal")!;
    const playback = new FxPlayback();
    const inputs = { mouseX: .5, mouseY: .5, mouseSpeed: 0, hover: 0, appear: 1, audio: 0, scroll: 0 };
    const sample = (time: number) => {
      const values = playback.tick(scene, time, inputs, 1 / 60);
      return [values.get(portrait.id)?.cover, values.get(title.id)?.reveal];
    };
    expect(sample(0)).toEqual([1, 0]);
    expect(sample(.5)).toEqual([.5, 0]);
    expect(sample(1.55)[0]).toBe(0);
    expect(sample(1.55)[1]).toBeCloseTo(.5);
    expect(sample(2.4)).toEqual([0, 1]);
    expect(sample(scene.duration * 2)).toEqual([0, 1]);
    expect(sample(0)).toEqual([1, 0]);
  });

  it("unfolds Strata once and reveals each editable text layer", () => {
    const scene = buildPreset(FX_TEMPLATES.find(template => template.id === "strata")!);
    const [wordmark, ink, pavilion, caption] = scene.layers;
    const playback = new FxPlayback();
    const inputs = { mouseX: .5, mouseY: .5, mouseSpeed: 0, hover: 0, appear: 1, audio: 0, scroll: 0 };
    const sample = (time: number) => {
      const values = playback.tick(scene, time, inputs, 1 / 60, true);
      return [values.get(pavilion!.id)?.fold, values.get(ink!.id)?.ink, values.get(caption!.id)?.$opacity];
    };
    expect(wordmark!.params.content).toBe("ORION");
    expect(sample(1.5)).toEqual([0, 0, 0]);
    expect(sample(2)[0]).toBeCloseTo(.5);
    expect(sample(2.7)).toEqual([1, 1, 1]);
    expect(sample(scene.duration + .5)).toEqual([1, 1, 1]);
  });

  it("keeps the Happy Fish aquarium stack, printed title and pointer blur in order", () => {
    const scene = buildPreset(FX_TEMPLATES.find(template => template.id === "happy-fish")!);
    expect(scene.layers.map(layer => layer.effectId)).toEqual([
      "srcImage", "fastBlur", "gradientMap", "dither", "srcText", "halftone",
    ]);
    const [aquarium, blur, grade, dither, title, screen] = scene.layers;
    expect(scene.background).toBe("#ffffff");
    expect(aquarium!.params).toMatchObject({ y: .606, frameHeight: .791 });
    expect(grade!.params.speed).toBe(0);
    expect(dither!.params).toMatchObject({ kind: 0, threshold: .48, speed: 2.5, levels: 6 });
    expect(title!.params.content).toBe("Happy Fish");
    expect(screen!.params).toMatchObject({ style: 0, sampling: 1, rotation: 31, gamma: -.06 });
    expect(blur!.params).toMatchObject({ renderVersion: FAST_BLUR_RENDER_VERSION,
      amount: .37, mixRadius: .42, mix: 1, trackMouse: 1, momentum: 1, spring: 0 });
    expect(blur!.bindings?.mix).toBeUndefined();
  });
});
