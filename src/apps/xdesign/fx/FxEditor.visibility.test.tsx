import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { WindowOcclusionContext } from "@/shell/WindowOcclusionContext";
import { FxEditor } from "./FxEditor";
import { useFxStore } from "./fxStore";

const renderer = vi.hoisted(() => ({ draw: vi.fn(() => 0), recording: false, dispose: vi.fn() }));
vi.mock("./compositor", async (original) => ({
  ...await original<typeof import("./compositor")>(),
  createCompositor: () => ({ render: renderer.draw, dispose: renderer.dispose }),
}));
vi.mock("../recordCanvas", async (original) => ({
  ...await original<typeof import("../recordCanvas")>(),
  isCanvasRecording: () => renderer.recording,
}));

it("suspends covered FX views, resumes the same scene, and keeps recording while covered", () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  class Observer { observe() {} unobserve() {} disconnect() {} }
  vi.stubGlobal("IntersectionObserver", Observer);
  vi.stubGlobal("ResizeObserver", Observer);
  const pending = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { pending.set(++id, cb); return id; });
  vi.stubGlobal("cancelAnimationFrame", (n: number) => pending.delete(n));
  let now = performance.now();
  const frame = () => act(() => {
    now += 100;
    const callbacks = [...pending.values()];
    pending.clear();
    for (const callback of callbacks) callback(now);
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const cover = (hidden: boolean) => act(() => root.render(
    <WindowOcclusionContext.Provider value={hidden}><FxEditor embedded /></WindowOcclusionContext.Provider>,
  ));
  const original = useFxStore.getState();
  try {
    cover(false);
    expect(renderer.draw).toHaveBeenCalled();
    renderer.draw.mockClear();
    cover(true);
    frame();
    expect(renderer.draw).not.toHaveBeenCalled();
    cover(false);
    frame();
    expect(renderer.draw).toHaveBeenCalledTimes(1);
    renderer.recording = true;
    cover(true);
    frame();
    expect(renderer.draw).toHaveBeenCalledTimes(2);
    renderer.recording = false;
    frame();
    expect(renderer.draw).toHaveBeenCalledTimes(2);
    expect(renderer.dispose).not.toHaveBeenCalled();

    act(() => useFxStore.getState().setPlaying(false));
    cover(false);
    frame();
    renderer.draw.mockClear();
    frame();
    frame();
    expect(renderer.draw).not.toHaveBeenCalled();
    act(() => useFxStore.getState().patchScene({ width: 1281 }));
    frame();
    frame();
    expect(renderer.draw).toHaveBeenCalledTimes(1);
    const canvas = host.querySelector<HTMLCanvasElement>(".xd-fx-canvas")!;
    renderer.recording = true;
    canvas.dispatchEvent(new Event("xd-recording-start"));
    frame();
    frame();
    expect(renderer.draw).toHaveBeenCalledTimes(3);
    renderer.recording = false;
    act(() => { canvas.dispatchEvent(new Event("webglcontextlost", { cancelable: true })); });
    expect(host.contains(canvas)).toBe(true);
    frame();
    expect(renderer.draw).toHaveBeenCalledTimes(3);
    act(() => { canvas.dispatchEvent(new Event("webglcontextrestored")); });
    frame();
    expect(renderer.draw).toHaveBeenCalledTimes(4);
    expect(host.querySelector(".xd-fx-canvas")).toBe(canvas);
  } finally {
    act(() => root.unmount());
    useFxStore.setState(original, true);
    renderer.recording = false;
    host.remove();
    vi.unstubAllGlobals();
  }
  expect(renderer.dispose).toHaveBeenCalledTimes(2);
});
