import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registry } from "@/commands/registry";
import { useShell } from "@/shell/store/useShell";
import { appRegistry } from "./appRegistry";
import {
  BUILTIN_APP_PLUGIN_IDS,
  BUILTIN_APP_PLUGIN_CATALOG,
  deactivateBuiltinAppPlugin,
  ensureBuiltinAppPlugins,
} from "./builtinApps";
import { internalPluginHost } from "./host";
import { internalEventRegistry } from "./internalEventRegistry";
import { internalActionRegistry } from "./internalActionRegistry";
import { overlayRegistry } from "./overlayRegistry";
import { ARCHIVES_CONTRIBUTION_IDS } from "@/apps/archives/pluginContributions";
import { XDESIGN_CONTRIBUTION_IDS } from "@/apps/xdesign/pluginContributions";
import { ORION_CONTRIBUTION_IDS } from "@/apps/orion/pluginContributions";
import { beginUiRun, currentUiRun, revokeUiRun, uiActionGuard } from "@/features/agents/uiActionRuns";
import { useXDProjects } from "@/apps/xdesign/projectsStore";
import { useXDesign } from "@/apps/xdesign/store";
import { useHtmlArtifact } from "@/apps/xdesign/htmlArtifactStore";
import { useXDesignSaveState } from "@/apps/xdesign/saveState";
import { setAppState } from "@/lib/db";
import { allTabs, useWorkspace } from "@/components/workspace/workspaceStore";
import { dockApps } from "@/shell/dock/logic";

vi.mock("@/lib/log", () => ({
  log: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));
vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return { ...actual, setAppState: vi.fn(async () => {}), logActivity: vi.fn(async () => {}) };
});

function reset() {
  internalPluginHost.reset();
  appRegistry.clear();
  registry._reset();
  internalEventRegistry.clear();
  internalActionRegistry.clear();
  overlayRegistry.clear();
  useShell.setState({ windows: [], focusedWindowId: null, maxZ: 10 });
}

beforeEach(reset);
afterEach(reset);

describe("built-in app plugins", () => {
  it("omits retired plugins from the dock, registry, event bridge and commands", () => {
    ensureBuiltinAppPlugins();
    expect(dockApps(appRegistry.list()).map((app) => app.id)).toEqual(["archives", "orion", "xdesign", "browser", "incubator"]);
    expect(internalEventRegistry.has("command-center.event.stream")).toBe(false);
    expect(registry.has("app.openCommandCenter")).toBe(false);
    expect(registry.has("app.openHermes")).toBe(false);
    expect(appRegistry.has("command")).toBe(false);
    expect(appRegistry.has("hermes")).toBe(false);
  });
  it("keeps DAW out of the beta, including saved windows and launch commands", () => {
    ensureBuiltinAppPlugins();
    expect(appRegistry.has("daw")).toBe(false);
    expect(registry.has("app.openDAW")).toBe(false);
    expect(BUILTIN_APP_PLUGIN_CATALOG.some(info => info.appId === "daw")).toBe(false);
    expect(() => useShell.getState().openApp("daw")).toThrow(/unknown or disabled/);
    const saved = {
      id: "previous-session", app: "daw", x: 0, y: 0, w: 900, h: 600, z: 1,
      minimized: false, maximized: false, fullscreen: false,
    };
    expect(useShell.getState().restoreWindows([saved], saved.id)).toBe(false);
    expect(useShell.getState().windows).toEqual([]);
  });

  it("autosaves webpage-only edits through the project queue without a canvas mutation", async () => {
    vi.useFakeTimers();
    const id = "01ARZ3NDEKTSV4RRFFQ69G5FAZ";
    try {
      useXDProjects.setState({ ready: true, activeId: id, transitioning: false, registry: [{ id, name: "Page", createdAt: 1, updatedAt: 1 }] });
      useHtmlArtifact.getState().setProject(id);
      ensureBuiltinAppPlugins();
      vi.mocked(setAppState).mockClear();
      useHtmlArtifact.getState().setArtifact("<h1>Autosaved page</h1>", "Page");
      expect(useXDesignSaveState.getState().documents[id]).toBeDefined();
      await vi.advanceTimersByTimeAsync(401);
      expect(setAppState).toHaveBeenCalledWith(`xdesign.project.${id}`, expect.objectContaining({ htmlArtifact: { version: 1, html: "<h1>Autosaved page</h1>", title: "Page", open: true } }));
      expect(useXDesignSaveState.getState().documents[id]).toBeUndefined();
    } finally {
      internalPluginHost.reset();
      useXDProjects.setState({ ready: false, activeId: null, registry: [], openTabs: [] });
      useHtmlArtifact.getState().setProject(null);
      vi.useRealTimers();
    }
  });

  it("does not add a canvas shape when Stop arrives during project preparation", async () => {
    ensureBuiltinAppPlugins();
    let ready!: (id: string) => void;
    const prepare = vi.spyOn(useXDProjects.getState(), "ensureActive").mockImplementation(() => new Promise((resolve) => { ready = resolve; }));
    const add = vi.spyOn(useXDesign.getState(), "addShape").mockReturnValue("should-not-exist");
    const end = beginUiRun("canvas-callback");
    try {
      const guard = uiActionGuard({ runId: currentUiRun("canvas-callback") });
      const action = internalActionRegistry.dispatch(XDESIGN_CONTRIBUTION_IDS.addRectAction, { x: 0, y: 0, w: 20, h: 20 }, guard);
      expect(prepare).toHaveBeenCalledOnce();
      revokeUiRun("canvas-callback");
      ready("fixture-project");
      await expect(action).rejects.toThrow(/late UI action/);
      expect(add).not.toHaveBeenCalled();
    } finally {
      end();
      prepare.mockRestore();
      add.mockRestore();
    }
  });
  it("bootstrap through the same owned app and command contracts", () => {
    ensureBuiltinAppPlugins();
    expect(appRegistry.list().map((app) => app.id)).toEqual([
      "archives",
      "orion",
      "xdesign",
      "browser",
      "incubator",
    ]);
    expect(appRegistry.ownerOf("browser")).toBe(BUILTIN_APP_PLUGIN_IDS.browser);
    expect(registry.ownerOf("app.openBrowser")).toBe(BUILTIN_APP_PLUGIN_IDS.browser);
    expect(registry.ownerOf("note.quickCapture")).toBe(BUILTIN_APP_PLUGIN_IDS.archives);
    expect(internalActionRegistry.ownerOf(ARCHIVES_CONTRIBUTION_IDS.openNoteAction)).toBe(
      BUILTIN_APP_PLUGIN_IDS.archives,
    );
  });

  it("deactivating Archives removes its UI, commands, actions, events, and note tabs", () => {
    ensureBuiltinAppPlugins();
    const windowId = useShell.getState().openApp("archives");
    useWorkspace.getState().openTab({ kind: "note", noteId: "note-1" });
    expect(overlayRegistry.ownerOf(ARCHIVES_CONTRIBUTION_IDS.askOverlay)).toBe(
      BUILTIN_APP_PLUGIN_IDS.archives,
    );

    expect(deactivateBuiltinAppPlugin(BUILTIN_APP_PLUGIN_IDS.archives)).toEqual([]);
    expect(appRegistry.has("archives")).toBe(false);
    expect(registry.has("app.openArchives")).toBe(false);
    expect(registry.has("note.quickCapture")).toBe(false);
    expect(internalActionRegistry.has(ARCHIVES_CONTRIBUTION_IDS.openNoteAction)).toBe(false);
    expect(internalEventRegistry.has(ARCHIVES_CONTRIBUTION_IDS.websiteEvent)).toBe(false);
    expect(overlayRegistry.ownerOf(ARCHIVES_CONTRIBUTION_IDS.askOverlay)).toBeUndefined();
    expect(useShell.getState().windows.some((windowState) => windowState.id === windowId)).toBe(false);
    expect(allTabs(useWorkspace.getState().root).some((tab) => tab.descriptor.kind === "note")).toBe(false);
  });

  it("deactivating Orion removes editor commands, actions, events, and its window", async () => {
    ensureBuiltinAppPlugins();
    const windowId = useShell.getState().openApp("orion");
    expect(registry.ownerOf("file.openProject")).toBe(BUILTIN_APP_PLUGIN_IDS.orion);
    expect(internalActionRegistry.ownerOf(ORION_CONTRIBUTION_IDS.openFileAction)).toBe(
      BUILTIN_APP_PLUGIN_IDS.orion,
    );
    expect(internalEventRegistry.ownerOf(ORION_CONTRIBUTION_IDS.claudeEvent)).toBe(
      BUILTIN_APP_PLUGIN_IDS.orion,
    );
    await expect(
      internalActionRegistry.dispatch(ORION_CONTRIBUTION_IDS.openFileAction, { path: 47 }),
    ).rejects.toThrow(/path must be a non-empty string/);

    expect(deactivateBuiltinAppPlugin(BUILTIN_APP_PLUGIN_IDS.orion)).toEqual([]);
    expect(appRegistry.has("orion")).toBe(false);
    expect(registry.has("file.openProject")).toBe(false);
    expect(internalActionRegistry.has(ORION_CONTRIBUTION_IDS.openFileAction)).toBe(false);
    expect(internalEventRegistry.has(ORION_CONTRIBUTION_IDS.claudeEvent)).toBe(false);
    expect(useShell.getState().windows.some((windowState) => windowState.id === windowId)).toBe(false);
  });

  it("deactivating XDesign removes its app, commands, bridge actions, and window", async () => {
    ensureBuiltinAppPlugins();
    const windowId = useShell.getState().openApp("xdesign");
    expect(registry.ownerOf("xdesign.exportToCode")).toBe(
      BUILTIN_APP_PLUGIN_IDS.xdesign,
    );
    await expect(
      internalActionRegistry.dispatch(XDESIGN_CONTRIBUTION_IDS.addRectAction, {
        x: 0,
        y: 0,
        w: -1,
        h: 100,
      }),
    ).rejects.toThrow(/w must be greater than zero/);

    expect(deactivateBuiltinAppPlugin(BUILTIN_APP_PLUGIN_IDS.xdesign)).toEqual([]);
    expect(appRegistry.has("xdesign")).toBe(false);
    expect(registry.has("app.openXDesign")).toBe(false);
    expect(registry.has("xdesign.exportToCode")).toBe(false);
    expect(internalActionRegistry.has(XDESIGN_CONTRIBUTION_IDS.applyAction)).toBe(false);
    expect(useShell.getState().windows.some((windowState) => windowState.id === windowId)).toBe(false);
  });

  it("Incubator owns its Dock/Spotlight descriptor, command and disposable window", () => {
    ensureBuiltinAppPlugins();
    expect(appRegistry.ownerOf("incubator")).toBe(BUILTIN_APP_PLUGIN_IDS.incubator);
    expect(registry.ownerOf("app.openIncubator")).toBe(BUILTIN_APP_PLUGIN_IDS.incubator);
    useShell.getState().openApp("incubator");
    expect(deactivateBuiltinAppPlugin(BUILTIN_APP_PLUGIN_IDS.incubator)).toEqual([]);
    expect(appRegistry.has("incubator")).toBe(false);
    expect(registry.has("app.openIncubator")).toBe(false);
    expect(useShell.getState().windows.some((w) => w.app === "incubator")).toBe(false);
  });

});
