// @vitest-environment jsdom
import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAppState, setAppState } from "@/lib/db";
import { runAgentTurn } from "@/features/agents/agentTurn";
import { beginUiRun, currentUiRun, uiActionGuard } from "@/features/agents/uiActionRuns";
import { emptyFxDoc, useFxStore } from "@/apps/xdesign/fx/fxStore";
import { fxTaskForRun } from "@/apps/xdesign/fx/fxTaskRuns";
import { emptyDoc, useXDProjects } from "@/apps/xdesign/projectsStore";
import { emptyInfinity } from "@/apps/xdesign/infinity/model";
import { fxTaskIntent } from "./fxTaskIntent";
import { fxTaskKey, resolveFxTaskTarget, runFxTask, type FxTask, type FxTaskTarget } from "./fxTask";

const fixtures = vi.hoisted(() => ({ states: new Map<string, unknown>() }));
vi.mock("@/lib/db", () => ({
  getAppState: vi.fn(async (key: string) => structuredClone(fixtures.states.get(key) ?? null)),
  setAppState: vi.fn(async (key: string, value: unknown) => { fixtures.states.set(key, structuredClone(value)); }),
}));
vi.mock("@/features/agents/agentTurn", () => ({ runAgentTurn: vi.fn() }));
vi.mock("@/store/pluginManagerStore", () => ({ usePluginManager: { getState: () => ({ isEnabled: () => true }) } }));
vi.mock("@/apps/xdesign/projectPreview", () => ({ settlePreview: async () => {} }));

const studio = { id: "studio", name: "Studio", createdAt: 1, updatedAt: 1 };
const control = { id: "control", name: "Control", kind: "fx" as const, createdAt: 1, updatedAt: 1 };
const target = { projectId: studio.id, projectName: studio.name, boardId: "a", boardName: "A" };
const task: FxTask & { target: FxTaskTarget } = {
  id: "job", request: { project: "Studio", board: "A", brief: "Make the background teal." },
  target, state: "running", model: "openai:test-fx",
};

const write = vi.fn();
const progress = vi.fn();
const baseScene = emptyFxDoc().scene;
const scene = (background: string) => ({ scene: { ...baseScene, background } });
const change = (target: Awaited<ReturnType<typeof resolveFxTaskTarget>>, signal = new AbortController().signal) =>
  runFxTask({ ...task, target }, signal, progress, write);

async function onAgent(chatId: string, callback: (runId: string) => Promise<void>) {
  const end = beginUiRun(chatId);
  try { await callback(currentUiRun(chatId)!); }
  finally { end(); }
}

async function setBackground(runId: string, background: string) {
  return fxTaskForRun(runId)!("fx_set_scene", { background }, uiActionGuard({ runId }));
}

beforeEach(() => {
  Object.defineProperty(globalThis.crypto, "subtle", { value: webcrypto.subtle, configurable: true });
  vi.clearAllMocks();
  vi.mocked(runAgentTurn).mockReset();
  fixtures.states.clear();
  useXDProjects.setState({ registry: [studio, control], ready: true, activeId: null, openTabs: [], transitioning: false });
  useFxStore.getState().hydrateFx(scene("#151515"));
  const infinity = emptyInfinity();
  infinity.boards.push(
    { id: "a", kind: "fx", name: "A", x: 0, y: 500, w: 720, h: 480, fx: scene("#101010") },
    { id: "b", kind: "fx", name: "B", x: 800, y: 500, w: 720, h: 480, fx: scene("#202020") },
  );
  fixtures.states.set("xdesign.project.studio", { ...emptyDoc(), infinity });
  fixtures.states.set("xdesign.fx.control", scene("#303030"));
});

describe("named Rosie FX delegation", () => {
  it("recognizes named scene edits and rejects incomplete commands", () => {
    expect(fxTaskIntent('/fx "Studio" / "A": Change contrast')).toEqual({ project: "Studio", board: "A", brief: "Change contrast" });
    expect(fxTaskIntent('Edit the FX board "A" in "Studio": Change contrast')).toEqual({ project: "Studio", board: "A", brief: "Change contrast" });
    expect(fxTaskIntent("Edit the FX board A in Studio: Change contrast")).toEqual({ project: "Studio", board: "A", brief: "Change contrast" });
    expect(fxTaskIntent('/fx "Studio"')).toBe("invalid");
    expect(fxTaskIntent("What FX tools are available?")).toBeNull();
  });

  it("resolves by exact project/board identity and requires a choice when ambiguous", async () => {
    expect(await resolveFxTaskTarget(task.request)).toEqual(target);
    expect(await resolveFxTaskTarget({ project: "control", brief: "Edit" })).toEqual({ projectId: "control", projectName: "Control" });
    await expect(resolveFxTaskTarget({ project: "Studio", brief: "Edit" })).rejects.toMatchObject({ choices: [
      { project: target.projectId, board: target.boardId, label: "A" },
      expect.objectContaining({ project: target.projectId, label: "B" }),
    ] });
    await expect(resolveFxTaskTarget({ project: "missing", brief: "Edit" })).rejects.toThrow("exact saved name");
  });

  it("uses the FX model and tools while the live editor switches independently", async () => {
    vi.mocked(runAgentTurn).mockImplementationOnce(async ({ chatId, value, extra }) => {
      expect(value).toBe(task.model);
      expect(extra?.toolScope?.length).toBeGreaterThan(20);
      expect(extra?.toolScope?.every(grant => grant.startsWith("mcp__orion__orion_fx_"))).toBe(true);
      await onAgent(chatId, async runId => {
        expect(fxTaskForRun("different-run")).toBeUndefined();
        await useXDProjects.getState().openProject(control.id);
        await setBackground(runId, "#0a887b");
        expect(useFxStore.getState().scene.background).toBe("#303030");
      });
      return "Saved the scene.";
    });
    const before = await getAppState<ReturnType<typeof emptyDoc>>("xdesign.project.studio");
    await expect(change(target)).resolves.toMatchObject({ answer: expect.stringContaining("Studio / A"), revision: expect.stringMatching(/^[a-f0-9]{64}$/) });
    const after = await getAppState<ReturnType<typeof emptyDoc>>("xdesign.project.studio");
    expect(after?.infinity?.boards.find(board => board.id === "a")?.fx?.scene.background).toBe("#0a887b");
    const comparison = structuredClone(after!);
    comparison.infinity!.boards.find(board => board.id === "a")!.fx = scene("#101010");
    expect(comparison).toEqual(before);
    expect(useXDProjects.getState().activeId).toBe(control.id);
    expect(useFxStore.getState().scene.background).toBe("#303030");
    expect(fixtures.states.get("xdesign.fx.control")).toEqual(scene("#303030"));
  });

  it("saves draft edits across Stop and restart, and rejects late tools", async () => {
    const controller = new AbortController();
    vi.mocked(runAgentTurn).mockImplementationOnce(async ({ chatId }) => {
      await onAgent(chatId, async runId => {
        await setBackground(runId, "#0a887b");
        controller.abort();
        await expect(setBackground(runId, "#111111")).rejects.toThrow();
      });
      throw new Error("Cancelled");
    });
    const before = await getAppState("xdesign.project.studio");
    await expect(change(target, controller.signal)).rejects.toThrow("Cancelled");
    expect(await getAppState("xdesign.project.studio")).toEqual(before);
    expect(await getAppState(fxTaskKey(task.id))).toMatchObject({ phase: "editing", document: { scene: { background: "#0a887b" } } });
    vi.mocked(runAgentTurn).mockImplementationOnce(async ({ prompt, chatId }) => {
      expect(prompt).toContain("saved draft");
      await onAgent(chatId, async runId => {
        const result = await fxTaskForRun(runId)!("fx_get_scene", {}, uiActionGuard({ runId }));
        expect(JSON.stringify(result)).toContain("#0a887b");
      });
      return "The requested background is already in the draft.";
    });
    const saved = await change(target);
    expect(saved.answer).toContain("saved an editable scene");
    expect(await getAppState(fxTaskKey(task.id))).toMatchObject({ phase: "ready" });
    vi.mocked(runAgentTurn).mockReset();
    await expect(change(target)).resolves.toEqual(saved);
    expect(runAgentTurn).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledOnce();
  });

  it("never overwrites newer edits in the original target", async () => {
    const named = { projectId: control.id, projectName: control.name };
    vi.mocked(runAgentTurn).mockImplementationOnce(async ({ chatId }) => {
      await onAgent(chatId, async runId => {
        await setBackground(runId, "#0a887b");
        await setAppState("xdesign.fx.control", scene("#884400"));
      });
      return "";
    });
    await expect(change(named)).rejects.toThrow("changed while FX Assist was working");
    expect(await getAppState("xdesign.fx.control")).toEqual(scene("#884400"));
    expect(write).not.toHaveBeenCalled();
  });
});
