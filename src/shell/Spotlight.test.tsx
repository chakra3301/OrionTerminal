import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registry } from "@/commands/registry";
import { usePluginManager } from "@/store/pluginManagerStore";
import { BUILTIN_APP_PLUGIN_IDS } from "@/plugins/builtinApps";
import type { SearchHit } from "@/lib/db";
import type { SemanticHit } from "@/lib/semanticSearch";
import { Spotlight } from "./Spotlight";
import { useShell } from "./store/useShell";

vi.mock("@/components/effects/ThemeBorder", () => ({ ThemeBorder: () => null }));
const archive = vi.hoisted(() => ({ keyword: vi.fn(), semantic: vi.fn(), route: vi.fn(), select: vi.fn() }));
vi.mock("@/lib/semanticSearch", () => ({ semanticSearch: archive.semantic }));
vi.mock("@/apps/archives/searchNav", () => ({ routeToSearchHit: archive.route }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  recentActivity: async () => [],
  searchArchive: archive.keyword,
  getDb: async () => ({ select: archive.select }),
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let unregisterFirst: () => void;
let unregisterSecond: () => void;
const runFirst = vi.fn();
const runSecond = vi.fn();
const oldScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");
const initialPlugins = usePluginManager.getState();

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  usePluginManager.setState({ hydrated: true, disabledIds: [] });
  archive.keyword.mockReset().mockResolvedValue([]);
  archive.semantic.mockReset().mockResolvedValue([]);
  archive.select.mockReset().mockResolvedValue([{ id: "extra", title: "Semantic match", kind: "note" }]);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
  unregisterFirst = registry.register({ id: "spotlight.test.first", label: "First test command", group: "View", run: runFirst });
  unregisterSecond = registry.register({ id: "spotlight.test.second", label: "Second test command", group: "File", run: runSecond });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    useShell.getState().openSpotlight();
    root.render(<Spotlight />);
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useShell.getState().closeSpotlight();
  usePluginManager.setState(initialPlugins);
  vi.useRealTimers();
  unregisterFirst();
  unregisterSecond();
  if (oldScroll) Object.defineProperty(HTMLElement.prototype, "scrollIntoView", oldScroll);
  else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const search = () => host.querySelector<HTMLInputElement>("[role=combobox]")!;
const selection = () => document.getElementById(search().getAttribute("aria-activedescendant") ?? "");
const press = (key: string) => act(() => search().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));

it("keeps focus in search and exposes the option that Enter activates", () => {
  act(() => search().focus());
  expect(document.getElementById(search().getAttribute("aria-controls")!)?.getAttribute("role")).toBe("listbox");
  expect(selection()?.textContent).toContain("First test command");
  press("ArrowDown");
  expect(document.activeElement).toBe(search());
  expect(selection()?.getAttribute("aria-selected")).toBe("true");
  expect(selection()?.textContent).toContain("Second test command");
  expect(host.querySelectorAll("[role=option][aria-selected=true]")).toHaveLength(1);
  press("Enter");
  expect(runSecond).toHaveBeenCalledOnce();
  expect(runFirst).not.toHaveBeenCalled();
  expect(host.querySelector("[role=dialog]")).toBeNull();
});

it("keeps the selection valid when results shrink and clears it when none remain", () => {
  press("ArrowDown");
  act(unregisterSecond);
  expect(selection()?.textContent).toContain("First test command");
  act(unregisterFirst);
  press("ArrowDown");
  press("Enter");
  expect(search().getAttribute("aria-expanded")).toBe("false");
  expect(search().hasAttribute("aria-activedescendant")).toBe(false);
  expect(host.querySelector("[role=status]")?.textContent).toBe("No results.");
  expect(runFirst).not.toHaveBeenCalled();
});

it("leaves commands and the search index idle while the palette is closed", async () => {
  act(() => useShell.getState().closeSpotlight());
  const when = vi.fn(() => true);
  const unregister = registry.register({ id: "test.idle", label: "Only when open", group: "View", when, run: vi.fn() });
  try {
    expect(when).not.toHaveBeenCalled();
    await act(async () => useShell.getState().openSpotlight());
    expect(when).toHaveBeenCalled();
  } finally { act(() => unregister()); }
});

const typeQuery = (text: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), text);
  search().dispatchEvent(new Event("input", { bubbles: true }));
});
const advance = async (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const hit = (id: string): SearchHit => ({ entityType: "note", entityId: id, title: "Keyword " + id, snippet: "" });
const extra: SemanticHit = { kind: "note", id: "extra", score: 0.8 };

it("opens a keyword hit with Enter while the model is still pending", async () => {
  archive.keyword.mockResolvedValue([hit("early")]);
  let finish!: (results: SemanticHit[]) => void;
  archive.semantic.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  typeQuery("test");
  await advance(120);
  expect(selection()?.textContent).toContain("Keyword early");
  press("Enter");
  expect(archive.route).toHaveBeenCalledExactlyOnceWith(hit("early"));
  await act(async () => finish([extra]));
  expect(archive.select).not.toHaveBeenCalled();
  expect(host.querySelector("[role=dialog]")).toBeNull();
});

it.each(["keyboard", "pointer"])("keeps explicit %s selection across both result updates", async method => {
  let finish!: (results: SemanticHit[]) => void;
  archive.keyword.mockResolvedValue([hit("incoming")]);
  archive.semantic.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  typeQuery("test");
  await advance(20);
  const options = host.querySelectorAll<HTMLElement>("[role=option]");
  const target = options[1]!;
  expect(target.textContent).toContain("Second test command");
  if (method === "keyboard") press("ArrowDown");
  else act(() => { target.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })); });
  const check = () => {
    expect(document.activeElement).toBe(search());
    expect(selection()).toBe(target);
    expect(target.getAttribute("aria-selected")).toBe("true");
    expect(host.querySelectorAll("[aria-selected=true]")).toHaveLength(1);
    expect(vi.mocked(target.scrollIntoView).mock.contexts.at(-1)).toBe(target);
  };
  check();
  await advance(100);
  expect(host.textContent).toContain("Keyword incoming");
  check();
  await act(async () => finish([extra]));
  expect(host.textContent).toContain("Semantic match");
  check();
  press("Enter");
  expect(runSecond).toHaveBeenCalledOnce();
  expect(archive.route).not.toHaveBeenCalled();
});

it("drops the previous archive selection during debounce and resets to the first result", async () => {
  archive.keyword.mockResolvedValueOnce([hit("old"), hit("second")]).mockResolvedValueOnce([hit("new")]);
  typeQuery("old");
  await advance(120);
  press("ArrowDown");
  expect(selection()?.textContent).toContain("Keyword second");
  typeQuery("zzzzzz");
  expect(host.textContent).not.toContain("Keyword");
  press("Enter");
  expect(archive.route).not.toHaveBeenCalled();
  await advance(120);
  expect(selection()?.textContent).toContain("Keyword new");
});

it.each(["new query", "close and reopen", "disable", "blank", "command mode"])(
  "ignores a late keyword response after %s", async change => {
    let finish!: (results: SearchHit[]) => void;
    archive.keyword.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue([hit("new")]);
    typeQuery("old");
    await advance(120);
    if (change === "close and reopen") {
      press("Escape");
      await act(async () => useShell.getState().openSpotlight());
      typeQuery("new");
    } else if (change === "disable") {
      act(() => usePluginManager.setState({ disabledIds: [BUILTIN_APP_PLUGIN_IDS.archives] }));
    } else typeQuery(change === "blank" ? " " : change === "command mode" ? ">test" : "new");
    await advance(120);
    const hasNew = change === "new query" || change === "close and reopen";
    await act(async () => finish([hit("stale")]));
    expect(archive.semantic).toHaveBeenCalledTimes(hasNew ? 1 : 0);
    expect(host.textContent).not.toContain("Keyword stale");
    if (hasNew) expect(selection()?.textContent).toContain("Keyword new");
    press("Enter");
    expect(archive.route).not.toHaveBeenCalledWith(hit("stale"));
  },
);

it("ignores late model results even when the same query returns", async () => {
  let finish!: (results: SemanticHit[]) => void;
  archive.keyword.mockResolvedValueOnce([hit("old")]).mockResolvedValue([hit("fresh")]);
  archive.semantic.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  typeQuery("test");
  await advance(120);
  typeQuery("next");
  typeQuery("test");
  await advance(120);
  await act(async () => finish([extra]));
  expect(archive.select).not.toHaveBeenCalled();
  expect(selection()?.textContent).toContain("Keyword fresh");
});

it.each(["reopen", "disable", "blank", "commands", "unmount"])(
  "discards both stages when enrichment finishes after %s", async change => {
    let finish!: (rows: { id: string; title: string; kind: string }[]) => void;
    archive.keyword.mockResolvedValueOnce([hit("early")]);
    archive.semantic.mockResolvedValueOnce([extra]);
    archive.select.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    typeQuery("test");
    await advance(120);
    expect(selection()?.textContent).toContain("Keyword early");
    expect(archive.select).toHaveBeenCalledOnce();
    if (change === "reopen") {
      press("Escape");
      await act(async () => useShell.getState().openSpotlight());
    } else if (change === "disable") {
      act(() => usePluginManager.setState({ disabledIds: [BUILTIN_APP_PLUGIN_IDS.archives] }));
    } else if (change === "unmount") {
      act(() => root.render(null));
    } else {
      typeQuery(change === "blank" ? "" : ">test");
    }
    await act(async () => finish([{ id: "extra", title: "Semantic match", kind: "note" }]));
    expect(host.textContent).not.toContain("Keyword early");
    expect(host.textContent).not.toContain("Semantic match");
    if (change !== "unmount") press("Enter");
    expect(archive.route).not.toHaveBeenCalled();
  },
);

it.each([12, 2, 0])("times first and final results with %i keyword hits and simulated latency", async count => {
  const delayed = <T,>(value: T, ms: number) => new Promise<T>(resolve => setTimeout(() => resolve(value), ms));
  archive.keyword.mockImplementation(() => delayed(Array.from({ length: count }, (_, i) => hit(String(i))), 10));
  archive.semantic.mockImplementation(() => delayed([extra], 500));
  archive.select.mockImplementation(() => delayed([{ id: "extra", title: "Semantic match", kind: "note" }], 5));
  typeQuery("zzzzzz");
  await advance(119);
  expect(archive.keyword).not.toHaveBeenCalled();
  await advance(10);
  expect(selection()).toBeNull();
  await advance(1);
  expect(host.querySelectorAll("[role=option]")).toHaveLength(count);
  if (count) expect(selection()?.textContent).toContain("Keyword 0");
  expect(archive.semantic).toHaveBeenCalledTimes(count === 12 ? 0 : 1);
  await advance(504);
  expect(host.textContent).not.toContain("Semantic match");
  await advance(1);
  expect(host.querySelectorAll("[role=option]")).toHaveLength(Math.min(12, count + 1));
  if (count < 12) expect(host.textContent).toContain("Semantic match");
  if (!count) expect(selection()?.textContent).toContain("Semantic match");
});
