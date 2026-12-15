import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useProjectStore } from "@/store/projectStore";
import { chunkCode } from "./codeChunker";
import {
  indexCodebase, scheduleCodeFileReindex, searchCodebase, startCodebaseIndexing,
  stopCodebaseIndexing, useCodebaseIndex,
} from "./codebaseIndexer";

const db = vi.hoisted(() => ({
  listCodeFileHashes: vi.fn(), getCodeFileHash: vi.fn(), listCodeChunks: vi.fn(),
  replaceCodeChunks: vi.fn(), deleteCodeFile: vi.fn(),
}));
const ipc = vi.hoisted(() => ({ readDirTree: vi.fn(), readFile: vi.fn() }));
const embedBatch = vi.hoisted(() => vi.fn());
const hashText = vi.hoisted(() => vi.fn(async (text: string) => "hash:" + text));
vi.mock("@/lib/db", () => db);
vi.mock("@/lib/ipc", () => ({ ipc }));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/embeddings", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/embeddings")>(),
  embedBatch, hashText, embed: async () => new Float32Array(384).fill(1),
}));

const project = { id: "p", name: "project", root_path: "/project", last_opened_at: 0 };
const other = { ...project, id: "other", root_path: "/other" };
const path = "file.ts";
const absolute = "/project/file.ts";
const tree = (root: string) => ({
  path: root, is_dir: true, children: [{ name: path, path: root + "/" + path, is_dir: false }],
});
const vector = () => new Float32Array(384).fill(0.125);
const large = Array.from({ length: 120 }, (_, i) => `const value${i} = ${i};`).join("\n");
const sweep = () => indexCodebase(project.id, project.root_path);
const save = async () => {
  scheduleCodeFileReindex(absolute);
  await vi.advanceTimersByTimeAsync(1500);
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

let dispose: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  useProjectStore.setState({ active: project });
  ipc.readDirTree.mockReset().mockImplementation(async root => tree(root));
  ipc.readFile.mockReset().mockResolvedValue("changed");
  db.listCodeFileHashes.mockReset().mockResolvedValue(new Map([[path, "old"]]));
  db.getCodeFileHash.mockReset().mockResolvedValue("old");
  db.replaceCodeChunks.mockReset().mockResolvedValue("committed");
  db.listCodeChunks.mockReset().mockResolvedValue([{ path, start_line: 1, end_line: 2, vector: new Uint8Array(vector().buffer) }]);
  embedBatch.mockReset().mockImplementation(async (texts: string[]) => texts.map(vector));
});
afterEach(() => {
  dispose?.();
  dispose = undefined;
  stopCodebaseIndexing();
  useProjectStore.setState({ active: null });
  vi.useRealTimers();
});

it.each(["missing", "null", "short", "nonfinite", "extra"] as const)("preserves prior rows when the second batch is %s and retries the whole file", async problem => {
  ipc.readFile.mockResolvedValue(large);
  const chunks = chunkCode(large);
  expect(chunks).toHaveLength(10);
  const bad = {
    missing: [], null: [vector(), null], short: [vector(), new Float32Array(2)],
    nonfinite: [vector(), vector().fill(NaN)], extra: [vector(), vector(), vector()],
  }[problem];
  embedBatch.mockResolvedValueOnce(Array.from({ length: 8 }, vector)).mockResolvedValueOnce(bad);
  await sweep();
  expect(db.replaceCodeChunks).not.toHaveBeenCalled();
  expect(db.deleteCodeFile).not.toHaveBeenCalled();
  expect(useCodebaseIndex.getState().state).not.toBe("ready");
  await sweep();
  expect(db.replaceCodeChunks).toHaveBeenCalledExactlyOnceWith({
    projectId: "p", path, expectedHash: "old", hash: "hash:" + large, kind: "replace", expectedCount: 10,
    chunks: chunks.map(({ idx, startLine, endLine }) => ({ idx, startLine, endLine, vector: new Uint8Array(vector().buffer) })),
  });
});

it("keeps the previous index on read failure from either entry point", async () => {
  ipc.readFile.mockRejectedValue(new Error("denied"));
  await sweep();
  await save();
  expect(db.deleteCodeFile).not.toHaveBeenCalled();
  expect(db.replaceCodeChunks).not.toHaveBeenCalled();
  expect(embedBatch).not.toHaveBeenCalled();
});

it.each([["  \n", "empty"], ["x".repeat(301), "skipped"], ["x\n".repeat(100001), "skipped"]])(
  "clears only obsolete rows in case %#", async (content, kind) => {
    ipc.readFile.mockResolvedValue(content);
    await sweep();
    expect(db.replaceCodeChunks).toHaveBeenCalledExactlyOnceWith({
      projectId: "p", path, expectedHash: "old", hash: null, kind, expectedCount: 0, chunks: [],
    });
    expect(embedBatch).not.toHaveBeenCalled();
  },
);

it("requests a guarded removal for paths absent from the tree", async () => {
  ipc.readDirTree.mockResolvedValue({ ...tree("/project"), children: [] });
  await sweep();
  expect(db.replaceCodeChunks).toHaveBeenCalledExactlyOnceWith({
    projectId: "p", path, expectedHash: "old", hash: null, kind: "removed", expectedCount: 0, chunks: [],
  });
  expect(db.deleteCodeFile).not.toHaveBeenCalled();
});

it("skips unchanged files and does not index sibling directories sharing the root prefix", async () => {
  ipc.readFile.mockResolvedValue("unchanged");
  db.listCodeFileHashes.mockResolvedValue(new Map([[path, "hash:unchanged"]]));
  await sweep();
  scheduleCodeFileReindex("/project-copy/file.ts");
  scheduleCodeFileReindex("/project/../other/file.ts");
  await vi.advanceTimersByTimeAsync(1500);
  expect(ipc.readFile).toHaveBeenCalledOnce();
  expect(db.getCodeFileHash).not.toHaveBeenCalled();
  expect(embedBatch).not.toHaveBeenCalled();
  expect(db.replaceCodeChunks).not.toHaveBeenCalled();
});

it.each(["sweep", "save"])("supersedes a slow %s as soon as a newer save is scheduled", async mode => {
  const old = deferred<Float32Array[]>();
  embedBatch.mockReturnValueOnce(old.promise);
  const pending = mode === "sweep" ? sweep() : save();
  await vi.advanceTimersByTimeAsync(mode === "sweep" ? 0 : 1500);
  expect(embedBatch).toHaveBeenCalledOnce();
  ipc.readFile.mockResolvedValue("newest");
  scheduleCodeFileReindex(absolute);
  await vi.advanceTimersByTimeAsync(1500);
  old.resolve([vector()]);
  await pending;
  await vi.advanceTimersByTimeAsync(0);
  expect(db.replaceCodeChunks).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ hash: "hash:newest" }));
});

it("orders a save reverting to the original content behind an already dispatched write", async () => {
  const write = deferred<string>();
  db.replaceCodeChunks.mockReturnValueOnce(write.promise);
  const pending = sweep();
  await vi.advanceTimersByTimeAsync(0);
  expect(db.replaceCodeChunks).toHaveBeenCalledOnce();
  ipc.readFile.mockResolvedValue("original");
  db.getCodeFileHash.mockResolvedValue("hash:original");
  await save();
  db.getCodeFileHash.mockResolvedValue("hash:changed");
  write.resolve("committed");
  await pending;
  await vi.advanceTimersByTimeAsync(0);
  expect(db.replaceCodeChunks).toHaveBeenLastCalledWith(expect.objectContaining({ expectedHash: "hash:changed", hash: "hash:original" }));
});

it("does not report a superseded sweep as ready while the replacement is still pending", async () => {
  const old = deferred<Float32Array[]>();
  embedBatch.mockReturnValueOnce(old.promise);
  const pending = sweep();
  await vi.advanceTimersByTimeAsync(0);
  scheduleCodeFileReindex(absolute);
  old.resolve([vector()]);
  await pending;
  expect(db.replaceCodeChunks).not.toHaveBeenCalled();
  expect(useCodebaseIndex.getState().state).not.toBe("ready");
  await vi.advanceTimersByTimeAsync(1500);
  expect(db.replaceCodeChunks).toHaveBeenCalledOnce();
  expect(useCodebaseIndex.getState().state).toBe("ready");
});

it("rechecks the latest file once after a save conflict and skips an already committed version", async () => {
  db.replaceCodeChunks.mockResolvedValueOnce("conflict");
  db.getCodeFileHash.mockResolvedValueOnce("old").mockResolvedValueOnce("hash:latest");
  ipc.readFile.mockResolvedValueOnce("snapshot").mockResolvedValue("latest");
  await save();
  expect(db.getCodeFileHash).toHaveBeenCalledTimes(2);
  expect(ipc.readFile).toHaveBeenCalledTimes(2);
  expect(embedBatch).toHaveBeenCalledOnce();
  expect(db.replaceCodeChunks).toHaveBeenCalledOnce();
});

it("refreshes both hash and source on conflict and bounds retries", async () => {
  db.replaceCodeChunks.mockResolvedValue("conflict");
  db.getCodeFileHash.mockResolvedValue("concurrent");
  ipc.readFile.mockResolvedValueOnce("snapshot").mockResolvedValue("fresh");
  await sweep();
  expect(db.replaceCodeChunks).toHaveBeenCalledTimes(2);
  expect(db.replaceCodeChunks).toHaveBeenLastCalledWith(expect.objectContaining({ expectedHash: "concurrent", hash: "hash:fresh" }));
  expect(useCodebaseIndex.getState().state).not.toBe("ready");
});

it("does not publish pending batches or queued saves after a project switch", async () => {
  dispose = startCodebaseIndexing();
  const old = deferred<Float32Array[]>();
  embedBatch.mockReturnValueOnce(old.promise);
  const pending = sweep();
  await vi.advanceTimersByTimeAsync(0);
  scheduleCodeFileReindex("/project/pending.ts");
  useProjectStore.setState({ active: other });
  await vi.advanceTimersByTimeAsync(4000);
  old.resolve([vector()]);
  await pending;
  await vi.advanceTimersByTimeAsync(0);
  expect(db.replaceCodeChunks).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ projectId: "other", path }));
  expect(ipc.readFile.mock.calls.map(call => call[0])).toEqual([absolute, "/other/file.ts"]);
  expect(useCodebaseIndex.getState()).toMatchObject({ state: "ready", total: 1, done: 1 });
});

it.each(["sweep", "save"])("keeps idle state and suppresses a late %s after stop", async mode => {
  const old = deferred<Float32Array[]>();
  embedBatch.mockReturnValueOnce(old.promise);
  const pending = mode === "sweep" ? sweep() : save();
  await vi.advanceTimersByTimeAsync(mode === "sweep" ? 0 : 1500);
  stopCodebaseIndexing();
  old.resolve([vector()]);
  await pending;
  await vi.advanceTimersByTimeAsync(0);
  expect(db.replaceCodeChunks).not.toHaveBeenCalled();
  expect(useCodebaseIndex.getState()).toEqual({ state: "idle", done: 0, total: 0 });
});

it("retains cached results on failure and reloads after a committed save", async () => {
  const search = () => searchCodebase("query", project.id);
  expect(await search()).toHaveLength(1);
  db.replaceCodeChunks.mockRejectedValueOnce(new Error("rollback"));
  await save();
  await search();
  expect(db.listCodeChunks).toHaveBeenCalledOnce();
  await save();
  await search();
  expect(db.listCodeChunks).toHaveBeenCalledTimes(2);
});

it("does not re-cache a read that raced a committed change", async () => {
  const snapshot = deferred<unknown[]>();
  db.listCodeChunks.mockReturnValueOnce(snapshot.promise);
  const pending = searchCodebase("query", project.id);
  await vi.advanceTimersByTimeAsync(0);
  await save();
  snapshot.resolve([]);
  expect(await pending).toHaveLength(1);
  expect(await searchCodebase("query", project.id)).toHaveLength(1);
  expect(db.listCodeChunks).toHaveBeenCalledTimes(2);
});

it("stops a pending query before it can populate the cache for the next session", async () => {
  const query = searchCodebase("query", project.id);
  stopCodebaseIndexing();
  expect(await query).toEqual([]);
  expect(db.listCodeChunks).not.toHaveBeenCalled();
});

it("does not publish sweep progress after a late write completes on stop", async () => {
  const write = deferred<string>();
  db.replaceCodeChunks.mockReturnValueOnce(write.promise);
  const pending = sweep();
  await vi.advanceTimersByTimeAsync(0);
  expect(db.replaceCodeChunks).toHaveBeenCalledOnce();
  stopCodebaseIndexing();
  write.resolve("committed");
  await pending;
  expect(useCodebaseIndex.getState()).toEqual({ state: "idle", done: 0, total: 0 });
});
