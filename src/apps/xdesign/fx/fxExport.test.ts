import { describe, it, expect, vi } from "vitest";
import { sceneToJson, sceneFromJson, buildEmbedHtml, loadFxPlayerFonts } from "./fxExport";
import { emptyScene } from "./fxModel";
import { fxEffect } from "./fxRegistry";
import { emptyFxDoc } from "./fxStore";
import noiseLicense from "../../../../THIRD_PARTY_LICENSES/webgl-noise-MIT.txt?raw";

describe("scene JSON round trip", () => {
  it("survives export → import", () => {
    const scene = emptyFxDoc().scene;
    scene.width = 640;
    scene.layers[0]!.params.angle = 123;
    const back = sceneFromJson(sceneToJson(scene));
    expect(back).not.toBeNull();
    expect(back!.width).toBe(640);
    expect(back!.layers).toHaveLength(1);
    expect(back!.layers[0]!.params.angle).toBe(123);
  });

  it("rejects garbage, wrong kinds, and missing scenes", () => {
    expect(sceneFromJson("not json")).toBeNull();
    expect(sceneFromJson("{}")).toBeNull();
    expect(sceneFromJson(JSON.stringify({ kind: "other", scene: {} }))).toBeNull();
    expect(
      sceneFromJson(JSON.stringify({ kind: "orion-fx-scene", version: 1 })),
    ).toBeNull();
  });

  it("sanitizes on import (unknown effects dropped)", () => {
    const scene = emptyScene();
    scene.layers.push({
      id: "x",
      effectId: "ghost-effect",
      name: "Ghost",
      opacity: 1,
      params: {},
    });
    const back = sceneFromJson(sceneToJson(scene));
    expect(back!.layers).toHaveLength(0);
  });
});

describe("buildEmbedHtml", () => {
  it("bundles shaders + data + player for every used effect", () => {
    const scene = emptyFxDoc().scene; // gradient layer
    scene.layers.push({
      id: "n1",
      effectId: "noiseDistort",
      name: "Noise",
      opacity: 1,
      params: {},
    });
    const html = buildEmbedHtml(scene, {});
    expect(html).toContain("<!doctype html>");
    expect(html).toContain('window.__FX_DATA__');
    expect(html).toContain('"gradient"');
    expect(html).toContain('"noiseDistort"');
    expect(html).toContain("#version 300 es"); // prebuilt shaders inline
    expect(html).toContain('getContext("webgl2"'); // player present
    expect(html).toContain('<canvas id="fx">');
    expect(html).toContain('Copyright (C) 2011 by Ashima Arts');
    expect(html).toContain('Stefan Gustavson');
    expect(html).toContain('Permission is hereby granted, free of charge');
    expect(html).toContain(JSON.stringify(noiseLicense).slice(1, -1));
  });

  it("escapes </script> inside embedded data", () => {
    const scene = emptyFxDoc().scene;
    scene.layers[0]!.name = "</script><script>alert(1)</script>";
    const html = buildEmbedHtml(scene, {});
    expect(html).not.toMatch(/<\/script><script>alert/);
  });

  it("inlines source data URLs", () => {
    const scene = emptyFxDoc().scene;
    const html = buildEmbedHtml(scene, { L9: "data:image/png;base64,AAAA" });
    expect(html).toContain("data:image/png;base64,AAAA");
  });

  it("exports Glitch layers saved before rendering versions with the original default", () => {
    const scene = emptyScene();
    scene.layers.push({ id: "old-glitch", effectId: "glitch", name: "Glitch", opacity: 1, params: {} });
    const html = buildEmbedHtml(scene, {});
    const data = JSON.parse(html.match(/window\.__FX_DATA__ = (.+);<\/script>/)![1]!);
    const renderingVersion = data.layerSpecs["old-glitch"].params.find((param: { key: string }) => param.key === "renderVersion");
    expect(renderingVersion.default).toBe(1);
    expect(fxEffect("glitch")?.params.find(param => param.key === "renderVersion")?.default).toBe(2);
  });
});

it("embeds font data once and keeps the list of required families available to the player", () => {
  const fonts = '@font-face{font-family:"Tektur";src:url("data:font/ttf;base64,TESTFONT")}';
  const html = buildEmbedHtml(emptyScene(), {}, "Demo", { media: {}, fonts, fontFamilies: ["Tektur"] });
  expect(html.split("TESTFONT")).toHaveLength(2);
  expect(html).toContain(`<style data-orion-fx-fonts>${fonts}</style>`);
  expect(html).toContain('"fontFamilies":["Tektur"]');
});

it("waits for a board’s font styles before drawing, including weights used by later frames", async () => {
  const load = new Function("return (" + loadFxPlayerFonts.toString() + ")")() as typeof loadFxPlayerFonts;
  const page = new EventTarget(), fonts = [] as { family: string; load: () => Promise<unknown> }[];
  const doc = Object.assign(page, { readyState: "loading", fonts }) as unknown as Document;
  const other = vi.fn(async () => {}), broken = vi.fn(async () => { throw new Error("Invalid font"); });
  let complete!: () => void;
  const pending = new Promise<void>(resolve => { complete = resolve; });
  const light = vi.fn(() => pending), bold = vi.fn(async () => {}), drawn = vi.fn();
  const ready = load(doc, new Set(["Space Grotesk","Tektur"])).then(drawn);
  fonts.push(
    {family:'"Space Grotesk"',load:light},{family:"Space Grotesk",load:bold},
    {family:"Tektur",load:broken},{family:"Unrelated page font",load:other},
  );
  expect(light).not.toHaveBeenCalled();
  page.dispatchEvent(new Event("DOMContentLoaded"));
  await Promise.resolve();
  expect(light).toHaveBeenCalledOnce();expect(bold).toHaveBeenCalledOnce();
  expect(broken).toHaveBeenCalledOnce();expect(other).not.toHaveBeenCalled();
  expect(drawn).not.toHaveBeenCalled();
  complete();await ready;
  expect(drawn).toHaveBeenCalledOnce();
});

it("starts scenes without text without waiting for the host page or enumerating fonts", async () => {
  const doc = {readyState:"loading", get fonts(){ throw new Error("Unexpected font access"); }} as unknown as Document;
  await loadFxPlayerFonts(doc, new Set());
});
