import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => {
  const fx = { scene: { width: 1440, height: 900, duration: 6, layers: [{ id: "layer-a" }] }, selectedLayerIds: ["layer-a"], editBreakpointId: null, activeVariationId: null, previewWidth: null };
  const design = { activeId: "fx-project", registry: [{ id: "fx-project", name: "Hero", kind: "fx" }] };
  return { fx, design, invoke: vi.fn(), enabled: new Set(["orion", "archives", "xdesign"]), subscribe: vi.fn(() => vi.fn()) };
});
vi.mock("@tauri-apps/api/core", () => ({ invoke: mocks.invoke }));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: (id: string) => mocks.enabled.has(id), subscribe: mocks.subscribe } }));
vi.mock("@/shell/store/useShell", () => ({ useShell: { getState: () => ({ focusedWindowId: "xd", windows: [{ id: "xd", app: "xdesign", minimized: false }] }), subscribe: mocks.subscribe } }));
vi.mock("@/store/projectStore", () => ({ useProjectStore: { getState: () => ({ active: null }), subscribe: mocks.subscribe } }));
vi.mock("@/components/workspace/workspaceStore", () => ({ allTabs: () => [], useWorkspace: { getState: () => ({ root: null, focusedPanelId: null }), subscribe: mocks.subscribe } }));
vi.mock("@/apps/archives/useArchives", () => ({ useArchives: { getState: () => ({}), subscribe: mocks.subscribe } }));
vi.mock("@/store/notesStore", () => ({ useNotesStore: { getState: () => ({ notes: new Map() }), subscribe: mocks.subscribe } }));
vi.mock("@/apps/xdesign/projectsStore", () => ({ projectKind: (p: { kind: string }) => p.kind, useXDProjects: { getState: () => mocks.design, subscribe: mocks.subscribe } }));
vi.mock("@/apps/xdesign/fx/fxStore", () => ({ useFxStore: { getState: () => mocks.fx, subscribe: mocks.subscribe } }));
import { buildContextSnapshot, scheduleContextSnapshot, startContextSnapshotter } from "./contextSnapshot";
import { publishEmpContext } from "@/features/rosie/empContext";

beforeEach(() => { vi.clearAllMocks(); mocks.invoke.mockResolvedValue(undefined); mocks.enabled.add("xdesign"); mocks.enabled.delete("emp"); publishEmpContext([]); });
describe("shared studio context", () => {
  it("gives Rosie FX project identity, selection and edit context without scene contents", () => {
    const snapshot = buildContextSnapshot();
    expect(snapshot.active_xdesign_project).toEqual({ id: "fx-project", name: "Hero", kind: "fx" });
    expect(snapshot.active_fx_scene).toMatchObject({ project_id: "fx-project", layer_count: 1, selected_layer_ids: ["layer-a"] });
    expect(snapshot.active_fx_scene).not.toHaveProperty("layers");
    mocks.enabled.delete("xdesign");
    expect(buildContextSnapshot().active_fx_scene).toBeNull();
    expect(buildContextSnapshot().active_xdesign_project).toBeNull();
  });
  it("does not rewrite identical context just because its timestamp advanced", async () => {
    vi.useFakeTimers();
    const stop = startContextSnapshotter();
    try {
      await vi.advanceTimersByTimeAsync(300);
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
      expect(JSON.parse(mocks.invoke.mock.calls[0]![1].json).updated_at).toBeTypeOf("number");
      scheduleContextSnapshot(); await vi.advanceTimersByTimeAsync(500);
      expect(mocks.invoke).toHaveBeenCalledTimes(1);
      mocks.fx.selectedLayerIds = [];
      scheduleContextSnapshot(); await vi.advanceTimersByTimeAsync(300);
      expect(mocks.invoke).toHaveBeenCalledTimes(2);
    } finally { stop(); vi.useRealTimers(); }
  });
  it("shares only metadata for recent linked tasks while EMP is enabled", () => {
    publishEmpContext([{
      id: "rosie-task", threadId: "emp-chat", threadTitle: "Private title", turn: 1, state: "done",
      request: { agent: "Writer", project: "Studio", brief: "Private request" }, result: "Private answer",
    }]);
    expect(buildContextSnapshot().recent_rosie_emp_tasks).toEqual([]);
    mocks.enabled.add("emp");
    expect(buildContextSnapshot().recent_rosie_emp_tasks).toEqual([
      { agent: "Writer", project: "Studio", thread_id: "emp-chat", status: "done" },
    ]);
  });
});
