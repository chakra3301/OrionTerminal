import { describe, it, expect } from 'vitest';
import catalogue from '../../../../docs/alpha/fx-unicorn-catalogue.json';
import { fittedScale, inspectorSections, zoomAt, libraryMatches, libraryRank, FX_LIBRARY_GROUPS } from './fxWorkbench';
import { FX_LIBRARY_EFFECTS, fxEffect, fxLibraryEffect } from './fxRegistry';
import { sanitizeScene, useFxStore } from './fxStore';
import { emptyScene } from './fxModel';
describe('FX workbench navigation',()=>{
  it('fits portrait and landscape artboards with room for stage controls',()=>{
    expect(fittedScale(1440,900,900,600)).toBeCloseTo(488/900);
    expect(fittedScale(390,844,900,600)).toBeCloseTo(488/844);
    expect(fittedScale(100,100,900,600)).toBe(1);
    expect(fittedScale(1920,1080,0,0)).toBeGreaterThan(0);
    expect(fittedScale(1280,720,600,140)).toBeCloseTo(0.15);
  });
  it('keeps the point under the cursor fixed through zoom and clamps zoom',()=>{
    const scale=.5, pan={x:20,y:-10}, anchor={x:110,y:75};
    const next=zoomAt(scale,1,pan,anchor);
    expect((anchor.x-next.x)/next.zoom).toBe((anchor.x-pan.x)/scale);
    expect((anchor.y-next.y)/next.zoom).toBe((anchor.y-pan.y)/scale);
    expect(zoomAt(1,99,pan,anchor).zoom).toBe(4);
    expect(zoomAt(1,-1,pan,anchor).zoom).toBe(.1);
    expect(zoomAt(.04,.045,pan,anchor,.04).zoom).toBe(.045);
    expect(zoomAt(.06,.03,pan,anchor,.04).zoom).toBe(.04);
  });
  it('ranks an exact label before descriptive matches', () => {
    const results = FX_LIBRARY_EFFECTS.filter(s => libraryMatches(s, 'all', 'depth parallax'));
    results.sort((a, b) => libraryRank(a, 'depth parallax') - libraryRank(b, 'depth parallax'));
    expect(results[0]?.id).toBe('depthParallax');
    expect(libraryRank(results[0]!, ' Depth Parallax ')).toBe(0);
  });
  it('makes every effect discoverable and combines category with all search words',()=>{
    expect(FX_LIBRARY_EFFECTS.every(s=>libraryMatches(s,'all',''))).toBe(true);
    expect(libraryMatches(fxEffect('sdf3d')!,'featured','three dimensional')).toBe(true);
    expect(libraryMatches(fxEffect('sdf3d')!,'blur','sculpture')).toBe(false);
    for(const [group] of FX_LIBRARY_GROUPS) {
      if(group!=='presets' && group!=='templates') expect(FX_LIBRARY_EFFECTS.some(s=>libraryMatches(s,group,'')),group).toBe(true);
    }
  });

  it('covers the audited library and preserves render versions after inserting and saving legacy entries', () => {
    for (const entry of catalogue.entries) {
      expect(fxLibraryEffect(entry.orionImplementationId), entry.referenceName).toBeDefined();
    }

    const store = useFxStore.getState();
    const previous = store.scene;
    try {
      store.hydrateFx({ scene: emptyScene() });
      for (const entry of catalogue.libraryAudit.searchOnly) {
        const spec = fxLibraryEffect(entry.orionId);
        expect(spec?.label).toBe(entry.referenceName);
        store.addLayer(entry.orionId);
        const layer = sanitizeScene(useFxStore.getState().scene).layers.at(-1)!;
        expect(layer).toMatchObject({ name: entry.referenceName, effectId: entry.renderer ?? entry.orionId });
        expect(layer.params.renderVersion).toBe(entry.version);
      }
    } finally {
      store.hydrateFx({ scene: previous });
    }
  });
});

describe("effect properties", () => {
  function controls(effectId: string, params: Record<string, number>) {
    const spec = fxEffect(effectId)!;
    const sections = inspectorSections(spec, { id: "item", effectId, name: "Item", opacity: 1, params });
    expect(sections.every(([, items]) => items.length > 0)).toBe(true);
    return sections.flatMap(([, items]) => items.map(item => item.key));
  }

  it("offers settings for the chosen shape without leaving empty sections", () => {
    expect(controls("shape3d", {shape: 0})).toContain("variation");
    expect(controls("shape3d", {shape: 2})).not.toContain("variation");
    expect(controls("shape3d", {shape: 14})).toContain("smoothing");
    expect(controls("shape3d", {shape: 22})).toEqual(expect.arrayContaining(["svg", "extrude"]));
    expect(controls("particleEmission", {shape: 0})).not.toContain("file");
    expect(controls("particleEmission", {shape: 7})).toContain("file");
    expect(controls("particleFormation", {shape: 1})).toContain("lighting");
    expect(controls("particleFormation", {shape: 3})).not.toContain("lighting");
  });

  it("keeps conditional controls available for animation and hides unneeded modes", () => {
    expect(controls("normalMap", {mode: 0})).not.toContain("trackMouse");
    expect(controls("normalMap", {mode: 1})).toContain("trackMouse");
    expect(controls("ripple", {direction: 0})).not.toContain("angle");
    expect(controls("ripple", {direction: 1})).toContain("angle");
    const spec = fxEffect("ripple")!;
    const sections = inspectorSections(spec, {
      id: "ring", effectId: spec.id, name: "Ring", opacity: 1, params: {direction: 0},
      keyframes: {angle: [{t: 0, v: 10}]},
    });
    expect(sections.flatMap(([, items]) => items.map(item => item.key))).toContain("angle");
  });
});
