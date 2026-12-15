import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Blocks } from "lucide-react";
import { Dock } from "./Dock";
import { useShell } from "./store/useShell";
import { appRegistry } from "@/plugins/appRegistry";
import { BUILTIN_APP_DESCRIPTORS } from "@/plugins/builtinApps";
import { useRosie } from "@/features/rosie/rosieStore";
import { useControlPanel } from "@/store/controlPanelStore";

vi.mock("@/components/effects/ThemeBorder", () => ({ ThemeBorder: () => null }));
const initial = useShell.getState();
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  appRegistry.clear();
  for (const app of BUILTIN_APP_DESCRIPTORS) appRegistry.register("test", app);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); appRegistry.clear();
  useShell.setState(initial, true); vi.restoreAllMocks(); vi.unstubAllGlobals();
});
const render = () => act(() => root.render(<Dock />));
const button = (name: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!;

it.each(["bottom", "rail"] as const)("renders the approved %s order with accessible names, coach marks, and no native tooltips", (placement) => {
  act(() => root.render(<Dock placement={placement} />));
  expect([...host.querySelectorAll("button")].map((el) => el.getAttribute("aria-label"))).toEqual([
    "Archives 47", "Orion", "XDesign", "Orion DAW", "Orion Browser", "Incubator", "R.O.S.I.E (⌘L)", "Spotlight (⌘K)", "Control Panel (⌘,)",
  ]);
  expect(host.querySelectorAll("button[title]")).toHaveLength(0);
  expect(button("Archives 47").dataset.coach).toBe("app-archives");
  expect(button("R.O.S.I.E (⌘L)").dataset.coach).toBe("rosie");
  expect(button("Spotlight (⌘K)").dataset.coach).toBe("spotlight");
});

it("aligns the WindowX notch to the orb and hides it when clipped", () => {
  let orbTop = 160;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.matches(".ot-dock-orb-slot")) return new DOMRect(12, orbTop, 40, 40);
    if (this.matches(".ot-windowx-dock")) return new DOMRect(12, 80, 42, 250);
    return new DOMRect(12, 10, 800, 450);
  });
  act(() => root.render(<section className="ot-windowx-chrome" style={{ "--rosie-curve-height": "52px" } as React.CSSProperties}>
    <Dock placement="rail" />
  </section>));
  const chrome = host.querySelector<HTMLElement>(".ot-windowx-chrome")!;
  const dock = chrome.querySelector(".ot-windowx-dock")!;
  expect(chrome.hasAttribute("data-rosie-curve")).toBe(true);
  expect(chrome.style.getPropertyValue("--rosie-curve-x")).toBe("20px");
  expect(chrome.style.getPropertyValue("--rosie-curve-y")).toBe("170px");
  orbTop = 125;
  dock.dispatchEvent(new Event("scroll"));
  expect(chrome.style.getPropertyValue("--rosie-curve-y")).toBe("135px");
  // The orb fits at 83px, but the wider notch starts at 77px, above the dock.
  orbTop = 83;
  dock.dispatchEvent(new Event("scroll"));
  expect(chrome.hasAttribute("data-rosie-curve")).toBe(false);
  act(() => root.render(null));
  expect(chrome.style.getPropertyValue("--rosie-curve-x")).toBe("");
  expect(chrome.style.getPropertyValue("--rosie-curve-y")).toBe("");
});

it.each(["bottom", "rail"] as const)("uses the crimson Orion orbit in the shared %s Dock renderer", (placement) => {
  act(() => root.render(<Dock placement={placement} />));
  const browser = button("Orion Browser");
  const icon = browser.querySelector("svg.ot-dock-icon-fallback");
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  expect(icon?.querySelectorAll("g > path")).toHaveLength(3);
  expect(icon?.querySelector(":scope > path")).not.toBeNull();
  expect(browser.querySelector("canvas.ot-dock-icon")).not.toBeNull();
  expect(browser.style.getPropertyValue("--dock-color")).toBe("var(--dock-crimson)");
  act(() => browser.focus());
  const animated = placement === "rail" ? icon?.parentElement : browser;
  expect(animated?.style.transform).toContain("scale(1.550)");
});

it.each(["bottom", "rail"] as const)("puts community apps before Rosie in the %s Dock and uses their existing icon", (placement) => {
  appRegistry.register("community", { ...BUILTIN_APP_DESCRIPTORS[0]!, id: "community:app", name: "Community", order: 1000, dock: { ...BUILTIN_APP_DESCRIPTORS[0]!.dock, Icon: Blocks } });
  act(() => root.render(<Dock placement={placement} />));
  const items = [...host.querySelectorAll("button")];
  expect(items.slice(6, 9).map((el) => el.dataset.dockId)).toEqual(["community:app", "rosie", "spotlight"]);
  expect(button("Community").querySelector("svg")).not.toBeNull();
});

it("opens apps, minimises a focused visible app, and preserves utility actions", () => {
  const openApp = vi.fn(), minimizeWindow = vi.fn(), openSpotlight = vi.fn();
  const toggle = vi.spyOn(useRosie.getState(), "togglePanel").mockImplementation(() => {});
  const control = vi.spyOn(useControlPanel.getState(), "show").mockImplementation(() => {});
  useShell.setState({ openApp, minimizeWindow, openSpotlight, focusedWindowId: "a", windows: [
    { id: "a", app: "archives", minimized: false, x: 0, y: 0, w: 100, h: 100, z: 1, maximized: false, fullscreen: false },
  ] });
  render();
  act(() => { button("Archives 47").click(); button("Orion").click(); button("Spotlight (⌘K)").click(); button("R.O.S.I.E (⌘L)").click(); button("Control Panel (⌘,)").click(); });
  expect(minimizeWindow).toHaveBeenCalledWith("a"); expect(openApp).toHaveBeenCalledWith("orion");
  expect(openSpotlight).toHaveBeenCalledOnce(); expect(toggle).toHaveBeenCalledOnce(); expect(control).toHaveBeenCalledOnce();
});

it("uses a vertical app switcher with an inline accent orb in WindowX", () => {
  const id = useShell.getState().openApp("orion");
  act(() => root.render(<Dock placement="rail" />));
  expect(host.querySelector(".ot-dock-wrap")).toBeNull();
  expect(button("Orion").closest("nav")?.getAttribute("aria-label")).toBe("Studio dock");
  expect(button("Orion").getAttribute("aria-current")).toBe("true");
  expect(button("R.O.S.I.E (⌘L)").closest("nav")).toBe(button("Orion").closest("nav"));
  expect(host.querySelector(".ot-window-rail-slit")).toBeNull();
  expect(button("R.O.S.I.E (⌘L)").style.getPropertyValue("--dock-color")).toBe("var(--ui-accent)");
  act(() => button("Orion").click());
  expect(useShell.getState().focusedWindowId).toBe(id);
  expect(useShell.getState().windows[0]?.minimized).toBe(false);
  act(() => button("Archives 47").click());
  expect(button("Archives 47").getAttribute("aria-current")).toBe("true");
  expect(button("Orion").hasAttribute("aria-current")).toBe(false);
});

it("scales the WindowX Dock glyph in place on focus", () => {
  act(() => root.render(<Dock placement="rail" />));
  const orion = button("Orion");
  const rosie = button("R.O.S.I.E (⌘L)");
  expect(orion.querySelector(".ot-dock-icon")).not.toBeNull();
  act(() => orion.focus());
  expect(orion.style.transform).toBe("");
  expect(orion.querySelector<HTMLElement>(".ot-windowx-dock-art")?.style.transform).toBe("scale(1.550)");
  expect(host.querySelector(".ot-dock-label")?.classList.contains("on")).toBe(true);
  act(() => rosie.focus());
  expect(rosie.querySelector<HTMLElement>(".ot-windowx-dock-art")?.style.transform).toContain("scale(1.200)");
});

it("reveals the keyboard-focused item and hides its open dot only while labeled", () => {
  render();
  act(() => button("Orion").focus());
  expect(button("Orion").classList.contains("labeled")).toBe(true);
  expect(button("Orion").style.transform).toContain("scale(1.550)");
  expect(host.querySelector(".ot-dock-label")?.classList.contains("on")).toBe(true);
  act(() => button("Orion").blur());
  expect(button("Orion").classList.contains("labeled")).toBe(false);
});

it.each(["bottom", "rail"] as const)("shows the whole name immediately with reduced motion in the %s", (placement) => {
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  act(() => root.render(<Dock placement={placement} />));
  act(() => button("Orion").focus());
  expect(host.querySelector(".ot-dock-label")?.textContent).toBe("Orion");
  if (placement === "rail") {
    expect(button("Orion").querySelector<HTMLElement>(".ot-windowx-dock-art")?.style.transform).toContain("scale(1.000)");
  }
});

it("keeps opened and maximised windows above the raised dock", () => {
  const id = useShell.getState().openApp("orion");
  const clearance = () => {
    const windowState = useShell.getState().windows.find((w) => w.id === id)!;
    return window.innerHeight - windowState.y - windowState.h;
  };
  expect(clearance()).toBe(104);
  useShell.getState().toggleMaximize(id);
  expect(clearance()).toBe(104);
});
