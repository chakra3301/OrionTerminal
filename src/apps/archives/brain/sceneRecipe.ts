import { Vector3 } from 'three';
import type { BrainGraph } from './graphBuild';
import { initialPosition, stepLayout, type LayoutNode } from './forceLayout';
import type { NodePose, SceneRecipe } from './scene/BrainScene';

const SPRING: Record<string, number> = { wikilink: 1, parent: 1, board: .6, collection: .4, tag: .4, mention: .5, semantic: .55 };
export function buildSceneRecipe(graph: BrainGraph, poses: Map<string, NodePose> = new Map()): SceneRecipe {
  const nodes: LayoutNode[] = graph.nodes.map(n => ({ id: n.id, ...initialPosition(n.id), vx: 0, vy: 0, vz: 0, r: 5.5 + Math.min(11, Math.sqrt(n.degree) * 1.9), fx: null, fy: null, fz: null }));
  const byId = new Map(nodes.map((n, i) => [n.id, i]));
  const edges = graph.edges.flatMap(e => {
    const a = byId.get(e.a), b = byId.get(e.b);
    return a === undefined || b === undefined || a === b ? [] : [{ a, b, weight: SPRING[e.kind] ?? .5 }];
  });
  // Use Studio's topology-aware layout, then keep it as the spring solver's rest volume.
  if (poses.size === 0) for (let tick = 0; tick < 80; tick++) stepLayout(nodes, edges, Math.pow(.97, tick));
  const points = nodes.map(n => {
    const pose = poses.get(n.id);
    return pose ? new Vector3().fromArray(pose.base) : new Vector3(n.x / 75, -n.y / 75, n.z / 75).clampLength(0, 7);
  });
  if (poses.size === 0 && points.length > 1) {
    const center = points.reduce((sum, point) => sum.add(point), new Vector3()).multiplyScalar(1 / points.length);
    points.forEach(point => point.sub(center));
    const radius = Math.max(.01, ...points.map(point => point.length()));
    const scale = Math.min(8, 5.8 / radius);
    points.forEach(point => point.multiplyScalar(scale));
  } else if (points.length === 1 && poses.size === 0) points[0]!.set(0, 0, 0);
  return { ids: graph.nodes.map(n => n.id), nodes: graph.nodes, points,
    radii: graph.nodes.map(n => .012 + Math.min(.045, Math.sqrt(n.degree) * .006) + (graph.nodes.length < 100 ? .012 : 0)),
    links: edges.map(e => [e.a, e.b]), centers: [new Vector3()],
    route: [new Vector3(.5, .2, 0), new Vector3(2, 1.2, -1.3), new Vector3(1.8, -1.8, 1.6), new Vector3(-2, -1, -1.2)].map(point => point.multiplyScalar(points.length < 10 ? .2 : 1)), baseDistance: 16.8 };
}
