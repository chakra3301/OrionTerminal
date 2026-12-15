import type { Vector3 } from 'three';
import type { BrainNode } from '../graphBuild';
export type BrainStyle = 'atlas' | 'studio';
export type BrainMode = 'light' | 'dark';
export type BrainColours = { nodes: string; threads: string };
export type AtlasForm = 'atlas' | 'carbon' | 'tidal' | 'bloom' | 'relay' | 'silt';
export type FormState = { current: AtlasForm; target: AtlasForm; progress: number; morphing: boolean; auto: boolean; status: string };
export type SceneRecipe = { ids: string[]; nodes: BrainNode[]; points: Vector3[]; radii: number[]; links: [number, number][]; centers: Vector3[]; route: Vector3[]; baseDistance: number };
export type SceneConfig = { style: BrainStyle; mode: BrainMode; colours: BrainColours | null; paused: boolean; cameraTravel: boolean; autoForms: boolean; settingsOpen: boolean; selectedId: string | null; matches: Set<string> | null };
export type NodePose = { id: string; base: number[]; offset: number[] };
export class BrainScene {
  constructor(canvas: HTMLCanvasElement, recipe: SceneRecipe, callbacks: { onSelect(id: string | null): void; onOpen(id: string): void; onFallback(active: boolean): void; onFormState(state: FormState): void });
  setVisible(visible: boolean): void;
  configure(config: SceneConfig): void;
  setForm(id: AtlasForm, instant?: boolean): void;
  reset(): void;
  view(): { cam: { rx: number; ry: number; zoom: number }; pan: number[]; clock: number };
  restore(view: ReturnType<BrainScene['view']> | null, offsets: number[][]): void;
  snapshot(): NodePose[];
  diagnostics(): Record<string, unknown>;
  dispose(): void;
}
