import { beforeEach, expect, it, vi } from "vitest";
import type { SearchHit } from "./db";
import type { SemanticHit } from "./semanticSearch";
import { searchHybrid } from "./searchHybrid";

const m = vi.hoisted(() => ({ keyword: vi.fn(), semantic: vi.fn(), select: vi.fn() }));
vi.mock("./db", () => ({ searchArchive: m.keyword, getDb: async () => ({ select: m.select }) }));
vi.mock("./semanticSearch", () => ({ semanticSearch: m.semantic }));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: (id: string) => id === "orion" } }));
vi.mock("./log", () => ({ log: { warn: vi.fn() } }));

function note(id: string): SearchHit {
  return { entityId: id, entityType: "note", title: id, snippet: "matched" };
}
const candidate = (id: string, kind: SemanticHit["kind"] = "note"): SemanticHit => ({ id, kind, score: 0.7 });

beforeEach(() => {
  m.keyword.mockReset().mockResolvedValue([note("first")]);
  m.semantic.mockReset().mockResolvedValue([candidate("extra")]);
  m.select.mockReset().mockImplementation(async (sql: string, ids: string[]) =>
    ids.map(id => ({ id, title: id, kind: "note", origin: sql.includes("chats") ? "xdesign" : null })));
});

it("returns a full page in keyword rank order without calling the model", async () => {
  const hits = Array.from({ length: 12 }, (_, i) => note(String(i)));
  m.keyword.mockResolvedValue(hits);
  const onKeywords = vi.fn();
  expect(await searchHybrid(" abc ", 12, { onKeywords })).toEqual(hits);
  expect(onKeywords).toHaveBeenCalledExactlyOnceWith(hits);
  expect(m.semantic).not.toHaveBeenCalled();
});

it("publishes unique, visible keywords before inference and appends distinct candidates without mutating the prefix", async () => {
  const visible = Array.from({ length: 9 }, (_, i) => note(String(9 - i)));
  const hidden = { ...note("off"), entityType: "chat", chatOrigin: "xdesign" };
  m.keyword.mockResolvedValue([hidden, visible[0], ...visible, hidden]);
  let finish!: (results: SemanticHit[]) => void;
  m.semantic.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const onKeywords = vi.fn();
  const pending = searchHybrid(" abc ", 12, { onKeywords });
  await Promise.resolve();
  expect(onKeywords).toHaveBeenCalledExactlyOnceWith(visible);
  const prefix = Object.freeze(onKeywords.mock.calls[0]![0] as SearchHit[]);
  expect(m.semantic.mock.calls[0]?.slice(0, 3)).toEqual(["abc", 12, 0.35]);
  finish([candidate("9"), candidate("hidden", "chat"), candidate("9", "asset"), candidate("x"),
    candidate("x"), candidate("y"), candidate("z")]);
  const final = await pending;
  expect(final.slice(0, 9)).toEqual(visible);
  expect(final.slice(9).map(hit => [hit.entityType, hit.entityId])).toEqual([["asset", "9"], ["note", "x"], ["note", "y"]]);
  expect(prefix).toEqual(visible);
  expect(m.select.mock.calls[0]?.[1]).toEqual(["x", "y", "z"]);
});

it("can fill an empty keyword page with semantic matches", async () => {
  m.keyword.mockResolvedValue([]);
  const result = await searchHybrid("abc", 12, { onKeywords: vi.fn() });
  expect(result.map(hit => hit.title)).toEqual(["extra"]);
});

it.each(["semantic", "select"] as const)("keeps validated text if %s fails", async stage => {
  m[stage].mockRejectedValueOnce(new Error("offline"));
  const onKeywords = vi.fn();
  expect(await searchHybrid("abc", 12, { onKeywords })).toEqual([note("first")]);
  expect(onKeywords).toHaveBeenCalledExactlyOnceWith([note("first")]);
});

it("fails closed on caption validation failure", async () => {
  m.keyword.mockRejectedValueOnce(new Error("caption check unavailable"));
  const onKeywords = vi.fn();
  await expect(searchHybrid("abc", 12, { onKeywords })).rejects.toThrow("caption check unavailable");
  expect(onKeywords).not.toHaveBeenCalled();
  expect(m.semantic).not.toHaveBeenCalled();
});

it("skips inference after cancellation and skips later kinds if cancelled during enrichment", async () => {
  const first = new AbortController();
  const onKeywords = vi.fn();
  const cancelled = searchHybrid("abc", 12, { onKeywords, signal: first.signal });
  first.abort();
  await cancelled;
  expect(onKeywords).not.toHaveBeenCalled();
  expect(m.semantic).not.toHaveBeenCalled();

  const second = new AbortController();
  m.semantic.mockResolvedValue([candidate("n"), candidate("c", "chat"), candidate("a", "asset")]);
  m.select.mockImplementationOnce(async () => { second.abort(); return []; });
  await searchHybrid("def", 12, { onKeywords, signal: second.signal });
  expect(m.select).toHaveBeenCalledOnce();
});

it("retains parallel lookup and a single merged result for callers without options", async () => {
  let finish!: (hits: SearchHit[]) => void;
  m.keyword.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const pending = searchHybrid("abc", 14);
  expect(m.semantic).toHaveBeenCalledExactlyOnceWith("abc", 14, 0.35);
  finish([note("first")]);
  expect((await pending).map(hit => hit.title)).toEqual(["first", "extra"]);
});
