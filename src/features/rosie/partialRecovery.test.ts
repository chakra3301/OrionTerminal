import { beforeEach, expect, it, vi } from "vitest";
import type { ChatRow, OrionRunCheckpoint } from "@/lib/db";
import { useRosie } from "./rosieStore";
import { listRecentTasks } from "./taskPresentation";

const fixture = vi.hoisted(() => ({
  chat: undefined as ChatRow | undefined,
  receipt: undefined as OrionRunCheckpoint | undefined,
}));

vi.mock("@/lib/db", () => ({
  getChatById: async () => fixture.chat,
  upsertChat: async (row: ChatRow) => { fixture.chat = row; },
  getOrionRunCheckpoint: async () => fixture.receipt,
  setAppState: async () => {},
  listAllChats: async () => [fixture.chat],
}));
vi.mock("./wikiTopics", () => ({ recordWikiChat: async () => {} }));
vi.mock("./focusedTasks", () => ({ listFocusedTasks: async () => [], taskTime: () => 1 }));

beforeEach(() => {
  fixture.chat = {
    id: "parent", origin: "rosie", title: "Test", created_at: 1, updated_at: 2, total_cost_usd: 0,
    messages_json: JSON.stringify([
      { id: "question", role: "user", content: "Inspect this" },
      { id: "answer", role: "assistant", content: "", pending: true },
    ]),
  } as ChatRow;
  useRosie.getState().newConversation();
});

it.each([0, 1])("recovers the terminal marker before the last UI event (partial %i)", async partial => {
  fixture.receipt = {
    turn_id: "answer", state: "completed", tools_finished: 4, tool_in_flight: null, can_resume: 0,
    answer: "The model says everything passed.", partial,
  };
  expect(await useRosie.getState().loadThread("parent")).toBe(true);
  const current = useRosie.getState();
  expect(current.resumableTurnId).toBeNull();
  expect(current.messages.at(-1)).toMatchObject({ partial: !!partial, pending: false, content: fixture.receipt.answer });
  const reopened = await listRecentTasks("different", []);
  expect(reopened).toContainEqual(expect.objectContaining({ id: "answer", state: partial ? "partial" : "done" }));
});
