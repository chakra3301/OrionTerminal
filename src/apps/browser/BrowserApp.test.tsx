// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { WindowXActionsContext, type WindowXActionHosts } from "@/shell/WindowXActionsContext";
import { BrowserApp } from "./BrowserApp";
import { updatePage, useBrowser } from "./browserSession";

vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => false, invoke: vi.fn() }));
vi.mock("./BrowserHome", () => ({ BrowserHome: () => null }));
vi.mock("@/shell/dock/RosieOrb", () => ({ RosieMark: () => null }));

it("splits active WindowX Browser tools across the accent, pins and utilities without remounting", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const host = document.createElement("div");
  const actions = { accent: document.createElement("div"), pins: document.createElement("div"), utilities: document.createElement("div") };
  document.body.append(...Object.values(actions), host);
  const root = createRoot(host);
  const render = (value: WindowXActionHosts | null | undefined) => act(async () => root.render(
    <WindowXActionsContext.Provider value={value}><BrowserApp /></WindowXActionsContext.Provider>,
  ));
  const historyTrigger = (parent: HTMLElement) => parent.querySelector<HTMLButtonElement>("#orion-browser-history-trigger");
  try {
    await render(undefined);
    expect(host.querySelector(".ot-window-rail button.ot-window-accent-strip[aria-label='Settings']")).not.toBeNull();
    expect(historyTrigger(host)).not.toBeNull();
    expect(host.querySelector(".ot-window-rail button[aria-label='Open X']")).not.toBeNull();
    const address = host.querySelector("input");
    const mark = address?.previousElementSibling;
    expect(mark?.getAttribute("viewBox")).toBe("-118 -66 236 132");
    expect(mark?.getAttribute("aria-hidden")).toBe("true");
    await render(actions);
    expect(host.querySelector(".ot-window-rail")).toBeNull();
    expect(host.querySelector("input")).toBe(address);
    expect(actions.pins.querySelector("nav[aria-label='Pinned sites'] button[aria-label='Open X']")).not.toBeNull();
    const browserTools = actions.utilities.querySelector("nav[aria-label='Browser tools']");
    expect([...browserTools!.querySelectorAll("button")].map(b => b.getAttribute("aria-label"))).toEqual([
      "History", "Downloads", "Profiles",
    ]);
    const settings = actions.accent.querySelector<HTMLButtonElement>("button.ot-window-accent-strip[aria-label='Settings']")!;
    expect(actions.accent.querySelectorAll("button")).toHaveLength(1);
    const curve = settings.querySelector<HTMLSpanElement>(".ot-windowx-accent-hits[aria-hidden='true'] .ot-windowx-accent-elbow")!;
    for (const trigger of [settings, historyTrigger(actions.utilities)!]) {
      await act(async () => {
        if (trigger === settings) curve.click();
        else trigger.click();
      });
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      const heading = host.querySelector("#orion-browser-utility h2");
      expect(heading?.textContent).toBe(trigger.getAttribute("aria-label"));
      expect(document.activeElement).toBe(heading);
      await act(async () => heading?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
      expect(host.querySelector("#orion-browser-utility")).toBeNull();
      expect(document.activeElement).toBe(trigger);
    }
    await render(null);
    expect(Object.values(actions).map(slot => slot.childElementCount)).toEqual([0, 0, 0]);
    expect(historyTrigger(host)).toBeNull();
    await render(undefined);
    expect(historyTrigger(host)).not.toBeNull();
    expect(host.querySelector("input")).toBe(address);
  } finally {
    await act(async () => root.unmount());
    host.remove(); Object.values(actions).forEach(slot => slot.remove()); vi.unstubAllGlobals();
  }
});

it("shows a tab's rasterized favicon and reports the native ad blocker setting", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  const previous = useBrowser.getState();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const ipc = vi.mocked(invoke).mockImplementation(async (_command, args) => {
    const request = (args as { request?: { kind: string; enabled?: boolean } })?.request;
    if (request?.kind === "ad_blocker_status") return { enabled: true, status: "active" };
    if (request?.kind === "set_ad_blocker") return { enabled: request.enabled, status: request.enabled ? "active" : "off" };
    return undefined;
  });
  try {
    await act(async () => root.render(<BrowserApp />));
    const tab = useBrowser.getState().tabs[0]!;
    const page = { ...tab.page, url: "https://example.com/", title: "Example" };
    const icon = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aB9UAAAAASUVORK5CYII=";
    await act(async () => updatePage(tab.id, { ...page, icon }));
    expect(host.querySelector(".orion-browser-tab-label img")?.getAttribute("src")).toBe(icon);
    await act(async () => host.querySelector(".orion-browser-tab-label img")?.dispatchEvent(new Event("error")));
    expect(host.querySelector(".orion-browser-tab-label svg")).not.toBeNull();
    await act(async () => updatePage(tab.id, { ...page, icon: "https://example.com/favicon.ico" }));
    expect(host.querySelector(".orion-browser-tab-label img")).toBeNull();

    await act(async () => host.querySelector<HTMLButtonElement>("#orion-browser-settings-trigger")!.click());
    const toggle = host.querySelector<HTMLInputElement>("input[role='switch']")!;
    expect(toggle.checked).toBe(true);
    expect(host.querySelector("#orion-browser-ad-blocker-status")?.textContent).toContain("Blocks requests");
    await act(async () => toggle.click());
    expect(ipc).toHaveBeenCalledWith("orion_browser", { request: { kind: "set_ad_blocker", enabled: false } });
    expect(toggle.checked).toBe(false);
    expect(host.querySelector("#orion-browser-ad-blocker-status")?.textContent).toContain("Off.");
  } finally {
    await act(async () => root.unmount());
    useBrowser.setState(previous);
    ipc.mockReset();
    host.remove(); vi.unstubAllGlobals();
  }
});
