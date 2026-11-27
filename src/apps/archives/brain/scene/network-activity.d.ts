export class NetworkActivity {
  constructor(count: number, links: [number, number][], radii: number[], rnd?: () => number);
  fire: Float32Array; pulses: { e: number; dir: number; u: number; speed: number }[]; arrivals: number; relays: number; limit: number;
  fireCell(i: number, options?: { from?: number; force?: boolean }): boolean;
  advance(dt: number, options?: { hover?: number; reduced?: boolean }): void;
}
