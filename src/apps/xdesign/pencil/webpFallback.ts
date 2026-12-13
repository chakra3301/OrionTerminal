import type { SkiaRenderer } from "@open-pencil/core/canvas";

// CanvasKit and WebKit can both lack a WebP encoder. Keep the normal path on
// hosts that have one. Capture raw pixels only inside the synchronous render,
// so the Skia surfaces are freed before the lossless fallback begins.
export async function renderWebP(renderer: SkiaRenderer, render: () => Uint8Array | null) {
  const probe = document.createElement("canvas");
  probe.width = probe.height = 1;
  if (probe.toDataURL("image/webp").startsWith("data:image/webp")) return render();
  const previous = Object.getOwnPropertyDescriptor(renderer, "encodeRasterFallback");
  const original = renderer.encodeRasterFallback;
  let pixels: Uint8Array | undefined, width = 0, height = 0;
  try {
    renderer.encodeRasterFallback = (rgba, w, h, format, quality) => {
      if (format !== "WEBP") return original.call(renderer, rgba, w, h, format, quality);
      pixels = rgba;
      width = w;
      height = h;
      return null;
    };
    const encoded = render();
    if (encoded || !pixels) return encoded;
  } finally {
    if (previous) Object.defineProperty(renderer, "encodeRasterFallback", previous);
    else Reflect.deleteProperty(renderer, "encodeRasterFallback");
  }
  return encodeLosslessWebP(pixels, width, height);
}

// VP8L (RFC 9649, section 3). One prefix-code group, no transforms or
// color cache. Reuse runs from the previous pixel or scanline, which are
// common in UI artwork. The fixed codebook bounds time and auxiliary memory.
export async function encodeLosslessWebP(rgba: Uint8Array, width: number, height: number) {
  const count = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || Math.min(width,height) < 1 ||
      Math.max(width,height) > 16384 || count > 64_000_000 || count * 4 !== rgba.length) {
    throw new Error("Choose a smaller WebP size, up to 16,384 pixels per side and 64 megapixels.");
  }
  const pixels = new Uint32Array(rgba.byteOffset % 4 === 0 ? rgba.buffer : rgba.slice().buffer,
    rgba.byteOffset % 4 === 0 ? rgba.byteOffset : 0, count);
  const limit = 256 + Math.ceil(count * 33 / 8);
  let out = new Uint8Array(Math.min(limit, 131072));
  let pos = 20, bits = 0, pending = 0;
  function write(value: number, size: number) {
    bits |= value << pending;
    pending += size;
    while (pending >= 8) {
      out[pos++] = bits;
      bits >>>= 8;
      pending -= 8;
    }
  }
  // Canonical prefix codes start at the most significant bit. The byte
  // stream itself is little-endian, so pre-reverse the 8/9-bit symbols.
  const reverse = new Uint16Array(512);
  for (let n = 1; n < 512; n++) reverse[n] = (reverse[n >> 1]! >> 1) | ((n & 1) << 8);
  write(0x2f, 8);
  write(width - 1, 14);
  write(height - 1, 14);
  write(1, 1); // May contain transparency
  write(0, 6); // Version, transforms, cache and meta-prefix flags
  for (let channel = 0; channel < 4; channel++) {
    write(0, 1);
    write(9, 4); // 13 code lengths, only lengths 8 and 9 are used
    for (let n = 0; n < 13; n++) write(n >= 11 ? 1 : 0, 3);
    write(0, 1);
    // Green includes 24 run codes in addition to 256 literals.
    const symbols = channel === 0 ? 280 : 256;
    for (let n = 0; n < symbols; n++) write(channel === 0 && n >= 232 ? 1 : 0, 1);
  }
  write(3, 4); // Simple distance tree with symbols zero (above) and one (left)
  write(1, 8);
  let nextYield = 262144;
  for (let i = 0; i < count;) {
    if (pos + 8 > out.length) {
      const larger = new Uint8Array(Math.min(limit, out.length * 2));
      larger.set(out);
      out = larger;
    }
    if (i >= nextYield) {
      await new Promise(resolve => setTimeout(resolve, 0));
      nextYield = i + 262144;
    }
    const left = i > 0 && pixels[i] === pixels[i-1];
    if (left || (i >= width && pixels[i] === pixels[i-width])) {
      const distance = left ? 1 : width;
      const start = i++;
      while (i < count && i - start < 4096 && pixels[i] === pixels[i-distance]) i++;
      const run = i - start - 1;
      const extra = Math.max(0, 30 - Math.clz32(run));
      const prefix = (extra * 2) + (run >>> extra);
      write(reverse[488 + prefix]!, 9);
      write(run & ((1 << extra) - 1), extra);
      write(left ? 1 : 0, 1);
    } else {
      const p = i++ * 4, green = rgba[p+1]!;
      if (green < 232) write(reverse[green]! >> 1, 8);
      else write(reverse[green+232]!, 9);
      write(reverse[rgba[p]!]! >> 1, 8);
      write(reverse[rgba[p+2]!]! >> 1, 8);
      write(reverse[rgba[p+3]!]! >> 1, 8);
    }
  }
  if (pending) out[pos++] = bits;
  const end = pos + (pos & 1);
  out.set(new TextEncoder().encode("RIFF    WEBPVP8L"));
  const header = new DataView(out.buffer);
  header.setUint32(4, end - 8, true);
  header.setUint32(16, pos - 20, true);
  return out.subarray(0,end);
}
