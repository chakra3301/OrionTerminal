import { act, useContext } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BrowserWindowControls } from "@/apps/browser/BrowserWindowControls";
import { WindowChrome, WindowRail } from "./WindowChrome";
import { WindowFrame } from "./WindowFrame";
import { WindowOcclusionContext } from "./WindowOcclusionContext";
import { useStudioLayout } from "./store/studioLayout";
import { useShell, type WindowState } from "./store/useShell";

vi.mock("@/components/effects/ThemeBorder", () => ({ ThemeBorder: () => null }));

const initialShell = useShell.getState();
const archives = {
  id: "test-archives",
  app: "archives",
  x: 60,
  y: 70,
  w: 640,
  h: 400,
  z: 11,
  minimized: false,
  maximized: false,
  fullscreen: false,
} satisfies WindowState;
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

function TestFrame() {
  const w = useShell(state => state.windows[0]);
  if (!w) return null;
  return <WindowFrame window={w} focused title="Workspace">
    {w.app === "browser" ? (
      <WindowChrome rail={<WindowRail controls={<BrowserWindowControls />} />}>Browser</WindowChrome>
    ) : <input aria-label="Document" />}
  </WindowFrame>;
}

function clickControl(name: string) {
  const button = host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  expect(button).not.toBeNull();
  act(() => button!.click());
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  useStudioLayout.getState().hydrate("os");
  useShell.setState({ windows: [archives], focusedWindowId: archives.id, maxZ: archives.z });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useShell.setState(initialShell, true);
  useStudioLayout.getState().hydrate(null);
  vi.unstubAllGlobals();
});

it("expands and restores an editor from its rail without remounting the workspace", () => {
  act(() => root.render(<TestFrame />));
  const body = host.querySelector("input");
  expect(host.querySelectorAll(".ot-window-rail .ot-window-control")).toHaveLength(3);
  expect(host.querySelector(".ot-window-chrome > .ot-window-frame-material.ot-dock-material")).not.toBeNull();
  expect(host.querySelector(".ot-window-rail > .ot-window-accent-strip + .ot-window-rail-slit")).not.toBeNull();
  expect(body?.closest(".ot-window-surface")).not.toBeNull();
  clickControl("Expand window");
  expect(useShell.getState().windows[0]?.maximized).toBe(true);
  clickControl("Restore window");
  expect(useShell.getState().windows[0]).toMatchObject(archives);
  expect(host.querySelector("input")).toBe(body);
});

it("exits full screen before hiding a workspace and keeps it available to reopen", () => {
  act(() => {
    useShell.getState().enterFullscreen(archives.id);
    root.render(<TestFrame />);
  });
  expect(useShell.getState().windows[0]?.fullscreen).toBe(true);
  clickControl("Close window");
  expect(useShell.getState().windows[0]).toMatchObject({
    id: archives.id,
    minimized: true,
    fullscreen: false,
  });
});

it("keeps the same workspace mounted, makes it inert when hidden, and restores OS geometry", () => {
  const Document = () => <input aria-label="Document" data-occluded={useContext(WindowOcclusionContext)} />;
  const render = (mode: "floating" | "workspace", occluded = false) => act(() => root.render(
    <WindowFrame window={archives} title="Workspace" focused={!occluded} mode={mode} occluded={occluded}>
      <Document />
    </WindowFrame>,
  ));
  render("floating");
  const body = host.querySelector("input")!;
  const frame = body.closest<HTMLElement>(".ot-window")!;
  const geometry = () => [frame.style.left, frame.style.top, frame.style.width, frame.style.height];
  const initialGeometry = geometry();
  body.value = "Unsent text";
  render("workspace");
  expect(geometry()).toEqual(["", "", "", ""]);
  expect(frame.querySelector(".ot-window-rail, .ot-rh")).toBeNull();
  render("workspace", true);
  expect(frame.hidden).toBe(true);
  expect(frame.hasAttribute("inert")).toBe(true);
  expect(body.dataset.occluded).toBe("true");
  render("floating");
  expect(frame.hidden).toBe(false);
  expect(geometry()).toEqual(initialGeometry);
  expect(host.querySelector("input")).toBe(body);
  expect(body.value).toBe("Unsent text");
});

it("uses the same buttons inside the browser rail and keeps the browser close action", () => {
  useShell.setState({ windows: [{ ...archives, app: "browser" }] });
  act(() => root.render(<TestFrame />));
  expect(host.querySelectorAll(".ot-window-rail")).toHaveLength(1);
  expect(host.querySelectorAll(".ot-window-control")).toHaveLength(3);
  clickControl("Close browser window");
  expect(useShell.getState().windows).toHaveLength(0);
});

it("coalesces drags and resizes, including a final release between frames", () => {
  let next: FrameRequestCallback | undefined;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { next = callback; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { next = undefined; });
  act(() => root.render(<TestFrame />));
  const send = (target: EventTarget, type: string, x: number, y: number) => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
  };
  const notify = vi.fn();
  const unsubscribe = useShell.subscribe(notify);
  try {
    act(() => {
      send(host.querySelector(".ot-titlebar")!, "mousedown", 10, 10);
      for (let i = 1; i <= 50; i++) send(window, "mousemove", i, i);
    });
    expect(notify).not.toHaveBeenCalled();
    act(() => next!(0));
    expect(notify).toHaveBeenCalledTimes(1);
    expect(useShell.getState().windows[0]).toMatchObject({ x: 100, y: 110 });
    act(() => {
      send(window, "mousemove", 60, 60);
      send(window, "mouseup", 60, 60);
    });
    expect(useShell.getState().windows[0]).toMatchObject({ x: 110, y: 120 });
    expect(next).toBeUndefined();
    notify.mockClear();
    act(() => {
      send(host.querySelector(".ot-rh.nw")!, "mousedown", 110, 120);
      send(window, "mousemove", 150, 150);
      send(window, "mouseup", 150, 150);
    });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(useShell.getState().windows[0]).toMatchObject({ x: 150, y: 150, w: 600, h: 370 });
    expect(document.body.style.userSelect).toBe("");
  } finally { unsubscribe(); }
});

it("discards retired plugin windows and restores the remaining workspace", async () => {
  const { appRegistry } = await import("@/plugins/appRegistry");
  const known = vi.spyOn(appRegistry, "has").mockImplementation(id => id === "archives");
  try {
    const removed = ["command", "hermes"].map(app => ({ ...archives, app, id: app, z: 20 }));
    expect(useShell.getState().restoreWindows([...removed, archives], "hermes")).toBe(true);
    expect(useShell.getState().windows.map(w => w.app)).toEqual(["archives"]);
    expect(useShell.getState().focusedWindowId).toBe(archives.id);
  } finally { known.mockRestore(); }
});
