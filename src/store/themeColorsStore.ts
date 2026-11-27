import { create } from "zustand";
import { setAppState } from "@/lib/db";
import { serialQueue } from "@/lib/serialQueue";
import { COLOR_KEYS, normalizeThemeColors, type ThemeColors } from "@/features/settings/themeColors";

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const inOrder = serialQueue();
const knownKeys = [...COLOR_KEYS, "glassOpacity"];
export const useThemeColors = create<{
  themes: Record<string, ThemeColors>; saveError: string | null;
  update: (theme: string, patch: ThemeColors, persist?: boolean) => void;
  reset: (theme: string) => void;
  hydrate: (value: unknown) => void;
}>((set, get) => {
  let metadata: Record<string, unknown> = {}, stored: Record<string, unknown> = {};
  let blocked = true, revision = 0;
  const loadError = "Saved colours couldn't be loaded. Changes are temporary; reload before saving. Your stored preferences have been preserved.";
  const save = () => {
    if (blocked) { set({ saveError: loadError }); return; }
    const current = ++revision;
    const snapshot = { ...metadata, version: 1, themes: { ...stored } };
    void inOrder(() => setAppState("theme_colors", snapshot)).then(() => {
      if (current === revision) set({ saveError: null });
    }).catch(() => {
      if (current === revision) set({ saveError: "Colours are visible but weren't saved. Adjust a colour again to retry." });
    });
  };
  return {
    themes: {}, saveError: null,
    update: (theme, patch, persist = true) => {
      if (!/^(liquid|minimal|bmw-m|ivory-keep|custom:[0-9A-HJKMNP-TV-Z]{26})$/.test(theme)) return;
      const colors = { ...get().themes[theme], ...normalizeThemeColors(patch) };
      set({ themes: { ...get().themes, [theme]: colors } });
      if (persist) { stored = { ...stored, [theme]: { ...(object(stored[theme]) ? stored[theme] : {}), ...colors } }; save(); }
    },
    reset: theme => {
      const themes = { ...get().themes }; delete themes[theme];
      const retained = { ...(object(stored[theme]) ? stored[theme] : {}) };
      for (const key of knownKeys) delete retained[key];
      stored = { ...stored };
      if (Object.keys(retained).length) stored[theme] = retained; else delete stored[theme];
      set({ themes }); save();
    },
    hydrate: value => {
      ++revision;
      if (value === null) { metadata = {}; stored = {}; blocked = false; set({ themes: {}, saveError: null }); return; }
      if (!object(value) || value.version !== 1 || !object(value.themes) || Object.values(value.themes).some(v => !object(v)) || JSON.stringify(value).length > 524288) {
        blocked = true; set({ saveError: loadError }); return;
      }
      metadata = { ...value }; stored = { ...value.themes }; blocked = false;
      set({ themes: Object.fromEntries(Object.entries(stored).map(([id, v]) => [id, normalizeThemeColors(v)])), saveError: null });
    },
  };
});
