import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  data: new Map<string, unknown>(),
  save: vi.fn<(key: string, data: unknown) => Promise<void>>(),
  checkpoint: vi.fn(),
  run: vi.fn(),
  steer: vi.fn(),
  activeProject: null as string | null,
}));
vi.mock("@/lib/db", () => ({
  getDb: async () => ({ select: async (_sql: string, [start, end]: [string, string]) =>
    [...mocks.data.entries()].filter(([key]) => key >= start && key < end)
      .map(([key, value]) => ({ key, title: (value as { branchTitle?: string }).branchTitle })) }),
  getAppState: async (key: string) => structuredClone(mocks.data.get(key) ?? null),
  setAppState: mocks.save,
  deleteAppState: async (key: string) => { mocks.data.delete(key); },
  getOrionRunCheckpoint: mocks.checkpoint,
}));
vi.mock("@/features/agents/agentTurn", () => ({ runAgentTurn: mocks.run }));
vi.mock("@/lib/ipc", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/ipc")>();
  return { ...actual, ipc: { ...actual.ipc, runtimeSteer: mocks.steer } };
});
vi.mock("./fxCapabilities", () => ({ checkFxCapabilities: async () => {} }));
vi.mock("../projectsStore", () => ({
  flushActive: async () => {},
  projectKind: () => "fx",
  useXDProjects: { getState: () => ({ registry: [], activeId: mocks.activeProject }) },
}));

import { useFxAssist } from "./fxAssist";
import { fxSceneThread, loadFxThread } from "./fxAssistThread";
import { fxTaskForRun } from "./fxTaskRuns";
import { useFxStore } from "./fxStore";
import { beginUiRun, currentUiRun } from "@/features/agents/uiActionRuns";

const assist = () => useFxAssist.getState();
const boardA = "xdesign.fxThread.fixture.board.A";
const boardB = "xdesign.fxThread.fixture.board.B";

beforeEach(() => {
  assist().selectThread(null);
  mocks.data.clear();
  mocks.save.mockReset().mockImplementation(async (key, value) => { mocks.data.set(key, structuredClone(value)); });
  mocks.run.mockReset();
  mocks.activeProject = null;
  mocks.steer.mockReset().mockResolvedValue(undefined);
  mocks.checkpoint.mockReset().mockResolvedValue(null);
});

describe("saved FX Assist conversations", () => {
  it("highlights the layer confirmed by a live FX tool and clears the preview after the turn", async () => {
    const project = "live-fx-fixture";
    const scope = fxSceneThread(project);
    const restore = useFxStore.getState();
    mocks.activeProject = project;
    assist().selectThread(project);
    mocks.run.mockImplementationOnce(async () => {
      const stop = beginUiRun(scope);
      try {
        expect(assist().fabricating).toBe(false);
        await fxTaskForRun(currentUiRun(scope))!("fx_get_scene", {}, () => {});
        expect(assist().fabricating).toBe(false);
        const add = await fxTaskForRun(currentUiRun(scope))!("fx_add_layer", { effectId: "plasma" }, () => {});
        expect(add).toMatchObject({ ok: true, layerId: expect.any(String) });
        const layerId = (add as { layerId: string }).layerId;
        expect(assist().build).toMatchObject({ scene: scope, layerIds: [layerId] });
        expect(assist().fabricating).toBe(true);
        return "Added a plasma layer.";
      } finally {
        stop();
      }
    });
    try {
      expect(await assist().send("Add a plasma layer")).toBe(true);
      expect(assist().build).toBeNull();
      expect(assist().fabricating).toBe(false);
      expect((await loadFxThread(scope)).thread.items.at(-1)).toMatchObject({
        kind: "assistant", text: "Added a plasma layer.", editResult: "1 FX edit applied and saved.",
      });
    } finally {
      useFxStore.setState(restore);
    }
  });

  it("restores messages and action metadata to one board and uses the recovered context", async () => {
    mocks.run.mockImplementationOnce(async () => {
      assist().recordTool("fx_preview", {}, { ok: true, time: 1.25, image: { data: "raw-blob" } });
      return "The original treatment is Brushed Silver.";
    }).mockResolvedValueOnce("Brushed Silver.");
    assist().selectThread("fixture", "A");
    await assist().send("Call it Brushed Silver.");
    const saved = await loadFxThread(boardA);
    expect(saved.thread).toMatchObject({ inProgress: false, items: [
      { kind: "user", text: "Call it Brushed Silver." },
      { kind: "tool", label: "Render preview · 1.25 s", ok: true },
      { kind: "assistant", text: "The original treatment is Brushed Silver." },
    ] });
    expect(JSON.stringify(saved)).not.toContain("raw-blob");
    assist().selectThread("fixture", "B");
    await vi.waitFor(() => expect(assist().loading).toBe(false));
    expect(assist().items).toEqual([]);
    assist().selectThread(null);
    assist().selectThread("fixture", "A");
    await assist().send("What was the name?");
    expect(mocks.run.mock.calls[1]![0].history).toEqual([
      { role: "user", content: "Call it Brushed Silver." },
      { role: "assistant", content: "The original treatment is Brushed Silver." },
      { role: "user", content: "What was the name?" },
    ]);
  });

  it("recovers an interrupted turn without running it again and clears only the chosen board", async () => {
    mocks.data.set(boardA, { version: 1, items: [{ kind: "user", text: "Build the study" }], inProgress: true });
    mocks.data.set(boardB, { version: 1, items: [{ kind: "user", text: "Keep this" }], inProgress: false });
    assist().selectThread("fixture", "B");
    assist().selectThread("fixture", "A");
    await vi.waitFor(() => expect(assist().loading).toBe(false));
    expect(assist().items.at(-1)).toMatchObject({ kind: "note", text: expect.stringContaining("interrupted") });
    expect(assist().lastTurnFailed).toBe(true);
    expect(mocks.run).not.toHaveBeenCalled();
    assist().clear();
    expect((await loadFxThread(boardA)).thread.items).toEqual([]);
    expect((await loadFxThread(boardB)).thread.items).toEqual([{ kind: "user", text: "Keep this" }]);
  });

  it("labels an uncertain action only in the board that recorded it", async () => {
    mocks.data.set(boardA, { version: 1, items: [], inProgress: true, toolInFlight: "Add aurora" });
    assist().selectThread("fixture", "A");
    await vi.waitFor(() => expect(assist().loading).toBe(false));
    expect(assist().items).toEqual([{ kind: "note", text: expect.stringContaining("during Add aurora") }]);
    assist().selectThread("fixture", "B");
    await vi.waitFor(() => expect(assist().loading).toBe(false));
    expect(assist().items).toEqual([]);
    expect(assist().lastTurnFailed).toBe(false);
  });

  it("offers recovery only for the current board and attempt", async () => {
    const runId = "01ARZ3NDEKTSV4RRFFQ69G5FAY";
    const saved = { version: 1, items: [{ kind: "user", text: "Add aurora" }], inProgress: true, runId };
    mocks.data.set(boardA, saved);
    mocks.data.set(boardB, saved);
    mocks.checkpoint.mockImplementation(async (key: string) => ({
      turn_id: key === boardA ? runId : "older", state: "running",
      tool_in_flight: null, tools_finished: 1, answer: "", can_resume: true,
    }));
    assist().selectThread("fixture", "A");
    await vi.waitFor(() => expect(assist().loading).toBe(false));
    expect(assist().canResume).toBe(true);
    expect(mocks.checkpoint).toHaveBeenCalledWith(boardA, "fx");
    assist().selectThread("fixture", "B");
    await vi.waitFor(() => expect(assist().loading).toBe(false));
    expect(assist().canResume).toBe(false);
    expect(mocks.run).not.toHaveBeenCalled();
  });

  it("records applied steering without replacing the original FX request", async () => {
    let finish!: (answer: string) => void;
    mocks.run.mockImplementationOnce(async (_args, options) => {
      options.onSteeringReady();
      return new Promise(resolve => { finish = resolve; });
    });
    assist().selectThread("fixture", "A");
    const sent = assist().send("Add aurora");
    await vi.waitFor(() => expect(assist().steeringReady).toBe(true));
    expect(await assist().steer("Use warm white")).toBe(true);
    expect(mocks.steer).toHaveBeenCalledWith(boardA, "Use warm white");
    expect(await assist().steer("Extra edit")).toBe(false);
    mocks.run.mock.calls[0]![1].onSteered("Use warm white");
    finish("Added warm white aurora.");
    expect(await sent).toBe(true);
    expect((await loadFxThread(boardA)).thread.items).toEqual([
      { kind: "user", text: "Add aurora", id: expect.any(String) },
      { kind: "steering", text: "Use warm white" },
      { kind: "assistant", text: "Added warm white aurora.", id: expect.any(String), sceneRevision: expect.stringMatching(/^[a-f0-9]{64}$/),
        editResult: "No FX scene changes were saved." },
    ]);
    expect(assist().steeringReady).toBe(false);
    expect(assist().takeUnsentSteering()).toBeNull();
  });

  it("branches a reply without copying action receipts and restores both conversations independently", async () => {
    mocks.run.mockImplementationOnce(async () => {
      assist().recordTool("fx_preview", {}, { ok: true });
      return "Silver is ready.";
    }).mockResolvedValueOnce("Original follow-up.").mockResolvedValueOnce("Branch follow-up.");
    assist().selectThread("fixture", "A");
    await assist().send("Make silver");
    const reply = assist().items.findIndex(item => item.kind === "assistant");
    await assist().send("Add blue");
    await assist().forkFrom(reply);
    const branch = assist().branchId;
    expect(branch).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
    const scope = assist().scope!;
    expect((await loadFxThread(scope)).thread).toMatchObject({
      version: 1, inProgress: false, branchTitle: "Make silver",
      items: [{ kind: "user", text: "Make silver" }, { kind: "assistant", text: "Silver is ready." }],
    });
    await assist().send("Try gold here");
    expect(mocks.run.mock.calls[2]![0]).toMatchObject({ chatId: scope, recoveryScope: scope });
    expect((await loadFxThread(boardA)).thread.items.at(-1)).toMatchObject({ text: "Original follow-up." });
    assist().selectThread("fixture", "B");
    await vi.waitFor(() => expect(assist().branches).toEqual([]));
    assist().selectThread(null);
    assist().selectThread("fixture", "A");
    await vi.waitFor(() => expect(assist().branches).toEqual([{ id: branch, title: "Make silver" }]));
    assist().openBranch(branch);
    await vi.waitFor(() => expect(assist().items.at(-1)).toMatchObject({ text: "Branch follow-up." }));
  });

  it("retries failed writes and leaves unreadable saved data intact", async () => {
    mocks.data.set(boardB, { version: 2, contents: "Future data" });
    mocks.save.mockRejectedValue(new Error("Disk full"));
    assist().selectThread("fixture", "A");
    await assist().send("Save my prompt");
    expect(assist().error).toBe("save");
    expect(mocks.run).not.toHaveBeenCalled();
    mocks.save.mockImplementation(async (key, value) => { mocks.data.set(key, value); });
    assist().retry();
    expect((await loadFxThread(boardA)).thread.items[0]).toMatchObject({ kind: "user", text: "Save my prompt", id: expect.any(String) });
    assist().selectThread("fixture", "B");
    await vi.waitFor(() => expect(assist().error).toBe("load"));
    assist().clear();
    await assist().send("Should not overwrite");
    expect(mocks.data.get(boardB)).toEqual({ version: 2, contents: "Future data" });
  });
});
