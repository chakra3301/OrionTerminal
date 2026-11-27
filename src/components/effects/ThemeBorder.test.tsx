import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useThemeExtras, type ThemeExtras } from "@/store/themeExtrasStore";
import { useThemeStore } from "@/store/themeStore";
import { ThemeBorder } from "./ThemeBorder";

vi.mock("@/lib/db", () => ({ setAppState: vi.fn(async () => {}) }));

let host: HTMLDivElement;
let root: Root;
let mounts: number;

function Editor() {
  useEffect(() => { mounts++; }, []);
  return <input aria-label="Editor" defaultValue="draft" />;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useThemeStore.getState().hydrate("liquid");
  useThemeExtras.getState().hydrate(null);
  mounts = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

const change = (patch: Partial<ThemeExtras>) => act(async () => useThemeExtras.getState().update("liquid", patch));
const layer = () => host.querySelector<HTMLDivElement>(".ot-themed-border")!;

it("keeps the border inert and preserves the editor through finish changes", async () => {
  await act(async () => root.render(<div><ThemeBorder /><Editor /></div>));
  const input = host.querySelector("input")!;
  input.value = "unsaved work";
  await change({ border: "metal" });
  expect(layer().hasAttribute("inert")).toBe(true);
  expect(layer().getAttribute("aria-hidden")).toBe("true");
  expect(layer().contains(input)).toBe(false);
  await change({ border: "beam" });
  await change({ border: "default" });
  expect(layer()).toBeNull();
  expect(host.querySelector("input")).toBe(input);
  expect(input.value).toBe("unsaved work");
  expect(mounts).toBe(1);
});

it("updates material and intensity in place, even with reflections disabled", async () => {
  await act(async () => root.render(<div><ThemeBorder /></div>));
  await change({ border: "metal", animate: false });
  const rim = layer();
  expect(rim.dataset.finish).toBe("chromatic");
  await change({ metalPreset: "gold", strength: .35 });
  expect(rim.dataset.finish).toBe("gold");
  expect(rim.style.getPropertyValue("--ot-border-strength")).toBe("0.35");
  expect(rim.dataset.moving).toBe("false");
  expect(layer()).toBe(rim);
});

it("switches between Beam and Metal without carrying over finish-specific attributes", async () => {
  await act(async () => root.render(<div><ThemeBorder /></div>));
  await change({ border: "beam", beamSize: "line", beamPalette: "sunset" });
  expect(layer().dataset.palette).toBe("sunset");
  expect(layer().dataset.shape).toBe("line");
  expect(layer().dataset.finish).toBeUndefined();
  await change({ border: "metal" });
  expect(layer().dataset.palette).toBeUndefined();
  expect(layer().dataset.shape).toBeUndefined();
});

it("applies custom Beam colours in place and releases them when switching to a preset", async () => {
  await act(async () => root.render(<div><ThemeBorder /></div>));
  await change({ border: "beam", beamPalette: "custom", beamGlow: "#ff8240", beamHighlight: "#42dece" });
  const rim = layer();
  expect(rim.style.getPropertyValue("--ot-beam-color")).toBe("#ff8240");
  expect(rim.style.getPropertyValue("--ot-beam-light")).toBe("#42dece");
  await change({ beamPalette: "ocean" });
  expect(layer()).toBe(rim);
  expect(rim.style.getPropertyValue("--ot-beam-color")).toBe("");
  expect(rim.style.getPropertyValue("--ot-beam-light")).toBe("");
});

it("tracks radius-only changes without replacing the layer or editor", async () => {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(640);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(360);
  await act(async () => root.render(<div style={{ border: "1px solid", borderTopLeftRadius: 18 }}><ThemeBorder /><Editor /></div>));
  await change({ border: "metal" });
  const rim = layer();
  expect(rim.style.borderRadius).toBe("18px");
  await act(async () => { (host.firstElementChild as HTMLElement).style.borderTopLeftRadius = "26px"; });
  expect(rim.style.borderRadius).toBe("26px");
  expect(rim.style.top).toBe("-1px");
  expect(layer()).toBe(rim);
  expect(mounts).toBe(1);
});

it("repositions the Metal reflection only on input or geometry changes", async () => {
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  let pending: FrameRequestCallback | undefined;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation(callback => {
    pending = callback;
    return 1;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => { pending = undefined; });
  const paint = () => {
    expect(pending).toBeDefined();
    const callback = pending!;
    pending = undefined;
    callback(0);
    expect(pending).toBeUndefined();
  };
  await act(async () => root.render(<div style={{ left: 100 }}><ThemeBorder /></div>));
  await change({ border: "metal" });
  const rim = layer();
  const frame = host.firstElementChild as HTMLElement;
  vi.spyOn(rim, "getBoundingClientRect").mockImplementation(() => new DOMRect(parseFloat(frame.style.left), 100, 400, 200));
  expect(rim.dataset.moving).toBe("true");

  const light = () => rim.style.getPropertyValue("--ot-metal-light-x");
  window.dispatchEvent(new MouseEvent("pointermove", { clientX: 170, clientY: 160 }));
  paint();
  const start = light();
  window.dispatchEvent(new MouseEvent("pointermove", { clientX: 450, clientY: 160 }));
  paint();
  const pointerShift = light();
  expect(pointerShift).not.toBe(start);
  await act(async () => { frame.style.left = "165px"; });
  paint();
  expect(light()).not.toBe(pointerShift);
  expect(pending).toBeUndefined();

  await change({ animate: false });
  expect(light()).toBe("");
  window.dispatchEvent(new MouseEvent("pointermove", { clientX: 450, clientY: 160 }));
  expect(pending).toBeUndefined();
});

it("restores the native edge at zero intensity", async () => {
  await act(async () => root.render(<div><ThemeBorder /><Editor /></div>));
  await change({ border: "metal", strength: 0 });
  expect(layer()).toBeNull();
  expect(host.querySelector("input")).not.toBeNull();
});
