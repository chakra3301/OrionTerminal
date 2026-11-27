// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const { save } = vi.hoisted(() => ({ save: vi.fn(async () => {}) }));
vi.mock("@/lib/db", () => ({ setAppState: save }));
import { ThemeColorsSection } from "./ThemeColorsSection";
import { useThemeColors } from "@/store/themeColorsStore";
import { useThemeStore } from "@/store/themeStore";
import { themeFixture } from "./__tests__/themeFixture";
let host: HTMLDivElement, root: Root;
const input = (label: string) => host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  save.mockClear(); useThemeColors.getState().hydrate(null); useThemeStore.getState().hydrateCustom(null); useThemeStore.getState().hydrate("liquid");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  await act(async () => root.render(<ThemeColorsSection />));
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
it("offers theme-specific controls and restores each theme's independent colour", async () => {
  expect(input("Glass tint opacity")).not.toBeNull();
  await act(async () => useThemeColors.getState().update("liquid", { accent: "#ffcc77" }, false));
  await act(async () => useThemeStore.getState().hydrate("bmw-m"));
  expect(input("Glass tint opacity")).toBeNull(); expect(input("M deep blue hex")).not.toBeNull();
  await act(async () => useThemeStore.getState().hydrate("minimal"));
  expect(input("M deep blue hex")).toBeNull();
  await act(async () => useThemeStore.getState().hydrate("liquid"));
  expect(input("Accent hex").value).toBe("#ffcc77");
});
it("previews native colour input live and saves only its native commit event", async () => {
  await act(async () => {
    const picker = input("Pick accent"); picker.value = "#ffcc77"; picker.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(document.documentElement.style.getPropertyValue("--ui-accent")).toBe("#ffcc77"); expect(save).not.toHaveBeenCalled();
  await act(async () => input("Pick accent").dispatchEvent(new Event("change", { bubbles: true })));
  expect(save).toHaveBeenCalledWith("theme_colors", expect.objectContaining({ themes: { liquid: { accent: "#ffcc77" } } }));
});
it("resets the current palette without resetting another theme", async () => {
  await act(async () => {
    useThemeColors.getState().update("liquid", { accent: "#ffcc77" }, false);
    useThemeColors.getState().update("minimal", { accent: "#aabbcc" }, false);
  });
  await act(async () => host.querySelector<HTMLButtonElement>("button.ot-colors-reset")!.click());
  expect(input("Accent hex").value).toBe("#9ccbe6"); expect(useThemeColors.getState().themes.minimal?.accent).toBe("#aabbcc");
});
it("requires saving a generated theme before personalizing its palette", async () => {
  await act(async () => useThemeStore.getState().preview(themeFixture));
  expect(host.querySelector("fieldset")!.disabled).toBe(true);
  expect(host.textContent).toContain("Save this custom theme");
});
