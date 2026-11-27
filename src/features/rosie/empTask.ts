import type { LocalServiceEvent } from "@/plugins/localServiceSession";
import { openEmpTransport, type LocalServiceApi } from "../../../integrations/emp/transport";
import type { EmpTaskRequest } from "./empTaskIntent";

export const EMP_PLUGIN_ID = "com.orion.emp";
export const EMP_APP_ID = "emp";

export type EmpTaskState = "preparing" | "starting" | "running" | "needs-input" | "stopping" |
  "stopped" | "done" | "idle" | "failed" | "disconnected" | "unlinked" | "taken-over";

export type EmpTask = {
  id: string;
  request: EmpTaskRequest;
  state: EmpTaskState;
  threadId?: string;
  threadTitle?: string;
  turn: number;
  stopAcknowledged?: boolean;
  canResume?: boolean;
  result?: string;
};

export function restoreEmpTask(task: EmpTask): EmpTask {
  if (task.threadId && ["running", "stopping"].includes(task.state)) return { ...task, state: "disconnected" };
  if (task.state === "starting") return { ...task, state: "unlinked" };
  if (task.state === "preparing") return { ...task, state: "failed" };
  return task;
}

export function empTaskMessage(task: EmpTask): string {
  const messages: Record<EmpTaskState, string> = {
    preparing: "Connecting to EMP…",
    starting: "EMP is opening a chat with the selected agent…",
    running: "EMP is working in the linked chat.",
    "needs-input": "The agent is waiting for you. Open EMP to answer, then check progress here.",
    stopping: "Stop was requested. Waiting for EMP to settle…",
    stopped: "EMP is idle after Stop. Resume continues in the same chat.",
    done: "EMP finished. The latest reply is below.",
    idle: "EMP is idle. Its reply is not available yet. Check progress or open its chat.",
    failed: task.threadId ? "EMP reported a failure. Open the linked chat for details." : "The EMP task could not start.",
    disconnected: "Tracking was interrupted. Check progress to reconnect to the same EMP chat.",
    unlinked: "EMP did not confirm the new chat. Check EMP’s recent chats for your brief before sending it again.",
    "taken-over": "This EMP chat moved on to other work. Manage the latest turn in EMP.",
  };
  return messages[task.state];
}

type EmpAgent = { id: string; name: string; harness: string; coordinator: boolean };
type EmpProject = { id: string; name: string; rootPath: string };
type EmpThread = { id: string; title: string; cwd?: string | null };
type EmpSavedThread = EmpThread & { status: EmpLive["status"]; projectId: string | null; updatedAt: number };
type EmpLive = {
  threadId: string;
  status: "idle" | "running" | "needs-input" | "done" | "failed";
  owner: "none" | "driver" | "terminal";
  queued: string[];
};
export type EmpRecentThread = {
  source: "emp";
  id: string;
  chatId: string;
  app: "EMP";
  target: string;
  project?: string;
  state: Exclude<EmpLive["status"], "idle"> | "saved" | "paused";
  updatedAt: number;
};
type EmpItem = { kind: string; text?: string };
type Transcript = { items: EmpItem[]; total: number; offset: number };

type EmpMethods = {
  "agents.list": [null, EmpAgent[]];
  "projects.list": [null, EmpProject[]];
  "threads.start": [{ agentId: string; projectId: string; cwd: string; text: string }, EmpThread];
  "threads.list": [{ limit: number; topLevel: boolean }, { items: EmpSavedThread[] }];
  "threads.live": [null, EmpLive[]];
  "threads.interrupt": [{ threadId: string }, EmpLive];
  "threads.send": [{ threadId: string; text: string }, EmpLive];
  "threads.transcript": [{ threadId: string; offset?: number; limit: number }, Transcript];
};
type EmpCall = <K extends keyof EmpMethods>(method: K, params: EmpMethods[K][0], timeoutMs?: number) => Promise<EmpMethods[K][1]>;

export function empBrokerApi(broker: typeof import("@/lib/ipc").ipc): LocalServiceApi {
  const messages = new Set<(event: LocalServiceEvent) => void>();
  let earlyClose: LocalServiceEvent | undefined;
  return {
    open: service => broker.pluginLocalServiceOpen(EMP_PLUGIN_ID, service, event => {
      if (!messages.size && event.type === "closed") earlyClose = event;
      for (const listener of messages) listener(event);
    }),
    send: (channel, message) => broker.pluginLocalServiceSend(EMP_PLUGIN_ID, channel, message),
    close: channel => broker.pluginLocalServiceClose(EMP_PLUGIN_ID, channel),
    onMessage(channel, callback) {
      const listener = (event: LocalServiceEvent) => {
        if (event.channel === channel && event.type === "message") callback(event.message);
      };
      messages.add(listener);
      return () => { messages.delete(listener); };
    },
    onClose(channel, callback) {
      const listener = (event: LocalServiceEvent) => {
        if (event.channel === channel && event.type === "closed") callback(event.reason);
      };
      messages.add(listener);
      const closedEvent = earlyClose;
      if (closedEvent) queueMicrotask(() => listener(closedEvent));
      return () => { messages.delete(listener); };
    },
  };
}

async function connect(api: LocalServiceApi) {
  const transport = await openEmpTransport(api);
  let next = 0;
  let closed = false;
  const pending = new Map<number, {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }>();
  transport.onMessage(message => {
    if (!message || typeof message !== "object") return;
    const response = message as { id?: number; result?: unknown; error?: { message?: string } };
    if (typeof response.id !== "number") return;
    const entry = pending.get(response.id);
    if (!entry) return;
    pending.delete(response.id);
    clearTimeout(entry.timer);
    if (response.error) entry.reject(new Error(response.error.message || "EMP could not complete the request."));
    else entry.resolve(response.result);
  });
  transport.onClose(({ reason }) => {
    closed = true;
    for (const { timer, reject } of pending.values()) {
      clearTimeout(timer);
      reject(new Error(reason || "EMP disconnected."));
    }
    pending.clear();
  });
  const call: EmpCall = <K extends keyof EmpMethods>(method: K, params: EmpMethods[K][0], timeoutMs = 10_000) =>
    new Promise<EmpMethods[K][1]>((resolve, reject) => {
      if (closed) { reject(new Error("EMP disconnected.")); return; }
      const id = ++next;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error("EMP did not reply in time."));
      }, timeoutMs);
      pending.set(id, { resolve: value => resolve(value as EmpMethods[K][1]), reject, timer });
      try {
        transport.send({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  return { call, close: transport.close };
}

function named<T extends { name: string }>(entries: T[], name: string, kind: string): T {
  const matches = entries.filter(entry => entry.name.trim().toLowerCase() === name.toLowerCase());
  const labels = entries.slice(0, 8).map(entry => entry.name).join(", ");
  if (matches.length === 1) return matches[0]!;
  throw new Error(matches.length ? `More than one EMP ${kind} is named “${name}”. Give it a unique name in EMP.`
    : `No EMP ${kind} named “${name}”. ${labels ? `Available: ${labels}.` : `Set up a ${kind} in EMP first.`}`);
}

const CHAT_HARNESSES = new Set(["pi", "claude", "hermes", "codex", "antigravity"]);

function turnReference(task: Pick<EmpTask, "id" | "turn">): string {
  return `Rosie task reference ${task.id}/${task.turn}.`;
}

export async function openEmpTasks(api: LocalServiceApi) {
  const { call, close } = await connect(api);
  return {
    close,
    async recent(): Promise<EmpRecentThread[]> {
      const [{ items }, live, projects] = await Promise.all([
        call("threads.list", { limit: 40, topLevel: true }, 3000),
        call("threads.live", null, 3000), call("projects.list", null, 3000),
      ]);
      const liveById = new Map(live.map(thread => [thread.threadId, thread]));
      const projectsById = new Map(projects.map(project => [project.id, project.name]));
      return items.map(thread => {
        const current = liveById.get(thread.id);
        const state = current?.status ?? thread.status;
        return {
          source: "emp", id: thread.id, chatId: thread.id, app: "EMP",
          target: thread.title.trim() || "EMP conversation",
          project: thread.projectId ? projectsById.get(thread.projectId) : undefined,
          state: state === "idle" ? "saved" : !current && (state === "running" || state === "needs-input") ? "paused" : state,
          updatedAt: thread.updatedAt,
        };
      });
    },
    async resolve(request: EmpTaskRequest) {
      const [agents, projects] = await Promise.all([call("agents.list", null), call("projects.list", null)]);
      const available = agents.filter(agent => !agent.coordinator && CHAT_HARNESSES.has(agent.harness));
      const agent = named(available, request.agent, "chat agent");
      const project = named(projects, request.project, "project");
      return { agentId: agent.id, projectId: project.id, cwd: project.rootPath };
    },
    start(task: EmpTask, target: { agentId: string; projectId: string; cwd: string }, memory = "") {
      return call("threads.start", { ...target, text: [task.request.brief, memory, turnReference(task)].filter(Boolean).join("\n\n") }, 190_000);
    },
    async live(threadId: string) {
      return (await call("threads.live", null)).find(thread => thread.threadId === threadId);
    },
    async readTurn(task: EmpTask & { threadId: string }) {
      const params = { threadId: task.threadId, limit: 1 };
      const { total } = await call("threads.transcript", params);
      const limit = 20;
      let end = total;
      let result = "";
      while (end > 0) {
        const offset = Math.max(0, end - limit);
        const page = await call("threads.transcript", { ...params, offset, limit });
        for (const item of page.items.slice(0, end - offset).reverse()) {
          if (item.kind === "user") return { ours: item.text?.trimEnd().endsWith(turnReference(task)) === true, result };
          if (item.kind === "assistant" && item.text?.trim() && result.length < 3500) {
            result = (item.text.trim() + (result ? "\n\n" + result : "")).slice(-3500);
          }
        }
        end = offset;
      }
      return { ours: false, result: "" };
    },
    stop: (threadId: string) => call("threads.interrupt", { threadId }),
    resume(task: EmpTask & { threadId: string }, memory = "") {
      const brief = "Continue the original task in this EMP conversation. Inspect any work already completed, keep it, and finish the remaining steps.";
      return call("threads.send", { threadId: task.threadId, text: [brief, memory, turnReference(task)].filter(Boolean).join("\n\n") });
    },
  };
}

type ConnectedTask = EmpTask & { threadId: string };
type EmpTasks = Awaited<ReturnType<typeof openEmpTasks>>;

export async function followEmpTask(
  client: EmpTasks,
  task: ConnectedTask,
  stopRequested: () => boolean,
  update: (patch: Partial<EmpTask>) => Promise<void>,
  wait: () => Promise<void> = () => new Promise(resolve => setTimeout(resolve, 1000)),
) {
  let stopAcknowledged = task.stopAcknowledged === true;
  let settling = 0;
  let stopWait = 0;
  while (true) {
    const live = await client.live(task.threadId);
    if (live?.owner === "terminal") {
      await update({ state: "taken-over", canResume: false });
      return;
    }
    if (live?.status === "failed") {
      await update({ state: "failed", canResume: false });
      return;
    }
    const active = live?.status === "running" || live?.status === "needs-input";
    if (!active) {
      const reply = await client.readTurn(task);
      if ((!reply.ours || (!reply.result && !stopAcknowledged)) && settling++ < 4) {
        await wait();
        continue;
      }
      await update({
        state: !reply.ours ? "taken-over" : stopAcknowledged ? "stopped" : reply.result ? "done" : "idle",
        canResume: reply.ours && stopAcknowledged,
        result: reply.ours ? reply.result : undefined,
      });
      return;
    }
    settling = 0;
    if (stopRequested() && !stopAcknowledged) {
      const reply = await client.readTurn(task);
      if ((!reply.ours || live.queued.length) && stopWait++ < 4) {
        await wait();
        continue;
      }
      if (!reply.ours || live.queued.length) {
        await update({ state: "taken-over", canResume: false });
        return;
      }
      const current = await client.live(task.threadId);
      if (current?.status !== live.status || current.owner !== "driver" || current.queued.length) continue;
      await client.stop(task.threadId);
      stopAcknowledged = true;
      stopWait = 0;
      await update({ state: "stopping", stopAcknowledged: true });
    } else if (stopAcknowledged && stopWait++ >= 25) {
      await update({ state: "disconnected" });
      return;
    } else if (live.status === "needs-input" && !stopAcknowledged) {
      await update({ state: "needs-input" });
      return;
    }
    await wait();
  }
}
