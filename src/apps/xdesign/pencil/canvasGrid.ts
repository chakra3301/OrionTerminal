import type { Editor } from "@open-pencil/core/editor";
import { installNativeLineStroke } from "./nativeRendererLine";
import { installNativeOpacityLayers } from "./nativeRendererLifecycle";

type Renderer = Parameters<Editor["setCanvasKit"]>[1];

function workspacePalette(element: HTMLElement) {
  const style = getComputedStyle(element);
  return {
    background: style.getPropertyValue("--xd-canvas-base").trim() || style.getPropertyValue("--xd-bg").trim() || "#1e1e1e",
    accent: style.getPropertyValue("--xds-accent").trim(),
  };
}

/** The grid belongs to the workspace, not the saved page or exported artwork.
 * OpenPencil 0.15 clears the viewport to an opaque page color before painting.
 * Insert our backdrop at that clear, only during viewport presentation. */
export function installCanvasGrid(editor: Editor, element: HTMLElement, showGrid: () => boolean = () => true) {
  const setCanvasKit = editor.setCanvasKit;
  const installed = new Map<Renderer, () => void>();
  const install = (renderer: Renderer) => {
    if (installed.has(renderer)) return;
    const { ck } = renderer;
    const paint = new ck.Paint();
    paint.setAntiAlias(false);
    paint.setStyle(ck.PaintStyle.Stroke);
    const restoreLineStroke = installNativeLineStroke(renderer), restoreOpacity = installNativeOpacityLayers(renderer);
    const render = renderer.renderFromEditorState;
    const destroy = renderer.destroy;
    let active = true;
    const restore = () => {
      if (!active) return;
      active = false;
      renderer.renderFromEditorState = render;
      renderer.destroy = destroy;
      restoreLineStroke();
      restoreOpacity();
      paint.delete();
      installed.delete(renderer);
    };
    renderer.destroy = function () { restore(); return destroy.call(this); };
    renderer.renderFromEditorState = function (state, graph, textEditor, width, height, showRulers, layer, interactive) {
      const palette = workspacePalette(element);
      const background = ck.parseColorString(palette.background);
      const color = { r: background[0]!, g: background[1]!, b: background[2]!, a: 1 };
      const ink = color.r * .2126 + color.g * .7152 + color.b * .0722 > .5 ? 0 : 1;
      const rulerColor = (a: number) => ({ r: ink, g: ink, b: ink, a });
      const { selColor, compColor } = this;
      const surface = this.surface;
      const getCanvas = surface.getCanvas;
      const gridCanvas = layer !== "overlays" && showGrid() ? getCanvas.call(surface) : null;
      const clear = gridCanvas?.clear;
      try {
        if (palette.accent && layer !== "scene") {
          const [r, g, b] = ck.parseColorString(palette.accent);
          this.selColor = this.compColor = (alpha = 1) => ck.Color4f(r!, g!, b!, alpha);
        }
        if (gridCanvas && clear) {
          // CanvasKit creates a new JS handle for getCanvas(). Use the same
          // handle for this pass so the grid is drawn directly after the clear.
          surface.getCanvas = () => gridCanvas;
          gridCanvas.clear = function (value) {
            clear.call(this, value);
            const dpr = renderer.dpr;
            paint.setStrokeWidth(dpr);
            paint.setColor(ck.Color4f(ink, ink, ink, ink ? .04 : .06));
            for (let x = 0; x < width; x += 40) this.drawLine((x + .5) * dpr, 0, (x + .5) * dpr, height * dpr, paint);
            for (let y = 0; y < height; y += 40) this.drawLine(0, (y + .5) * dpr, width * dpr, (y + .5) * dpr, paint);
          };
        }
        return render.call(this, { ...state, pageColor: color, rulerTheme: {
          background: color, tick: rulerColor(.18), text: rulerColor(.6), label: rulerColor(.85),
        } }, graph, textEditor, width, height, showRulers, layer, interactive);
      } finally {
        if (gridCanvas && clear) {
          gridCanvas.clear = clear;
          surface.getCanvas = getCanvas;
        }
        if (palette.accent && layer !== "scene") {
          this.selColor = selColor;
          this.compColor = compColor;
        }
        this.pageColor = state.pageColor;
        this.rulerTheme = state.rulerTheme ?? null;
      }
    };
    installed.set(renderer, restore);
  };
  editor.setCanvasKit = (ck, renderer) => { install(renderer); setCanvasKit(ck, renderer); };
  if (editor.renderer) install(editor.renderer);
  let currentPalette = workspacePalette(element);
  const observer = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
    const nextPalette = workspacePalette(element);
    if (currentPalette.background === nextPalette.background && currentPalette.accent === nextPalette.accent) return;
    currentPalette = nextPalette;
    editor.requestRepaint();
  });
  observer?.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "data-theme", "data-color-mode"] });
  return () => {
    observer?.disconnect();
    editor.setCanvasKit = setCanvasKit;
    for (const restore of installed.values()) restore();
  };
}
