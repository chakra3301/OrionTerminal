import type { CSSProperties } from "react";
import { useThemeStore } from "@/store/themeStore";
import { DEFAULT_THEME_EXTRAS, useThemeExtras, type ThemeExtras } from "@/store/themeExtrasStore";
import { useVisualActivity } from "./useVisualActivity";
import { useBorderGeometry } from "./useBorderGeometry";
import { useMetalReflection } from "./useMetalReflection";
import "./effects.css";

function BorderLayer({ settings, active, theme }: { settings: ThemeExtras; active: boolean; theme: string }) {
  const { ref, active: moving } = useVisualActivity<HTMLDivElement>(active && settings.animate);
  const geometry = useBorderGeometry(ref, theme);
  useMetalReflection(ref, settings.border === "metal" && moving);
  const customBeam = settings.border === "beam" && settings.beamPalette === "custom";
  const style = {
    top: geometry?.top,
    right: geometry?.right,
    bottom: geometry?.bottom,
    left: geometry?.left,
    borderRadius: geometry?.radius,
    "--ot-border-strength": settings.strength,
    "--ot-beam-color": customBeam ? settings.beamGlow : undefined,
    "--ot-beam-light": customBeam ? settings.beamHighlight : undefined,
  } as CSSProperties;
  return <div ref={ref} className="ot-themed-border" aria-hidden="true" inert data-no-drag
    style={style} data-border={settings.border} data-moving={moving}
    data-palette={settings.border === "beam" ? settings.beamPalette : undefined}
    data-shape={settings.border === "beam" ? settings.beamSize : undefined}
    data-finish={settings.border === "metal" ? settings.metalPreset : undefined} />;
}

// A decorative sibling, never a wrapper around live editors: switching effects
// must not remount application state or change window/flex layout.
export function ThemeBorder({ active = true, preview }: { active?: boolean; preview?: ThemeExtras }) {
  const theme = useThemeStore((s) => s.theme);
  const saved = useThemeExtras((s) => s.themes[theme]);
  const settings = preview ?? saved ?? DEFAULT_THEME_EXTRAS;
  if (settings.border === "default" || settings.strength === 0) return null;
  return <BorderLayer settings={settings} active={active} theme={theme} />;
}
