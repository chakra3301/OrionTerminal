// @vitest-environment node
import { expect, it } from "vitest";
import { getCanvasKit } from "@open-pencil/core/canvaskit";
import { encodeLosslessWebP } from "./webpFallback";

it("decodes WebKit's WebP fallback through the installed CanvasKit decoder", async () => {
  const ck = await getCanvasKit();
  const width = 8193, height = 7;
  const pixels = new Uint8Array(width*height*4 + 1).subarray(1);
  // All channel byte values, both forms of distance and runs over 4096.
  for(let i = 0; i < width; i++) pixels.set([i%256,(255-i)&255,(i*5)&255,255],i*4);
  pixels.copyWithin(width*4,0,width*4);
  pixels.fill(255,width*8,width*12);
  for(let i = width*3; i < width*height; i++) pixels.set([255,0,0,i%254+1],i*4);
  const file = await encodeLosslessWebP(pixels,width,height);
  const image = ck.MakeImageFromEncoded(file);
  expect(image).toBeTruthy();
  try {
    expect([image!.width(),image!.height()]).toEqual([width,height]);
    const rgba = image!.readPixels(0,0,{width,height,alphaType:ck.AlphaType.Unpremul,
      colorType:ck.ColorType.RGBA_8888,colorSpace:ck.ColorSpace.SRGB});
    expect(rgba?.every((v,i)=>v === pixels[i])).toBe(true);
  } finally { image?.delete(); }
});
it("rejects oversize frames and invalid row data", async () => {
  await expect(encodeLosslessWebP(new Uint8Array(16385*4),16385,1)).rejects.toThrow(/16,384/);
  await expect(encodeLosslessWebP(new Uint8Array(4),2,1)).rejects.toThrow();
});
