import { contrast, type ThemeDesign } from "./themeDesign";

export type ThemeColors = { accent?: string; background?: string; glassOpacity?: number; stripeBlue?: string; stripeRed?: string };
export const COLOR_KEYS = ["accent", "background", "stripeBlue", "stripeRed"] as const;
export const isHexColor = (value: unknown): value is string => typeof value === "string" && /^#[\da-f]{6}$/i.test(value);
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
export const mixColor = (a: string, b: string, amount: number) => "#" + rgb(a).map((v, i) => Math.round(v + (rgb(b)[i]! - v) * amount).toString(16).padStart(2, "0")).join("");
export function onColor(color: string) {
  const dark = contrast(color, "#1f2328") >= 4.5 ? "#1f2328" : "#000000";
  return contrast(color, dark) >= contrast(color, "#ffffff") ? dark : "#ffffff";
}
function readable(color: string, surfaces: string[], ink: string) {
  let result = color;
  for (let i = 0; i <= 100; i++) {
    result = mixColor(color, ink, i / 100);
    if (surfaces.every(bg => contrast(result, bg) >= 4.5)) break;
  }
  return result;
}
const defaults: Record<string, Required<ThemeColors>> = {
  liquid: { accent: "#9ccbe6", background: "#121312", glassOpacity: .14, stripeBlue: "#0653b6", stripeRed: "#e22718" },
  minimal: { accent: "#9bc7d6", background: "#0b0c0d", glassOpacity: 1, stripeBlue: "#0653b6", stripeRed: "#e22718" },
  "bmw-m": { accent: "#1c69d4", background: "#000000", glassOpacity: 1, stripeBlue: "#0653b6", stripeRed: "#e22718" },
  "ivory-keep": { accent: "#745420", background: "#eae8e1", glassOpacity: .22, stripeBlue: "#0653b6", stripeRed: "#e22718" },
};
export function themeColorDefaults(theme: string, custom?: ThemeDesign): Required<ThemeColors> {
  return custom ? { ...defaults.liquid!, accent: custom.colors.accent, background: custom.colors.background, glassOpacity: custom.mode === "light" ? .22 : .88 } : defaults[theme] ?? defaults.liquid!;
}
export function normalizeThemeColors(value: unknown): ThemeColors {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>, result: ThemeColors = {};
  for (const key of COLOR_KEYS) if (isHexColor(v[key])) result[key] = v[key].toLowerCase();
  if (typeof v.glassOpacity === "number" && Number.isFinite(v.glassOpacity)) result.glassOpacity = Math.max(.08, Math.min(1, v.glassOpacity));
  return result;
}
export function themeColorVariables(theme: string, patch: ThemeColors, custom?: ThemeDesign): Record<string, string> {
  const c = { ...themeColorDefaults(theme, custom), ...patch };
  const light = custom ? custom.mode === "light" : theme === "ivory-keep";
  const ink = light ? "#1f2328" : "#f2f5f3";
  // A tint can span every hue while the chosen theme keeps its light/dark material.
  let background = c.background;
  const anchor = light ? "#ffffff" : "#000000";
  for (let i = 0; i <= 100 && contrast(ink, background) < (light ? 12 : 13); i++) background = mixColor(c.background, anchor, i / 100);
  const surfaces = [0, .03, .06, .1].map(amount => mixColor(background, ink, amount));
  const vars: Record<string, string> = {
    "--ui-accent": c.accent, "--ui-on-accent": onColor(c.accent),
    "--ui-accent-ink": readable(c.accent, surfaces, ink),
    "--ui-accent-hover": mixColor(c.accent, onColor(c.accent) === "#ffffff" ? "#000000" : "#ffffff", .12),
    "--ui-accent-pressed": mixColor(c.accent, onColor(c.accent) === "#ffffff" ? "#000000" : "#ffffff", .2),
    "--ui-stripe-blue": c.stripeBlue, "--ui-stripe-red": c.stripeRed,
  };
  if (patch.accent) {
    for (const key of ["--neon-cyan", "--xd-accent", "--light-accent", "--light-detail"]) vars[key] = vars["--ui-accent-ink"]!;
    for (const key of ["--neon-cyan-rgb", "--xd-accent-rgb", "--light-accent-rgb"]) vars[key] = rgb(vars["--ui-accent-ink"]!).join(",");
  }
  if (patch.background) {
    surfaces.forEach((value, i) => { vars[`--bg-${i}`] = value; vars[`--bg-${i}-solid`] = value; });
    vars["--t-primary"] = ink;
    vars["--t-secondary"] = readable(mixColor(ink, surfaces[0]!, .26), surfaces, ink);
    vars["--t-tertiary"] = readable(mixColor(ink, surfaces[0]!, .46), surfaces, ink);
    vars["--t-faint"] = mixColor(ink, surfaces[0]!, .64);
    vars["--t-on-accent"] = onColor(ink);
    vars["--light-material"] = surfaces[1]!;
    vars["--glass-border"] = ink + "22";
    vars["--glass-border-bright"] = ink + "44";
    if (theme === "minimal" || theme === "bmw-m" || custom?.finish === "solid") {
      vars["--glass-bg"] = surfaces[1]!; vars["--glass-bg-strong"] = surfaces[2]!; vars["--glass-bg-deep"] = surfaces[0]!;
    }
    vars["--ui-accent-ink"] = readable(c.accent, surfaces, ink);
  }
  if (patch.glassOpacity !== undefined || patch.background) vars["--ui-glass-opacity"] = String(c.glassOpacity);
  return vars;
}
