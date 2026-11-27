export function bootLayout(clientWidth: number, clientHeight: number, devicePixelRatio: number) {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const width = Math.max(1, Math.round(clientWidth * dpr)), height = Math.max(1, Math.round(clientHeight * dpr));
  const scale = Math.min(width / 1920, height / 1080);
  return { width, height, scale, x: (width - 1920 * scale) / 2, y: (height - 1080 * scale) / 2 };
}
