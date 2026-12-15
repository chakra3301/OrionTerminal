import { useEffect, useState } from "react";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { Search, Settings } from "lucide-react";
import { EventBridge } from "@/app/EventBridge";
import { ensureOrionTheme } from "@/apps/orion/monacoTheme";
import { OrionApp } from "@/apps/orion/OrionApp";
import { loadOrionPluginData } from "@/apps/orion/pluginContributions";
import { ConfirmModalHost } from "@/components/ConfirmModal";
import { PromptModalHost } from "@/components/PromptModal";
import { ToastHost } from "@/components/ToastHost";
import { RecoveryPanel } from "@/features/recovery/RecoveryPanel";
import { useDraftRecovery } from "@/features/recovery/useDraftRecovery";
import { useQuitGuard } from "@/features/recovery/useQuitGuard";
import { useStartupBackupWarning } from "@/features/recovery/useStartupBackupWarning";
import { startContextSnapshotter } from "@/lib/contextSnapshot";
import { getAppState, getDb, setAppState } from "@/lib/db";
import { startFileDropOrchestrator } from "@/lib/fileDrop";
import { HotkeyHost } from "@/lib/hotkeys";
import { log } from "@/lib/log";
import { PluginOverlays } from "@/plugins/PluginOverlays";
import { Spotlight } from "@/shell/Spotlight";
import { useAppConfig, type AppConfigsPersist } from "@/store/appConfigStore";
import { useAgentsStore } from "@/store/agentsStore";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { useProjectStore } from "@/store/projectStore";
import { useProvidersStore } from "@/store/providersStore";
import { useSettingsStore } from "@/store/settingsStore";
import { useSkillsStore } from "@/store/skillsStore";
import { registry } from "@/commands/registry";
import { loadAppearance } from "./appearance";
import { StandaloneSettings } from "./StandaloneSettings";
import { installEditorCommands, installNativeMenu } from "./commands";

type WindowSize = { width: number; height: number };

async function hydrate() {
  await getDb();
  installEditorCommands();
  const [models, appConfigs, size] = await Promise.all([
    getAppState<Record<string, string>>("models"),
    getAppState<AppConfigsPersist>("appconfig"),
    getAppState<WindowSize>("window_size"),
    loadAppearance(),
  ]);
  useModelPrefs.getState().hydrate(models);
  useAppConfig.getState().hydrate(appConfigs);

  for (const [name, load] of [
    ["providers", useProvidersStore.getState().load],
    ["skills", useSkillsStore.getState().load],
    ["agents", useAgentsStore.getState().load],
  ] as const) {
    await load().catch((error) => log.warn(`Could not load ${name}`, error));
  }
  await loadOrionPluginData();
  await ensureOrionTheme();
  if (size && size.width >= 900 && size.height >= 600) {
    await getCurrentWindow().setSize(new LogicalSize(size.width, size.height))
      .catch((error) => log.warn("Could not restore window size", error));
  }
  void installNativeMenu().catch((error) => log.warn("Could not install the Orion menu", error));
}

// Strict Mode can remount the view while startup is still in progress.
let startup: Promise<void> | undefined;

function useNativeWindow(ready: boolean) {
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setTimeout>;
    const win = getCurrentWindow();
    const unlisten = win.onResized(({ payload }) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { width, height } = payload.toLogical(window.devicePixelRatio);
        void setAppState("window_size", { width, height })
          .catch((error) => log.warn("Could not save window size", error));
      }, 400);
    });
    void unlisten.catch((error) => log.warn("Could not watch window size", error));
    const stopDrop = startFileDropOrchestrator();
    const stopSnapshot = startContextSnapshotter();
    return () => {
      clearTimeout(timer);
      void unlisten.then((off) => off(), () => {});
      void stopDrop.then((stop) => stop());
      stopSnapshot();
    };
  }, [ready]);
}

function TitleBar({ ready }: { ready: boolean }) {
  const project = useProjectStore((state) => state.active);
  return (
    <header
      className="orion-desktop-titlebar"
      onMouseDown={(event) => {
        if (event.button !== 0 || event.detail > 1 || (event.target as Element).closest("button")) return;
        void getCurrentWindow().startDragging().catch((error) => log.warn("Could not drag the window", error));
      }}
      onDoubleClick={(event) => {
        if ((event.target as Element).closest("button")) return;
        void getCurrentWindow().toggleMaximize().catch((error) => log.warn("Could not zoom the window", error));
      }}
    >
      <span className="orion-desktop-brand">Orion</span>
      {project && <span className="orion-desktop-project">{project.name}</span>}
      <div className="orion-desktop-actions">
        <button type="button" aria-label="Open Spotlight" title="Open Spotlight (⌘K)" disabled={!ready} onClick={() => void registry.run("palette.open")}><Search size={15} /></button>
        <button type="button" aria-label="Settings" title="Settings (⌘,)" disabled={!ready} onClick={() => useSettingsStore.getState().show()}><Settings size={15} /></button>
      </div>
    </header>
  );
}

export function StandaloneOrion() {
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const ready = status === "ready";
  useNativeWindow(ready);
  useQuitGuard(status !== "loading", undefined, "Orion");
  useDraftRecovery(ready);
  useStartupBackupWarning(ready);

  useEffect(() => {
    let active = true;
    startup ??= hydrate();
    void startup.then(() => {
      if (active) setStatus("ready");
    }, (error) => {
      log.error("Orion startup failed", error);
      if (active) setStatus("failed");
    });
    return () => { active = false; };
  }, []);

  return (
    <div className="orion-desktop">
      <TitleBar ready={ready} />
      <main className="orion-desktop-workspace ot-window-body">
        {ready ? <OrionApp /> : (
          <div className="orion-desktop-startup" role="status">
            {status === "loading" ? "Opening Orion…" : "Orion couldn’t open its workspace. Restart the app to try again."}
          </div>
        )}
      </main>
      {ready && <><HotkeyHost /><EventBridge /><Spotlight /><StandaloneSettings /><PluginOverlays /></>}
      <RecoveryPanel />
      <PromptModalHost />
      <ConfirmModalHost />
      <ToastHost />
    </div>
  );
}
