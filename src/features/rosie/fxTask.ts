import { ulid } from "ulid";
import { createFxToolExecutor } from "@/apps/xdesign/fx/fxAgentActions";
import { FX_TOOLS, fxAssistSystem, toolLabel } from "@/apps/xdesign/fx/fxAssist";
import { checkFxCapabilities } from "@/apps/xdesign/fx/fxCapabilities";
import type { FxDoc } from "@/apps/xdesign/fx/fxModel";
import { createFxStore, sanitizeScene, useFxStore } from "@/apps/xdesign/fx/fxStore";
import { bindFxTaskRun } from "@/apps/xdesign/fx/fxTaskRuns";
import { focusInfinity, installInfinityFxRevision } from "@/apps/xdesign/infinity/runtime";
import { loadDoc, loadFxDoc, projectKind, saveDoc, saveFxDoc, useXDProjects, withSavedProject } from "@/apps/xdesign/projectsStore";
import { beginXDesignActivity } from "@/apps/xdesign/runtimeActivity";
import { runAgentTurn } from "@/features/agents/agentTurn";
import { sha256 } from "@/features/repoAnalysis/sourceText";
import { getAppState, setAppState } from "@/lib/db";
import { serialQueue } from "@/lib/serialQueue";
import { useShell } from "@/shell/store/useShell";
import { BUILTIN_APP_PLUGIN_IDS } from "@/plugins/builtinApps";
import { usePluginManager } from "@/store/pluginManagerStore";
import type { FxTaskRequest } from "./fxTaskIntent";
import type { TaskBinding, TaskCheck } from "@/features/agents/taskPreflight";
import { AmbiguousTaskTarget, type TaskTargetChoice } from "./taskTarget";

export type FxTaskTarget = { projectId: string; projectName: string; boardId?: string; boardName?: string };
export type FxTask = {
  id: string;
  request: FxTaskRequest;
  model: string;
  binding?: TaskBinding;
  target?: FxTaskTarget;
  targetChoices?: TaskTargetChoice[];
  state: "running" | "paused" | "failed" | "conflict" | "done";
};

type EditContext = Pick<ReturnType<typeof useFxStore.getState>,
  "editBreakpointId" | "activeVariationId" | "previewWidth">;

export class FxTaskConflict extends Error {
  override name = "FxTaskConflict";
}

type Draft = {
  baseHash: string;
  document: FxDoc;
  context?: EditContext;
  phase: "editing" | "ready";
  actions: string[];
  report?: string;
};

const toolNames = new Set(FX_TOOLS.map(tool => String(tool.name)));
export const fxTaskKey = (id: string): `rosie.fxTask.${string}` => `rosie.fxTask.${id}`;
const sceneHash = (doc: FxDoc) => sha256(JSON.stringify(sanitizeScene(doc.scene)));

function assertXDesignEnabled() {
  if (!usePluginManager.getState().isEnabled(BUILTIN_APP_PLUGIN_IDS.xdesign)) {
    throw new Error("Enable XDesign before delegating to FX Assist.");
  }
}

export function fxTargetName(target: FxTaskTarget): string {
  return target.boardName ? `${target.projectName} / ${target.boardName}` : target.projectName;
}

function matchingTargets<T extends { name: string; id: string }>(options: T[], query: string): T[] {
  const exact = options.find(option => option.id === query);
  return exact ? [exact] : options.filter(option => option.name.trim().toLowerCase() === query.toLowerCase());
}

export async function resolveFxTaskTarget(request: FxTaskRequest): Promise<FxTaskTarget> {
  assertXDesignEnabled();
  await useXDProjects.getState().init();
  const projects = matchingTargets(useXDProjects.getState().registry, request.project);
  if (projects.length > 1) {
    throw new AmbiguousTaskTarget("Several XDesign projects share that name. Choose a project.",
      projects.map(project => ({ project: project.id, board: request.board, label: `${project.name} · ${project.id.slice(-6)}` })));
  }
  const project = projects[0];
  if (!project) throw new Error(`Could not find XDesign project “${request.project}”. Use its exact saved name.`);
  const target = { projectId: project.id, projectName: project.name };
  if (projectKind(project) === "fx") {
    if (request.board) throw new Error("This is a standalone FX project. Omit the board name.");
    return target;
  }
  return withSavedProject(project.id, "design", async () => {
    const boards = (await loadDoc(project.id))?.infinity?.boards.filter(board => board.kind === "fx" && board.fx) ?? [];
    const found = request.board ? matchingTargets(boards, request.board) : boards;
    if (found.length > 1) {
      throw new AmbiguousTaskTarget("Choose the Infinity FX board to edit.", found.map(board => ({ project: project.id,
        board: board.id, label: found.some(other => other.id !== board.id && other.name === board.name)
          ? `${board.name} · ${board.id.slice(-6)}` : board.name })));
    }
    const board = found[0];
    if (!board) throw new Error("Could not find that Infinity FX board in the named project.");
    return { ...target, boardId: board.id, boardName: board.name };
  });
}

/** Read or commit under the same lock that protects autosave and project switching. */
function withTarget<T>(target: FxTaskTarget, work: (doc: FxDoc, save: (next: FxDoc) => Promise<void>) => Promise<T>): Promise<T> {
  return withSavedProject(target.projectId, target.boardId ? "design" : "fx", async active => {
    if (target.boardId) {
      const design = await loadDoc(target.projectId);
      const infinity = design?.infinity;
      const board = infinity?.boards.find(board => board.id === target.boardId && board.kind === "fx");
      const prior = board?.fx;
      if (!design || !infinity || !board || !prior) throw new Error("The original Infinity FX board is no longer available.");
      return work(prior, async next => {
        await saveDoc(target.projectId, { ...design, infinity: { ...infinity, boards: infinity.boards.map(item =>
          item.id === board.id ? { ...item, fx: next } : item) } });
        // Inactive boards may still have history cached from their last visit.
        installInfinityFxRevision(target.projectId, board.id, prior, next, active);
      });
    }
    const doc = await loadFxDoc(target.projectId);
    if (!doc) throw new Error("The original FX project has no saved scene.");
    return work(doc, async next => {
      await saveFxDoc(target.projectId, next);
      if (active) useFxStore.getState().replaceScene(next.scene);
    });
  });
}

export async function runFxTask(
  task: FxTask & { target: FxTaskTarget },
  signal: AbortSignal,
  progress: (status: string) => void,
  committing: () => void,
  checkBinding?: TaskCheck,
): Promise<{ answer: string; revision: string }> {
  assertXDesignEnabled();
  const end = beginXDesignActivity("rosie-fx-task", "Stop Rosie’s FX task before disabling XDesign.");
  const name = fxTargetName(task.target);
  const key = fxTaskKey(task.id);
  try {
    let draft = await getAppState<Draft>(key, true);
    const resumed = !!draft;
    signal.throwIfAborted();
    if (!draft) {
      const original = await withTarget(task.target, async doc => doc);
      draft = { baseHash: await sceneHash(original), document: original, phase: "editing", actions: [] };
      signal.throwIfAborted();
      await setAppState(key, draft);
    }
    if (draft.phase === "editing") {
      draft = await editDraft(task, draft, resumed, signal, name, progress, checkBinding);
      signal.throwIfAborted();
      if (await sceneHash(draft.document) === draft.baseHash) {
        throw new Error(`FX Assist made no saved edits to ${name}. Resume to retry the request.`);
      }
      draft = { ...draft, phase: "ready" };
      await setAppState(key, draft);
    }
    const ready = draft;
    progress(`Saving ${name}…`);
    const revision = await withTarget(task.target, async (current, save) => {
      const [currentHash, resultHash] = await Promise.all([sceneHash(current), sceneHash(ready.document)]);
      signal.throwIfAborted();
      checkBinding?.();
      if (currentHash === resultHash) return resultHash; // The app may have stopped just after saving.
      if (currentHash !== ready.baseHash) {
        throw new FxTaskConflict(`${name} changed while FX Assist was working. Its current edits are safe. Start a new FX task against the latest version.`);
      }
      committing();
      await save(ready.document);
      return resultHash;
    });
    const actions = [...new Set(ready.actions)].slice(-7).join(", ");
    const detail = ready.report ?? (actions ? `Applied tools · ${actions}.` : "");
    return { answer: `FX Assist saved an editable scene in ${name}.${detail ? `\n\n${detail}` : ""}`, revision };
  } finally {
    end();
  }
}

export async function checkFxTaskResult(target: FxTaskTarget, revision: string) {
  assertXDesignEnabled();
  await useXDProjects.getState().init();
  return withTarget(target, async doc => await sceneHash(doc) === revision);
}

async function editDraft(
  task: FxTask,
  initial: Draft,
  resumed: boolean,
  signal: AbortSignal,
  name: string,
  progress: (status: string) => void,
  checkBinding?: TaskCheck,
): Promise<Draft> {
  const store = createFxStore();
  store.getState().hydrateFx(initial.document);
  if (initial.context) store.setState(initial.context);
  const executor = createFxToolExecutor(store, false);
  const queue = serialQueue();
  let draft = initial;
  const chatId = `fxassist-rosie-${ulid()}`;
  const unbind = bindFxTaskRun(chatId, (tool, input, guard) => queue(async () => {
    const assertActive = () => { signal.throwIfAborted(); checkBinding?.(); guard(); };
    assertActive();
    if (!toolNames.has(tool)) throw new Error("Unknown delegated FX tool.");
    const before = store.getState();
    const result = JSON.parse(await executor.executeFxToolAsync(tool, input, assertActive));
    const after = store.getState();
    if (result.ok !== false && (after.scene !== before.scene || after.editBreakpointId !== before.editBreakpointId ||
      after.activeVariationId !== before.activeVariationId || after.previewWidth !== before.previewWidth)) {
      const label = toolLabel(tool, input);
      const { editBreakpointId, activeVariationId, previewWidth } = after;
      const next: Draft = {
        ...draft, document: { scene: after.scene }, context: { editBreakpointId, activeVariationId, previewWidth },
        actions: after.scene !== before.scene ? [...draft.actions, label].slice(-32) : draft.actions,
      };
      try {
        // A started checkpoint can finish during Stop; wait for it before offering Resume.
        await setAppState(fxTaskKey(task.id), next);
        draft = next;
      } catch (error) {
        store.getState().hydrateFx(draft.document);
        if (draft.context) store.setState(draft.context);
        executor.clearFxPreviews();
        throw error;
      }
      if (!signal.aborted) progress(`FX Assist · ${label} · ${name}`);
    }
    return result;
  }));
  try {
    const prompt = resumed
      ? `${task.request.brief}\nResume from the saved draft. Read it first and complete the remaining work without duplicating prior edits.`
      : task.request.brief;
    progress(`FX Assist is editing ${name}…`);
    await checkFxCapabilities();
    signal.throwIfAborted();
    const report = await runAgentTurn({
      chatId, value: task.model, prompt, history: [{ role: "user", content: prompt }],
      onReady: checkBinding,
      memory: { app: "xdesign", text: `${name}\n${task.request.brief}` },
      extra: {
        systemAppend: fxAssistSystem(executor.fxSceneSummary(), `the saved draft for ${JSON.stringify(name)}`) +
          "\nOnly change this scene draft. Commit custom shaders to the scene without saveAs; publishing to the shared effect library is unavailable from this task.",
        toolScope: FX_TOOLS.map(tool => `mcp__orion__orion_${tool.name}`),
      },
    }, { signal, timeoutMs: 600_000, requireResult: true });
    await queue(async () => {});
    return { ...draft, report: report.trim().slice(0, 1400) || undefined };
  } finally {
    unbind();
    await queue(async () => {});
    executor.clearFxPreviews();
  }
}

export async function openFxTaskResult(target: FxTaskTarget): Promise<void> {
  assertXDesignEnabled();
  await useXDProjects.getState().openProject(target.projectId);
  if (useXDProjects.getState().activeId !== target.projectId) throw new Error("The original project could not be opened.");
  if (target.boardId) await focusInfinity(target.boardId);
  useFxStore.getState().setPlaying(true);
  useShell.getState().openApp("xdesign");
}
