import type { VisualFindings } from "./websiteVisualFindings";
import { prepareHtmlPreview, HTML_PREVIEW_SANDBOX } from "@/apps/xdesign/htmlPreviewBridge";

type ViewportReview = {
  width: number;
  overflow: number;
  headingVisible: boolean;
  unreadableText: number;
  brokenImages: number;
  motion: "moving" | "still" | "unavailable";
};

export type WebsiteReview = {
  desktop?: ViewportReview;
  phone?: ViewportReview;
  reduced?: ViewportReview["motion"];
  corrections: string[];
  vision?: VisualFindings;
};

// This function runs inside an opaque, network-disabled review frame.
function probe(token: string, reduced: boolean) {
  const originalMatch = window.matchMedia.bind(window);
  window.matchMedia = query => query.trim() === "(prefers-reduced-motion: reduce)"
    ? originalMatch(reduced ? "all" : "not all") : originalMatch(query);
  type ContextOptions = WebGLContextAttributes | undefined;
  const getContext = HTMLCanvasElement.prototype.getContext as
    (this: HTMLCanvasElement, type: string, options?: ContextOptions) => RenderingContext | null;
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: ContextOptions) {
    return getContext.call(this, type, type === "webgl2" ? { ...options, preserveDrawingBuffer: true } : options);
  } as typeof HTMLCanvasElement.prototype.getContext;
  const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
  function sample(canvas: HTMLCanvasElement | null) {
    const gl = canvas?.getContext("webgl2");
    if (!gl || !canvas?.width || !canvas.height || gl.isContextLost()) return null;
    const bytes = new Uint8Array(49 * 4);
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 7; col++) {
        const x = Math.floor(gl.drawingBufferWidth * (col + 1) / 8);
        const y = Math.floor(gl.drawingBufferHeight * (row + 1) / 8);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, bytes, (row * 7 + col) * 4);
      }
    }
    return bytes[3] && !gl.getParameter(gl.FRAMEBUFFER_BINDING) ? bytes : null;
  }
  const rgb = (color: string) => {
    const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)$/.exec(color);
    return match ? [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4] ?? 1)] : null;
  };
  const luminance = (color: number[]) => color.slice(0, 3).reduce((sum, channel, index) => {
    const value = channel / 255;
    return sum + (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][index]!;
  }, 0);
  function lowContrast(element: Element) {
    if (!element.getClientRects().length || !element.textContent?.trim()) return false;
    const style = getComputedStyle(element);
    const ink = rgb(style.color);
    if (style.visibility !== "visible" || ink?.[3] !== 1) return false;
    for (let node: Element | null = element; node; node = node.parentElement) {
      const backdrop = getComputedStyle(node);
      if (backdrop.backgroundImage !== "none" || backdrop.opacity !== "1" || backdrop.mixBlendMode !== "normal") return false;
      const paper = rgb(backdrop.backgroundColor);
      if (!paper || paper[3] === 0) continue;
      if (paper[3] !== 1) return false;
      const pair = [luminance(ink), luminance(paper)].sort((a, b) => b - a);
      const size = parseFloat(style.fontSize);
      const threshold = size >= 24 || size >= 18.67 && Number(style.fontWeight) >= 700 ? 3 : 4.5;
      return (pair[0]! + 0.05) / (pair[1]! + 0.05) < threshold;
    }
    return false;
  }
  const collect = async () => {
    await Promise.race([document.fonts.ready, delay(500)]);
    const canvas = document.querySelector<HTMLCanvasElement>("[data-orion-fx-board] canvas");
    canvas?.scrollIntoView({ block: "center", behavior: "instant" });
    await delay(450);
    const first = sample(canvas);
    await delay(500);
    const last = sample(canvas);
    const motion = first && last ? (first.some((channel, i) => Math.abs(channel - last[i]!) > 2) ? "moving" : "still") : "unavailable";
    const heading = document.querySelector("main h1");
    const root = document.documentElement;
    const result: ViewportReview = {
      width: root.clientWidth,
      overflow: Math.max(0, root.scrollWidth - root.clientWidth),
      headingVisible: !!heading?.getClientRects().length && getComputedStyle(heading).visibility === "visible",
      unreadableText: [...document.querySelectorAll("main h1, main h2, main h3, main p, main a, main li")].slice(0, 300).filter(lowContrast).length,
      brokenImages: [...document.images].filter(image => !image.complete || !image.naturalWidth).length,
      motion,
    };
    top?.postMessage({ token, result }, "*");
  };
  if (document.readyState === "complete") void collect();
  else window.addEventListener("load", () => void collect(), { once: true });
}

function inspect(html: string, width: number, reduced: boolean, signal: AbortSignal): Promise<ViewportReview | undefined> {
  signal.throwIfAborted();
  const token = crypto.randomUUID();
  const page = new DOMParser().parseFromString(html, "text/html");
  const script = page.createElement("script");
  script.textContent = `(${probe.toString()})(${JSON.stringify(token)}, ${reduced});`;
  page.head.prepend(script);
  const prepared = prepareHtmlPreview(page.documentElement.outerHTML);
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", HTML_PREVIEW_SANDBOX);
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;top:0;left:0;width:${width}px;height:760px;visibility:visible;opacity:0;pointer-events:none;border:0;`;
  frame.srcdoc = prepared.srcDoc;
  return new Promise((resolve, reject) => {
    const done = (value?: ViewportReview) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", abort);
      window.removeEventListener("message", receive);
      frame.remove();
      prepared.release();
      resolve(value);
    };
    const abort = () => { reject(signal.reason); done(); };
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.contentWindow?.frames[0] || event.origin !== "null" || event.data?.token !== token) return;
      const value = event.data.result as ViewportReview;
      if (value?.width > 0) done(value);
    };
    const timeout = setTimeout(done, 7000);
    window.addEventListener("message", receive);
    signal.addEventListener("abort", abort, { once: true });
    document.body.append(frame);
  });
}

export async function reviewWebsite(html: string, signal: AbortSignal): Promise<WebsiteReview> {
  // Inspect one WebGL frame at a time to avoid concurrent renderer memory spikes.
  const desktop = await inspect(html, 1280, false, signal);
  if (!desktop) return { corrections: [] };
  const phone = await inspect(html, 390, false, signal);
  const reduced = (await inspect(html, 390, true, signal))?.motion;
  const corrections: string[] = [];
  for (const [name, view] of [["Desktop", desktop], ["Phone", phone]] as const) {
    if (!view) continue;
    if (view.overflow > 2) corrections.push(`${name} (${view.width}px) overflows horizontally by ${view.overflow}px.`);
    if (!view.headingVisible) corrections.push(`${name} heading is hidden.`);
    if (view.unreadableText) corrections.push(`${name} has ${view.unreadableText} text elements below the contrast threshold on solid backgrounds.`);
    if (view.brokenImages) corrections.push(`${name} has ${view.brokenImages} images that did not render.`);
  }
  return { desktop, phone, reduced, corrections };
}
