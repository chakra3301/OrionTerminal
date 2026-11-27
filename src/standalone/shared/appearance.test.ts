// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
import { getAppState, setAppState, type AppStateKey } from "@/lib/db";
import { readEditorPalette, registerEditorThemes } from "@/apps/orion/editorAppearance";
import { loadAppearance, useAppearance, DEFAULT_APPEARANCE } from "../orion/appearance";
import { loadAppearance as loadXDesignAppearance, useAppearance as useXDesignAppearance } from "../xdesign/appearance";

vi.mock("@/lib/db", () => ({ getAppState: vi.fn(), setAppState: vi.fn() }));

beforeEach(() => {
  vi.mocked(getAppState).mockReset().mockResolvedValue(null);
  vi.mocked(setAppState).mockClear();
  document.documentElement.removeAttribute("style");
  delete document.documentElement.dataset.theme;
});

it("carries the Orion profile's existing colors and material into the new controls", async () => {
  const saved: Partial<Record<AppStateKey, unknown>> = {
    theme: "liquid",
    reduce_glass: true,
    theme_colors: { version: 1, themes: { liquid: { accent: "#227799", background: "#DDEEFF", glassOpacity: 0.6 } } },
  };
  vi.mocked(getAppState).mockImplementation(async <T>(key: AppStateKey) => (saved[key] ?? null) as T | null);
  await loadAppearance();

  expect(useAppearance.getState()).toMatchObject({
    accent: "#227799", background: "#ddeeff", tint: 0.6, frosted: false,
  });
  expect(document.documentElement.dataset).toMatchObject({ colorMode: "light", orionFrosted: "off" });
  expect(setAppState).not.toHaveBeenCalled();
});

it("keeps preview changes transient and saves and resets only Orion's preferences", async () => {
  await loadAppearance();
  expect(useAppearance.getState()).toMatchObject(DEFAULT_APPEARANCE);
  useAppearance.getState().update({ accent: "#556677" }, { persist: false });
  expect(document.documentElement.style.getPropertyValue("--ui-accent")).toBe("#556677");
  expect(setAppState).not.toHaveBeenCalled();

  useAppearance.getState().update({ accent: "#556677", tint: 0.66 });
  useAppearance.getState().reset("accent");
  await vi.waitFor(() => expect(setAppState).toHaveBeenCalledTimes(2));
  expect(setAppState).toHaveBeenLastCalledWith("orion.standaloneAppearance", { ...DEFAULT_APPEARANCE, tint: 0.66 });
});

it("continues reading saved XDesign appearance in its original profile key", async () => {
  const saved = { accent: "#ff99bb", background: "#090909", tint: 0.45, frosted: false };
  vi.mocked(getAppState).mockImplementation(async <T>(key: AppStateKey) => (key === "xdesign.standaloneAppearance" ? saved : null) as T | null);
  await loadXDesignAppearance();

  expect(useXDesignAppearance.getState()).toMatchObject(saved);
  expect(document.documentElement.style.getPropertyValue("--xds-accent")).toBe(saved.accent);
  expect(document.documentElement.dataset.xdsFrosted).toBe("off");
  expect(setAppState).not.toHaveBeenCalled();
});

it("recolors the live code and terminal palette with the exact Orion background", async () => {
  const root = document.documentElement;
  root.dataset.orionStandalone = "";
  try {
    await loadAppearance();
    const editor = { defineTheme: vi.fn(), setTheme: vi.fn() };
    registerEditorThemes({ editor } as unknown as typeof import("monaco-editor"));
    expect(readEditorPalette().background).toBe(DEFAULT_APPEARANCE.background);

    for (const [background, theme] of [
      ["#213456", "orion-neon"],
      ["#e1f2ed", "orion-light"],
      ["#e6e0fa", "orion-light"],
      ["#342732", "orion-neon"],
    ]) {
      editor.defineTheme.mockClear();
      editor.setTheme.mockClear();
      useAppearance.getState().update({ background }, { persist: false });
      expect(editor.defineTheme).toHaveBeenCalledWith(theme, expect.objectContaining({
        colors: expect.objectContaining({ "editor.background": background, "editorGutter.background": background }),
      }));
      expect(editor.setTheme).toHaveBeenCalledExactlyOnceWith(theme);
      expect(readEditorPalette().background).toBe(background);
      expect(root.style.getPropertyValue("--bg-0-solid")).toBe(background);
    }
    expect(setAppState).not.toHaveBeenCalled();
  } finally {
    delete root.dataset.orionStandalone;
  }
});
