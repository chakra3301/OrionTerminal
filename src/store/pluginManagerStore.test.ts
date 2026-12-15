import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setAppState, updateNote } from "@/lib/db";
import { registry } from "@/commands/registry";
import { appRegistry } from "@/plugins/appRegistry";
import { BUILTIN_APP_PLUGIN_IDS } from "@/plugins/builtinApps";
import { internalPluginHost } from "@/plugins/host";
import { internalEventRegistry } from "@/plugins/internalEventRegistry";
import { internalActionRegistry } from "@/plugins/internalActionRegistry";
import { overlayRegistry } from "@/plugins/overlayRegistry";
import { useAppChat } from "@/store/appChatStore";
import {
  clearArchivesActivities,
  setArchivesActivity,
} from "@/apps/archives/runtimeActivity";
import { XDESIGN_CONTRIBUTION_IDS } from "@/apps/xdesign/pluginContributions";
import {
  clearXDesignActivities,
  setXDesignActivity,
} from "@/apps/xdesign/runtimeActivity";
import { useChatStore } from "@/store/chatStore";
import { useInlineEditStore } from "@/store/inlineEditStore";
import {
  clearOrionActivities,
  setOrionActivity,
} from "@/apps/orion/runtimeActivity";
import { ORION_CONTRIBUTION_IDS } from "@/apps/orion/pluginContributions";
import { beginLiveTerminal } from "@/apps/orion/terminalActivity";
import { usePluginManager } from "./pluginManagerStore";
import { useNotesStore, type Note } from "./notesStore";
import { emptyDoc, flushActive, useXDProjects } from "@/apps/xdesign/projectsStore";
import { useXDesign } from "@/apps/xdesign/store";
import { useXDesignSaveState } from "@/apps/xdesign/saveState";
import { useHtmlArtifact } from "@/apps/xdesign/htmlArtifactStore";

vi.mock("@/lib/db", () => ({ setAppState: vi.fn(async () => {}), updateNote: vi.fn(async () => {}), logActivity: vi.fn(async () => {}) }));
vi.mock("@/lib/log", () => ({
  log: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

function reset() {
  internalPluginHost.reset();
  appRegistry.clear();
  registry._reset();
  usePluginManager.setState({
    hydrated: false,
    disabledIds: [],
    busyIds: [],
    error: null,
  });
  internalEventRegistry.clear();
  internalActionRegistry.clear();
  overlayRegistry.clear();
  clearArchivesActivities();
  clearXDesignActivities();
  clearOrionActivities();
  useChatStore.setState({ active: null, running: false, pendingAssistantId: null });
  useInlineEditStore.getState().reset();
  const threads = useAppChat.getState().threads;
  useAppChat.setState({
    threads: {
      ...threads,
      archives: {
        ...threads.archives,
        running: false,
        pendingAssistantId: null,
        activeStreamId: null,
      },
      xdesign: {
        ...threads.xdesign,
        running: false,
        pendingAssistantId: null,
        activeStreamId: null,
      },
    },
  });
  useXDesignSaveState.setState({ documents: {}, names: {} });
  useNotesStore.setState({ notes: new Map(), pendingWrites: new Set(), saving: new Set(), deleting: new Set(), drafts: new Map(), saveErrors: new Map(), loadError: null });
  vi.clearAllMocks();
}

beforeEach(reset);
afterEach(reset);

describe("plugin enablement persistence", () => {
  it("blocks Archives disable for staged/failed notes and permits it after retry", async () => {
    vi.useFakeTimers();
    try {
      usePluginManager.getState().hydrate(null);
      const note: Note = { id: "note-fixture", title: "Old", blocks: [], plaintext: "", parentId: null,
        kind: "note", location: "", collectionId: null, tags: [], favorite: false, createdAt: 1, updatedAt: 1 };
      useNotesStore.setState({ notes: new Map([[note.id, note]]) });
      useNotesStore.getState().stageTitle(note.id, "Retain me");
      expect(await usePluginManager.getState().setEnabled(BUILTIN_APP_PLUGIN_IDS.archives, false)).toBe(false);
      vi.mocked(updateNote).mockRejectedValueOnce(new Error("note disk full"));
      await expect(useNotesStore.getState().flushNote(note.id)).rejects.toThrow(/disk full/);
      expect(useNotesStore.getState().saving.size).toBe(0);
      expect(await usePluginManager.getState().setEnabled(BUILTIN_APP_PLUGIN_IDS.archives, false)).toBe(false);
      expect(usePluginManager.getState().error).toMatch(/unsaved notes/);
      expect(useNotesStore.getState().get(note.id)?.title).toBe("Retain me");
      await useNotesStore.getState().flushNote(note.id);
      expect(await usePluginManager.getState().setEnabled(BUILTIN_APP_PLUGIN_IDS.archives, false)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it("keeps XDesign enabled after an actual subscribed autosave failure until retry succeeds", async () => {
    vi.useFakeTimers();
    try {
      usePluginManager.getState().hydrate(null);
      useXDProjects.setState({ ready: true, transitioning: true });
      useXDesign.getState().hydrate(emptyDoc());
      useHtmlArtifact.getState().setProject("save-fixture");
      useXDProjects.setState({ activeId: "save-fixture", registry: [{ id: "save-fixture", name: "Fixture", createdAt: 1, updatedAt: 1 }], transitioning: false });
      vi.mocked(setAppState).mockRejectedValueOnce(new Error("disk full"));
      useXDesign.getState().addShape({ kind: "rect", x: 0, y: 0, w: 20, h: 20, fill: "#ffffff", stroke: "transparent", strokeWidth: 0, radius: 0 });
      await vi.advanceTimersByTimeAsync(450);
      expect(useXDesignSaveState.getState().documents["save-fixture"]?.error).toMatch(/disk full/);
      expect(await usePluginManager.getState().setEnabled(BUILTIN_APP_PLUGIN_IDS.xdesign, false)).toBe(false);
      expect(usePluginManager.getState().error).toMatch(/unsaved work/);
      expect(useXDProjects.getState().activeId).toBe("save-fixture");
      expect(useXDesign.getState().shapes).toHaveLength(1);
      await flushActive();
      expect(useXDesignSaveState.getState().documents["save-fixture"]).toBeUndefined();
      expect(await usePluginManager.getState().setEnabled(BUILTIN_APP_PLUGIN_IDS.xdesign, false)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
  it("fails closed until persisted state is hydrated", () => {
    expect(usePluginManager.getState().isEnabled(BUILTIN_APP_PLUGIN_IDS.incubator)).toBe(false);
    expect(appRegistry.list()).toEqual([]);
  });

  it("activates only the core apps for the persisted first-install defaults", () => {
    usePluginManager.getState().hydrate({ version: 1, disabled: [BUILTIN_APP_PLUGIN_IDS.incubator] });
    expect(appRegistry.list().map(app => app.id).sort()).toEqual(["archives", "browser", "daw", "orion", "xdesign"]);
    expect(registry.has("app.openHermes")).toBe(false);
    expect(registry.has("app.openCommandCenter")).toBe(false);
  });

  it("persists Incubator disablement through the existing plugin lifecycle", async () => {
    usePluginManager.getState().hydrate(null);
    expect(appRegistry.has("incubator")).toBe(true);
    expect(await usePluginManager.getState().setEnabled(BUILTIN_APP_PLUGIN_IDS.incubator, false)).toBe(true);
    expect(appRegistry.has("incubator")).toBe(false);
    expect(registry.has("app.openIncubator")).toBe(false);
    expect(setAppState).toHaveBeenCalledWith("plugins.state", { version: 1, disabled: [BUILTIN_APP_PLUGIN_IDS.incubator] });
  });

  it("preserves legacy implicit enablement when no first-install defaults were seeded", () => {
    usePluginManager.getState().hydrate(null);
    expect(appRegistry.has("incubator")).toBe(true);
    expect(registry.has("app.openIncubator")).toBe(true);
    expect(usePluginManager.getState().disabledIds).toEqual([]);
  });

  it("ignores retired IDs in old profiles and cannot reactivate their plugins", async () => {
    const retired = ["@orion/hermes", "@orion/command-center"];
    usePluginManager.getState().hydrate({ version: 1, disabled: [...retired, BUILTIN_APP_PLUGIN_IDS.incubator] });
    expect(usePluginManager.getState().disabledIds).toEqual([BUILTIN_APP_PLUGIN_IDS.incubator]);
    for (const id of retired) {
      expect(usePluginManager.getState().isEnabled(id)).toBe(false);
      expect(await usePluginManager.getState().setEnabled(id, true)).toBe(false);
    }
    expect(setAppState).not.toHaveBeenCalled();
  });

  it("rolls back the app and its command when plugin persistence fails", async () => {
    usePluginManager.getState().hydrate(null);
    vi.mocked(setAppState).mockRejectedValueOnce(new Error("disk unavailable"));
    expect(await usePluginManager.getState().setEnabled(BUILTIN_APP_PLUGIN_IDS.incubator, false)).toBe(false);
    expect(usePluginManager.getState().disabledIds).toEqual([]);
    expect(appRegistry.has("incubator")).toBe(true);
    expect(registry.has("app.openIncubator")).toBe(true);
    expect(setAppState).toHaveBeenLastCalledWith("plugins.state", { version: 1, disabled: [] });
  });

  it("hydrates Archives as disabled before contributions or windows restore", () => {
    usePluginManager.getState().hydrate({
      version: 1,
      disabled: [BUILTIN_APP_PLUGIN_IDS.archives],
    });

    expect(appRegistry.has("archives")).toBe(false);
    expect(registry.has("note.quickCapture")).toBe(false);
    expect(internalActionRegistry.has("open_note")).toBe(false);
    expect(overlayRegistry.ownerOf("archives.overlay.ask")).toBeUndefined();
  });

  it("persists and disposes Archives contributions immediately", async () => {
    usePluginManager.getState().hydrate(null);
    expect(registry.ownerOf("note.quickCapture")).toBe(BUILTIN_APP_PLUGIN_IDS.archives);
    expect(internalActionRegistry.has("open_note")).toBe(true);
    expect(overlayRegistry.ownerOf("archives.overlay.ask")).toBe(
      BUILTIN_APP_PLUGIN_IDS.archives,
    );

    const ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.archives, false);

    expect(ok).toBe(true);
    expect(setAppState).toHaveBeenCalledWith("plugins.state", {
      version: 1,
      disabled: [BUILTIN_APP_PLUGIN_IDS.archives],
    });
    expect(appRegistry.has("archives")).toBe(false);
    expect(registry.has("note.quickCapture")).toBe(false);
    expect(internalActionRegistry.has("open_note")).toBe(false);
    expect(overlayRegistry.ownerOf("archives.overlay.ask")).toBeUndefined();
  });

  it("blocks Archives disable while its Claude rail is running", async () => {
    usePluginManager.getState().hydrate(null);
    const threads = useAppChat.getState().threads;
    useAppChat.setState({
      threads: {
        ...threads,
        archives: { ...threads.archives, running: true },
      },
    });

    const ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.archives, false);

    expect(ok).toBe(false);
    expect(setAppState).not.toHaveBeenCalled();
    expect(appRegistry.has("archives")).toBe(true);
    expect(usePluginManager.getState().error).toMatch(/Claude response/);
  });

  it("blocks Archives disable while owned background work is active", async () => {
    usePluginManager.getState().hydrate(null);
    setArchivesActivity("learn", true, "Archives Learn is running.");

    const ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.archives, false);

    expect(ok).toBe(false);
    expect(setAppState).not.toHaveBeenCalled();
    expect(appRegistry.has("archives")).toBe(true);
    expect(usePluginManager.getState().error).toBe("Archives Learn is running.");
  });

  it("persists and disposes Orion commands, actions, and event handlers", async () => {
    usePluginManager.getState().hydrate(null);
    expect(registry.ownerOf("file.openProject")).toBe(BUILTIN_APP_PLUGIN_IDS.orion);
    expect(internalActionRegistry.ownerOf(ORION_CONTRIBUTION_IDS.openFileAction)).toBe(
      BUILTIN_APP_PLUGIN_IDS.orion,
    );
    expect(internalEventRegistry.ownerOf(ORION_CONTRIBUTION_IDS.claudeEvent)).toBe(
      BUILTIN_APP_PLUGIN_IDS.orion,
    );

    const ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.orion, false);

    expect(ok).toBe(true);
    expect(setAppState).toHaveBeenCalledWith("plugins.state", {
      version: 1,
      disabled: [BUILTIN_APP_PLUGIN_IDS.orion],
    });
    expect(appRegistry.has("orion")).toBe(false);
    expect(registry.has("file.openProject")).toBe(false);
    expect(internalActionRegistry.has(ORION_CONTRIBUTION_IDS.openFileAction)).toBe(false);
    expect(internalEventRegistry.has(ORION_CONTRIBUTION_IDS.claudeEvent)).toBe(false);
  });

  it("blocks Orion disable during AI work and owned background work", async () => {
    usePluginManager.getState().hydrate(null);
    useChatStore.setState({ running: true });
    let ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.orion, false);
    expect(ok).toBe(false);
    expect(usePluginManager.getState().error).toMatch(/AI response/);

    useChatStore.setState({ running: false });
    usePluginManager.setState({ error: null });
    setOrionActivity("git-push", true, "Orion Git push is running.");
    ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.orion, false);
    expect(ok).toBe(false);
    expect(usePluginManager.getState().error).toBe("Orion Git push is running.");
    expect(setAppState).not.toHaveBeenCalled();
  });

  it("blocks Orion disable while an interactive terminal is live", async () => {
    usePluginManager.getState().hydrate(null);
    const endTerminal = beginLiveTerminal();
    try {
      const ok = await usePluginManager
        .getState()
        .setEnabled(BUILTIN_APP_PLUGIN_IDS.orion, false);
      expect(ok).toBe(false);
      expect(usePluginManager.getState().error).toMatch(/Close every Orion terminal/);
      expect(setAppState).not.toHaveBeenCalled();
    } finally {
      endTerminal();
    }
  });

  it("persists and disposes XDesign commands and bridge actions", async () => {
    usePluginManager.getState().hydrate(null);
    expect(registry.ownerOf("xdesign.present")).toBe(BUILTIN_APP_PLUGIN_IDS.xdesign);
    expect(internalActionRegistry.ownerOf(XDESIGN_CONTRIBUTION_IDS.applyAction)).toBe(
      BUILTIN_APP_PLUGIN_IDS.xdesign,
    );

    const ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.xdesign, false);

    expect(ok).toBe(true);
    expect(setAppState).toHaveBeenCalledWith("plugins.state", {
      version: 1,
      disabled: [BUILTIN_APP_PLUGIN_IDS.xdesign],
    });
    expect(appRegistry.has("xdesign")).toBe(false);
    expect(registry.has("xdesign.present")).toBe(false);
    expect(internalActionRegistry.has(XDESIGN_CONTRIBUTION_IDS.applyAction)).toBe(false);
  });

  it("blocks XDesign disable during Claude and owned background work", async () => {
    usePluginManager.getState().hydrate(null);
    const threads = useAppChat.getState().threads;
    useAppChat.setState({
      threads: {
        ...threads,
        xdesign: { ...threads.xdesign, running: true },
      },
    });
    let ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.xdesign, false);
    expect(ok).toBe(false);
    expect(usePluginManager.getState().error).toMatch(/XDesign AI response/);

    useAppChat.setState({
      threads: {
        ...useAppChat.getState().threads,
        xdesign: { ...useAppChat.getState().threads.xdesign, running: false },
      },
    });
    usePluginManager.setState({ error: null });
    setXDesignActivity("image", true, "XDesign image generation is running.");
    ok = await usePluginManager
      .getState()
      .setEnabled(BUILTIN_APP_PLUGIN_IDS.xdesign, false);
    expect(ok).toBe(false);
    expect(usePluginManager.getState().error).toBe("XDesign image generation is running.");
    expect(setAppState).not.toHaveBeenCalled();
  });

  it("hydrates Orion as disabled and ignores unknown plugin ids", () => {
    usePluginManager.getState().hydrate({
      version: 1,
      disabled: [BUILTIN_APP_PLUGIN_IDS.orion, "@orion/unknown"],
    });
    expect(usePluginManager.getState().disabledIds).toEqual([
      BUILTIN_APP_PLUGIN_IDS.orion,
    ]);
    expect(appRegistry.has("orion")).toBe(false);
    expect(registry.has("file.openProject")).toBe(false);
  });
});
