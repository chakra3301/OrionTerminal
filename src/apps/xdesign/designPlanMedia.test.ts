import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DesignPlan, PlanNode } from "./designPlan";
import { prepareDesignPlanMedia } from "./designPlanMedia";

const { images, generate, resolveProvider, getAssetById } = vi.hoisted(() => ({
  images: new Map<string, { id: string; kind: string; title: string; originalName: string; filePath: string }>(),
  generate: vi.fn(), getAssetById: vi.fn(),
  resolveProvider: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ convertFileSrc: (path: string) => `asset://localhost${path}` }));
vi.mock("@/lib/db", () => ({ getAssetById }));
vi.mock("@/lib/ipc", () => ({ ipc: { xdesignImageGen: generate } }));
vi.mock("@/store/assetsStore", () => ({ useAssetsStore: { getState: () => ({ loaded: true, assets: images }) } }));
vi.mock("@/store/providersStore", () => ({ useProvidersStore: { getState: () => ({ providers: [] }) } }));
vi.mock("./imageProviderRuntime", () => ({ resolveImageProvider: resolveProvider }));
vi.mock("./imageGen", () => ({
  defaultSize: () => "1024x1024",
  getImageModelOverride: () => undefined,
  resolveImageModelForProvider: () => "gpt-image-1",
}));

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]);
const fetchRaster = vi.fn(async () => new Response(png));
const plan = (...children: PlanNode[]): DesignPlan => ({
  tokens: { colors: [] }, screen: { name: "Poster", w: 600, h: 400, children },
});
beforeEach(() => {
  images.clear();
  images.set("one", { id: "one", kind: "image", title: "Seascape", originalName: "wave.png", filePath: "/fixtures/wave.png" });
  fetchRaster.mockClear();
  resolveProvider.mockReset();
  generate.mockReset();
  getAssetById.mockReset();
  vi.stubGlobal("fetch", fetchRaster);
});
afterEach(() => vi.unstubAllGlobals());

it("embeds a named Archives image locally once across nested slots", async () => {
  const primary: PlanNode = { type: "image", imageAsset: "wave.png" };
  const inset: PlanNode = { type: "image", imageAsset: "WAVE.PNG" };
  const result = await prepareDesignPlanMedia([plan(primary, { type: "frame", children: [inset] })], "Use wave.png on the poster", new AbortController().signal);
  expect(result.warnings).toEqual([]);
  expect(result.images.get(primary)?.bytes).toEqual(png);
  expect(result.images.get(inset)).toBe(result.images.get(primary));
  expect(fetchRaster).toHaveBeenCalledOnce();
  expect(resolveProvider).not.toHaveBeenCalled();
});

it("leaves the slot editable when an Archives source is unnamed or ambiguous", async () => {
  const slot: PlanNode = { type: "image", imageAsset: "Seascape" };
  const signal = new AbortController().signal;
  const unnamed = await prepareDesignPlanMedia([plan(slot)], "Generate a wave", signal);
  expect(unnamed.images.size).toBe(0);
  expect(unnamed.warnings[0]).toContain("Name the Archives image");

  images.set("two", { ...images.get("one")!, id: "two", filePath: "/fixtures/second.png" });
  const ambiguous = await prepareDesignPlanMedia([plan(slot)], "Use Seascape", signal);
  expect(ambiguous.images.size).toBe(0);
  expect(ambiguous.warnings[0]).toContain("Could not identify a single");
  expect(fetchRaster).not.toHaveBeenCalled();
});

it("uses the configured generator and embeds returned pixels with no data URL fetch", async () => {
  resolveProvider.mockResolvedValue({ id: "codex", kind: "codex", baseUrl: "", keyRef: "" });
  generate.mockResolvedValue({ b64: btoa(String.fromCharCode(...png)), mime: "image/png" });
  const slot: PlanNode = { type: "image", imagePrompt: "A wave at twilight" };
  const result = await prepareDesignPlanMedia([plan(slot)], "Make a poster", new AbortController().signal);
  expect(result.warnings).toEqual([]);
  expect(result.images.get(slot)?.bytes).toEqual(png);
  expect(generate).toHaveBeenCalledWith("codex", "", "", "gpt-image-1", "A wave at twilight", "1024x1024");
  expect(fetchRaster).not.toHaveBeenCalled();
});

it("reuses an explicitly attached original by ID outside Media’s recent list", async () => {
  getAssetById.mockResolvedValue({ id: "older", kind: "image", file_path: "/fixtures/original.png" });
  const slot: PlanNode = { type: "image", imageAsset: "older" };
  const result = await prepareDesignPlanMedia([plan(slot)], "Use the attached image", new AbortController().signal, new Set(["older"]));
  expect(result.images.get(slot)?.bytes).toEqual(png);
  expect(fetchRaster.mock.calls).toHaveLength(1);
  expect(getAssetById).toHaveBeenCalledWith("older");
});
