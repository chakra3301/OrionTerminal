import { SlidersHorizontal, Mic, MicOff, Loader2 } from "lucide-react";
import { useControlPanel } from "@/store/controlPanelStore";
import { useShell, focusedApp } from "@/shell/store/useShell";
import { useAppDescriptors } from "@/plugins/appRegistry";
import { useClock } from "@/shell/useClock";
import { useVoice } from "@/store/voiceStore";
import { useContextMenu } from "@/components/ContextMenu";
import { buildMenu, appMenu } from "@/shell/menus";
import { NotificationCenter } from "@/shell/NotificationCenter";
import { SpotifyWidget } from "@/shell/SpotifyWidget";
import { ThemeBorder } from "@/components/effects/ThemeBorder";
import { BrandMark } from "@/components/BrandMark";

// Twelve bars driven by CSS animations. Heights/delays are pseudo-random
// (hand-picked) so each bar moves on its own beat — gives the impression of
// a live waveform without actually sampling audio.
const WAVE_BARS: Array<{ delay: number; duration: number; peak: number }> = [
  { delay: 0,    duration: 0.95, peak: 0.55 },
  { delay: 0.12, duration: 0.78, peak: 0.85 },
  { delay: 0.24, duration: 1.10, peak: 0.7  },
  { delay: 0.36, duration: 0.82, peak: 0.95 },
  { delay: 0.04, duration: 1.04, peak: 0.6  },
  { delay: 0.18, duration: 0.88, peak: 0.78 },
  { delay: 0.30, duration: 1.16, peak: 0.5  },
  { delay: 0.08, duration: 0.92, peak: 0.88 },
  { delay: 0.22, duration: 0.74, peak: 0.62 },
  { delay: 0.34, duration: 1.08, peak: 0.92 },
  { delay: 0.16, duration: 0.86, peak: 0.7  },
  { delay: 0.28, duration: 0.98, peak: 0.45 },
];

const DEFAULT_MENU = ["File", "Edit", "View", "Window"];

function VoiceIndicator() {
  const status = useVoice((s) => s.status);
  const amplitude = useVoice((s) => s.amplitude);
  const toggle = useVoice((s) => s.toggle);
  const toggleListening = useVoice((s) => s.toggleListening);
  const listenMode = useVoice((s) => s.listenMode);
  const error = useVoice((s) => s.error);

  const recording = status === "recording";
  const transcribing = status === "transcribing";
  const loading = status === "loading_model";
  const listening = status === "listening" || (listenMode && !recording);
  const busy = transcribing || loading;
  // Amplitude-driven bars whenever the mic is live (recording OR listening).
  const live = recording || listening;
  const label =
    status === "error"
      ? error ?? "Voice error"
      : recording
        ? `Recording — input ${Math.round(amplitude * 100)}% · click to stop`
        : transcribing
          ? "Transcribing…"
          : loading
            ? "Loading speech model…"
            : listening
              ? `Listening for "Rosie…" — ${Math.round(amplitude * 100)}% · ⌘⇧J to stop`
              : "Click or ⌘⇧V to speak · ⌘⇧J for wake-word mode";

  const Icon = status === "error" ? MicOff : busy ? Loader2 : Mic;
  const stateClass = recording
    ? "active"
    : listening
      ? "listening"
      : busy
        ? "busy"
        : status === "error"
          ? "error"
          : "";

  return (
    <button
      type="button"
      className={`ot-mb-wave ${stateClass}`}
      title={label}
      onClick={() => void toggle()}
      onContextMenu={(e) => {
        // Right-click toggles wake-word (ambient) listening.
        e.preventDefault();
        void toggleListening();
      }}
      disabled={busy}
    >
      <Icon
        size={11}
        className={`ot-mb-wave-icon${busy ? " spin" : ""}`}
      />
      <div className="ot-mb-wave-bars">
        {WAVE_BARS.map((b, i) => {
          // While the mic is live (recording or ambient listening), drive
          // bar height from real amplitude (tiny per-bar offset so they
          // don't all twin). Otherwise let the CSS ambient animation run.
          if (live) {
            const wobble = ((i * 37) % 11) / 30; // 0..0.36, stable per bar
            const peak = Math.min(1, amplitude + wobble);
            return (
              <span
                key={i}
                className="ot-mb-wave-bar live"
                style={{ ["--peak" as string]: peak.toFixed(3) }}
              />
            );
          }
          return (
            <span
              key={i}
              className="ot-mb-wave-bar"
              style={{
                animationDelay: `${b.delay}s`,
                animationDuration: `${b.duration}s`,
                ["--peak" as string]: b.peak,
              }}
            />
          );
        })}
      </div>
    </button>
  );
}

function MenuClock() {
  const time = useClock();
  const clockText = time.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const dateText = time.toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  return <>
    <span style={{ color: "var(--t-tertiary)" }}>{dateText}</span>
    <span style={{ color: "var(--t-primary)" }}>{clockText}</span>
  </>;
}

export function MenuBar() {
  const app = useShell(focusedApp);
  const descriptors = useAppDescriptors();
  const descriptor = app ? descriptors.find((candidate) => candidate.id === app) : null;
  const { openUnder, menu } = useContextMenu();

  const items = descriptor?.menuNames ?? DEFAULT_MENU;
  const appLabel = descriptor?.name ?? "Desktop";

  return (
    <div className="ot-menubar">
      <ThemeBorder />
      <div className="ot-menubar-logo">
        <BrandMark decorative className="ot-menubar-mark" />
        <span>ORION STUDIO</span>
      </div>
      <div className="ot-menubar-sep" />
      <div className="ot-menubar-items">
        <button
          type="button"
          className="ot-menubar-app"
          onClick={(e) => openUnder(e.currentTarget, appMenu())}
        >
          {appLabel}
        </button>
        {items.map((it) => (
          <button
            type="button"
            key={it}
            onClick={(e) => openUnder(e.currentTarget, buildMenu(app ?? null, it))}
          >
            {it}
          </button>
        ))}
      </div>
      {menu}
      <div className="ot-menubar-spacer" />
      <div className="ot-menubar-status">
        <SpotifyWidget />
        <VoiceIndicator />
        <NotificationCenter />
        <button
          type="button"
          className="pill"
          title="Configure models and accounts. Connection status is shown per provider."
          onClick={() => useControlPanel.getState().show("providers")}
        >
          <SlidersHorizontal size={12} aria-hidden />
          AI · SETTINGS
        </button>
        <MenuClock />
      </div>
    </div>
  );
}
