import { describe, expect, it } from 'vitest';
import { parseBrainAppearance, defaultBrainColours } from './appearancePreferences';
import { buildSceneRecipe } from './sceneRecipe';
import type { BrainGraph, BrainNode } from './graphBuild';
const node = (id: string, degree = 1): BrainNode => ({ id, refId: id, type: 'note', label: id, updatedAt: 0, degree });
describe('Brain appearance preferences', () => {
  it('offers the approved pair and rejects damaged/unknown settings', () => {
    expect(parseBrainAppearance('{')).toEqual(parseBrainAppearance(null));
    expect(parseBrainAppearance(JSON.stringify({ version: 9, style: 'studio' })).style).toBe('atlas');
    const saved = parseBrainAppearance(JSON.stringify({ version: 1, style: 'unknown', mode: 'unknown', autoForms: 'false', colours: { 'atlas:dark': { nodes: 'red', threads: '#ffffff' } } }));
    expect(saved).toMatchObject({ style: 'atlas', mode: 'theme', autoForms: true, colours: {} });
  });
  it('isolates custom ink by design and light/dark and retains motion choices', () => {
    const saved = parseBrainAppearance(JSON.stringify({ version: 1, style: 'studio', mode: 'light', autoForms: false, cameraTravel: false, colours: {
      'atlas:light': { nodes: '#AA0000', threads: '#BB0011' }, 'studio:dark': { nodes: '#abcdef', threads: '#123456' },
      'atlas:dark': { nodes: '#123456', threads: 'invalid' }, 'unknown:dark': { nodes: '#000000', threads: '#000000' },
    } }));
    expect(saved).toMatchObject({ style: 'studio', mode: 'light', autoForms: false, cameraTravel: false });
    expect(saved.colours).toEqual({ 'atlas:light': { nodes: '#aa0000', threads: '#bb0011' }, 'studio:dark': { nodes: '#abcdef', threads: '#123456' } });
    expect(defaultBrainColours('atlas', 'dark')).not.toEqual(defaultBrainColours('atlas', 'light'));
  });
});
describe('real archive graph → spatial scene', () => {
  const graph: BrainGraph = { nodes: [node('note:a'), node('note:b'), node('note:isolated', 0)], edges: [{ a: 'note:a', b: 'note:b', kind: 'wikilink', weight: 1 }] };
  it('uses only archive records and their actual links, including isolated records', () => {
    const recipe = buildSceneRecipe(graph);
    expect(recipe.ids).toEqual(graph.nodes.map(n => n.id));
    expect(recipe.links).toEqual([[0, 1]]);
    expect(recipe.points).toHaveLength(3);
    expect(recipe.radii).toHaveLength(3);
    expect(recipe.points.every(p => p.toArray().every(Number.isFinite))).toBe(true);
    expect(buildSceneRecipe({ nodes: [], edges: [] }).links).toEqual([]);
  });
  it('is deterministic and restores node identity across filtering and reordering', () => {
    const before = buildSceneRecipe(graph), again = buildSceneRecipe(graph);
    expect(before.points.map(p => p.toArray())).toEqual(again.points.map(p => p.toArray()));
    const saved = new Map([['note:a', { id: 'note:a', base: [1, 2, 3], offset: [.5, 0, 0] }]]);
    const after = buildSceneRecipe({ nodes: [graph.nodes[1]!, graph.nodes[0]!], edges: graph.edges }, saved);
    expect(after.ids).toEqual(['note:b', 'note:a']);
    expect(after.links).toEqual([[1, 0]]);
    expect(after.points[1]!.toArray()).toEqual([1, 2, 3]);
  });
  it('ignores stale edge endpoints without creating substitute connections', () => {
    const recipe = buildSceneRecipe({ nodes: graph.nodes, edges: [...graph.edges, { a: 'note:a', b: 'missing', kind: 'mention', weight: .5 }] });
    expect(recipe.links).toEqual([[0, 1]]);
  });
});
