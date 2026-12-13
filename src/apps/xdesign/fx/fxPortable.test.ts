import { afterEach, expect, it, vi } from "vitest";
import { emptyScene } from "./fxModel";
import { prepareFxEmbed } from "./fxPortable";
import { fxExportContexts } from "./fxRuntime";

afterEach(() => vi.unstubAllGlobals());

it("keeps embedded media in the scene without creating two additional copies", async () => {
  const scene = emptyScene();
  const file = "data:image/png;base64,AAAA";
  scene.layers = [{ id: "art", name: "Art", effectId: "srcImage", opacity: 1, params: { file } }];
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  const { resources } = await prepareFxEmbed(scene);
  expect(request).not.toHaveBeenCalled();
  expect(resources.media).toEqual({});
  expect(resources.fonts).toBe("");
  expect(scene.layers[0]!.params.file).toBe(file);
});

it("includes font choices from variables, wider layouts and breakpoint overrides", () => {
  const scene = emptyScene();
  scene.width = 320;
  scene.layers = [{ id: "text", name: "Title", effectId: "srcText", opacity: 1,
    params: { fontFamily: "Georgia" }, variableLinks: { fontFamily: "face" } }];
  scene.variables = [{ id: "face", name: "Font", type: "text", value: "Tektur" }];
  scene.variations = [{ id: "print", name: "Print", layers: {}, variables: { face: "Marcellus" } }];
  scene.breakpoints = [{ id: "small", name: "Small", maxWidth: 460, layers: {}, variables: { face: "Arial" } }];
  const contexts = fxExportContexts(scene);
  expect(new Set(contexts.map(view => view.layers[0]!.params.fontFamily)))
    .toEqual(new Set(["Georgia", "Tektur", "Marcellus", "Arial"]));
});

it("refuses to silently ship a missing bundled font notice", async () => {
  const scene = emptyScene();
  scene.layers = [{ id: "text", name: "Title", effectId: "srcText", opacity: 1, params: { fontFamily: "Tektur" } }];
  const request = vi.fn().mockResolvedValue({ ok: false, status: 404 });
  vi.stubGlobal("fetch", request);
  await expect(prepareFxEmbed(scene)).rejects.toThrow("Tektur font license (404)");
  expect(request).toHaveBeenCalledWith(expect.stringContaining("welcome/licenses/Tektur-OFL.txt"));
});
