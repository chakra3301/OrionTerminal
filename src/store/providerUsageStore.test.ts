import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Provider } from "@/features/agents/agentTypes";
const mocks = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock("@/lib/db", () => ({ getAppState: mocks.get, setAppState: mocks.set }));
vi.mock("@/lib/log", () => ({ log: { warn: vi.fn() } }));
const provider = (id = "api-one", kind: Provider["kind"] = "openai") => ({ id, kind } as Provider);
const snapshot = (id: string, input: number) => ({ type: "usage", usage_run_id: id, usage: { input_tokens: input, output_tokens: 10 } });
beforeEach(() => {
  vi.resetModules(); vi.useFakeTimers(); vi.setSystemTime(Date.UTC(2026, 8, 15));
  mocks.get.mockReset().mockResolvedValue(null); mocks.set.mockReset().mockResolvedValue(undefined);
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe("run-scoped usage tracking", () => {
  it("replaces repeated snapshots, retains late usage and never crosses provider IDs", async () => {
    const m = await import("./providerUsageStore");
    const finishA = m.beginProviderUsage("a", provider(), "shared-model");
    await m.useProviderUsage.getState().load();
    m.observeProviderUsage(snapshot("a", 100)); m.observeProviderUsage(snapshot("a", 100));
    await vi.advanceTimersByTimeAsync(250); finishA();
    const finishB = m.beginProviderUsage("b", provider("api-two"), "shared-model");
    m.observeProviderUsage(snapshot("a", 200)); m.observeProviderUsage(snapshot("b", 50));
    m.observeProviderUsage(snapshot("unregistered", 999));
    await vi.advanceTimersByTimeAsync(250);
    const records = m.useProviderUsage.getState().records;
    expect(records.find(r => r.id === "a")).toMatchObject({ providerId: "api-one", tokens: { total: 210 } });
    expect(records.find(r => r.id === "b")).toMatchObject({ providerId: "api-two", tokens: { total: 60 } });
    expect(m.useProviderUsage.getState().active).toEqual({ b: "api-two" });
    finishB(); await vi.advanceTimersByTimeAsync(600);
    expect(mocks.set).toHaveBeenCalledWith("provider_usage", expect.objectContaining({ version: 1, records: expect.any(Array) }));
    await vi.advanceTimersByTimeAsync(30_000);
    m.observeProviderUsage(snapshot("a", 1000));
    expect(m.useProviderUsage.getState().records.find(r => r.id === "a")?.tokens?.total).toBe(210);
  });
  it("preserves turns arriving while history is loading", async () => {
    let resolve!: (v: unknown) => void;
    mocks.get.mockReturnValue(new Promise(r => { resolve = r; }));
    const m = await import("./providerUsageStore");
    const finish = m.beginProviderUsage("new", provider(), "model");
    m.observeProviderUsage(snapshot("new", 100)); finish();
    resolve({ version: 1, since: Date.now() - 1000, records: [{ ...m.useProviderUsage.getState().records[0], id: "old" }] });
    await m.useProviderUsage.getState().load();
    expect(m.useProviderUsage.getState().records.map(r => r.id).sort()).toEqual(["new", "old"]);
  });
  it("does not overwrite unreadable history or treat missing tokens as zero", async () => {
    mocks.get.mockRejectedValue(new Error("unavailable"));
    const m = await import("./providerUsageStore");
    const finish = m.beginProviderUsage("a", provider(), "model");
    await m.useProviderUsage.getState().load(); finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(m.useProviderUsage.getState().saveError).toContain("not been overwritten");
    expect(m.useProviderUsage.getState().records[0]?.tokens).toBeNull();
    expect(mocks.set).not.toHaveBeenCalled();
  });
  it("surfaces a failed save without affecting the AI run", async () => {
    mocks.set.mockRejectedValue(new Error("disk full"));
    const m = await import("./providerUsageStore");
    const finish = m.beginProviderUsage("a", provider(), "model");
    await m.useProviderUsage.getState().load(); finish();
    await vi.advanceTimersByTimeAsync(600);
    expect(m.useProviderUsage.getState().saveError).toContain("wasn't saved");
    expect(m.useProviderUsage.getState().active).toEqual({});
  });
  it("leaves Claude's existing transcript measurement alone", async () => {
    const m = await import("./providerUsageStore");
    m.beginProviderUsage("claude", provider("claude", "anthropic"), "sonnet")();
    expect(m.useProviderUsage.getState().records).toEqual([]);
    expect(mocks.get).not.toHaveBeenCalled();
  });
});

it("keeps only numeric wire sizes by round, independently from repeated token totals", async () => {
  const m = await import("./providerUsageStore");
  const a = m.beginProviderUsage("a", provider(), "one");
  const b = m.beginProviderUsage("b", provider("other", "custom"), "two");
  const cli = m.beginProviderUsage("cli", provider("cli", "codex_cli"), "model");
  await m.useProviderUsage.getState().load();
  const row = { total: 500, instructions: 5, schemas: 10, messages: 75, toolResults: 35, images: 400, framing: 10, snapshot: 1, snapshotLimit: 4194304 };
  const bytes = (id: string, round: number) => ({ usage_run_id: id, context_bytes: { ...row, round, path: "private", data: "private", arguments: "private" } });
  m.observeProviderUsage(bytes("a", 2)); m.observeProviderUsage(bytes("a", 1));
  m.observeProviderUsage(snapshot("a", 17)); m.observeProviderUsage(snapshot("a", 17));
  m.observeProviderUsage(bytes("a", 2)); m.observeProviderUsage(bytes("cli", 1));
  b(); m.observeProviderUsage(bytes("b", 7)); a(); cli();
  await vi.advanceTimersByTimeAsync(600);
  const records = m.useProviderUsage.getState().records;
  expect(records.find(r => r.id === "a")).toMatchObject({ tokens: { total: 27 }, contextBytes: [{ ...row, round: 1 }, { ...row, round: 2 }] });
  expect(records.find(r => r.id === "b")).toMatchObject({ tokens: null, contextBytes: [{ ...row, round: 7 }] });
  expect(records.find(r => r.id === "cli")?.contextBytes).toBeUndefined();
  expect(JSON.stringify(mocks.set.mock.calls)).not.toContain("private");
});
