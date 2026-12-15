import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import { getAppState, setAppState } from "@/lib/db";
import { activeBrowserTab, browserRequest, closeTab, initializeBrowserSession, nameBrowserProfile, restoreBrowserTab, selectSpace,
  switchBrowserProfile, updatePage, useBrowser, type PageState } from "./browserSession";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), isTauri: () => true }));
vi.mock("@/lib/db", () => ({ getAppState: vi.fn(), setAppState: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/plugins/appRegistry", () => ({ appRegistry: { has: () => true } }));
vi.mock("@/shell/store/useShell", () => ({ useShell: { getState: () => ({ openApp: vi.fn() }) } }));

it("restores both spaces lazily and saves the latest committed pages without transient browser state", async () => {
  const personal = "01KBG38HVNYF49EP49E3CBRV5Q";
  const rosie = "01KBG38HVNYF49EP49E3CBRV5R";
  vi.mocked(getAppState).mockResolvedValue({ version: 1, space: "rosie", active: { personal, rosie }, tabs: [
    { id: personal, space: "personal", lastPage: { title: "Docs", url: "https://example.com/docs" } },
    { id: rosie, space: "rosie", lastPage: { title: "Help", url: "https://example.com/help?q=fresh&access_token=private#access_token=private" } },
  ] });
  const page: PageState = { url: "https://example.com/help?q=fresh", title: "Help", loading: false, back: true, forward: false, failure: "" };
  vi.mocked(invoke).mockResolvedValue(page);
  await Promise.all([initializeBrowserSession(), initializeBrowserSession()]);
  expect(getAppState).toHaveBeenCalledTimes(1);
  expect(activeBrowserTab()?.id).toBe(rosie);
  expect(invoke).not.toHaveBeenCalled();
  expect(setAppState).not.toHaveBeenCalled();

  await Promise.all([restoreBrowserTab(rosie), restoreBrowserTab(rosie)]);
  expect(invoke).toHaveBeenCalledExactlyOnceWith("orion_browser", { request: { kind: "navigate", tab: rosie, url: "https://example.com/help?q=fresh" } });
  updatePage(rosie, { ...page, loading: true, url: "https://example.com/intermediate" });
  selectSpace("personal");
  expect(activeBrowserTab()?.restore).toBe(true);
  expect(invoke).toHaveBeenCalledTimes(1);
  await closeTab(activeBrowserTab()!);
  await vi.waitFor(() => expect(setAppState).toHaveBeenLastCalledWith("browser.session", {
    version: 1, space: "personal", active: { personal: undefined, rosie },
    tabs: [{ id: rosie, space: "rosie", lastPage: { url: page.url, title: page.title } }],
  }));
  expect(JSON.stringify(vi.mocked(setAppState).mock.calls)).not.toMatch(/access_token|intermediate|loading|lease/);
  expect(useBrowser.getState().task).toBeNull();
});

it("saves visited pages within a profile and restores tab sets after switching", async () => {
  const blankTab = "01KBG38HVNYF49EP49E3CBRV5S";
  const blank: PageState = { url: "", title: "", loading: false, back: false, forward: false, failure: "" };
  useBrowser.setState({ tabs: [{ id: blankTab, space: "personal", page: blank }], space: "personal",
    active: { personal: blankTab, rosie: undefined }, profile: "default", profiles: [{ id: "default", name: "Default" }], history: [] });
  updatePage(blankTab, { ...blank, url: "https://example.com/?access_token=private", title: "Design notes" });
  expect(useBrowser.getState().history).toEqual([{ title: "Design notes", url: "https://example.com/", visited: expect.any(Number) }]);
  const profile = nameBrowserProfile("Work");
  const releaseTask = vi.fn().mockResolvedValue(undefined);
  await switchBrowserProfile(profile, releaseTask);
  const workTab = activeBrowserTab()!;
  expect(workTab.id).not.toBe(blankTab);
  expect(useBrowser.getState().history).toEqual([]);
  await browserRequest("navigate", workTab.id, { url: "https://example.org/" });
  expect(invoke).toHaveBeenLastCalledWith("orion_browser", { request: { kind: "navigate", tab: workTab.id, url: "https://example.org/", profile } });
  updatePage(workTab.id, { ...blank, url: "https://example.org/", title: "Work" });
  await switchBrowserProfile("default", releaseTask);
  expect(activeBrowserTab()?.lastPage).toEqual({ url: "https://example.com/", title: "Design notes" });
  expect(activeBrowserTab()?.restore).toBe(true);
  expect(useBrowser.getState().history).toHaveLength(1);
  await vi.waitFor(() => expect(setAppState).toHaveBeenLastCalledWith("browser.session", expect.objectContaining({ profile: "default" })));
  expect(JSON.stringify(vi.mocked(setAppState).mock.calls)).not.toContain("access_token");
});

it("does not wake browser subscribers for unchanged or stale page reports", () => {
  const tab = activeBrowserTab()!;
  const notify = vi.fn();
  const stop = useBrowser.subscribe(notify);
  try {
    updatePage(tab.id, { ...tab.page });
    updatePage("closed-tab", tab.page);
    expect(notify).not.toHaveBeenCalled();
  } finally { stop(); }
});
