import { scheduledCodeTask } from "./checkEvidence";
import type { CodeTask } from "./codeTask";
import { listAllChats } from "@/lib/db";
import { listFocusedTasks, taskTime, type FocusedTask } from "./focusedTasks";
import { listScheduledResearch, scheduledApp, type ScheduledResearch } from "./scheduledResearch";
import type { RosieMessage } from "./rosieStore";
import { appRegistry } from "@/plugins/appRegistry";
import { ipc } from "@/lib/ipc";
import { EMP_APP_ID, empBrokerApi, openEmpTasks, type EmpRecentThread } from "./empTask";

export function taskPresentation(message: RosieMessage) {
  const { empTask, fxTask, codeTask, archivesTask, revision, websiteBuild } = message;
  if (empTask) return {
    app: "EMP", target: `${empTask.request.agent} · ${empTask.request.project}`,
    state: empTask.state, model: undefined,
  };
  if (fxTask) return {
    app: "FX Assist",
    target: [fxTask.target?.projectName ?? fxTask.request.project, fxTask.target?.boardName ?? fxTask.request.board].filter(Boolean).join(" / "),
    state: fxTask.state, model: fxTask.binding?.label,
  };
  if (codeTask) return {
    app: codeTask.request.research ? "Archives → Orion" : "Orion", target: codeTask.target?.projectName ?? codeTask.request.project,
    state: codeTask.pendingWrite && codeTask.state !== "running" ? "conflict" : codeTask.state, model: codeTask.binding?.label,
  };
  if (archivesTask) return { app: "Archives", state: archivesTask.state, model: archivesTask.binding?.label, target: undefined };
  if (revision) return { app: "Website revision", state: revision.state, target: revision.target.title, model: undefined };
  if (websiteBuild) return { app: "Website build", state: websiteBuild.state, target: message.website?.title, model: undefined };
  return null;
}

export const taskStatus: Record<string, string> = {
  preparing: "Preparing", starting: "Starting", running: "Running", stopping: "Stopping",
  paused: "Paused", stopped: "Paused", partial: "Partial", done: "Completed", failed: "Failed",
  conflict: "Needs review", "needs-input": "Waiting for input", disconnected: "Disconnected",
  unlinked: "Needs review", "taken-over": "Continued in EMP", idle: "Waiting for result",
  scheduled: "Scheduled", cancelled: "Cancelled", resumable: "Saved resume available", saved: "Saved conversation",
};

type RosieTask = {
  source: "rosie";
  id: string;
  chatId: string;
  app: string;
  target: string;
  state: string;
  updatedAt: number;
  empThreadId?: string;
  codeTask?: CodeTask | null;
};

export type RecentTask = RosieTask | FocusedTask | EmpRecentThread;

async function listRecentRosieTasks(activeChatId: string, activeMessages: RosieMessage[]): Promise<RosieTask[]> {
  const saved = await listAllChats(25, "rosie");
  const chats = [{ id: activeChatId, title: "Current conversation", messages: activeMessages, updatedAt: Date.now() }, ...saved.flatMap(chat => {
    if (chat.id === activeChatId) return [];
    try {
      const messages: RosieMessage[] = JSON.parse(chat.messages_json);
      return Array.isArray(messages) ? [{ id: chat.id, title: chat.title, messages, updatedAt: chat.updated_at }] : [];
    } catch { return []; }
  })];
  const byChat = await Promise.all(chats.map(async chat => {
    const scheduled = chat.messages.some(message => message.scheduledResearch)
      ? new Map((await listScheduledResearch(chat.id)).map(task => [task.id, task])) : new Map<string, ScheduledResearch>();
    let prompt: RosieMessage | undefined;
    return chat.messages.flatMap((message): RosieTask[] => {
      if (message.role === "user") {
        if (!message.steering) prompt = message;
        return [];
      }
      const updatedAt = message.taskTiming?.finishedAt ?? message.taskTiming?.startedAt ?? taskTime(message.id, chat.updatedAt);
      if (message.scheduledResearch) {
        const task = scheduled.get(message.id);
        return task ? [{ source: "rosie", id: task.id, chatId: chat.id, app: scheduledApp[task.kind], target: task.question, state: task.state, updatedAt,
          codeTask: task.kind === "orion" ? scheduledCodeTask(task) : undefined }] : [];
      }
      const task = taskPresentation(message);
      if (!task) {
        if (!prompt || typeof prompt.content !== "string" || !prompt.content.trim()) return [];
        if (!message.pending && !message.interrupted && !message.content.length) return [];
        return [{ source: "rosie", id: message.id, chatId: chat.id, app: "Rosie", target: prompt.content.trim().slice(0, 160),
          state: message.pending ? chat.id === activeChatId ? "running" : "paused" : message.interrupted ? "paused" : message.partial ? "partial" : "done", updatedAt }];
      }
      const state = chat.id !== activeChatId && message.pending && ["preparing", "starting", "running", "stopping"].includes(task.state)
        ? "paused" : task.state;
      return [{ source: "rosie", id: message.id, chatId: chat.id, app: task.app, target: task.target ?? chat.title,
        state, updatedAt, codeTask: message.codeTask, empThreadId: message.empTask?.threadId }];
    });
  }));
  return byChat.flat();
}

async function listDirectEmpTasks(): Promise<EmpRecentThread[]> {
  if (!appRegistry.has(EMP_APP_ID)) return [];
  try {
    const client = await openEmpTasks(empBrokerApi(ipc));
    try { return await client.recent(); }
    finally { client.close(); }
  } catch {
    // The optional EMP daemon can be offline while Studio's saved tasks remain available.
    return [];
  }
}

export async function listRecentTasks(activeChatId: string, activeMessages: RosieMessage[]): Promise<RecentTask[]> {
  const [rosie, focused, emp] = await Promise.all([listRecentRosieTasks(activeChatId, activeMessages), listFocusedTasks(), listDirectEmpTasks()]);
  const linkedEmp = new Set(rosie.map(task => task.empThreadId));
  return [...rosie, ...focused, ...emp.filter(task => !linkedEmp.has(task.chatId))]
    .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 40);
}
