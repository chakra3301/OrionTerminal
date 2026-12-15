import { PartialRun } from "@/features/agents/workflowBudget";
import { codeProgress } from "./checkEvidence";
import { taskPreflight, type TaskBinding } from "@/features/agents/taskPreflight";
import { appFirstTurnPreamble, appAllowedTools } from "@/store/appConfigStore";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { appRegistry } from "@/plugins/appRegistry";
import type { ModelSurface } from "@/store/modelPrefsStore";
import type { CodeTaskRequest } from "./codeTaskIntent";
import type { FxTaskRequest } from "./fxTaskIntent";
import type { CodeTask } from "./codeTask";
import type { FxTask } from "./fxTask";
import type { WebsiteResult } from "./websiteWorkflow";

export type ScheduledWorkRequest =
  | { kind: "orion"; request: CodeTaskRequest }
  | { kind: "fx"; request: FxTaskRequest }
  | { kind: "website"; brief: string };

export type ScheduledWork =
  | { kind: "orion"; task: CodeTask & { target: NonNullable<CodeTask["target"]> }; report?: string }
  | { kind: "fx"; task: FxTask & { target: NonNullable<FxTask["target"]> }; revision?: string }
  | { kind: "website"; brief: string; bindings: TaskBinding[]; result?: WebsiteResult; partialReport?: string };

const websiteSurfaces = ["archives", "xdesign", "orion"] as const;

function bindingFor(surface: ModelSurface, scope: () => unknown, signal: AbortSignal, prior?: TaskBinding, projectRoot?: string) {
  const app = surface === "fx" ? "xdesign" : surface;
  if (!appRegistry.has(app)) throw new Error("Enable " + app + " before scheduling this task.");
  return taskPreflight({ surface, scope, signal, prior, projectRoot });
}

function codeScope(projectId: string) {
  return () => [projectId, appFirstTurnPreamble("orion"), appAllowedTools("orion"), "delegated-code-v1"];
}

function fxScope(target: { projectId: string; boardId?: string }) {
  return () => [target.projectId, target.boardId, "delegated-fx-v1"];
}

async function websiteBindings(id: string, signal: AbortSignal, prior?: TaskBinding[]) {
  return Promise.all(websiteSurfaces.map((surface, index) =>
    bindingFor(surface, () => [id, "website-analysis-v1:no-tools"], signal, prior?.[index])));
}

export async function prepareScheduledWork(id: string, input: ScheduledWorkRequest, signal: AbortSignal): Promise<ScheduledWork> {
  if (input.kind === "orion") {
    const { resolveCodeTaskTarget } = await import("./codeTask");
    const target = await resolveCodeTaskTarget(input.request);
    const { binding } = await bindingFor("orion", codeScope(target.projectId), signal, undefined, target.rootPath);
    return { kind: "orion", task: { id, request: input.request, model: useModelPrefs.getState().modelFor("orion"), binding, target, files: [], checks: [], state: "running" } };
  }
  if (input.kind === "fx") {
    const { resolveFxTaskTarget } = await import("./fxTask");
    const target = await resolveFxTaskTarget(input.request);
    const { binding } = await bindingFor("fx", fxScope(target), signal);
    return { kind: "fx", task: { id, request: input.request, model: useModelPrefs.getState().modelFor("fx"), binding, target, state: "running" } };
  }
  const guards = await websiteBindings(id, signal);
  return { ...input, bindings: guards.map(guard => guard.binding) };
}

export async function runScheduledWork(
  id: string, chatId: string, work: ScheduledWork, signal: AbortSignal, checkAvailable: () => void,
  save: (work: ScheduledWork) => Promise<void>, committing: (value: boolean) => void,
): Promise<string> {
  if (work.kind === "orion") {
    checkAvailable();
    signal.throwIfAborted();
    if (work.task.id !== id) throw new Error("The saved coding task belongs to another request.");
    if (work.task.pendingWrite) throw new Error("Inspect " + work.task.pendingWrite + " in Orion before continuing. The last save was interrupted.");
    if (work.task.state === "partial") throw new PartialRun(work.report ?? codeProgress(work.task));
    if (work.task.state === "done") return work.report ?? codeProgress(work.task);
    const { runCodeTask } = await import("./codeTask");
    const { check } = await bindingFor("orion", codeScope(work.task.target.projectId), signal, work.task.binding, work.task.target.rootPath);
    const task = { ...work.task };
    const guard = Object.assign(() => { checkAvailable(); check(); }, { nativeAccount: check.nativeAccount, workflow: { id, chatId } });
    guard();
    try {
      const answer = await runCodeTask(task, signal, async patch => {
        Object.assign(task, patch);
        await save({ kind: "orion", task });
      }, guard, true);
      await save({ kind: "orion", task: { ...task, state: "done" }, report: answer });
      return answer;
    } catch (error) {
      if (!(error instanceof PartialRun) || task.pendingWrite || signal.aborted) throw error;
      const report = [error.message, codeProgress(task), "Review unfinished work before starting another task."].join("\n\n");
      await save({ kind: "orion", task: { ...task, state: "partial" }, report });
      throw new PartialRun(report);
    }
  }
  if (work.kind === "fx") {
    const { runFxTask } = await import("./fxTask");
    const { check } = await bindingFor("fx", fxScope(work.task.target), signal, work.task.binding);
    const guard = Object.assign(() => { checkAvailable(); check(); }, { nativeAccount: check.nativeAccount });
    guard();
    const { answer, revision } = await runFxTask(work.task, signal, () => {}, () => committing(true), guard);
    await save({ kind: "fx", task: { ...work.task, state: "done" }, revision });
    return answer;
  }

  if (work.partialReport) throw new PartialRun(work.partialReport);
  const { runWebsiteWorkflow } = await import("./websiteWorkflow");
  const guards = await websiteBindings(id, signal, work.bindings);
  const guard = () => { checkAvailable(); guards.forEach(entry => entry.check()); };
  guard();
  let saved = work;
  try {
    return await runWebsiteWorkflow({ id, chatId, build: { brief: work.brief, state: "running" } }, signal,
      () => {}, async result => { saved = { ...saved, result }; await save(saved); }, committing, guard);
  } catch (error) {
    if (error instanceof PartialRun && !signal.aborted) await save({ ...saved, partialReport: error.message });
    throw error;
  }
}
