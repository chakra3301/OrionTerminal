import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/ipc", () => ({
  ipc: {
    claudeSend: vi.fn().mockResolvedValue(undefined),
    runtimeSend: vi.fn().mockResolvedValue(undefined),
    runtimeResume: vi.fn().mockResolvedValue(undefined),
    claudeCancel: vi.fn().mockResolvedValue(undefined),
    runtimeCancel: vi.fn().mockResolvedValue(undefined),
    cliSend: vi.fn().mockResolvedValue(undefined),
    cliCancel: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("@/lib/db", () => ({ getAppState: vi.fn(async () => null), setAppState: vi.fn(async () => {}), readMemoryNotes: vi.fn(async () => []) }));

import { ipc } from "@/lib/ipc";
import { getAppState, setAppState } from "@/lib/db";
import { inspectMemory } from "@/features/memory/sharedMemory";
import { dispatchSend, dispatchResolved, dispatchCancel, dispatchOrionResume, providerSessionIdentity, recordDispatchedSession } from "./dispatchSend";
import { providerModelValue } from "./modelSelection";
import { rememberSessionOwner } from "./sessionOwnership";
import { useProvidersStore } from "@/store/providersStore";
import { BUILTIN_PROVIDER, CODEX_CLI_PROVIDER, GEMINI_CLI_PROVIDER } from "./seedData";
import { useAgentsStore } from "@/store/agentsStore";
import { useSkillsStore } from "@/store/skillsStore";
import type { Agent, Provider, Skill } from "./agentTypes";

const openai: Provider = {
  id: "p1",
  name: "OpenAI",
  kind: "openai",
  baseUrl: "https://api.openai.com/v1",
  models: [{ id: "gpt-4o", label: "GPT-4o" }],
  keyRef: "p1",
  enabled: true,
  builtin: false,
};

beforeEach(async () => {
  vi.clearAllMocks();
  useProvidersStore.setState({
    providers: [BUILTIN_PROVIDER, openai, CODEX_CLI_PROVIDER, GEMINI_CLI_PROVIDER],
    loaded: true,
  });
  await rememberSessionOwner("sess", providerSessionIdentity(BUILTIN_PROVIDER));
  await rememberSessionOwner("t1", providerSessionIdentity(CODEX_CLI_PROVIDER));
});

describe("dispatchSend routing", () => {
  it("learns only original chat text and applies it through the normal connector on a later turn", async () => {
    let localMemory: unknown = null;
    vi.mocked(getAppState).mockImplementation(async key => key === "rosie.sharedMemory" ? localMemory as never : null);
    vi.mocked(setAppState).mockImplementation(async (key, value) => { if (key === "rosie.sharedMemory") localMemory = value; });
    try {
      const text = "I prefer short answers.";
      const pasted = "From now on, use slow fades for transitions.";
      const chat = { chatId: "auto-learning", value: "claude-opus-4-8", memory: { app: "rosie" as const, text } };
      await dispatchSend({ ...chat, prompt: pasted, history: [{ role: "user", content: pasted }] });
      expect(await inspectMemory()).toEqual([]);
      await dispatchSend({ ...chat, prompt: `${pasted}\n\n${text}`, learnFrom: text, history: [{ role: "user", content: text }] });
      expect(await inspectMemory()).toMatchObject([{ label: "Response length", source: { text: "short answers" } }]);
      await dispatchSend({ ...chat, chatId: "auto-learning-new-chat", prompt: "How does it work?", history: [] });
      expect(vi.mocked(ipc.claudeSend).mock.lastCall?.[6]).toContain("short answers");
      expect(vi.mocked(ipc.claudeSend).mock.lastCall?.[6]).not.toContain("slow fades");
    } finally {
      vi.mocked(getAppState).mockImplementation(async () => null);
      vi.mocked(setAppState).mockImplementation(async () => {});
    }
  });
  it("uses only the current memory packet across CLI turns, keeping it outside the visible history", async () => {
    const selection = {
      chatId: "memory-cli", value: "claude-opus-4-8", prompt: "Observatory fades", sessionId: "sess",
      history: [{ role: "assistant", content: "Saved conversation" }] as const,
      memory: { app: "rosie" as const, text: "Observatory fades" },
    };
    const record = { id: "memory", label: "Observatory fades", scope: "studio", createdAt: 1, updatedAt: 1, revision: 1,
      source: { kind: "user", text: "Make the observatory cue pale ivory." } };
    vi.mocked(getAppState).mockResolvedValueOnce({ version: 1, records: [record] });
    await dispatchSend({ ...selection, history: [...selection.history] });
    const first = vi.mocked(ipc.claudeSend).mock.calls[0]!;
    expect(first[3]).toBeNull();
    expect(first[1]).toContain("Saved conversation");
    expect(first[1]).not.toContain("pale ivory");
    expect(first[6]).toContain("pale ivory");
    recordDispatchedSession(selection.chatId, "private-session");
    vi.mocked(getAppState).mockResolvedValueOnce({ version: 1, records: [] });
    await dispatchSend({ ...selection, history: [...selection.history], sessionId: "private-session" });
    const next = vi.mocked(ipc.claudeSend).mock.calls[1]!;
    expect(next[3]).toBeNull();
    expect(next[6]).toContain("\n[]");
    expect(next[6]).not.toContain("pale ivory");
  });
  it("carries reviewed HTTP recipient binding without granting tools", async () => {
    const identity = providerSessionIdentity(openai);
    await dispatchResolved("reviewed-http", { model: "provider:p1/gpt-4o", actionModel: null, systemAppend: "analysis", allowedTools: [] }, "reviewed payload", [], { reviewedProviderIdentity: identity });
    expect(ipc.runtimeSend).toHaveBeenCalledWith("reviewed-http", "p1", "gpt-4o", "analysis", [{ role: "user", content: "reviewed payload" }], [], identity);
  });
  it("forwards empty CLI grants and starts restricted Codex turns fresh with history", async () => {
    await dispatchResolved("restricted-codex", { model: "gpt-5.6-sol", actionModel: null, systemAppend: null, allowedTools: [] },
      "continue", [{ role: "assistant", content: "saved restricted context" }], { sessionId: "t1" });
    const args = vi.mocked(ipc.cliSend).mock.calls[0]!;
    expect(args[4]).toBeNull();
    expect(args[8]).toEqual([]);
    expect(args[2]).toContain("saved restricted context");
  });

  it.each([
    [CODEX_CLI_PROVIDER, "gpt-6.3-astra", "/test/composite.png"],
    [GEMINI_CLI_PROVIDER, "gemini-4-neon", null],
  ] as const)("sends a fresh Photo request to %s without granting tools", async (provider, model, imagePath) => {
    const chatId = "xdesign-photo";
    await dispatchSend({
      chatId,
      value: providerModelValue(provider.id, model),
      prompt: "Current Photo document: fixture",
      history: [],
      sessionId: null,
      imagePath,
      extra: { toolScope: [], systemAppend: "Photo catalog" },
    });
    expect(ipc.cliSend).toHaveBeenCalledWith(provider.kind, chatId, "Current Photo document: fixture",
      null, null, model, "Photo catalog", imagePath, []);
    expect(ipc.runtimeSend).not.toHaveBeenCalled();
    expect(ipc.claudeSend).not.toHaveBeenCalled();
  });

  it("forwards narrow Gemini tool grants instead of losing them at IPC", async () => {
    await dispatchResolved("restricted-gemini", { model: "gemini-2.5-pro", actionModel: null, systemAppend: null, allowedTools: ["Read"] }, "read", [], {});
    expect(vi.mocked(ipc.cliSend).mock.calls[0]![8]).toEqual(["Read"]);
  });

  it("drops unknown restored sessions while retaining prior text context", async () => {
    await dispatchSend({ chatId: "restored", value: "gpt-5.6-sol", prompt: "continue", history: [{ role: "assistant", content: "saved context" }], sessionId: "unbound-legacy-session" });
    const args = vi.mocked(ipc.cliSend).mock.calls[0]!;
    expect(args[4]).toBeNull();
    expect(args[2]).toContain("saved context");
  });

  it("cancels before the ownership lookup completes without launching an orphan", async () => {
    await rememberSessionOwner("cancel-pending-session", providerSessionIdentity(CODEX_CLI_PROVIDER));
    const pending = dispatchSend({ chatId: "cancel-pending-lookup", value: "gpt-5.6-sol", prompt: "continue", history: [], sessionId: "cancel-pending-session" });
    const rejected = expect(pending).rejects.toThrow("Cancelled before connector start");
    useProvidersStore.setState({ providers: [] });
    await dispatchCancel("cancel-pending-lookup", "gpt-5.6-sol");
    await rejected;
    expect(ipc.cliSend).not.toHaveBeenCalled();
    expect(ipc.cliCancel).toHaveBeenCalledWith("cancel-pending-lookup");
  });

  it("invalidates ownership when a provider's credential reference changes", async () => {
    useProvidersStore.setState({ providers: [{ ...CODEX_CLI_PROVIDER, keyRef: "different-account" }] });
    await dispatchSend({ chatId: "changed-credential", value: "gpt-5.6-sol", prompt: "continue", history: [], sessionId: "t1" });
    expect(vi.mocked(ipc.cliSend).mock.calls[0]![4]).toBeNull();
  });
  it("a Claude model calls claudeSend with byte-identical args and never runtimeSend", async () => {
    await dispatchSend({
      chatId: "c1",
      value: "claude-opus-4-8",
      prompt: "PROMPT",
      history: [{ role: "user", content: "hi" }],
      projectRoot: "/proj",
      sessionId: "sess",
      imagePath: "/snap.png",
    });
    expect(ipc.claudeSend).toHaveBeenCalledTimes(1);
    expect(ipc.claudeSend).toHaveBeenCalledWith(
      "c1",
      "PROMPT",
      "/proj",
      "sess",
      "/snap.png",
      "claude-opus-4-8",
      null,
      null,
    );
    expect(ipc.runtimeSend).not.toHaveBeenCalled();
  });

  it("a provider model calls runtimeSend with mapped args and never claudeSend", async () => {
    await dispatchSend({
      chatId: "c2",
      value: "gpt-4o",
      prompt: "PROMPT",
      history: [{ role: "user", content: "hi" }],
    });
    expect(ipc.runtimeSend).toHaveBeenCalledTimes(1);
    expect(ipc.runtimeSend).toHaveBeenCalledWith(
      "c2",
      "p1",
      "gpt-4o",
      "",
      [{ role: "user", content: "PROMPT" }],
      ["mcp__orion"],
    );
    expect(ipc.claudeSend).not.toHaveBeenCalled();
  });

  it("revalidates saved Orion context for the native resume without building a second prompt", async () => {
    const value = "provider:p1/gpt-4o";
    const extra = { allowedTools: ["mcp__orion__orion_read_file"], systemAppend: "Project rules" };
    const memory = { app: "orion" as const, text: "workspace\nFind the file" };
    const freshPreamble = "Orion agent instructions";
    const input = { chatId: "recover", value, extra, memory, freshPreamble };
    await dispatchSend({ ...input, history: [], prompt: "Find the file", checkpoint: async () => "turn" });
    const original = vi.mocked(ipc.runtimeSend).mock.lastCall!;
    expect(original.slice(7)).toEqual(["turn", freshPreamble]);
    await dispatchOrionResume({
      ...input, turnId: "turn", projectId: "project", projectRoot: "/workspace", onReady: vi.fn(),
    });
    expect(ipc.runtimeResume).toHaveBeenCalledWith({
      chatId: "recover", turnId: "turn", projectId: "project", projectRoot: "/workspace",
      providerId: "p1", model: "gpt-4o", system: original[3], allowedTools: original[5], recoveryPreamble: freshPreamble,
    });
    expect(ipc.runtimeSend).toHaveBeenCalledTimes(1);
  });

  it("cancel routes to the owning engine", async () => {
    await dispatchCancel("c1", "claude-opus-4-8");
    expect(ipc.claudeCancel).toHaveBeenCalledWith("c1");
    await dispatchCancel("c2", "gpt-4o");
    expect(ipc.runtimeCancel).toHaveBeenCalledWith("c2");
  });
});

describe("FX specialist tool scope", () => {
  const read = "mcp__orion__orion_fx_get_scene";
  const write = "mcp__orion__orion_fx_set_scene";
  const agent: Agent = {
    id: "fx-test", name: "FX", role: "FX editor", accent: "", avatarAssetId: null, avatarUrl: null,
    brainModel: "gpt-5.6-sol", actionModel: "", skillIds: ["fx-test"],
  };

  it.each([
    { grants: [{ kind: "builtin", name: "orion_fx_get_scene" }, { kind: "builtin", name: "Bash" }], expected: [read] },
    { grants: [{ kind: "mcp", server: "orion" }, { kind: "mcp", server: "other" }], expected: [read, write] },
    { grants: [{ kind: "builtin", name: "Bash" }], expected: [] },
  ] as Array<{ grants: Skill["tools"]; expected: string[] }>)(
    "restricts the task to the intersection of scene tools and selected agent grants",
    async ({ grants, expected }) => {
      const previousAgents = useAgentsStore.getState().agents;
      const previousSkills = useSkillsStore.getState().skills;
      const skill: Skill = { id: "fx-test", name: "FX", icon: "", accent: "", instructions: "Use FX.", tools: grants, builtin: false };
      useAgentsStore.setState({ agents: new Map([[agent.id, agent]]) });
      useSkillsStore.setState({ skills: new Map([[skill.id, skill]]) });
      try {
        const sending = dispatchSend({
          chatId: "scoped-fx", value: "agent:fx-test", prompt: "Edit this scene", history: [],
          extra: { toolScope: [read, write] },
        });
        if (expected.length) {
          await sending;
          expect(vi.mocked(ipc.cliSend).mock.calls[0]?.[8]).toEqual(expected);
        } else {
          await expect(sending).rejects.toThrow("no tools for this task");
          expect(ipc.cliSend).not.toHaveBeenCalled();
        }
      } finally {
        useAgentsStore.setState({ agents: previousAgents });
        useSkillsStore.setState({ skills: previousSkills });
      }
    },
  );
});

it("intersects coding aliases with agent and app grants without enabling unrestricted tools", async () => {
  const read = "mcp__orion__orion_code_read_file";
  const check = "mcp__orion__orion_code_check";
  await dispatchSend({
    chatId: "scoped-code", value: "gpt-5.6-sol", prompt: "Read this project", history: [],
    extra: {
      toolScope: [read, check],
      toolAliases: { [read]: ["Read"], [check]: ["Bash"] },
      appGrants: ["Read"],
    },
  });
  expect(vi.mocked(ipc.cliSend).mock.calls[0]?.[8]).toEqual([read]);
});

describe("dispatchSend CLI routing (Phase 2c)", () => {
  it.each([
    [CODEX_CLI_PROVIDER, "gpt-6.3-astra", "openai"],
    [GEMINI_CLI_PROVIDER, "gemini-4-neon", "google"],
  ] as const)("sends the selected ID through the chosen CLI or API connection ($1)", async (cli, model, kind) => {
    const api: Provider = { ...openai, kind, baseUrl: kind === "google" ? "https://generativelanguage.googleapis.com/v1beta" : openai.baseUrl,
      models: [{ id: model, label: model }] };
    useProvidersStore.setState({ providers: [cli, api] });
    await dispatchSend({ chatId: "cli", value: providerModelValue(cli.id, model), prompt: "test", history: [] });
    expect(ipc.cliSend).toHaveBeenCalledWith(cli.kind, "cli", "test", null, null, model, "", null, null);
    expect(ipc.runtimeSend).not.toHaveBeenCalled();
    await dispatchSend({ chatId: "api", value: providerModelValue(api.id, model), prompt: "test", history: [] });
    expect(vi.mocked(ipc.runtimeSend).mock.calls[0]?.slice(0, 3)).toEqual(["api", api.id, model]);
    expect(ipc.cliSend).toHaveBeenCalledTimes(1);
    expect(ipc.claudeSend).not.toHaveBeenCalled();
  });
  it("a codex model routes to cliSend and never claudeSend/runtimeSend", async () => {
    await dispatchSend({
      chatId: "c3", value: "gpt-5.6-sol", prompt: "PROMPT",
      history: [], projectRoot: "/proj", sessionId: "t1",
    });
    expect(ipc.cliSend).toHaveBeenCalledTimes(1);
    expect(ipc.cliSend).toHaveBeenCalledWith(
      "codex_cli", "c3", "PROMPT", "/proj", "t1", "gpt-5.6-sol", "", null, null,
    );
    expect(ipc.claudeSend).not.toHaveBeenCalled();
    expect(ipc.runtimeSend).not.toHaveBeenCalled();
  });
  it("a gemini model routes to cliSend with the gemini_cli engine", async () => {
    await dispatchSend({ chatId: "c4", value: "gemini-2.5-pro", prompt: "P", history: [] });
    expect(ipc.cliSend).toHaveBeenCalledWith(
      "gemini_cli", "c4", "P", null, null, "gemini-2.5-pro", "", null, null,
    );
    expect(ipc.claudeSend).not.toHaveBeenCalled();
  });
  it("cancel routes a CLI selection to cliCancel", async () => {
    await dispatchCancel("c3", "gpt-5.6-sol");
    expect(ipc.cliCancel).toHaveBeenCalledWith("c3");
  });
  it("asks for an explicit model change when a chat still selects the retired Cursor provider", async () => {
    await expect(dispatchSend({
      chatId: "retired",
      value: "provider:builtin%3Acursor-sdk/composer-2.5",
      prompt: "Continue",
      history: [],
    })).rejects.toThrow(/unavailable/);
    expect(ipc.claudeSend).not.toHaveBeenCalled();
    expect(ipc.cliSend).not.toHaveBeenCalled();
    expect(ipc.runtimeSend).not.toHaveBeenCalled();
  });
});

describe("workflow dispatch identity", () => {
  const workflow = { id: "parent", chatId: "rosie" };
  it("carries one parent across native and CLI children without altering account checks or grants", async () => {
    const onReady = Object.assign(vi.fn(), { workflow, nativeAccount: "bound-account" });
    for (const value of ["gpt-4o", "claude-opus-4-8", "gpt-5.6-sol", "gemini-2.5-pro"]) {
      await dispatchSend({ chatId: "child-" + value, value, prompt: "P", history: [], extra: { toolScope: [] }, onReady });
    }
    expect(vi.mocked(ipc.runtimeSend).mock.calls[0]?.slice(5)).toEqual([[], undefined, undefined, undefined, workflow]);
    expect(vi.mocked(ipc.claudeSend).mock.calls[0]?.slice(7)).toEqual([[], undefined, undefined, "bound-account", workflow]);
    expect(ipc.cliSend).toHaveBeenCalledTimes(2);
    for (const call of vi.mocked(ipc.cliSend).mock.calls) {
      expect(call.slice(8)).toEqual([[], undefined, undefined, "bound-account", workflow]);
    }
    expect(onReady).toHaveBeenCalledTimes(4);
  });
  it("does not dispatch a cancelled preflight and distinguishes a rejected launch with no allowance", async () => {
    const args = { chatId: "child", value: "gpt-5.6-sol", prompt: "P", history: [] };
    const abort = Object.assign(() => { throw new Error("Cancelled"); }, { workflow });
    await expect(dispatchSend({ ...args, onReady: abort })).rejects.toThrow("Cancelled");
    expect(ipc.cliSend).not.toHaveBeenCalled();
    vi.mocked(ipc.cliSend).mockRejectedValueOnce("The shared workflow model allowance is exhausted.");
    await expect(dispatchSend({ ...args, onReady: Object.assign(() => {}, { workflow }) })).rejects.toMatchObject({ name: "PartialRun" });
    expect(ipc.cliSend).toHaveBeenCalledTimes(1);
  });
});
