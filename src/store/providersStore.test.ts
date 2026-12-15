import { describe, it, expect, vi, beforeEach } from "vitest";

const rows: any[] = [];
vi.mock("@/lib/agentsDb", () => ({
  listProviders: vi.fn(async () => rows.slice()),
  upsertProvider: vi.fn(async (p: any) => { const i = rows.findIndex((r) => r.id === p.id); if (i < 0) rows.push(p); else rows[i] = p; }),
  deleteProvider: vi.fn(async (id: string) => { const i = rows.findIndex((r) => r.id === id); if (i >= 0) rows.splice(i, 1); }),
}));

import { useProvidersStore } from "./providersStore";
import { upsertProvider } from "@/lib/agentsDb";
import { BUILTIN_PROVIDER, CODEX_CLI_PROVIDER, GEMINI_CLI_PROVIDER } from "@/features/agents/seedData";

beforeEach(() => { rows.length = 0; useProvidersStore.setState({ providers: [], loaded: false }); });

describe("providersStore seeding", () => {
  it("persists disconnect across hydration and stale metadata saves", async () => {
    await useProvidersStore.getState().load();
    const stale = useProvidersStore.getState().providers.find((p) => p.id === CODEX_CLI_PROVIDER.id)!;
    await Promise.all([
      useProvidersStore.getState().setEnabled(stale.id, false),
      useProvidersStore.getState().save({ ...stale, baseUrl: "https://example.test" }),
    ]);
    await useProvidersStore.getState().load();
    expect(useProvidersStore.getState().providers.find((p) => p.id === stale.id)?.enabled).toBe(false);
    await useProvidersStore.getState().setEnabled(stale.id, true);
    expect(useProvidersStore.getState().providers.find((p) => p.id === stale.id)?.enabled).toBe(true);
  });
  it("does not pretend a failed disconnect was saved, and retries after failure", async () => {
    await useProvidersStore.getState().load();
    vi.mocked(upsertProvider).mockRejectedValueOnce(new Error("disk full"));
    await expect(useProvidersStore.getState().setEnabled(CODEX_CLI_PROVIDER.id, false)).rejects.toThrow("disk full");
    expect(useProvidersStore.getState().providers.find((p) => p.id === CODEX_CLI_PROVIDER.id)?.enabled).toBe(true);
    await useProvidersStore.getState().setEnabled(CODEX_CLI_PROVIDER.id, false);
    await expect(useProvidersStore.getState().setEnabled("missing", false)).rejects.toThrow("no longer exists");
  });
  it("seeds the built-in CLI connections when the database is empty", async () => {
    await useProvidersStore.getState().load();
    const ids = useProvidersStore.getState().providers.map((p) => p.id);
    expect(ids).toContain(BUILTIN_PROVIDER.id);
    expect(ids).toContain(CODEX_CLI_PROVIDER.id);
    expect(ids).toContain(GEMINI_CLI_PROVIDER.id);
    expect(ids).not.toContain("builtin:cursor-sdk");
  });
  it("refreshes official catalogs without changing existing aliases, keys or enabled state", async () => {
    const saved = { id: "openai", name: "OpenAI", kind: "openai", baseUrl: "", keyRef: "test-key", enabled: false,
      models: [{ id: "gpt-4o", label: "My default" }] };
    rows.push(saved, { ...saved, id: "proxy", baseUrl: "https://proxy.example/v1" });
    const store = useProvidersStore.getState();
    await store.load();
    const updated = useProvidersStore.getState().providers.find(provider => provider.id === "openai")!;
    expect(updated).toMatchObject({ keyRef: saved.keyRef, enabled: false });
    expect(updated.models).toEqual(expect.arrayContaining([saved.models[0], { id: "gpt-6.2-astra", label: "GPT-6.2 Astra" }]));
    expect(useProvidersStore.getState().providers.find(provider => provider.id === "proxy")?.models).toEqual(saved.models);
  });
  it("adds Astra and Neon once to existing connections without replacing saved choices", async () => {
    const astra = { id: "gpt-6.3-astra", label: "GPT-6.3 Astra" };
    const neon = { id: "gemini-4-neon", label: "Gemini 4 Neon" };
    const api = { builtin: false, enabled: true, keyRef: "test", models: [{ id: "custom", label: "Kept" }] };
    rows.push(
      { ...CODEX_CLI_PROVIDER, models: CODEX_CLI_PROVIDER.models.filter(m => m.id !== astra.id) },
      { ...GEMINI_CLI_PROVIDER, enabled: false, models: GEMINI_CLI_PROVIDER.models.filter(m => m.id !== neon.id) },
      { ...api, id: "oa", kind: "openai", baseUrl: "https://api.openai.com/v1" },
      { ...api, id: "gg", kind: "google", baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
      { ...api, id: "router", kind: "openai_compat", baseUrl: "https://openrouter.ai/api/v1" },
    );
    const store = useProvidersStore.getState();
    await store.load();
    const writes = vi.mocked(upsertProvider).mock.calls.length;
    await store.load();
    expect(upsertProvider).toHaveBeenCalledTimes(writes);
    const get = (id: string) => useProvidersStore.getState().providers.find(p => p.id === id)!;
    expect(get(CODEX_CLI_PROVIDER.id).models).toContainEqual(astra);
    expect(get(GEMINI_CLI_PROVIDER.id).models).toContainEqual(neon);
    expect(get(GEMINI_CLI_PROVIDER.id).enabled).toBe(false);
    expect(get("oa").models).toEqual(expect.arrayContaining([astra, api.models[0]]));
    expect(get("gg").models).toEqual(expect.arrayContaining([neon, api.models[0]]));
    expect(get("router").models.map(m => m.id)).toEqual(expect.arrayContaining(["openai/gpt-6.3-astra", "google/gemini-4-neon"]));
  });
  it("keeps discovered models when saving credentials and rejects outdated catalog selections", async () => {
    rows.push({ id: "local", name: "Local server", kind: "openai_compat", baseUrl: "http://localhost:11434/v1",
      keyRef: "", models: [], enabled: true });
    const store = useProvidersStore.getState();
    await store.load();
    const connection = useProvidersStore.getState().providers.find(provider => provider.id === "local")!;
    expect(connection.models).toEqual([]);
    const model = { id: "installed", label: "Installed model" };
    await store.addModel(connection, model);
    await store.save({ ...connection, keyRef: "new-key" });
    expect(useProvidersStore.getState().providers.find(provider => provider.id === "local")?.models).toEqual([model]);
    await expect(store.addModel(connection, { id: "stale", label: "Stale" })).rejects.toThrow("Provider changed");
  });
  it("retires obsolete Codex API-only choices without re-enabling a disconnected provider", async () => {
    rows.push({ ...CODEX_CLI_PROVIDER, enabled: false, models: [{ id: "gpt-5.4-mini", label: "Mini" }] });
    await useProvidersStore.getState().load();
    const codex = useProvidersStore.getState().providers.find((p) => p.id === CODEX_CLI_PROVIDER.id)!;
    expect(codex.enabled).toBe(false);
    expect(codex.models.map((m) => m.id)).not.toContain("gpt-5.4-mini");
    expect(codex.models.map((m) => m.id)).toContain("gpt-5.6-terra");
    expect(codex.models.map((m) => m.id)).toContain("gpt-6-astra");
  });
  it("is idempotent — second load does not duplicate", async () => {
    await useProvidersStore.getState().load();
    await useProvidersStore.getState().load();
    const codex = useProvidersStore.getState().providers.filter((p) => p.id === CODEX_CLI_PROVIDER.id);
    expect(codex.length).toBe(1);
  });
});
