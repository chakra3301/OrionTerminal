import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { reindexEntity, runEmbeddingBackfill, scheduleReindex, setArchivesEmbeddingEnabled } from "./embeddingIndexer";

const mocks = vi.hoisted(() => ({
  getEmbeddingHash: vi.fn(),
  listEmbeddingHashes: vi.fn(),
  upsertEmbedding: vi.fn(),
  hashText: vi.fn(async (text: string) => "hash:" + text),
  embed: vi.fn(async () => new Float32Array([1])),
  invalidateSemanticCache: vi.fn(),
}));
vi.mock("./db", () => ({
  ...mocks,
  listNotes: async () => [{ id: "n", title: "Note" }],
  listAllChats: async () => [{ id: "c", title: "Chat" }],
  listAssets: async () => [{ id: "a", title: "Asset" }],
  listAllAssetTags: async () => new Map(),
}));
vi.mock("./embeddings", () => ({
  embed: mocks.embed, hashText: mocks.hashText, warmEmbeddings: vi.fn(),
  serializeVector: () => new Uint8Array([1]),
}));
vi.mock("./semanticSearch", () => ({ invalidateSemanticCache: mocks.invalidateSemanticCache }));
vi.mock("./log", () => ({ log: { warn: vi.fn(), info: vi.fn() } }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getEmbeddingHash.mockResolvedValue(null);
  mocks.listEmbeddingHashes.mockResolvedValue(new Map());
  setArchivesEmbeddingEnabled(true);
});
afterEach(() => {
  setArchivesEmbeddingEnabled(false);
  vi.useRealTimers();
});

it("skips unchanged text and never scans unrelated hashes on save", async () => {
  mocks.getEmbeddingHash.mockResolvedValue("hash:current");
  await reindexEntity("note", "n", " current ");
  expect(mocks.getEmbeddingHash).toHaveBeenCalledWith("note", "n");
  expect(mocks.listEmbeddingHashes).not.toHaveBeenCalled();
  expect(mocks.embed).not.toHaveBeenCalled();
  expect(mocks.upsertEmbedding).not.toHaveBeenCalled();
  expect(mocks.invalidateSemanticCache).not.toHaveBeenCalled();
});

it.each([null, "previous"])("embeds and writes once for stored hash %s", async (previous) => {
  mocks.getEmbeddingHash.mockResolvedValue(previous);
  await reindexEntity("asset", "a", " updated ");
  expect(mocks.getEmbeddingHash).toHaveBeenCalledExactlyOnceWith("asset", "a");
  expect(mocks.listEmbeddingHashes).not.toHaveBeenCalled();
  expect(mocks.embed).toHaveBeenCalledExactlyOnceWith("updated");
  expect(mocks.upsertEmbedding).toHaveBeenCalledExactlyOnceWith("asset", "a", new Uint8Array([1]), "hash:updated");
  expect(mocks.invalidateSemanticCache).toHaveBeenCalledOnce();
});

it("does not infer on a failed lookup or invalidate after a failed write", async () => {
  mocks.getEmbeddingHash.mockRejectedValueOnce(new Error("read"));
  await reindexEntity("chat", "c", "text");
  expect(mocks.embed).not.toHaveBeenCalled();
  expect(mocks.upsertEmbedding).not.toHaveBeenCalled();
  mocks.upsertEmbedding.mockRejectedValueOnce(new Error("write"));
  await reindexEntity("chat", "c", "text");
  expect(mocks.upsertEmbedding).toHaveBeenCalledOnce();
  expect(mocks.invalidateSemanticCache).not.toHaveBeenCalled();
});

it("resolves only the freshest text two seconds after the last edit", async () => {
  vi.useFakeTimers();
  const first = vi.fn(() => "first");
  scheduleReindex("chat", "c", first);
  await vi.advanceTimersByTimeAsync(1000);
  let text = "second";
  scheduleReindex("chat", "c", () => text);
  await vi.advanceTimersByTimeAsync(1999);
  expect(mocks.hashText).not.toHaveBeenCalled();
  text = "latest";
  await vi.advanceTimersByTimeAsync(1);
  expect(first).not.toHaveBeenCalled();
  expect(mocks.embed).toHaveBeenCalledExactlyOnceWith("latest");
  expect(mocks.getEmbeddingHash).toHaveBeenCalledExactlyOnceWith("chat", "c");
});

it("cancels scheduled work and skips direct work when disabled", async () => {
  vi.useFakeTimers();
  const resolver = vi.fn(() => "test");
  scheduleReindex("note", "n", resolver);
  setArchivesEmbeddingEnabled(false);
  scheduleReindex("chat", "c", resolver);
  await vi.runAllTimersAsync();
  await reindexEntity("note", "n", "test");
  await runEmbeddingBackfill();
  expect(resolver).not.toHaveBeenCalled();
  for (const mock of Object.values(mocks)) expect(mock).not.toHaveBeenCalled();
});

it("stops downstream work if disabled during hashing or lookup", async () => {
  const pending = reindexEntity("note", "n", "first");
  setArchivesEmbeddingEnabled(false);
  await pending;
  expect(mocks.getEmbeddingHash).not.toHaveBeenCalled();
  setArchivesEmbeddingEnabled(true);
  mocks.getEmbeddingHash.mockImplementationOnce(async () => {
    setArchivesEmbeddingEnabled(false);
    return null;
  });
  await reindexEntity("note", "n", "second");
  expect(mocks.embed).not.toHaveBeenCalled();
  expect(mocks.upsertEmbedding).not.toHaveBeenCalled();
});

it("backfills with one bulk read and no individual queries", async () => {
  mocks.listEmbeddingHashes.mockResolvedValue(new Map([["note:n", "hash:Note"]]));
  expect(await runEmbeddingBackfill()).toEqual({ embedded: 2, skipped: 1 });
  expect(mocks.listEmbeddingHashes).toHaveBeenCalledOnce();
  expect(mocks.getEmbeddingHash).not.toHaveBeenCalled();
  expect(mocks.embed).toHaveBeenCalledTimes(2);
});
