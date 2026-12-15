import { beforeEach, expect, it, vi } from "vitest";
import { listEmbeddings, listCodeChunks, upsertEmbedding, replaceCodeChunks } from "./db";

const db = vi.hoisted(() => ({ select: vi.fn(), execute: vi.fn(async (..._args: unknown[]) => ({})) }));
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-sql", () => ({ default: { load: async () => db } }));
beforeEach(() => vi.clearAllMocks());
const bytes = new Uint8Array(new Float32Array([1, 0.5]).buffer);
const stored = JSON.stringify(Array.from(bytes));

it("recovers existing JSON-text archive vectors and skips malformed rows", async () => {
  db.select.mockResolvedValue([
    { entity_kind: "note", entity_id: "valid", vector: stored, text_hash: "h" },
    { entity_kind: "note", entity_id: "invalid", vector: "broken", text_hash: "h" },
  ]);
  expect(await listEmbeddings()).toEqual([{ kind: "note", id: "valid", vector: bytes, textHash: "h" }]);
});

it("normalizes JSON text and legacy binary code vectors at the same database boundary", async () => {
  const row = { path: "example.ts", chunk_idx: 0, start_line: 1, end_line: 2, hash: "h", vector: stored };
  const legacy = { ...row, path: "legacy.ts", vector: bytes };
  db.select.mockResolvedValue([row, legacy]);
  expect(await listCodeChunks("project")).toEqual([{ ...row, vector: bytes }, legacy]);
});

it("writes explicit JSON text rather than relying on implicit array binding", async () => {
  await upsertEmbedding("note", "id", bytes, "h");
  expect((db.execute.mock.calls[0]![1] as unknown[])[2]).toBe(stored);
});

it("replaces 20 chunks with one guarded native invocation and decodes its JSON vectors", async () => {
  const vector = new Uint8Array(new Float32Array(384).fill(0.125).buffer);
  const chunks = Array.from({ length: 20 }, (_, idx) => ({ idx, startLine: idx + 1, endLine: idx + 1, vector }));
  const request = {
    projectId: "project", path: "example.ts", expectedHash: null, hash: "a".repeat(40),
    kind: "replace" as const, expectedCount: 20, chunks,
  };
  invoke.mockResolvedValue("committed");
  expect(await replaceCodeChunks(request)).toBe("committed");
  const encoded = chunks.map(row => ({ ...row, vector: JSON.stringify(Array.from(vector)) }));
  expect(invoke).toHaveBeenCalledExactlyOnceWith("replace_code_chunks", { request: { ...request, chunks: encoded } });
  expect(db.execute).not.toHaveBeenCalled();
  db.select.mockResolvedValue(encoded.map(row => ({
    path: request.path, hash: request.hash, chunk_idx: row.idx,
    start_line: row.startLine, end_line: row.endLine, vector: row.vector,
  })));
  const rows = await listCodeChunks("project");
  expect(rows).toHaveLength(20);
  expect(rows.every(row => row.vector instanceof Uint8Array && row.vector.every((b, i) => b === vector[i]))).toBe(true);
});
