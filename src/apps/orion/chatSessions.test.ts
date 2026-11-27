import { beforeEach, describe, expect, it, vi } from "vitest";
import { forkOrionChat, restoreRun } from "./chatSessions";
import { useChatStore, type Chat } from "@/store/chatStore";
import type { OrionRunCheckpoint } from "@/lib/db";

const upsertChat = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@/lib/db", () => ({ upsertChat, getOrionRunCheckpoint: vi.fn() }));

const saved: Chat = {
  id: "chat", projectId: "project", title: "Original", sessionId: "provider-session",
  totalCostUsd: 2, createdAt: 1, updatedAt: 2,
  messages: [
    { id: "turn", role: "user", blocks: [{ type: "text", text: "Update the file" }], createdAt: 1 },
    { id: "reply", role: "assistant", blocks: [{ type: "text", text: "Checking" }], createdAt: 2, pending: true },
  ],
};
const checkpoint: OrionRunCheckpoint = {
  turn_id: "turn", state: "running", tools_finished: 2, tool_in_flight: "orion_apply_edit", answer: "",
};

beforeEach(() => { upsertChat.mockClear(); useChatStore.getState().setActive(null); });

describe("Orion session recovery", () => {
  it("shows a tool with an uncertain outcome and drops the provider session after interruption", () => {
    const recovered = restoreRun(saved, checkpoint);
    expect(recovered.sessionId).toBeNull();
    expect(recovered.interrupted).toEqual({ toolsFinished: 2, toolInFlight: "orion_apply_edit" });
    expect(recovered.messages.at(-1)?.pending).toBe(false);
    expect(saved.messages.at(-1)?.pending).toBe(true);
  });

  it("offers the saved step after a stop, unless a tool may have started", () => {
    const stopped = { ...checkpoint, state: "cancelled" as const, tool_in_flight: null, can_resume: 1 };
    const recovered = restoreRun(saved, stopped);
    expect(recovered.interrupted?.resumeTurnId).toBe("turn");
    expect(recovered.messages.filter(message => message.role === "user")).toEqual([saved.messages[0]]);
    expect(restoreRun(saved, { ...stopped, tool_in_flight: "orion_apply_edit" }).interrupted?.resumeTurnId).toBeUndefined();
    expect(restoreRun(saved, { ...stopped, turn_id: "older-turn" }).interrupted?.resumeTurnId).toBeUndefined();
  });

  it("recovers a reply committed before the app saved its transcript", () => {
    const recovered = restoreRun(saved, { ...checkpoint, state: "completed", tool_in_flight: null, answer: "Done" });
    expect(recovered.interrupted).toBeUndefined();
    expect(recovered.messages.at(-1)).toMatchObject({
      pending: false, checkpointTurnId: "turn",
      blocks: [{ type: "text", text: "Done" }],
    });
  });

  it("branches from a historical reply with the same project and an independent conversation", async () => {
    const source = {
      ...restoreRun(saved, { ...checkpoint, state: "completed", answer: "Done" }),
      messages: [
        ...restoreRun(saved, { ...checkpoint, state: "completed", answer: "Done" }).messages,
        { ...saved.messages[0]!, id: "later" },
      ],
    };
    useChatStore.getState().setActive(source);
    await forkOrionChat("reply");
    const fork = useChatStore.getState().active!;
    expect(fork.id).not.toBe(source.id);
    expect(fork.projectId).toBe(source.projectId);
    expect(fork.sessionId).toBeNull();
    expect(fork.messages.map(message => message.id)).toEqual(["turn", "reply"]);
    expect(fork.messages.at(-1)?.checkpointTurnId).toBeUndefined();
    expect(upsertChat.mock.calls.map(([row]) => row.id)).toEqual([source.id, fork.id]);
  });
});
