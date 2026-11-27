import { create } from "zustand";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getAppState, setAppState, type AppStateKey } from "@/lib/db";
import { serialQueue } from "@/lib/serialQueue";
import { log } from "@/lib/log";
import { useThemeStore } from "@/store/themeStore";
import { mixColor } from "@/features/settings/themeColors";
import { isDark, isHex, luminance } from "./color";

export type Appearance = {
  accent: string;
  background: string;
  /** Glass: see-through panes with the macOS blur behind them. Off = Solid. */
  frosted: boolean;
  /** Glass only: how strongly the background colour tints the glass, 0..1. */
  tint: number;
};

export const DEFAULT_TINT = 0.22;

/** Accepts whatever app_state returned and fills in defaults. */
export function normalizeAppearance(raw: unknown, defaults: Appearance): Appearance {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const hex = (v: unknown, d: string) => (typeof v === "string" && isHex(v) ? v.toLowerCase() : d);
  return {
    accent: hex(r.accent, defaults.accent),
    background: hex(r.background, defaults.background),
    frosted: typeof r.frosted === "boolean" ? r.frosted : defaults.frosted,
    tint: typeof r.tint === "number" && Number.isFinite(r.tint) ? Math.min(1, Math.max(0, r.tint)) : defaults.tint,
  };
}

function rgbList(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`;
}

/**
 * Glass alphas over the macOS blur, from the tint. The background colour only
 * tints the glass: the macOS material does the blur and the frosting, so the
 * desktop reads through as soft colour fields. The sidebar is a little clearer
 * than the main pane, and cards sit one small step up.
 */
export function glassAlphas(tint: number) {
  return { sidebar: tint * 0.75, surface: tint, raised: Math.min(1, tint + 0.1) };
}

/**
 * CSS variables for <html>. Ink tiers follow EMP (94/74/54/36%); surfaces are
 * the background mixed a little toward the ink, then made translucent when
 * frosted. `--bg-*` stay opaque so menus and popovers always read.
 */
export function appearanceVariables(a: Appearance, app: "orion" | "xdesign"): Record<string, string> {
  const dark = isDark(a.background);
  const f = glassAlphas(a.tint);
  const ink = dark ? "#f2f5f3" : "#1f2328";
  const inkRgb = rgbList(ink);
  const accentRgb = rgbList(a.accent);
  const mix = (inkPct: number) => `color-mix(in srgb, ${a.background} ${100 - inkPct}%, ${ink})`;
  const frost = (inkPct: number, alpha: number) =>
    a.frosted ? `color-mix(in srgb, ${mix(inkPct)} ${Math.round(alpha * 1000) / 10}%, transparent)` : mix(inkPct);
  const onAccent = luminance(a.accent) > 0.19 ? "#06090c" : "#ffffff";
  const vars: Record<string, string> = {
    "--ui-accent": a.accent,
    "--standalone-accent-rgb": accentRgb,
    "--ui-on-accent": onAccent,
    "--ui-accent-ink": `color-mix(in srgb, ${a.accent} 72%, ${ink})`,
    "--ui-accent-hover": `color-mix(in srgb, ${a.accent} 88%, ${ink})`,
    "--material-reading": frost(0, f.surface),
    "--material-navigation": frost(dark ? 3 : 3.5, f.sidebar),
    "--material-chrome": frost(dark ? 3 : 3.5, f.sidebar),
    "--material-control": frost(dark ? 6 : 1.5, f.raised),
    "--work-hover": `rgba(${accentRgb}, 0.06)`,
    "--work-selected": `rgba(${accentRgb}, ${dark ? 0.12 : 0.08})`,
    "--t-primary": `rgba(${inkRgb}, 0.94)`,
    "--t-secondary": `rgba(${inkRgb}, 0.74)`,
    "--t-tertiary": `rgba(${inkRgb}, 0.54)`,
    "--t-faint": `rgba(${inkRgb}, 0.36)`,
    "--t-on-accent": onAccent,
    "--glass-bg": frost(dark ? 6 : 1.5, f.raised),
    "--glass-bg-strong": frost(dark ? 6 : 1.5, f.raised),
    "--glass-bg-deep": mix(0),
    "--glass-border": `rgba(${inkRgb}, ${dark ? 0.1 : 0.08})`,
    "--glass-border-bright": `rgba(${inkRgb}, ${dark ? 0.18 : 0.15})`,
    "--glass-highlight": `rgba(${inkRgb}, 0.04)`,
    "--shadow-glow-green": "0 0 0 transparent",
    "--shadow-glow-cyan": "0 0 0 transparent",
    "--shadow-glow-magenta": "0 0 0 transparent",
  };
  // EMP's shapes and type in both Glass and Solid.
  Object.assign(vars, {
    "--r-sm": "2px",
    "--r-md": "3px",
    "--r-lg": "5px",
    "--r-xl": "5px",
    "--f-display": "-apple-system, BlinkMacSystemFont, 'SF Pro Text', system-ui, sans-serif",
  });
  [0, 3, 6, 10].forEach((pct, i) => {
    // Monaco and xterm need literal colors for their rendered surfaces.
    const surface = app === "orion" ? mixColor(a.background, ink, pct / 100) : mix(pct);
    vars[`--bg-${i}`] = surface;
    vars[`--bg-${i}-solid`] = surface;
  });
  // One accent, as in EMP. Semantic indicators and artwork keep their own colours.
  const accent = app === "xdesign" ? "magenta" : "cyan";
  vars[`--neon-${accent}`] = a.accent;
  vars[`--neon-${accent}-rgb`] = accentRgb;
  vars["--light-accent"] = a.accent;
  vars["--light-accent-rgb"] = accentRgb;
  if (app === "xdesign") {
    Object.assign(vars, {
      // The Skia viewport and the CSS pasteboards consume the same literal colour.
      "--xd-canvas-base": a.background,
      "--xds-surface": vars["--material-reading"],
      "--xds-sidebar": vars["--material-navigation"],
      "--xds-raised": vars["--material-control"],
      "--xds-line": vars["--glass-border"],
      "--xds-line-strong": vars["--glass-border-bright"],
      "--xds-hover": vars["--work-hover"],
      "--xds-selected": vars["--work-selected"],
      "--xds-accent": a.accent,
      "--xds-accent-rgb": accentRgb,
      "--xd-accent": a.accent,
      "--xd-accent-rgb": accentRgb,
      "--xds-rim": a.frosted ? `rgba(255, 255, 255, ${dark ? 0.12 : 0.45})` : vars["--glass-border"],
      "--xds-sheen": a.frosted ? `inset 0 1px 0 rgba(255, 255, 255, ${dark ? 0.08 : 0.5})` : "none",
    });
  }
  return vars;
}

export type AppearanceState = Appearance & {
  hydrate: (raw: unknown) => void;
  /** `persist: false` while a wheel is being dragged (preview only). */
  update: (patch: Partial<Appearance>, opts?: { persist?: boolean }) => void;
  reset: (key: "accent" | "background") => void;
};

export function createStandaloneAppearance(
  app: "orion" | "xdesign",
  defaults: Appearance,
  loadPrevious?: () => Promise<Partial<Appearance>>,
) {
  const stateKey = `${app}.standaloneAppearance` satisfies AppStateKey;
  const inOrder = serialQueue();
  let nativeTone: "light" | "dark" | undefined;

  const useAppearance = create<AppearanceState>((set, get) => {
    const commit = (next: Appearance, persist: boolean) => {
      const root = document.documentElement;
      const tone = isDark(next.background) ? "dark" : "light";
      const theme = tone === "dark" ? "minimal" : "ivory-keep";
      const applyVariables = () => {
        for (const [key, value] of Object.entries(appearanceVariables(next, app))) {
          root.style.setProperty(key, value);
        }
      };
      if (root.dataset.theme !== theme) {
        useThemeStore.getState().hydrate(theme, applyVariables);
      } else {
        applyVariables();
        if (app === "orion" && (next.background !== get().background || next.accent !== get().accent)) {
          useThemeStore.setState((state) => ({ appearanceRevision: state.appearanceRevision + 1 }));
        }
      }
      root.dataset[app === "xdesign" ? "xdsFrosted" : "orionFrosted"] = next.frosted ? "on" : "off";
      if (isTauri() && tone !== nativeTone) {
        nativeTone = tone;
        void getCurrentWindow().setTheme(tone).catch((error) => {
          if (nativeTone === tone) nativeTone = undefined;
          log.warn("Window theme failed", error);
        });
      }
      set(next);
      if (persist) {
        void inOrder(() => setAppState(stateKey, next)).catch((error) => log.warn("Appearance save failed", error));
      }
    };
    const current = (): Appearance => {
      const { accent, background, frosted, tint } = get();
      return { accent, background, frosted, tint };
    };
    return {
      ...defaults,
      hydrate: (raw) => commit(normalizeAppearance(raw, defaults), false),
      update: (patch, opts) => commit(normalizeAppearance({ ...current(), ...patch }, defaults), opts?.persist !== false),
      reset: (key) => commit({ ...current(), [key]: defaults[key] }, true),
    };
  });

  async function loadAppearance() {
    const raw = await getAppState(stateKey).catch(() => null);
    useAppearance.getState().hydrate(raw ?? await loadPrevious?.());
  }
  return { useAppearance, loadAppearance };
}
