import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { WindowOcclusionContext } from "@/shell/WindowOcclusionContext";
import { FxLivePreview } from "./FxLivePreview";
import { emptyScene } from "./fxModel";

const renderer = vi.hoisted(() => ({
  render: vi.fn(), updateSource: vi.fn(), dispose: vi.fn(), dropSource: vi.fn(),
  raster: vi.fn(async () => document.createElement("canvas")),
}));
vi.mock("./compositor", () => ({ createCompositor: () => renderer }));
vi.mock("./fxRaster", () => ({ rasterizeSource: renderer.raster, sourceRasterKey: () => "still" }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

async function mount(history = false, reduced = false) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const media = { matches: reduced, addEventListener() {}, removeEventListener() {} };
  vi.stubGlobal("matchMedia", () => media);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  let observe!: (visible: boolean) => void;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      observe = visible => cb([{ isIntersecting: visible }]);
    }
    observe() {}
    disconnect() {}
  });
  const pending = new Map<number, FrameRequestCallback>();
  let id = 0;
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => { pending.set(++id, fn); return id; });
  vi.stubGlobal("cancelAnimationFrame", (n: number) => pending.delete(n));
  const element = document.createElement("div");
  document.body.append(element);
  const root = createRoot(element);
  const scene = emptyScene();
  scene.layers.push({ id: "target", name: "test", effectId: history ? "clothPhysics" : "gradient", opacity: 1, params: {} });
  const show = (covered: boolean) => act(() => {
    root.render(<WindowOcclusionContext.Provider value={covered}>
      <FxLivePreview scene={scene} renderWidth={800} />
    </WindowOcclusionContext.Provider>);
  });
  const frame = (now: number) => act(() => {
    const raf = [...pending.values()];
    pending.clear();
    raf.forEach(fn => fn(now));
  });
  const close = () => {
    act(() => root.unmount());
    element.remove();
  };
  show(false);
  return { pending, element, show, frame, observe, close };
}

it.each([60, 120])("presents at the intended 30 Hz with fractional %i Hz display timestamps", async hz => {
  const ui = await mount();
  try {
    expect(ui.pending.size).toBe(0);
    await act(async () => ui.observe(true));
    for (let i = 0; i < hz * 3; i++) ui.frame(Math.round(i * 10000 / hz) / 10);
    expect(renderer.render).toHaveBeenCalledTimes(90);
    ui.show(true);
    ui.frame(9000);
    expect(ui.pending.size).toBe(0);
    ui.show(false);
    ui.frame(12000);
    expect(renderer.render.mock.calls.at(-1)![1].delta).toBe(0);
  } finally { ui.close(); }
  expect(ui.pending.size).toBe(0);
  expect(renderer.dispose).toHaveBeenCalledOnce();
});

it("yields during expensive history warmup, then resumes the same sequence when visible", async () => {
  const ui = await mount(true);
  let clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  renderer.render.mockImplementation(() => { clock += 4; });
  try {
    expect(renderer.raster).not.toHaveBeenCalled();
    await act(async () => ui.observe(true));
    ui.frame(0);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(ui.element.querySelector("canvas")?.dataset.ready).toBe("false");
    ui.observe(false);
    ui.frame(250);
    expect(renderer.render).toHaveBeenCalledTimes(2);
    expect(ui.pending.size).toBe(0);
    ui.observe(true);
    for (let i = 1; i < 18; i++) ui.frame(250 + i * 16);
    expect(renderer.raster).toHaveBeenCalledOnce();
    expect(renderer.render).toHaveBeenCalledTimes(36);
    expect(new Set(renderer.render.mock.calls.map(args => args[1].time)).size).toBe(36);
    expect(ui.element.querySelector("canvas")?.dataset.ready).toBe("true");
  } finally { ui.close(); }
});

it("does not build motion previews hidden by the reduced-motion preference", async () => {
  const ui = await mount(true, true);
  try {
    await act(async () => ui.observe(true));
    ui.frame(100);
    expect(renderer.render).not.toHaveBeenCalled();
    expect(renderer.raster).not.toHaveBeenCalled();
    expect(ui.pending.size).toBe(0);
  } finally { ui.close(); }
});
