import { expect, it } from 'vitest';
import { bootLayout } from './layout';
it('preserves the exact reference composition at 16:9 and caps DPR at two', () => {
  expect(bootLayout(960, 540, 3)).toEqual({ width: 1920, height: 1080, scale: 1, x: 0, y: 0 });
});
it('contains the complete composition in a taller window while sizing the canvas to every pixel', () => {
  expect(bootLayout(1440, 900, 1)).toEqual({ width: 1440, height: 900, scale: 0.75, x: 0, y: 45 });
});
it('contains the complete composition in a portrait window', () => {
  const layout = bootLayout(600, 900, 2);
  expect(layout.width).toBe(1200); expect(layout.height).toBe(1800);
  expect(layout.scale).toBe(0.625); expect(layout.x).toBe(0); expect(layout.y).toBe(562.5);
});
