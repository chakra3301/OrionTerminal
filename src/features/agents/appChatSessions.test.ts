import { describe, expect, it, vi } from "vitest";
import { forkAppChat, restoreAppRun } from "./appChatSessions";
import { useAppChat, type AppChatThread } from "@/store/appChatStore";
import { upsertChat, type OrionRunCheckpoint } from "@/lib/db";

vi.mock("@/lib/db", () => ({ upsertChat: vi.fn() }));

const thread: AppChatThread = {
  threadId: "chat", title: "Working", error: null, sessionId: "external",
  totalCostUsd: 0, running: false, pendingAssistantId: null, activeStreamId: null,
  createdAt: 1, updatedAt: 2,
  messages: [
    { id: "turn", role: "user", content: "Update the design" },
    { id: "reply", role: "assistant", content: "Partial commands", pending: true },
  ],
};

const checkpoint: OrionRunCheckpoint = {
  turn_id: "turn", state: "running", tool_in_flight: "the previous Claude run", tools_finished: 0, answer: "",
};

describe("app chat recovery", () => {
  it("branches a completed reply without copying run ownership or later messages", async () => {
    const source = { ...thread, messages: [
      { ...thread.messages[0]!, recoveryGeneration: '{"kind":"html"}' },
      { ...thread.messages[1]!, pending: false, content: "Saved design", checkpointTurnId: "turn" },
      { id: "later", role: "user" as const, content: "A later request" },
    ] };
    useAppChat.getState().restoreThread("xdesign", source);
    await forkAppChat("xdesign", "reply");
    const branch = useAppChat.getState().threads.xdesign;
    expect(branch.threadId).not.toBe(source.threadId);
    expect(branch.sessionId).toBeNull();
    expect(branch.messages).toEqual([
      { id: expect.any(String), role: "user", content: "Update the design" },
      { id: expect.any(String), role: "assistant", content: "Saved design" },
    ]);
    expect(branch.messages[0]?.id).not.toBe("turn");
    expect(vi.mocked(upsertChat)).toHaveBeenLastCalledWith(expect.objectContaining({ id: branch.threadId, origin: "xdesign" }), true);
  });
  it("drops a partial reply and its unconfirmed connector session", () => {
    const restored = restoreAppRun("xdesign", thread, checkpoint);
    expect(restored.messages).toEqual([thread.messages[0]]);
    expect(restored.sessionId).toBeNull();
    expect(restored.error).toContain("Check the outcome of the previous Claude run");
  });

  it("restores a confirmed reply only once and prompts a canvas check", () => {
    const completed = { ...checkpoint, state: "completed" as const, tool_in_flight: null, answer: "Done" };
    const restored = restoreAppRun("xdesign", thread, completed);
    expect(restored.messages.at(-1)).toMatchObject({ role: "assistant", content: "Done", checkpointTurnId: "turn" });
    expect(restored.error).toContain("Check the canvas");
    expect(restoreAppRun("xdesign", restored, completed).messages).toEqual(restored.messages);
  });

  it("matches the original checkpoint after an applied steering instruction", () => {
    const steering = { id: "instruction", role: "user" as const, content: "Use short titles", steering: true as const };
    const saved = { ...checkpoint, tool_in_flight: null, can_resume: 1 };
    const conversation = { ...thread, messages: [thread.messages[0]!, steering, thread.messages[1]!] };
    const restored = restoreAppRun("archives", conversation, saved);
    expect(restored.resumableTurnId).toBe("turn");
    expect(restored.messages.at(-1)).toEqual(steering);
  });

  it("offers to resume the original turn only when its next step is confirmed", () => {
    const saved = { ...checkpoint, tool_in_flight: null, can_resume: 1 };
    const prompt = { ...thread.messages[0]!, recoveryCanvas: '["project","page"]' };
    const conversation = { ...thread, messages: [prompt, thread.messages[1]!] };
    const restored = restoreAppRun("xdesign", conversation, saved);
    expect(restored.resumableTurnId).toBe(prompt.id);
    expect(restored.messages).toEqual([prompt]);
    expect(restoreAppRun("xdesign", conversation, { ...saved, turn_id: "older" }).resumableTurnId).toBeUndefined();
    expect(restoreAppRun("xdesign", conversation, { ...saved, tool_in_flight: "Add rectangle" }).resumableTurnId).toBeUndefined();
  });

  it("preserves a confirmed generated artifact for placement after restart", () => {
    const recoveryGeneration = JSON.stringify({ kind: "svg" });
    const prompt = { ...thread.messages[0]!, recoveryCanvas: '["project","page"]', recoveryGeneration };
    const saved = { ...checkpoint, state: "completed" as const, tool_in_flight: null, answer: "<svg></svg>" };
    const restored = restoreAppRun("xdesign", { ...thread, messages: [prompt, thread.messages[1]!] }, saved);
    expect(restored.error).toBeNull();
    expect(restored.messages).toEqual([
      prompt,
      { id: "recovered-turn", role: "assistant", content: saved.answer, checkpointTurnId: prompt.id },
    ]);
  });

  it("offers the exact Codex session in Archives after a clean checkpoint", () => {
    const saved = { ...checkpoint, tool_in_flight: null, can_resume: 0, resume_connector: "codex_cli" as const };
    expect(restoreAppRun("archives", thread, saved).resumableTurnId).toBe("turn");
    expect(restoreAppRun("archives", thread, { ...saved, tool_in_flight: "an unconfirmed note edit" }).resumableTurnId).toBeUndefined();
    expect(restoreAppRun("xdesign", thread, saved).resumableTurnId).toBeUndefined();
    const prompt = { ...thread.messages[0]!, recoveryCanvas: '["project","page"]' };
    const canvas = { ...thread, messages: [prompt, thread.messages[1]!] };
    expect(restoreAppRun("xdesign", canvas, saved).resumableTurnId).toBe("turn");
    const generation = { ...prompt, recoveryGeneration: '{"kind":"html"}' };
    expect(restoreAppRun("xdesign", { ...canvas, messages: [generation] }, saved).resumableTurnId).toBeUndefined();
  });
});
