import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WindowControlButtons } from "./WindowControls";
import { useStudioWindowChrome } from "./useStudioWindowChrome";
import { useToasts } from "@/store/toastStore";

const native = vi.hoisted(() => ({
  invoke: vi.fn(), isTauri: vi.fn(), isMaximized: vi.fn(), onResized: vi.fn(),
  minimize: vi.fn(), toggleMaximize: vi.fn(), close: vi.fn(), startDragging: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: native.invoke, isTauri: native.isTauri }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => native }));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let resized: () => void;

function Fixture({ windowX }: { windowX: boolean }) {
  const chrome = useStudioWindowChrome(windowX);
  return <div onMouseDown={chrome?.drag}>
    {chrome && <WindowControlButtons windowLabel="Orion Studio" actions={chrome.actions} />}
    <div data-window-drag id="title"><button id="tool" type="button">Tool</button></div>
  </div>;
}
const render = (windowX: boolean) => act(async () => root.render(<Fixture windowX={windowX} />));
const click = (label: string) => act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click());
const press = (selector: string, options: MouseEventInit) => act(async () => {
  host.querySelector(selector)!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, ...options }));
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  native.isTauri.mockReturnValue(true);
  native.invoke.mockResolvedValue(true);
  native.isMaximized.mockResolvedValue(false);
  native.onResized.mockImplementation(async (callback: () => void) => { resized = callback; return () => {}; });
  for (const action of [native.minimize, native.toggleMaximize, native.close, native.startDragging]) action.mockResolvedValue(undefined);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  const toasts = useToasts.getState();
  for (const toast of [...toasts.visible, ...toasts.queued]) toasts.dismiss(toast.id);
  toasts.clearHistory();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("shows native Studio actions even without a workspace and resets the title bar in OS", async () => {
  await render(false);
  expect(native.invoke).toHaveBeenLastCalledWith("set_studio_window_chrome", { windowX: false });
  expect(host.querySelector(".ot-window-controls")).toBeNull();
  await render(true);
  expect(native.invoke).toHaveBeenLastCalledWith("set_studio_window_chrome", { windowX: true });
  await click("Minimize Orion Studio");
  await click("Expand Orion Studio");
  await click("Close Orion Studio");
  expect(native.minimize).toHaveBeenCalledTimes(1);
  expect(native.toggleMaximize).toHaveBeenCalledTimes(1);
  expect(native.close).toHaveBeenCalledTimes(1);
  native.isMaximized.mockResolvedValue(true);
  await act(async () => resized());
  expect(host.querySelector('[aria-label="Restore Orion Studio"]')).not.toBeNull();
  await render(false);
  expect(native.invoke).toHaveBeenLastCalledWith("set_studio_window_chrome", { windowX: false });
  expect(host.querySelector(".ot-window-controls")).toBeNull();
});

it("drags and zooms from inert title space without taking over tools or right clicks", async () => {
  await render(true);
  await press("#tool", { button: 0, detail: 1 });
  await press("#title", { button: 2, detail: 1 });
  await press("#title", { button: 0, detail: 1, ctrlKey: true });
  expect(native.startDragging).not.toHaveBeenCalled();
  await press("#title", { button: 0, detail: 1 });
  expect(native.startDragging).toHaveBeenCalledTimes(1);
  await press("#title", { button: 0, detail: 2 });
  expect(native.toggleMaximize).toHaveBeenCalledTimes(1);
});

it("keeps native controls and gives one actionable notice for an outdated Studio build", async () => {
  native.invoke.mockImplementation(async (_command, { windowX }) => {
    if (windowX) throw "Command set_studio_window_chrome not found";
    return true;
  });
  await render(true);
  await render(false);
  await render(true);
  expect(host.querySelector(".ot-window-controls")).toBeNull();
  expect(useToasts.getState().visible).toMatchObject([{
    title: "WindowX needs an updated Studio build",
    body: expect.stringContaining("Quit and reopen Orion Studio"),
  }]);
});

it("does not expose the replacement in the browser or on an unsupported native target", async () => {
  native.isTauri.mockReturnValue(false);
  await render(true);
  expect(native.invoke).not.toHaveBeenCalled();
  expect(host.querySelector(".ot-window-controls")).toBeNull();
  await render(false);
  native.isTauri.mockReturnValue(true);
  native.invoke.mockResolvedValue(false);
  await render(true);
  expect(native.invoke).toHaveBeenCalledTimes(1);
  expect(host.querySelector(".ot-window-controls")).toBeNull();
});
