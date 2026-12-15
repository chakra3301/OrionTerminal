// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hashText, serializeVector } from "@/lib/embeddings";
import { stopCodebaseIndexing } from "./codebaseIndexer";
import { autoCodebaseContext, buildContextBlock } from "./contextProviders";

const mocks = vi.hoisted(() => ({ read: vi.fn(), chunks: vi.fn() }));
vi.mock("@/lib/ipc", () => ({ ipc: { readFile: mocks.read } }));
vi.mock("@/lib/db", () => ({ listCodeChunks: mocks.chunks }));
vi.mock("@/lib/embeddings", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/embeddings")>(),
  embed: async () => new Float32Array([1, 0]),
}));
vi.mock("@/store/notesStore", () => ({}));
vi.mock("@/store/projectStore", () => ({}));
vi.mock("@/store/pluginManagerStore", () => ({}));
vi.mock("@/store/diagnosticsStore", () => ({}));
vi.mock("@/plugins/builtinApps", () => ({}));
vi.mock("@/apps/orion/ptyTerminal", () => ({}));
vi.mock("@/apps/orion/runtimeActivity", () => ({}));

const original = "// settings\nexport const timeout = 15;\nexport const retries = 2;";
const shifted = "// added header\n" + original;
const search = () => autoCodebaseContext("What is the configured timeout?", "project", "/work");
async function row(text: string, line = 2, path = "config.ts") {
  return {
    path, hash: await hashText(text), start_line: line, end_line: line,
    vector: serializeVector(new Float32Array([1, 0])),
  };
}

beforeEach(() => { vi.resetAllMocks(); });
afterEach(() => { stopCodebaseIndexing(); });

it("omits a scored range when a new header displaced its declaration", async () => {
  mocks.chunks.mockResolvedValue([await row(original)]);
  mocks.read.mockResolvedValue(shifted);
  expect(await search()).toEqual([]);
});

it("checks fresh contents on every request even when the vector cache is warm", async () => {
  mocks.chunks.mockResolvedValue([await row(original)]);
  mocks.read.mockResolvedValueOnce(original).mockResolvedValueOnce(original.replace("15", "30"));
  expect(buildContextBlock(await search())).toContain("timeout = 15");
  expect(buildContextBlock(await search())).toBe("");
  expect(mocks.chunks).toHaveBeenCalledTimes(1);
});

it("resolves different ranges in the same file from a single snapshot", async () => {
  mocks.chunks.mockResolvedValue([await row(original), await row(original, 3)]);
  mocks.read.mockResolvedValue(original);
  const hits = await search();
  expect(hits.map(h => [h.label, h.content])).toEqual([
    ["config.ts:2-2", "export const timeout = 15;"],
    ["config.ts:3-3", "export const retries = 2;"],
  ]);
  expect(mocks.read).toHaveBeenCalledTimes(1);
});

it("keeps a verified match when another file changed and one disappeared", async () => {
  mocks.chunks.mockResolvedValue([
    await row(original), await row(original, 2, "gone.ts"), await row(shifted, 3, "other.ts"),
  ]);
  mocks.read.mockImplementation(async (path: string) => {
    if (path === "/work/gone.ts") throw new Error("missing");
    return shifted;
  });
  const hits = await search();
  expect(hits.map(h => h.label)).toEqual(["other.ts:3-3"]);
  expect(hits[0]?.content).toBe("export const timeout = 15;");
});

it("drops invalid ranges and paths before constructing a receipt", async () => {
  mocks.chunks.mockResolvedValue([await row(original, 0), await row(original, 4), await row(original, 1, "../other.ts")]);
  mocks.read.mockResolvedValue(original);
  expect(await search()).toEqual([]);
  expect(mocks.read).toHaveBeenCalledOnce();
});
