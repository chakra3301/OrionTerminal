import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fakeDb = {
  rows: new Map<string, string>(),
  async execute(sql: string, params: unknown[]) {
    if (/INSERT INTO app_state/i.test(sql)) {
      const [k, v] = params as [string, string];
      fakeDb.rows.set(k, v);
    }
    return { rowsAffected: 1, lastInsertId: 0 };
  },
  async select<T>(sql: string, params: unknown[]): Promise<T> {
    if (/FROM app_state/i.test(sql)) {
      const [k] = params as [string];
      const v = fakeDb.rows.get(k);
      return (v ? [{ value: v }] : []) as T;
    }
    return [] as T;
  },
};

vi.mock("@tauri-apps/plugin-sql", () => ({
  default: { load: vi.fn(async () => fakeDb) },
}));

beforeEach(() => {
  fakeDb.rows.clear();
  vi.resetModules();
});

it("looks up a single embedding by the composite key, distinguishing misses from errors", async () => {
  const { DatabaseSync }: typeof import("node:sqlite") = createRequire(import.meta.url)("node:sqlite");
  const db = new DatabaseSync(":memory:");
  const select = vi.spyOn(fakeDb, "select");
  try {
    db.exec(readFileSync("src-tauri/migrations/0010_embeddings.sql", "utf8"));
    db.exec(`
      WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n + 1 FROM ids WHERE n < 9999)
      INSERT INTO embeddings SELECT 'note', n, X'00', 'note-' || n, 0 FROM ids;
      INSERT INTO embeddings VALUES('chat', '42', X'00', 'chat-42', 0);
    `);
    const counts: number[] = [];
    select.mockImplementation(async (sql, [kind, id]) => {
      const rows = db.prepare(sql).all({ $1: String(kind), $2: String(id) });
      counts.push(rows.length);
      return rows;
    });
    const { getEmbeddingHash } = await import("./db");
    expect(await getEmbeddingHash("note", "42")).toBe("note-42");
    expect(await getEmbeddingHash("chat", "42")).toBe("chat-42");
    expect(await getEmbeddingHash("asset", "42")).toBeNull();
    expect(counts).toEqual([1, 1, 0]);
    const [sql] = select.mock.calls[0]!;
    const plan = db.prepare("EXPLAIN QUERY PLAN " + sql).get({ $1: "note", $2: "42" });
    expect(plan?.detail).toMatch(/SEARCH embeddings USING INDEX sqlite_autoindex_embeddings_1 .*entity_kind=\? AND entity_id=\?/);
    db.exec("DROP TABLE embeddings");
    await expect(getEmbeddingHash("note", "42")).rejects.toThrow(/no such table/);
  } finally {
    select.mockRestore();
    db.close();
  }
});

describe("app_state", () => {
  it("returns null for missing key", async () => {
    const { getAppState } = await import("./db");
    expect(await getAppState("theme")).toBeNull();
  });

  it("round-trips a value", async () => {
    const { getAppState, setAppState } = await import("./db");
    await setAppState("theme", { mode: "dark" });
    expect(await getAppState("theme")).toEqual({ mode: "dark" });
  });

  it("upsert overwrites existing value", async () => {
    const { getAppState, setAppState } = await import("./db");
    await setAppState("tabs.active", "/a.ts");
    await setAppState("tabs.active", "/b.ts");
    expect(await getAppState("tabs.active")).toBe("/b.ts");
  });

  it("returns null on malformed JSON", async () => {
    const { getAppState } = await import("./db");
    fakeDb.rows.set("theme", "{not json");
    expect(await getAppState("theme")).toBeNull();
  });
});
