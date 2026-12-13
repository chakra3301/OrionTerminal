import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhotoPanelDivider } from "./PhotoPanelDivider";

let root: Root, shell: HTMLDivElement, divider: HTMLDivElement, panel: HTMLElement;
let space: number, measure: () => void;
const value = () => Number(divider.getAttribute("aria-valuenow"));
const key = (key: string, shiftKey = false) => {
  act(() => { divider.dispatchEvent(new KeyboardEvent("keydown",{ key, shiftKey, bubbles:true })); });
};
const mouse = (type: string, clientY: number, id = 1) => {
  const event = new MouseEvent(type,{ clientY, bubbles:true, cancelable:true });
  Object.defineProperty(event,"pointerId",{value:id});
  act(() => { divider.dispatchEvent(event); });
};
function render(active = true) {
  act(() => {
    root.render(<div>
      <section/>
      <section id="props">
        <div className="xd-editor-panel-scroll">
          <div className="xd-photo-align"><div data-row="193"/><div data-row="223"/></div>
        </div>
      </section>
      <PhotoPanelDivider active={active} controls="props"/>
      <section className="layers" style={{ flexGrow:1.25, minHeight:192, "--xd-properties-min":"116px" } as React.CSSProperties}/>
    </div>);
  });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT",true);
  vi.stubGlobal("ResizeObserver",class {
    constructor(cb: () => void) { measure = cb; }
    observe() {}
    disconnect() {}
  });
  space = 467;
  shell = document.createElement("div");
  document.body.append(shell);
  root = createRoot(shell);
  vi.spyOn(HTMLElement.prototype,"getBoundingClientRect").mockImplementation(function(this: HTMLElement) {
    const top = Number(this.dataset.row ?? 0);
    return new DOMRect(0,top,260,top ? 24 : this.className === "layers" ? space - 200 : 200);
  });
  render();
  panel = shell.querySelector("#props")!;
  divider = shell.querySelector("[role=separator]")!;
  divider.setPointerCapture = vi.fn();
  divider.hasPointerCapture = () => true;
  divider.releasePointerCapture = vi.fn();
});
afterEach(() => {
  act(() => root.unmount());
  shell.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("fits complete alignment rows, reserves the layer actions and supports keyboard resizing", () => {
  expect(divider.getAttribute("aria-controls")).toBe(panel.id);
  expect(value()).toBe(220);
  key("ArrowUp"); expect(value()).toBe(212);
  key("ArrowDown",true); expect(value()).toBe(244);
  key("End"); expect(space - value()).toBe(192);
  key("Home"); expect(value()).toBe(116);
  key("Enter"); expect(value()).toBe(220);
});

it("keeps a manual ratio across resize and collapse, then restores the automatic split", () => {
  mouse("pointerdown",300); mouse("pointerup",335);
  expect(value()).toBe(255);
  space = 610; measure();
  expect(value()).toBe(Math.round(610 * 255 / 467));
  render(false); expect(panel.style.flexGrow).toBe("");
  space = 467; render();
  divider = shell.querySelector("[role=separator]")!;
  expect(value()).toBe(255);
  mouse("dblclick",335); expect(value()).toBe(220);
  space = 308; measure();
  expect(divider.hidden).toBe(true);
  expect(panel.style.flexGrow).toBe("");
  space = 467; measure();
  expect(divider.hidden).toBe(false);
  expect(value()).toBe(220);
});

it("ignores unrelated pointers and restores the original height after an interrupted drag", () => {
  for (const reason of ["Escape", "lostpointercapture", "pointercancel"]) {
    mouse("pointerdown",150);
    mouse("pointermove",100,2); expect(value()).toBe(220);
    mouse("pointermove",100); expect(value()).toBe(170);
    if (reason === "Escape") key(reason); else mouse(reason,100);
    mouse("pointerup",99); expect(value()).toBe(220);
  }
});
