import {fxRasterRects} from "./fxViewport";
import {createSignedDistanceField} from "./fxDistanceField";
/**
 * CPU-side rasterization for FX source layers (shape / text / image).
 * Each source layer renders into an offscreen 2D canvas at the scene's
 * pixel resolution; the compositor uploads it as `uSrc` and the shader
 * pass composites it with blend modes. Placement/rotation happen here in
 * canvas space, which sidesteps GLSL transform + aspect math entirely.
 */

import { convertFileSrc } from "@tauri-apps/api/core";
import type { FxLayer } from "./fxModel";
import { setSourceAspect } from "./fxSourceInfo";
import { imageMimeForPath } from "./fxFiles";
import { drawGlyphShape, GLYPH_CALIBRATION_VERSION, GLYPH_SHAPE_PRESETS, GLYPH_SPRITE_TILE, GLYPH_SPRITE_VERSION, glyphRamp, glyphSpriteColumns } from "./fxGlyph";
import { fxSourcePainter } from "./fxSourcePainter";
import { ipc } from "@/lib/ipc";

/** Cache key — re-rasterize only when something visual changed. */
export function sourceRasterKey(layer: FxLayer, pw: number, ph: number): string {
  if (layer.effectId === "ascii") return JSON.stringify([layer.effectId, layer.params.renderVersion, layer.params.ramp, layer.params.preset, layer.params.font, layer.params.sprite, layer.params.spriteColumns, layer.params.spriteRows, pw, ph]);
  // Depth maps, simulation textures and distance fields are rasterized at
  // source size. Changing a shader slider must not decode the same file again.
  if (["fluidParallaxGlitch", "custom", "depthParallax", "bulge3d", "particleEmission", "particleFormation", "clothPhysics", "blobTracking"].includes(layer.effectId))
    return layer.effectId + ":" + String(layer.params.file ?? "");
  if (["beam", "aurora", "shape3d", "strip3d", "sdf2d"].includes(layer.effectId))
    return layer.effectId + ":" + String(layer.params.svg ?? "");
  return JSON.stringify([layer.effectId, layer.params, pw, ph]);
}


function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}
function str(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

const imgCache = new Map<string, Promise<HTMLImageElement>>();

async function imageSource(filePath: string): Promise<string> {
  if (filePath.startsWith("http") || filePath.startsWith("data:") || filePath.startsWith("blob:")) {
    return filePath;
  }
  try {
    const base64 = await ipc.readFileBase64(filePath);
    return `data:${imageMimeForPath(filePath)};base64,${base64}`;
  } catch (error) {
    if (String(error).includes("TOO_LARGE:")) return convertFileSrc(filePath);
    throw error;
  }
}

function loadImage(filePath: string): Promise<HTMLImageElement> {
  let p = imgCache.get(filePath);
  if (!p) {
    p = imageSource(filePath).then(
      (src) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          if(/^https?:/.test(src))img.crossOrigin="anonymous";
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error(`fx: image failed to decode: ${filePath}`));
          img.src = src;
        }),
    );
    p.catch(() => imgCache.delete(filePath));
    imgCache.set(filePath, p);
    if(imgCache.size>48)imgCache.delete(imgCache.keys().next().value!);
  }
  return p;
}

/** The original 16-slot layout stays available for saved scenes. New scenes
 * use 64 slots for smooth geometric coverage. */
export const GLYPH_SLOTS = 16;
export const DEFAULT_GLYPH_RAMP = " .:-=+*?#@";

/** Real monospace glyphs, white on transparent; the shader samples alpha. */
export function buildGlyphAtlas(ramp: string, font: number, slots = GLYPH_SLOTS, classicHighlights = false, calibrated = false): HTMLCanvasElement {
  const cell = 64;
  const canvas = document.createElement("canvas");
  canvas.width = cell * slots;
  canvas.height = cell;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  const text = ramp.length > 0 ? ramp : DEFAULT_GLYPH_RAMP;
  const chars = calibrated ? Array.from(new Intl.Segmenter().segment(text), part => part.segment) : [...text];
  if (classicHighlights) chars.push("?");
  const family =
    font >= 1.5 ? "ui-monospace, Menlo, monospace" : '"JetBrains Mono", monospace';
  ctx.fillStyle = "#fff";
  ctx.font = classicHighlights ? `400 ${cell}px ${family}` : `700 ${Math.round(cell * 0.82)}px ${family}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < slots; i++) {
    const index = Math.min(chars.length - 1, Math.floor((i / slots) * chars.length));
    const center = (i + .5) * cell;
    if (classicHighlights && index === chars.length - 1) {
      ctx.fillRect(center - 19, 8, 38, 48);
      ctx.save();
      ctx.globalCompositeOperation = "destination-out";
      ctx.font = `700 46px ${family}`;
      ctx.fillText(chars[index]!, center, cell / 2);
      ctx.restore();
    } else {
      ctx.fillText(chars[index]!, center, cell / 2 + cell * 0.03);
    }
  }
  return canvas;
}

/** Rasterize a source layer at pixel size pw×ph. Returns null when there's
 * nothing to draw yet (e.g., image layer with no file picked). */
export async function rasterizeSource(
  layer: FxLayer,
  pw: number,
  ph: number,
): Promise<HTMLCanvasElement | null> {
  // Glyph dither's "source" is its glyph atlas, not a scene-sized raster.
  if (layer.effectId === "ascii") {
    const version = num(layer.params.renderVersion, 1);
    const modern = version >= 2;
    const slots = modern ? 64 : GLYPH_SLOTS;
    const file = str(layer.params.sprite, "");
    if (file) {
      const img = await loadImage(file);
      const rows = Math.max(1, Math.min(64, Math.round(num(layer.params.spriteRows, 1))));
      const packed = version >= GLYPH_SPRITE_VERSION;
      const columns = glyphSpriteColumns(img.naturalWidth, img.naturalHeight, rows, num(layer.params.spriteColumns, packed ? 0 : 16));
      const atlas = document.createElement("canvas");
      const tile = packed ? GLYPH_SPRITE_TILE : 64;
      atlas.width = tile * (packed ? columns : slots);
      atlas.height = tile * (packed ? rows : 1);
      const ctx = atlas.getContext("2d");
      const sw = img.naturalWidth / columns, sh = img.naturalHeight / rows;
      const frames = columns * rows;
      if (ctx) for (let i = 0; i < (packed ? frames : slots); i++) {
        const frame = packed ? i : Math.floor(i * frames / slots);
        const x = frame % columns, y = Math.floor(frame / columns);
        ctx.drawImage(img, x * sw, y * sh, sw, sh, (packed ? x : i) * tile, (packed ? y : 0) * tile, tile, tile);
      }
      return atlas;
    }
    const preset = num(layer.params.preset, 0);
    const ramp = glyphRamp(layer.params.preset, layer.params.ramp);
    const classicHighlights = version >= 3 && preset === 1 && ramp === " .:-=+*#%@";
    if (modern && (preset === 4 || !GLYPH_SHAPE_PRESETS.includes(preset)) && num(layer.params.font,0) < 1.5 && document.fonts) {
      const fonts = classicHighlights ? ['400 64px "JetBrains Mono"', '700 46px "JetBrains Mono"'] : ['700 52px "JetBrains Mono"'];
      await Promise.all(fonts.map(font => document.fonts.load(font).catch(() => [])));
    }
    if (modern && GLYPH_SHAPE_PRESETS.includes(preset)) {
      const atlas = document.createElement("canvas");
      atlas.width = 64 * slots; atlas.height = 64;
      const ctx = atlas.getContext("2d");
      if (ctx) for (let i = 0; i < slots; i++) {
        ctx.save();ctx.beginPath();ctx.rect(i*64,0,64,64);ctx.clip();
        ctx.translate(i*64,0);ctx.scale(64,64);
        drawGlyphShape(ctx,preset,i/(slots-1),version);ctx.restore();
      }
      return atlas;
    }
    return buildGlyphAtlas(ramp, num(layer.params.font, 0), slots, classicHighlights, version >= GLYPH_CALIBRATION_VERSION);
  }
  const parallaxWake = layer.effectId === "fluidParallaxGlitch";
  if (parallaxWake || ["custom", "depthParallax", "bulge3d", "particleEmission", "particleFormation", "clothPhysics", "blobTracking"].includes(layer.effectId)) {
    const file = str(layer.params.file, "");
    if (!file && !parallaxWake) return null;
    const depth = document.createElement("canvas");
    // A transparent texture also clears a depth map that was removed from an existing layer.
    if (!file) {
      depth.width = depth.height = 1;
      return depth;
    }
    const img = await loadImage(file);
    depth.width = Math.min(2048, img.naturalWidth);
    depth.height = Math.min(2048, img.naturalHeight);
    depth.getContext("2d")?.drawImage(img, 0, 0, depth.width, depth.height);
    return depth;
  }
  if(["beam","aurora","shape3d","strip3d","sdf2d"].includes(layer.effectId)){
    const svg=str(layer.params.svg,"");if(!svg.trim())return null;
    const img=await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    return createSignedDistanceField(img);
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(pw));
  canvas.height = Math.max(1, Math.round(ph));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  if(layer.effectId==="srcImage"||layer.effectId==="srcSVG") {
    const file=layer.effectId==="srcSVG"?`data:image/svg+xml;charset=utf-8,${encodeURIComponent(str(layer.params.svg,""))}`:str(layer.params.file,"");
    if(!file)return canvas;
    const img=await loadImage(file);if(img.naturalHeight>0)setSourceAspect(layer.id,img.naturalWidth/img.naturalHeight);
    const rect=fxSourcePainter.bounds(ctx,layer,pw,ph,img.naturalWidth,img.naturalHeight);const ratio=Math.min(1,4096/Math.max(pw*rect[2],ph*rect[3]));canvas.width=Math.max(1,Math.round(pw*rect[2]*ratio));canvas.height=Math.max(1,Math.round(ph*rect[3]*ratio));
    fxSourcePainter.paint(ctx,layer,pw,ph,img,img.naturalWidth,img.naturalHeight,rect);fxRasterRects.set(canvas,rect);return canvas;
  }
  if(layer.effectId==="srcText"){
    const family = fxSourcePainter.fontFamily(layer.params);
    await document.fonts?.load(`${layer.params.italic?'italic ':''}${num(layer.params.weight,600)} ${num(layer.params.size,.14)*canvas.height}px "${family}"`).catch(()=>[]);
  }
  if(layer.effectId==="srcShape"||layer.effectId==="srcText"){const rect=fxSourcePainter.bounds(ctx,layer,pw,ph);const ratio=Math.min(1,4096/Math.max(pw*rect[2],ph*rect[3]));canvas.width=Math.max(1,Math.round(pw*rect[2]*ratio));canvas.height=Math.max(1,Math.round(ph*rect[3]*ratio));fxSourcePainter.paint(ctx,layer,pw,ph,undefined,0,0,rect);fxRasterRects.set(canvas,rect);return canvas;}
  return null;
}
