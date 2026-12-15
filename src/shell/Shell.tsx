import { lazy, memo, Suspense, useEffect, useMemo, useState } from "react";
import { useShell } from "@/shell/store/useShell";
import { useAppDescriptors, type AppDescriptor } from "@/plugins/appRegistry";
import { Wallpaper } from "@/shell/Wallpaper";
import { MenuBar } from "@/shell/MenuBar";
import { Dock } from "@/shell/Dock";
import { WindowFrame } from "@/shell/WindowFrame";
import { WindowChrome } from "@/shell/WindowChrome";
import { WindowXActionsContext } from "@/shell/WindowXActionsContext";
import { WindowControlButtons, WindowControls } from "@/shell/WindowControls";
import { useStudioWindowChrome } from "@/shell/useStudioWindowChrome";
import { useStudioLayout } from "@/shell/store/studioLayout";
import "./windowX.css";
import { FullscreenNav } from "@/shell/FullscreenNav";
import { Spotlight } from "@/shell/Spotlight";
import { MonitorWidget } from "@/shell/MonitorWidget";
import { PromptModalHost } from "@/components/PromptModal";
import { ConfirmModalHost } from "@/components/ConfirmModal";
import { ToastHost } from "@/components/ToastHost";
import { RecoveryPanel } from "@/features/recovery/RecoveryPanel";
import { PluginOverlays } from "@/plugins/PluginOverlays";
import { CommunityPluginRuntimeHost } from "@/plugins/CommunityPluginRuntimeHost";
import { SandboxPluginFrame } from "@/plugins/SandboxPluginFrame";
import { WelcomeOverlay } from "@/shell/WelcomeOverlay";
import { WakeFlash } from "@/shell/WakeFlash";
import { RosieTaskChip } from "@/shell/RosieTaskChip";
import { useRosie } from "@/features/rosie/rosieStore";
import { CompanionClipTester } from "@/features/rosie/avatar/CompanionClipTester";
import { useCompanionOnScreen } from "@/features/rosie/avatar/companionPresence";
import { useProactiveCompanion } from "@/features/rosie/avatar/useProactiveCompanion";
import { ErrorBoundary } from "@/app/ErrorBoundary";

// three.js + r3f are heavy — keep the companion (and its 3D stack) out of the
// main bundle; it streams in after first paint.
const CompanionAvatar = lazy(() =>
  import("@/features/rosie/avatar/CompanionAvatar").then((m) => ({
    default: m.CompanionAvatar,
  })),
);
// The ROSIE chat surface drags react-markdown + highlight.js with it —
// keep that whole stack out of the main bundle. The store stays eager
// (cheap) so wake-word/commands can flip `open` before the UI ever loaded.
const Rosie = lazy(() =>
  import("@/features/rosie/Rosie").then((m) => ({ default: m.Rosie })),
);

/** Mounts ROSIE on first open and keeps it mounted after, so closing the
 * panel never discards a draft or mid-turn stream state. */
function RosieMount() {
  const open = useRosie((s) => s.open);
  const [everOpened, setEverOpened] = useState(false);
  useEffect(() => {
    if (open) setEverOpened(true);
  }, [open]);
  if (!everOpened) return null;
  return (
    <Suspense fallback={null}>
      <Rosie />
    </Suspense>
  );
}

function AppLoading() {
  return (
    <div className="ot-app-loading">
      <div className="ot-claude-orb" style={{ width: 28, height: 28 }} />
    </div>
  );
}

// A restored workspace can hide the companion from the first frame. Defer
// the GL context and model until first shown, then retain her pose across apps.
function CompanionMount() {
  const shown = useCompanionOnScreen();
  const [mounted, setMounted] = useState(shown);
  useEffect(() => { if (shown) setMounted(true); }, [shown]);
  return shown || mounted ? <CompanionAvatar /> : null;
}

const AppBody = memo(function AppBody({ descriptor }: { descriptor: AppDescriptor }) {
  if (descriptor.renderer.kind === "sandboxed-plugin") {
    return <SandboxPluginFrame pluginId={descriptor.renderer.pluginId} kind="ui" />;
  }
  const Component = descriptor.renderer.component;
  return (
    <Suspense fallback={<AppLoading />}>
      <Component />
    </Suspense>
  );
});

export function Shell() {
  const windows = useShell((s) => s.windows);
  const focusedId = useShell((s) => s.focusedWindowId);
  const apps = useAppDescriptors();
  const appById = useMemo(() => new Map(apps.map((app) => [app.id, app])), [apps]);
  const layout = useStudioLayout((s) => s.layout);
  const inWindowX = layout === "windowx";
  const [accentHost, setAccentHost] = useState<HTMLDivElement | null>(null);
  const [pinsHost, setPinsHost] = useState<HTMLDivElement | null>(null);
  const [utilitiesHost, setUtilitiesHost] = useState<HTMLDivElement | null>(null);
  const actionHosts = useMemo(() => accentHost && pinsHost && utilitiesHost
    ? { accent: accentHost, pins: pinsHost, utilities: utilitiesHost }
    : null, [accentHost, pinsHost, utilitiesHost]);
  const nativeChrome = useStudioWindowChrome(inWindowX);
  const active = windows.find((w) => w.id === focusedId && !w.minimized && appById.has(w.app));
  useProactiveCompanion();

  // Prefetch the ROSIE chunk once boot has settled so the first ⌘⇧K /
  // wake-word open renders instantly; rendering stays deferred until then.
  useEffect(() => {
    const t = setTimeout(() => void import("@/features/rosie/Rosie"), 3000);
    return () => clearTimeout(t);
  }, []);

  return (
    <>
      <RecoveryPanel />
      {!inWindowX && <><Wallpaper /><MenuBar /><WelcomeOverlay /></>}
      <div className="ot-studio-workspace" data-layout={layout}
        data-native-chrome={nativeChrome ? "custom" : undefined} onMouseDown={nativeChrome?.drag}>
        {inWindowX && (
          <WindowChrome className="ot-windowx-chrome" label="WindowX workspace" rail={
            <aside className="ot-windowx-rail" aria-label="Studio rail">
              <div className="ot-windowx-controls">
                {nativeChrome
                  ? <WindowControlButtons windowLabel="Orion Studio" actions={nativeChrome.actions} />
                  : active && <WindowControls window={active} fixedWorkspace
                    windowLabel={active.app === "browser" ? "browser window" : "workspace"}
                    onClose={active.app === "browser" ? () => useShell.getState().closeWindow(active.id) : undefined} />}
              </div>
              <div className="ot-windowx-accent" ref={setAccentHost}>
                <span className="ot-window-accent-strip" aria-hidden="true">
                  <span className="ot-windowx-accent-elbow" />
                </span>
              </div>
              <Dock placement="rail" />
              <div className="ot-windowx-app-pins" ref={setPinsHost} />
              <span className="ot-window-rail-slit" aria-hidden="true" />
              <div className="ot-windowx-app-actions" ref={setUtilitiesHost} />
            </aside>
          }>
            {!active && <>
              {nativeChrome && <div className="ot-windowx-empty-drag" data-window-drag />}
              <div className="ot-windowx-empty">
                <span>Orion Studio</span>
                <p>Choose an app from the rail to open a workspace.</p>
              </div>
            </>}
          </WindowChrome>
        )}
        <div className="ot-windows-layer">
          {windows.map((w) => {
            if (w.minimized) return null;
            const descriptor = appById.get(w.app);
            if (!descriptor) return null;
            // Preserve each keyed app (including its editor/pty) across layout
            // changes. Only fully covered OS windows or inactive WindowX apps
            // are occluded; the native Browser also consumes this signal.
            const occluded = inWindowX ? w.id !== active?.id : windows.some(
              (o) => (o.maximized || o.fullscreen) && !o.minimized && o.id !== w.id && o.z > w.z,
            );
            return (
              <WindowFrame
                key={w.id}
                window={w}
                focused={focusedId === w.id}
                occluded={occluded}
                mode={inWindowX ? "workspace" : "floating"}
                title={descriptor.window.title}
                subtitle={descriptor.window.subtitle}
                statusInTitle={w.app === "archives"}
              >
                <WindowXActionsContext.Provider value={inWindowX ? (w.id === active?.id ? actionHosts : null) : undefined}>
                  <ErrorBoundary label={descriptor.window.title} compact>
                    <AppBody descriptor={descriptor} />
                  </ErrorBoundary>
                </WindowXActionsContext.Provider>
              </WindowFrame>
            );
          })}
        </div>
      </div>
      {!inWindowX && <><FullscreenNav /><Dock /></>}
      <Spotlight />
      <PromptModalHost />
      <ConfirmModalHost />
      <ToastHost />
      <PluginOverlays />
      <CommunityPluginRuntimeHost />
      {!inWindowX && <MonitorWidget />}
      <ErrorBoundary label="R.O.S.I.E" compact>
        <RosieMount />
      </ErrorBoundary>
      <ErrorBoundary label="Companion" compact>
        <Suspense fallback={null}>
          <CompanionMount />
        </Suspense>
      </ErrorBoundary>
      <CompanionClipTester />
      <RosieTaskChip />
      <WakeFlash />
    </>
  );
}
