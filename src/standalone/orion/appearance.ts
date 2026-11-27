import { normalizeThemeColors, themeColorDefaults } from "@/features/settings/themeColors";
import { getAppState } from "@/lib/db";
import { customThemeFor, useThemeStore, type ThemeName } from "@/store/themeStore";
import { createStandaloneAppearance, DEFAULT_TINT, type Appearance } from "../shared/appearance";

export const DEFAULT_APPEARANCE: Appearance = {
  accent: "#9ccbe6",
  background: "#121312",
  frosted: true,
  tint: DEFAULT_TINT,
};

async function loadPreviousAppearance(): Promise<Partial<Appearance>> {
  const [theme, reduce, preferences] = await Promise.all([
    getAppState<ThemeName>("theme").catch(() => null),
    getAppState<boolean>("reduce_glass").catch(() => null),
    getAppState<{ themes?: Record<string, unknown> }>("theme_colors").catch(() => null),
  ]);
  const selected = theme ?? "liquid";
  if (selected.startsWith("custom:")) {
    useThemeStore.getState().hydrateCustom(await getAppState("custom_themes").catch(() => null));
  }
  const custom = customThemeFor(selected);
  const colors = normalizeThemeColors(preferences?.themes?.[selected]);
  const previous = themeColorDefaults(selected, custom);
  return {
    accent: colors.accent ?? previous.accent,
    background: colors.background ?? previous.background,
    frosted: !reduce && selected !== "minimal" && selected !== "bmw-m" && custom?.finish !== "solid",
    tint: colors.glassOpacity ?? DEFAULT_TINT,
  };
}

export const { useAppearance, loadAppearance } = createStandaloneAppearance("orion", DEFAULT_APPEARANCE, loadPreviousAppearance);
