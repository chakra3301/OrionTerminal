import { expect, it, vi } from "vitest";
import type { LocalServiceEvent } from "@/plugins/localServiceSession";
import type { RosieMessage } from "./rosieStore";

const fixture = vi.hoisted(() => ({
  row: undefined as { id: string; messages_json: string } | undefined,
  connect: vi.fn(),
  send: vi.fn(),
  close: vi.fn(async () => {}),
  genericSend: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  getChatById: async () => fixture.row,
  upsertChat: async (row: NonNullable<typeof fixture.row>) => { fixture.row = row; },
  listAllChats: async () => [],
  deleteAppState: vi.fn(),
  setAppState: vi.fn(async () => {}),
}));
vi.mock("@/store/modelPrefsStore", () => ({ useModelPrefs: { getState: () => ({ modelFor: () => "unused" }) } }));
vi.mock("@/features/agents/dispatchSend", () => ({ dispatchSend: fixture.genericSend, dispatchCancel: vi.fn(), toRuntimeHistory: vi.fn() }));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: (id: string) => id === "emp" } }));
vi.mock("@/lib/ipc", () => ({
  ipc: {
    pluginLocalServiceOpen: fixture.connect,
    pluginLocalServiceSend: fixture.send,
    pluginLocalServiceClose: fixture.close,
    readDirTree: async () => ({ is_dir: true }),
  },
}));

import { useRosie } from "./rosieStore";

it("starts and owns the task through Rosie, persists its chat, and resumes after reload", async () => {
  const threadId = "original-emp-conversation";
  const transcript: Array<{ kind: "user" | "assistant"; text: string }> = [];
  const methods: string[] = [];
  let phase: "running" | "idle" = "running";
  let receive: (event: LocalServiceEvent) => void;
  fixture.connect.mockImplementation(async (_plugin, _service, callback) => {
    receive = callback;
    return "channel";
  });
  fixture.send.mockImplementation(async (plugin, channel, call) => {
    expect(plugin).toBe("com.orion.emp");
    methods.push(call.method);
    let result: unknown;
    const live = () => ({ threadId, status: phase, owner: "driver", queued: [] });
    switch (call.method) {
      case "agents.list": result = [{ name: "Writer", id: "agent", harness: "codex", coordinator: false }]; break;
      case "projects.list": result = [{ name: "Studio", id: "project", rootPath: "/tmp/studio" }]; break;
      case "threads.start":
        transcript.push({ kind: "user", text: call.params.text });
        result = { id: threadId, title: "Draft the brief" };
        break;
      case "threads.live": result = [live()]; break;
      case "threads.transcript":
        const { offset = 0, limit } = call.params;
        result = { items: transcript.slice(offset, offset + limit), total: transcript.length, offset };
        break;
      case "threads.interrupt":
        expect(call.params.threadId).toBe(threadId);
        phase = "idle";
        result = live();
        break;
      case "threads.send":
        expect(call.params.threadId).toBe(threadId);
        transcript.push({ kind: "user", text: call.params.text }, { kind: "assistant", text: "The finished brief." });
        result = live();
        break;
      default: throw new Error(`Unexpected RPC ${call.method}`);
    }
    receive({ channel, type: "message", message: { id: call.id, result } });
  });

  const task = () => useRosie.getState().messages.at(-1)?.empTask;
  const start = useRosie.getState().send('/emp "Writer" in "Studio": Draft the brief');
  await vi.waitFor(() => expect(task()?.threadId).toBe(threadId));
  useRosie.getState().cancel();
  await start;
  expect(task()).toMatchObject({ state: "stopped", canResume: true });
  const saved = fixture.row!;
  expect((JSON.parse(saved.messages_json) as RosieMessage[]).at(-1)?.empTask?.threadId).toBe(threadId);
  useRosie.getState().newConversation();
  await useRosie.getState().loadThread(saved.id);
  expect(task()?.state).toBe("stopped");
  await useRosie.getState().actOnEmpTask(task()!.id, "resume");
  expect(task()).toMatchObject({ threadId, state: "done", result: "The finished brief." });
  expect(methods.filter(method => method === "threads.start")).toHaveLength(1);
  expect(fixture.genericSend).not.toHaveBeenCalled();
}, 10_000);
