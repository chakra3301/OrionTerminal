export const ATLAS_FORMS: { id: string; name: string; description: string }[];
export function formTarget(base: Float64Array, id: string): Float64Array;
export class AtlasForms {
  constructor(physics: { rest: Float64Array; positions: Float64Array; previous: Float64Array; display: Float32Array; links: [number, number][]; lengths: Float64Array; pin: unknown });
  current: string; target: string; transition: { from: Float64Array; to: Float64Array; starts: Float64Array } | null; auto: boolean;
  set(id: string, options?: { instant?: boolean }): void;
  advance(dt: number, options?: { held?: boolean; autoHeld?: boolean; reduced?: boolean }): boolean;
}
