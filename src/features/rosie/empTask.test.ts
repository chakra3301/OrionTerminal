import { describe, expect, it, vi } from "vitest";
import type { LocalServiceApi } from "../../../integrations/emp/transport";
import { followEmpTask, openEmpTasks, restoreEmpTask, type EmpTask } from "./empTask";
import { empTaskIntent } from "./empTaskIntent";

type Request = { id: number; method: string; params: Record<string, unknown> | null };
const task: EmpTask & { threadId: string } = {
  id: "delegation", threadId: "emp-thread", state: "running", turn: 1,
  request: { agent: "Writer", project: "Alpha", brief: "Write the project brief." },
};
const ownPrompt = { kind: "user", text: "Write the project brief.\n\nRosie task reference delegation/1." };
const live = { threadId: task.threadId, status: "running", owner: "driver", queued: [] };
const page = (...items: unknown[]) => ({ items, total: items.length, offset: 0 });

function fixture(answer: (request: Request) => unknown) {
  let receive: (message: unknown) => void;
  const requests: Request[] = [];
  const api: LocalServiceApi = {
    open: async () => "scope",
    send: async (_channel, payload) => {
      const request = payload as Request;
      requests.push(request);
      receive({ id: request.id, result: answer(request) });
    },
    close: vi.fn(async () => {}),
    onMessage: (_channel, callback) => { receive = callback; return () => {}; },
    onClose: () => () => {},
  };
  return { api, requests };
}

describe("EMP delegation", () => {
  it("reads direct EMP conversations and matches each to its live status and project", async () => {
    const { api, requests } = fixture(({ method }) => {
      if (method === "projects.list") return [{ id: "alpha", name: "Alpha" }];
      if (method === "threads.live") return [{ threadId: "recent", status: "needs-input" }];
      return page({ id: "recent", title: "Current work", status: "running", projectId: "alpha", updatedAt: 42 },
        { id: "lost", title: "Closed", status: "running", updatedAt: 40 });
    });
    const client = await openEmpTasks(api);
    try {
      await expect(client.recent()).resolves.toMatchObject([
        { source: "emp", id: "recent", target: "Current work", project: "Alpha", state: "needs-input" },
        { source: "emp", id: "lost", state: "paused" },
      ]);
      expect(requests.map(request => request.method)).toEqual(["threads.list", "threads.live", "projects.list"]);
    } finally { client.close(); }
  });
  it("requires an explicit delegation with a named EMP agent and project", () => {
    expect(empTaskIntent('/emp "Writer" in "Alpha": Write the project brief.')).toEqual(task.request);
    expect(empTaskIntent('Please delegate to EMP “Writer” in “Alpha”: Write the project brief.')).toEqual(task.request);
    expect(empTaskIntent("/emp Writer: do something")).toBe("invalid");
    expect(empTaskIntent("Can EMP help write a brief?")).toBeNull();
  });

  it("starts in the selected project directory using the existing EMP profile", async () => {
    const { api, requests } = fixture(({ method }) => {
      if (method === "agents.list") return [{ id: "agent-1", name: "Writer", harness: "codex", coordinator: false }];
      if (method === "projects.list") return [{ id: "project-1", name: "Alpha", rootPath: "/tmp/alpha" }];
      return { id: task.threadId, title: "Project brief" };
    });
    const client = await openEmpTasks(api);
    try {
      const target = await client.resolve(task.request);
      await expect(client.start(task, target)).resolves.toMatchObject({ id: task.threadId });
      expect(requests.at(-1)).toMatchObject({
        method: "threads.start",
        params: { agentId: "agent-1", projectId: "project-1", cwd: "/tmp/alpha", text: ownPrompt.text },
      });
      expect(requests.at(-1)?.params).not.toHaveProperty("model");
    } finally { client.close(); }
    expect(api.close).toHaveBeenCalledWith("scope");
  });

  it("rejects ambiguous profiles before any write", async () => {
    const { api, requests } = fixture(({ method }) => method === "projects.list" ? [] : [
      { id: "agent-1", name: "Writer", harness: "codex", coordinator: false },
      { id: "agent-2", name: "writer", harness: "claude", coordinator: false },
    ]);
    const client = await openEmpTasks(api);
    try {
      await expect(client.resolve(task.request)).rejects.toThrow("More than one");
      expect(requests.map(request => request.method)).toEqual(["agents.list", "projects.list"]);
    } finally { client.close(); }
  });

  it("verifies an interruption and resumes the same conversation", async () => {
    let stopped = false;
    const { api, requests } = fixture(({ method }) => {
      if (method === "threads.live") return [{ ...live, status: stopped ? "idle" : "running" }];
      if (method === "threads.interrupt") { stopped = true; return live; }
      if (method === "threads.transcript") return page(ownPrompt);
      return live;
    });
    const client = await openEmpTasks(api);
    const update = vi.fn(async (_patch: Partial<EmpTask>) => {});
    try {
      await followEmpTask(client, task, () => true, update, async () => {});
      expect(update.mock.calls.map(([patch]) => patch.state)).toEqual(["stopping", "stopped"]);
      expect(update.mock.calls[1]?.[0]).toMatchObject({ canResume: true });
      await client.resume({ ...task, turn: 2 });
      expect(requests.filter(request => request.method === "threads.interrupt")).toHaveLength(1);
      expect(requests.at(-1)).toMatchObject({ method: "threads.send", params: {
        threadId: task.threadId, text: expect.stringContaining("delegation/2."),
      } });
    } finally { client.close(); }
  });

  it("leaves queued user work intact and ignores unrelated live sessions", async () => {
    const { api, requests } = fixture(({ method }) => method === "threads.live"
      ? [{ ...live, threadId: "unrelated" }, { ...live, queued: ["User follow-up"] }]
      : page(ownPrompt));
    const client = await openEmpTasks(api);
    const update = vi.fn(async () => {});
    try {
      await followEmpTask(client, task, () => true, update, async () => {});
      expect(update).toHaveBeenCalledWith({ state: "taken-over", canResume: false });
      expect(requests.every(request => ["threads.live", "threads.transcript"].includes(request.method))).toBe(true);
      expect(requests.filter(request => request.params).every(request => request.params?.threadId === task.threadId)).toBe(true);
    } finally { client.close(); }
  });

  it("recovers a tracked chat without replaying and returns only the active turn's assistant text", async () => {
    const oldReply = { kind: "assistant", text: "Previous reply" };
    const result = page(oldReply, ownPrompt, { kind: "thinking", text: "private thought" }, { kind: "assistant", text: "Current reply" });
    const { api, requests } = fixture(({ method }) => method === "threads.live" ? [] : result);
    expect(restoreEmpTask(task)).toMatchObject({ state: "disconnected", threadId: task.threadId });
    expect(restoreEmpTask({ ...task, state: "starting", threadId: undefined }).state).toBe("unlinked");
    const client = await openEmpTasks(api);
    const update = vi.fn(async () => {});
    try {
      await followEmpTask(client, task, () => false, update, async () => {});
      expect(update).toHaveBeenCalledWith({ state: "done", canResume: false, result: "Current reply" });
      expect(requests.map(request => request.method)).toEqual(["threads.live", "threads.transcript", "threads.transcript"]);
    } finally { client.close(); }
  });
});
