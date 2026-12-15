import type { Provider, ProviderKind } from "@/features/agents/agentTypes";

/** A known OpenAI-compatible provider preset: fills the base URL (and steers
 *  the model-id format) so users don't misroute a key to api.openai.com. */
export type ProviderPreset = {
  label: string;
  kind: ProviderKind;
  baseUrl: string;
  /** Example model id in this provider's namespace. */
  exampleModel: string;
  modelIds?: string[];
};

export const OPENAI_GPT_MODELS = [
  { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
  { id: "gpt-6.3-astra", label: "GPT-6.3 Astra" },
  { id: "gpt-6.2-astra", label: "GPT-6.2 Astra" },
  { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
  { id: "gpt-6.1-sol", label: "GPT-6.1 Sol" },
  { id: "gpt-6-astra", label: "GPT-6 Astra" },
  { id: "gpt-6-sol", label: "GPT-6 Sol" },
  { id: "gpt-6-luna", label: "GPT-6 Luna" },
  { id: "gpt-5.6-sol", label: "GPT-5.6 Sol" },
  { id: "gpt-5.6-terra", label: "GPT-5.6 Terra" },
  { id: "gpt-5.6-luna", label: "GPT-5.6 Luna" },
  { id: "gpt-5.6", label: "GPT-5.6" },
  { id: "gpt-5.5", label: "GPT-5.5" },
  { id: "gpt-5.4", label: "GPT-5.4" },
  { id: "gpt-5.4-mini", label: "GPT-5.4 Mini" },
  { id: "gpt-5.4-nano", label: "GPT-5.4 Nano" },
  { id: "gpt-5.3-codex", label: "GPT-5.3 Codex" },
  { id: "gpt-5.2", label: "GPT-5.2" },
  { id: "gpt-5.1", label: "GPT-5.1" },
  { id: "gpt-5", label: "GPT-5" },
  { id: "gpt-5-mini", label: "GPT-5 Mini" },
  { id: "gpt-5-nano", label: "GPT-5 Nano" },
  { id: "gpt-4.1", label: "GPT-4.1" },
  { id: "gpt-4.1-mini", label: "GPT-4.1 Mini" },
  { id: "gpt-4o", label: "GPT-4o" },
  { id: "gpt-4o-mini", label: "GPT-4o Mini" },
] as const;

const GEMINI_API_MODELS = [
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
  { id: "gemini-4-neon", label: "Gemini 4 Neon" },
  { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
  { id: "gemini-4-argon", label: "Gemini 4 Argon" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
] as const;

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    label: "OpenAI",
    kind: "openai",
    baseUrl: "",
    exampleModel: OPENAI_GPT_MODELS[0].id,
    modelIds: OPENAI_GPT_MODELS.map((m) => m.id),
  },
  {
    label: "Google Gemini API",
    kind: "google",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    exampleModel: GEMINI_API_MODELS[0].id,
    modelIds: GEMINI_API_MODELS.map(m => m.id),
  },
  {
    label: "NVIDIA",
    kind: "openai_compat",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    exampleModel: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    modelIds: ["nvidia/nemotron-3.5-super-vl-120b-a12b", "nvidia/nemotron-3-ultra-550b-a55b", "nvidia/nemotron-3.5-lightning-30b-a3b"],
  },
  {
    label: "NousResearch",
    kind: "nous_oauth",
    baseUrl: "https://inference-api.nousresearch.com/v1",
    exampleModel: "anthropic/claude-sonnet-4.6",
    modelIds: ["anthropic/claude-sonnet-4.6", "deepseek/deepseek-v4-pro", "google/gemini-3.1-pro-preview"],
  },
  {
    label: "Groq",
    kind: "openai_compat",
    baseUrl: "https://api.groq.com/openai/v1",
    exampleModel: "openai/gpt-oss-120b",
    modelIds: ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b", "llama-3.3-70b-versatile"],
  },
  {
    label: "Together",
    kind: "openai_compat",
    baseUrl: "https://api.together.xyz/v1",
    exampleModel: "moonshotai/Kimi-K3.1-Pro",
    modelIds: ["moonshotai/Kimi-K3.1-Pro", "Qwen/Qwen4-Max", "zai-org/GLM-5.3", "deepseek-ai/DeepSeek-V4.1-Flash-1017"],
  },
  {
    label: "OpenRouter",
    kind: "openai_compat",
    baseUrl: "https://openrouter.ai/api/v1",
    exampleModel: "openai/gpt-6.2-sol",
    modelIds: [
      "openai/gpt-6.2-sol", "openai/gpt-6.3-astra", "openai/gpt-6.2-astra",
      "anthropic/claude-fable-5.2", "google/gemini-4-hydrogen", "google/gemini-4-neon",
    ],
  },
  {
    label: "Ollama (local)",
    kind: "openai_compat",
    baseUrl: "http://localhost:11434/v1",
    exampleModel: "qwen3.8",
  },
];

export function providerModelLabel(id: string): string {
  return [...OPENAI_GPT_MODELS, ...GEMINI_API_MODELS].find(model => model.id === id)?.label ?? id;
}

export function mergeProviderModels(provider: Provider, ids: string[]): Provider["models"] {
  const existing = new Map(provider.models.map(model => [model.id, model]));
  return [...new Set([...ids, ...existing.keys()])].map(id =>
    existing.get(id) ?? { id, label: providerModelLabel(id) },
  );
}

export function providerPresetModels(provider: Provider): string[] {
  const base = provider.baseUrl.trim().replace(/\/+$/, "");
  const preset = PROVIDER_PRESETS.find(candidate => candidate.kind === provider.kind && (
    candidate.baseUrl === base || (!candidate.baseUrl && base === "https://api.openai.com/v1")
  ));
  // Ollama's catalog is the machine's installed models.
  return preset?.modelIds ?? [];
}

/** Only "openai" (and the CLI engines) have a safe implicit endpoint. Every
 *  other HTTP kind MUST carry an explicit base URL or the runtime silently
 *  falls back to api.openai.com and rejects a foreign key with a confusing
 *  401. */
export function requiresBaseUrl(kind: ProviderKind): boolean {
  return (
    kind === "openai_compat" ||
    kind === "custom" ||
    kind === "google" ||
    kind === "nous_oauth"
  );
}

/** Nous Portal authenticates via OAuth device-code, not a pasted API key. */
export function usesOAuth(kind: ProviderKind): boolean {
  return kind === "nous_oauth";
}

export type ProviderDraft = {
  name: string;
  kind: ProviderKind;
  baseUrl: string;
};

/** Returns an error string when the draft is unsendable, else null. */
export function validateProviderDraft(d: ProviderDraft): string | null {
  if (!d.name.trim()) return "Name is required.";
  if (requiresBaseUrl(d.kind) && !d.baseUrl.trim()) {
    return "Base URL is required for this provider kind (e.g. https://integrate.api.nvidia.com/v1).";
  }
  return null;
}
