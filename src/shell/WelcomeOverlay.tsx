import { useEffect, useState } from "react";
import { Folder } from "lucide-react";
import { useShell } from "@/shell/store/useShell";
import { useAppDescriptors } from "@/plugins/appRegistry";
import { countNotes, countAssets, listAllChats } from "@/lib/db";
import { useProjectStore } from "@/store/projectStore";
import { log } from "@/lib/log";
import { useOnboarding } from "@/features/onboarding/onboardingStore";

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 5) return "Late night.";
  if (h < 12) return "Good morning.";
  if (h < 17) return "Good afternoon.";
  if (h < 22) return "Good evening.";
  return "Late night.";
}

function formatTime(now = new Date()): string {
  return now
    .toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(/ /g, " ");
}

type Stats = { notes: number; chats: number; assets: number };

export function WelcomeOverlay() {
  const windows = useShell((s) => s.windows);
  const spotlightOpen = useShell((s) => s.spotlightOpen);
  const openApp = useShell((s) => s.openApp);
  const project = useProjectStore((s) => s.active);
  const recents = useProjectStore((s) => s.recents);
  const loadRecents = useProjectStore((s) => s.loadRecents);
  const switchToProject = useProjectStore((s) => s.switchToProject);
  const appDescriptors = useAppDescriptors();
  const enabledApps = new Set(appDescriptors.map((descriptor) => descriptor.id));
  const orionEnabled = enabledApps.has("orion");
  const archivesEnabled = enabledApps.has("archives");
  const xdesignEnabled = enabledApps.has("xdesign");
  const [now, setNow] = useState(() => new Date());
  const [stats, setStats] = useState<Stats | null>(null);

  const hasVisibleWindows = windows.some((w) => !w.minimized);

  // Tick the clock every minute so the greeting + time stay live.
  useEffect(() => {
    if (hasVisibleWindows) return;
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, [hasVisibleWindows]);

  // Read aggregate counts whenever we're about to surface.
  useEffect(() => {
    if (hasVisibleWindows) return;
    let cancelled = false;
    Promise.all([
      archivesEnabled ? countNotes() : Promise.resolve(0),
      archivesEnabled ? countAssets() : Promise.resolve(0),
      listAllChats(500),
    ])
      .then(([notes, assets, chats]) => {
        if (cancelled) return;
        const visibleChats = chats.filter(
          (chat) =>
            chat.origin === "rosie" ||
            (chat.origin === "orion" && orionEnabled) ||
            (chat.origin === "xdesign" && xdesignEnabled) ||
            ((chat.origin === "archives" || chat.origin === null) && archivesEnabled),
        );
        setStats({ notes, assets, chats: visibleChats.length });
      })
      .catch((e) => log.warn("welcome stats failed", e));
    return () => {
      cancelled = true;
    };
  }, [hasVisibleWindows, archivesEnabled, orionEnabled, xdesignEnabled]);

  // Pull recent projects so the switch chips below have data.
  useEffect(() => {
    if (hasVisibleWindows || !orionEnabled) return;
    void loadRecents();
  }, [hasVisibleWindows, orionEnabled, loadRecents]);

  if (hasVisibleWindows) return null;

  const isFirstLaunch =
    stats !== null && stats.notes === 0 && stats.chats === 0 && stats.assets === 0;

  return (
    <div
      className={`ot-welcome${spotlightOpen ? " dim" : ""}`}
      aria-hidden={spotlightOpen}
    >
      <div className="ot-welcome-card">
        <div className="ot-welcome-time">{formatTime(now)}</div>
        <div className="ot-welcome-greet">{greeting(now)}</div>
        <div className="ot-welcome-tag">Ready when you are.</div>
        <div className="ot-welcome-hint">
          <kbd>⌘K</kbd>
          <span>to begin</span>
        </div>
        {isFirstLaunch ? (
          <div className="ot-welcome-firstrun">
            <div className="ot-welcome-firstrun-title">Welcome to Orion Studio.</div>
            <div className="ot-welcome-firstrun-body">
              Take a quick tour of Studio, or open an app with its guide.
              Archives is for thinking, Orion for code, and XDesign for visuals.
            </div>
            <div className="ot-welcome-firstrun-actions">
              <button className="ui-button" type="button" onClick={() => useOnboarding.getState().start()}>
                <span>Quick tour</span>
              </button>
              {enabledApps.has("archives") && (
                <button className="ui-button" type="button" title="Open Archives 47 guide" onClick={() => useOnboarding.getState().start("archives")}>
                  <span>Archives 47</span>
                </button>
              )}
              {enabledApps.has("orion") && (
                <button className="ui-button" type="button" title="Open Orion guide" onClick={() => useOnboarding.getState().start("orion")}>
                  <span>Orion</span>
                </button>
              )}
              {enabledApps.has("xdesign") && (
                <button className="ui-button" type="button" title="Open XDesign guide" onClick={() => useOnboarding.getState().start("xdesign")}>
                  <span>XDesign</span>
                </button>
              )}
            </div>
          </div>
        ) : stats ? (
          <>
            <div className="ot-welcome-stats">
              {orionEnabled && project ? (
                <span className="ot-welcome-stat">
                  <span className="dot cyan" />
                  {project.name}
                </span>
              ) : null}
              <span className="ot-welcome-stat">
                {stats.notes.toLocaleString()} {stats.notes === 1 ? "note" : "notes"}
              </span>
              <span className="ot-welcome-sep" />
              <span className="ot-welcome-stat">
                {stats.chats.toLocaleString()} {stats.chats === 1 ? "chat" : "chats"}
              </span>
              <span className="ot-welcome-sep" />
              <span className="ot-welcome-stat">
                {stats.assets.toLocaleString()} {stats.assets === 1 ? "asset" : "assets"}
              </span>
            </div>
            {orionEnabled && recents.filter((p) => p.id !== project?.id).length > 0 && (
              <div className="ot-welcome-recents">
                {recents
                  .filter((p) => p.id !== project?.id)
                  .slice(0, 4)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="ot-welcome-recent"
                      title={p.root_path}
                      onClick={() => {
                        void switchToProject(p);
                        openApp("orion");
                      }}
                    >
                      <Folder size={10} color="var(--neon-cyan)" />
                      <span>{p.name}</span>
                    </button>
                  ))}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
