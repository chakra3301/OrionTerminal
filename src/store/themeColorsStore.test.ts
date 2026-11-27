// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";
const { save } = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/db", () => ({ setAppState: save }));
import { useThemeColors } from "./themeColorsStore";
import { useThemeStore } from "./themeStore";
const flush = async () => { await new Promise(resolve => setTimeout(resolve, 0)); };
beforeEach(() => { save.mockReset().mockResolvedValue(undefined); useThemeColors.getState().hydrate(null); useThemeStore.getState().hydrate("liquid"); });
it("previews without writing, commits per theme, and restores colours on theme changes", async () => {
  useThemeColors.getState().update("liquid", { accent: "#aa3377" }, false);
  expect(document.documentElement.style.getPropertyValue("--ui-accent")).toBe("#aa3377");
  expect(save).not.toHaveBeenCalled();
  useThemeColors.getState().update("liquid", { accent: "#aa3377" });
  useThemeColors.getState().update("minimal", { accent: "#77ccff" });
  useThemeStore.getState().hydrate("minimal");
  expect(document.documentElement.style.getPropertyValue("--ui-accent")).toBe("#77ccff");
  useThemeStore.getState().hydrate("ivory-keep");
  expect(document.documentElement.style.getPropertyValue("--ui-accent")).toBe("#745420");
  useThemeStore.getState().hydrate("liquid");
  expect(document.documentElement.style.getPropertyValue("--ui-accent")).toBe("#aa3377");
  await flush(); expect(save).toHaveBeenCalledTimes(2);
  const snapshot = save.mock.calls[1]![1];
  useThemeColors.getState().hydrate(null); useThemeColors.getState().hydrate(snapshot);
  expect(document.documentElement.style.getPropertyValue("--ui-accent")).toBe("#aa3377");
});
it("preserves unknown fields and other themes when updating or resetting colours", async () => {
  useThemeColors.getState().hydrate({ version: 1, future: true, themes: { liquid: { accent: "#123456", future: 7 }, minimal: { background: "#111122" }, retired: { future: "keep" } } });
  useThemeColors.getState().update("liquid", { background: "#101020" });
  await flush(); expect(save.mock.calls[0]![1]).toMatchObject({ future: true, themes: { liquid: { accent: "#123456", background: "#101020", future: 7 }, retired: { future: "keep" } } });
  useThemeColors.getState().reset("liquid"); await flush();
  expect(save.mock.calls[1]![1].themes).toEqual({ liquid: { future: 7 }, minimal: { background: "#111122" }, retired: { future: "keep" } });
  expect(useThemeColors.getState().themes.liquid).toBeUndefined();
  expect(document.documentElement.style.getPropertyValue("--bg-0")).toBe("");
});
it("blocks writes after load errors and newer versions without destroying stored preferences", async () => {
  for (const invalid of [undefined, { version: 2, themes: {} }, { version: 1, themes: { liquid: "broken" } }]) {
    useThemeColors.getState().hydrate(invalid);
    useThemeColors.getState().update("liquid", { accent: "#123456" }); useThemeColors.getState().reset("liquid");
  }
  await flush(); expect(save).not.toHaveBeenCalled(); expect(useThemeColors.getState().saveError).toContain("preserved");
});
it("serializes saves, surfaces failures, and retries on the next change", async () => {
  let reject!: (e: Error) => void;
  save.mockReturnValueOnce(new Promise((_, fail) => { reject = fail; }));
  useThemeColors.getState().update("liquid", { accent: "#123456" });
  useThemeColors.getState().update("liquid", { accent: "#654321" });
  await flush(); expect(save).toHaveBeenCalledTimes(1);
  reject(new Error("disk failed")); await flush();
  expect(save).toHaveBeenCalledTimes(2); expect(useThemeColors.getState().saveError).toBeNull();
  save.mockRejectedValueOnce(new Error("disk failed"));
  useThemeColors.getState().update("minimal", { accent: "#aa3366" }); await flush();
  expect(useThemeColors.getState().saveError).toContain("weren't saved");
  useThemeColors.getState().update("minimal", { accent: "#aa3377" }); await flush();
  expect(useThemeColors.getState().saveError).toBeNull();
});
it("removes glass and colour overrides when switching or resetting themes", () => {
  useThemeColors.getState().update("liquid", { glassOpacity: .6, background: "#440055" }, false);
  expect(document.documentElement.dataset.glassTint).toBe("true");
  expect(document.documentElement.style.getPropertyValue("--bg-0")).not.toBe("");
  useThemeStore.getState().hydrate("minimal");
  expect(document.documentElement.dataset.glassTint).toBeUndefined();
  expect(document.documentElement.style.getPropertyValue("--ui-glass-opacity")).toBe("");
  expect(document.documentElement.style.getPropertyValue("--bg-0")).toBe("");
});
