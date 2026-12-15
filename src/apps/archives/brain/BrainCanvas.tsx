import { useEffect, useRef, useState } from 'react';
import { useWindowVisible } from "@/shell/WindowOcclusionContext";
import { BrainScene, type AtlasForm, type FormState, type NodePose, type SceneConfig } from './scene/BrainScene.js';
import { buildSceneRecipe } from './sceneRecipe';
import type { BrainGraph } from './graphBuild';

export type BrainCanvasHandle = Pick<BrainScene, 'setForm' | 'reset'>;
export function BrainCanvas({ graph, config, onSelect, onOpen, onFormState, controls }: {
  graph: BrainGraph; config: SceneConfig; onSelect(id: string | null): void; onOpen(id: string): void;
  onFormState(state: FormState): void; controls: React.RefObject<BrainCanvasHandle | null>;
}) {
  const visible = useWindowVisible();
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<BrainScene | null>(null);
  const poses = useRef(new Map<string, NodePose>());
  const latest = useRef({ config, onSelect, onOpen, onFormState });
  latest.current = { config, onSelect, onOpen, onFormState };
  const [fallback, setFallback] = useState(false);
  const form = useRef<AtlasForm>('atlas');
  const view = useRef<ReturnType<BrainScene['view']> | null>(null);
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const recipe = buildSceneRecipe(graph, poses.current);
    const engine = new BrainScene(element, recipe, {
      onSelect: id => latest.current.onSelect(id), onOpen: id => latest.current.onOpen(id),
      onFallback: setFallback, onFormState: state => { form.current = state.target; latest.current.onFormState(state); },
    });
    engine.configure(latest.current.config);
    if (form.current !== 'atlas') engine.setForm(form.current, true);
    engine.restore(view.current, recipe.ids.map(id => poses.current.get(id)?.offset ?? [0, 0, 0]));
    scene.current = engine; controls.current = engine;
    if (import.meta.env.DEV) Object.assign(element, { __brainScene: engine });
    return () => {
      for (const pose of engine.snapshot()) poses.current.set(pose.id, pose);
      view.current = engine.view();
      engine.dispose(); scene.current = null; controls.current = null;
      if (import.meta.env.DEV) delete (element as HTMLCanvasElement & { __brainScene?: BrainScene }).__brainScene;
    };
  }, [graph, controls]);
  useEffect(() => { scene.current?.configure(config); }, [config]);
  useEffect(() => { scene.current?.setVisible(visible); }, [visible, graph, controls]);
  return <>
    <canvas ref={canvas} className="ar-brain-canvas" tabIndex={0} aria-label="Interactive Brain. Drag a node to move it, drag the background to orbit, Shift-drag to pan, scroll to zoom. Arrow keys select nodes; Enter opens; Home resets." />
    {fallback && <div className="ar-brain-fallback" role="status">Using Studio’s compatible renderer. Your graph and controls are available.</div>}
  </>;
}
