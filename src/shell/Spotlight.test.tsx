import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registry } from "@/commands/registry";
import { Spotlight } from "./Spotlight";
import { useShell } from "./store/useShell";

vi.mock("@/components/effects/ThemeBorder", () => ({ ThemeBorder: () => null }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/db")>(),
  recentActivity: async () => [],
}));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let unregisterFirst: () => void;
let unregisterSecond: () => void;
const runFirst = vi.fn();
const runSecond = vi.fn();
const oldScroll = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollIntoView");

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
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
