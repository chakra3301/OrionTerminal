import type { Provider, Skill } from "./agentTypes";
import { MODELS } from "@/lib/models";

export const BUILTIN_PROVIDER: Provider = {
  id: "builtin:anthropic",
  name: "Anthropic (Claude)",
  kind: "anthropic",
  baseUrl: "",
  models: MODELS.map((m) => ({ id: m.id, label: m.label })),
  keyRef: "",
  enabled: true,
  builtin: true,
};

// Subscription catalogs use each CLI's --model IDs.
export const CODEX_CLI_PROVIDER: Provider = {
  id: "builtin:codex-cli",
  name: "OpenAI (ChatGPT subscription)",
  kind: "codex_cli",
  baseUrl: "",
  // Keep the existing first choice for connections without a saved selection.
  models: [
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
  ],
  keyRef: "",
  enabled: true,
  builtin: true,
};

export const GEMINI_CLI_PROVIDER: Provider = {
  id: "builtin:gemini-cli",
  name: "Google Gemini (CLI)",
  kind: "gemini_cli",
  baseUrl: "",
  models: [
    { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro Preview" },
    { id: "gemini-4-neon", label: "Gemini 4 Neon" },
    { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
    { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
  ],
  keyRef: "",
  enabled: true,
  builtin: true,
};

export const STARTER_SKILLS: Skill[] = [
  { id: "builtin:web-research", name: "Web Research", icon: "", accent: "#00e0ff", instructions: "Search the web for primary, current sources. Prefer official docs and firsthand reports over summaries.", tools: [{ kind: "builtin", name: "WebSearch" }], builtin: true },
  { id: "builtin:cite-sources", name: "Cite Sources", icon: "", accent: "#00e0ff", instructions: "Back every non-obvious claim with a citation. Use [n] markers and list sources at the end.", tools: [], builtin: true },
  { id: "builtin:code-reviewer", name: "Code Reviewer", icon: "", accent: "#39ff88", instructions: "Review code for correctness, edge cases, and security. Report only high-confidence issues, most important first.", tools: [{ kind: "builtin", name: "Read" }, { kind: "builtin", name: "Grep" }, { kind: "builtin", name: "Glob" }], builtin: true },
  { id: "builtin:summarizer", name: "Summarizer", icon: "", accent: "#b14cff", instructions: "Produce tight, faithful summaries. Lead with the conclusion, then the few facts that support it. No filler.", tools: [], builtin: true },
  { id: "builtin:data-analyst", name: "Data Analyst", icon: "", accent: "#e6ff3a", instructions: "Reason quantitatively. Show the steps, state assumptions explicitly, and sanity-check results.", tools: [{ kind: "builtin", name: "Bash" }, { kind: "builtin", name: "Read" }], builtin: true },
  { id: "builtin:note-taker", name: "Note-Taker", icon: "", accent: "#39ff88", instructions: "Capture decisions, action items, and open questions as clean structured notes.", tools: [], builtin: true },
];
