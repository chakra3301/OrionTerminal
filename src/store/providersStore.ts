import { create } from "zustand";
import { listProviders, upsertProvider, deleteProvider } from "@/lib/agentsDb";
import { BUILTIN_PROVIDER, CODEX_CLI_PROVIDER, GEMINI_CLI_PROVIDER } from "@/features/agents/seedData";
import type { Provider } from "@/features/agents/agentTypes";
import { log } from "@/lib/log";
import { serialQueue } from "@/lib/serialQueue";
import { mergeProviderModels, providerPresetModels } from "@/features/agents/providerDraft";

const enqueue = serialQueue();

function modelsStale(a: { id: string }[], b: { id: string }[]): boolean {
  const cur = new Set(a.map((m) => m.id));
  return b.some((m) => !cur.has(m.id)) || a.length !== b.length;
}

type ProvidersState = {
  providers: Provider[];
  loaded: boolean;
  load: () => Promise<void>;
  save: (p: Provider) => Promise<void>;
  remove: (id: string) => Promise<void>;
  setEnabled: (id: string, enabled: boolean) => Promise<void>;
  addModel: (connection: Provider, model: Provider["models"][number]) => Promise<void>;
};

export const useProvidersStore = create<ProvidersState>((set, get) => ({
  providers: [],
  loaded: false,
  load: () => enqueue(async () => {
    try {
      let rows = await listProviders();
      const seeds = [BUILTIN_PROVIDER, CODEX_CLI_PROVIDER, GEMINI_CLI_PROVIDER];
      let seeded = false;
      for (const s of seeds) {
        const existing = rows.find((p) => p.id === s.id);
        if (!existing) {
          await upsertProvider(s);
          seeded = true;
        } else if (s.builtin && (modelsStale(existing.models, s.models) || existing.name !== s.name)) {
          // Builtin identity + model lists are canonical; refresh when seeds
          // add models or clarify a provider's user-facing connection type.
          await upsertProvider({ ...existing, name: s.name, models: s.models });
          seeded = true;
        }
      }
      for (const provider of rows.filter(row => !row.builtin)) {
        const ids = providerPresetModels(provider);
        if (ids.every(id => provider.models.some(model => model.id === id))) continue;
        await upsertProvider({ ...provider, models: mergeProviderModels(provider, ids) });
        seeded = true;
      }
      if (seeded) rows = await listProviders();
      set({ providers: rows, loaded: true });
    } catch (e) {
      log.warn("providers load failed", e);
      set({ loaded: true });
    }
  }),
  save: (p) => enqueue(async () => {
    const current = get().providers.find((row) => row.id === p.id);
    const updated = current && current.kind === p.kind && current.baseUrl === p.baseUrl
      ? { ...p, models: [...p.models, ...current.models.filter(model => !p.models.some(item => item.id === model.id))] }
      : p;
    await upsertProvider(current ? { ...updated, enabled: current.enabled } : updated);
    set({ providers: await listProviders() });
  }),
  remove: (id) => enqueue(async () => { await deleteProvider(id); set({ providers: get().providers.filter((p) => p.id !== id) }); }),
  setEnabled: (id, enabled) => enqueue(async () => {
    const current = get().providers.find((p) => p.id === id);
    if (!current) throw new Error("Provider no longer exists");
    const updated = { ...current, enabled };
    await upsertProvider(updated);
    set({ providers: get().providers.map((p) => p.id === id ? updated : p) });
  }),
  addModel: (connection, model) => enqueue(async () => {
    const current = get().providers.find(row => row.id === connection.id);
    if (!current?.enabled || current.kind !== connection.kind || current.baseUrl !== connection.baseUrl || current.keyRef !== connection.keyRef) {
      throw new Error("Provider changed. Refresh its model list again.");
    }
    if (current.models.some(existing => existing.id === model.id)) return;
    const updated = { ...current, models: [...current.models, model] };
    await upsertProvider(updated);
    set({ providers: get().providers.map(row => row.id === updated.id ? updated : row) });
  }),
}));
