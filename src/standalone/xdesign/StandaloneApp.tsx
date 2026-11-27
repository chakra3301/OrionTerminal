import { useCallback, useEffect, useState } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Menu, MenuItem, PredefinedMenuItem, Submenu } from "@tauri-apps/api/menu";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { message } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Home, Plus, Settings as SettingsIcon } from "lucide-react";
import { ErrorBoundary } from "@/app/ErrorBoundary";
import { EventBridge } from "@/app/EventBridge";
import { XDesignApp } from "@/apps/xdesign/XDesignApp";
import { loadXDesignPluginData, xdesignDisableReason } from "@/apps/xdesign/pluginContributions";
import { openProjectFile, saveProjectFile } from "@/apps/xdesign/projectFiles";
import { useXDProjects } from "@/apps/xdesign/projectsStore";
import { useXDesignSaveState } from "@/apps/xdesign/saveState";
import { ConfirmModalHost } from "@/components/ConfirmModal";
import { PromptModalHost } from "@/components/PromptModal";
import { ToastHost } from "@/components/ToastHost";
import { useQuitGuard } from "@/features/recovery/useQuitGuard";
import { useStartupBackupWarning } from "@/features/recovery/useStartupBackupWarning";
import { startFileDropOrchestrator } from "@/lib/fileDrop";
import { getAppState, getDb, setAppState } from "@/lib/db";
import { HotkeyHost } from "@/lib/hotkeys";
import { log } from "@/lib/log";
import { activateBuiltinAppPlugin, BUILTIN_APP_PLUGIN_IDS, deactivateBuiltinAppPlugin } from "@/plugins/builtinApps";
import { PluginOverlays } from "@/plugins/PluginOverlays";
import { useAppConfig, type AppConfigsPersist } from "@/store/appConfigStore";
import { useAgentsStore } from "@/store/agentsStore";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { useProvidersStore } from "@/store/providersStore";
import { useSkillsStore } from "@/store/skillsStore";
import { toast } from "@/store/toastStore";
import { loadAppearance, useAppearance } from "./appearance";
import { Settings, type SettingsSection } from "./Settings";
import wordmark from "./assets/wordmark.svg?url";
import { version } from "../../../package.json";

const APP = "XDesign";
activateBuiltinAppPlugin("xdesign");
if (import.meta.hot) {
  import.meta.hot.dispose(() => deactivateBuiltinAppPlugin(BUILTIN_APP_PLUGIN_IDS.xdesign));
}

async function hydrate() {
  await getDb();
  const [, models, configs, size] = await Promise.all([
    loadAppearance(),
    getAppState<Record<string, string>>("models"),
    getAppState<AppConfigsPersist>("appconfig"),
    getAppState<{ width: number; height: number }>("window_size"),
  ]);
  useModelPrefs.getState().hydrate(models);
  useAppConfig.getState().hydrate(configs);
  await Promise.all([
    useProvidersStore.getState().load(),
    useSkillsStore.getState().load(),
    useAgentsStore.getState().load(),
  ].map((load) => load.catch((error) => log.warn("Could not load AI configuration", error))));
  if (isTauri() && size) {
    await getCurrentWindow().setSize(new LogicalSize(size.width, size.height)).catch(log.warn);
  }
  await loadXDesignPluginData();
}

function report(label: string, error: unknown) {
  toast.error(label, { body: error instanceof Error ? error.message : String(error) });
}

const newProject = () => import("@/apps/xdesign/infinity/runtime").then(({ newInfinityProject }) => newInfinityProject());

const quitRisks = (ready: boolean) => {
  if (!ready) return ["XDesign is still starting."];
  const reason = xdesignDisableReason();
  return reason ? [reason.replace("before disabling the plugin", "before quitting")] : [];
};

async function installMenu(showSettings: () => void) {
  const item = (text: string, action: () => unknown, accelerator?: string) =>
    MenuItem.new({ text, accelerator, action: () => {
      void Promise.resolve().then(action).catch((error) => report(text, error));
    } });
  const separator = () => PredefinedMenuItem.new({ item: "Separator" });
  const about = () => message(`XDesign v${version}\nAn Orion Studio app`, { title: "About XDesign" });
  const app = await Submenu.new({ text: APP, items: await Promise.all([
    item("About XDesign", about),
    separator(),
    item("Settings…", showSettings, "CmdOrCtrl+,"),
    separator(),
    PredefinedMenuItem.new({ item: "Hide", text: "Hide XDesign" }),
    PredefinedMenuItem.new({ item: "HideOthers" }),
    PredefinedMenuItem.new({ item: "ShowAll" }),
    separator(),
    PredefinedMenuItem.new({ item: "Quit", text: "Quit XDesign" }),
  ]) });
  const file = await Submenu.new({ text: "File", items: await Promise.all([
    item("New Project", newProject, "CmdOrCtrl+N"),
    item("Open Project…", () => openProjectFile(), "CmdOrCtrl+O"),
    item("Save Project File…", saveProjectFile, "CmdOrCtrl+Shift+S"),
    separator(),
    item("Project Home", () => useXDProjects.getState().goHome()),
  ]) });
  const edit = await Submenu.new({ text: "Edit", items: await Promise.all(
    (["Cut", "Copy", "Paste", "SelectAll"] as const).map((name) => PredefinedMenuItem.new({ item: name })),
  ) });
  const window = await Submenu.new({ text: "Window", items: await Promise.all(
    (["Minimize", "Maximize", "Fullscreen", "CloseWindow"] as const).map((name) => PredefinedMenuItem.new({ item: name })),
  ) });
  const menu = await Menu.new({ items: [app, file, edit, window] });
  await menu.setAsAppMenu();
}

function useNativeWindow(ready: boolean, showSettings: () => void) {
  useEffect(() => {
    if (!isTauri() || !ready) return;
    const win = getCurrentWindow();
    let mounted = true;
    let resize: ReturnType<typeof setTimeout> | undefined;
    let fileRequests = Promise.resolve();
    const unlisteners: (() => void)[] = [];
    const track = (result: Promise<() => void>) => {
      void result.then((off) => { if (mounted) unlisteners.push(off); else off(); }).catch(log.warn);
    };
    const openFiles = () => {
      fileRequests = fileRequests.then(async () => {
        if (!mounted) return;
        const paths = await invoke<string[]>("xdesign_take_open_files");
        for (const path of paths) {
          try { await openProjectFile(path); } catch (error) { report("Project could not be opened", error); }
        }
      }).catch((error) => report("Project could not be opened", error));
    };
    track(listen("xdesign:open-files", openFiles).then((off) => { openFiles(); return off; }));
    track(startFileDropOrchestrator());
    track(win.onResized(({ payload }) => {
      clearTimeout(resize);
      resize = setTimeout(() => {
        const logical = payload.toLogical(window.devicePixelRatio);
        void setAppState("window_size", { width: logical.width, height: logical.height }).catch(log.warn);
      }, 400);
    }));
    void installMenu(showSettings).catch(log.warn);
    return () => {
      mounted = false;
      clearTimeout(resize);
      unlisteners.forEach((off) => off());
    };
  }, [ready, showSettings]);
}

function WindowChrome({ openSettings, editing }: { openSettings: () => void; editing: boolean }) {
  return (
    <header className="xds-titlebar" data-tauri-drag-region>
      <span className="xds-wordmark" style={{ maskImage: `url(${wordmark})` }} role="img" aria-label={APP} data-tauri-drag-region />
      <div className="xds-titlebar-spacer" data-tauri-drag-region />
      {editing && <button type="button" onClick={openSettings} title="Settings" aria-label="Settings"><SettingsIcon size={15} /></button>}
    </header>
  );
}

function ProjectSidebar({ openSettings }: { openSettings: () => void }) {
  return (
    <aside className="xds-sidebar" aria-label="XDesign workspace">
      <span className="xds-sidebar-label">Workspace</span>
      <span className="xds-nav current" aria-current="page"><Home size={15} /> Projects</span>
      <button type="button" className="xds-nav" onClick={() => void newProject().catch((error) => report("Project could not be created", error))}><Plus size={15} /> New project</button>
      <button type="button" className="xds-nav" onClick={() => void openProjectFile().catch((error) => report("Project could not be opened", error))}><FolderOpen size={15} /> Open project…</button>
      <button type="button" className="xds-nav xds-nav-settings" onClick={openSettings}><SettingsIcon size={15} /> Settings</button>
    </aside>
  );
}

function StatusBar() {
  const active = useXDProjects((s) => s.activeId);
  const count = useXDProjects((s) => s.registry.length);
  const dirty = useXDesignSaveState((s) => active ? s.documents[active] : undefined);
  return (
    <footer className="xds-statusbar" data-tauri-drag-region>
      <span className="xds-statusbar__item"><span className="xds-statusbar__dot" aria-hidden="true" />{dirty ? dirty.error ? "Save failed" : "Unsaved changes" : active ? "Project saved" : "Workspace ready"}</span>
      <span className="xds-statusbar__spacer" data-tauri-drag-region />
      <span className="xds-statusbar__item">{count} {count === 1 ? "project" : "projects"}</span>
      <span className="xds-statusbar__version">v{version}</span>
    </footer>
  );
}

let startup: Promise<void> | undefined;

export function StandaloneApp() {
  const [ready, setReady] = useState(false);
  const [failure, setFailure] = useState("");
  const editing = useXDProjects((s) => s.activeId !== null);
  const [settings, setSettings] = useState<SettingsSection | null>(null);
  const showSettings = useCallback(() => setSettings("appearance"), []);
  const closeSettings = useCallback(() => setSettings(null), []);

  useQuitGuard(ready || failure !== "", quitRisks, APP);
  useStartupBackupWarning(ready);
  useNativeWindow(ready, showSettings);

  useEffect(() => {
    useAppearance.getState().hydrate(undefined);
    if (!isTauri()) {
      setFailure("Open XDesign in the macOS app.");
      return;
    }
    let mounted = true;
    startup ??= hydrate();
    void startup.then(() => { if (mounted) setReady(true); }, (error) => {
      if (mounted) setFailure(error instanceof Error ? error.message : String(error));
    });
    return () => { mounted = false; };
  }, []);

  return (
    <>
      <HotkeyHost />
      {ready && <EventBridge xdesignOnly />}
      <div className="xds-window">
        <WindowChrome openSettings={showSettings} editing={editing} />
        <div className="xds-workspace ot-window-body" data-project-home={ready && !editing}>
          {ready && !editing && <ProjectSidebar openSettings={showSettings} />}
          {ready ? <ErrorBoundary label={APP} compact><XDesignApp /></ErrorBoundary> :
            <div className="xds-startup" role={failure ? "alert" : "status"}>{failure || "Loading XDesign…"}</div>}
        </div>
        {ready ? <StatusBar /> : <footer className="xds-statusbar" data-tauri-drag-region />}
      </div>
      <PluginOverlays />
      <Settings section={settings} close={closeSettings} select={setSettings} />
      <PromptModalHost />
      <ConfirmModalHost />
      <ToastHost />
    </>
  );
}
