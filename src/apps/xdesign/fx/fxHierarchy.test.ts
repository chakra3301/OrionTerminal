import { beforeEach, describe, expect, it } from "vitest";
import { affine } from "./fxAffine";
import { compositionPlan, parentPlacement, worldPlacement, canReparent } from "./fxComposition";
import { defaultParams, emptyScene, type FxLayer, type FxScene } from "./fxModel";
import { fxEffect } from "./fxRegistry";
import { layerCorners, selectionBounds, transformSelection, alignSelection, distributeSelection, snapTranslation } from "./fxSelection";
import { useFxStore, sanitizeScene } from "./fxStore";
import { sceneFromJson, sceneToJson } from "./fxExport";
const layer=(id:string,effectId="srcShape",extra:Partial<FxLayer>={}):FxLayer=>({id,effectId,name:id,opacity:1,params:defaultParams(fxEffect(effectId)!),...extra});
const group=(id:string,params:Record<string,number>={},parentId?:string)=>layer(id,"group",{parentId,params:{...defaultParams(fxEffect("group")!),...params}});
const fixture=(layers:FxLayer[]):FxScene=>({...emptyScene(),width:1000,height:600,layers});
const store=()=>useFxStore.getState();
const near=(a:number[],b:number[])=>a.forEach((v,i)=>expect(v).toBeCloseTo(b[i]!,8));
beforeEach(()=>store().hydrateFx({scene:emptyScene()}));

describe("nested FX compositions",()=>{
  it("plans nested sources and group effects without absorbing outside siblings",()=>{
    const scene=sanitizeScene(fixture([group("g"),group("n",{},"g"),layer("a","srcShape",{parentId:"n"}),layer("b"),layer("fx","ascii",{targetLayerId:"g"}),layer("childfx","grain",{targetLayerId:"a"})]));
    const plan=compositionPlan(scene.layers);
    expect(plan.map(n=>n.layer.id)).toEqual(["g","b"]);
    expect(plan[0]!.effects.map(l=>l.id)).toEqual(["fx"]);
    expect(plan[0]!.children[0]!.children[0]!.effects.map(l=>l.id)).toEqual(["childfx"]);
  });
  it("repairs cyclic/missing parents and singular placement without dropping content",()=>{
    const bad=sanitizeScene(fixture([group("a",{},"b"),group("b",{},"a"),layer("c","srcShape",{parentId:"missing",placement:[0,0,0,0,0,0]})]));
    expect(bad.layers).toHaveLength(3);
    expect(compositionPlan(bad.layers).flatMap(n=>[n.layer,...n.children.map(c=>c.layer)])).toHaveLength(3);
    expect(bad.layers[2]!.placement).toBeUndefined();
    expect(bad.layers[2]!.parentId).toBeUndefined();
  });
  it("groups a selection in one undo step while retaining world geometry",()=>{
    store().hydrateFx({scene:fixture([layer("a","srcShape",{params:{x:.2,y:.3,width:.12,height:.2}}),layer("b","srcShape",{params:{x:.7,y:.6,width:.2,height:.15}})])});
    const before=store().scene;store().selectLayers(["a","b"]);store().groupSelection();
    const after=store().scene,id=store().selectedLayerId!;
    expect(after.layers.filter(l=>l.parentId===id)).toHaveLength(2);
    for(const old of before.layers)near(layerCorners(after,after.layers.find(l=>l.id===old.id)!).flat(),layerCorners(before,old).flat());
    expect(store().past).toHaveLength(1);store().undo();expect(store().scene).toEqual(before);
  });
  it("reparents across rotated, unequal scales without moving any corner",()=>{
    store().hydrateFx({scene:fixture([group("a",{rotation:37,scaleX:1.8,scaleY:.7}),group("b",{rotation:-21,scaleX:.6,scaleY:1.3}),layer("s","srcShape",{parentId:"a"})])});
    const before=layerCorners(store().scene,store().scene.layers[2]!);
    store().reparentLayer("s","b");
    near(layerCorners(store().scene,store().scene.layers[2]!).flat(),before.flat());
    store().reparentLayer("b","s");expect(store().scene.layers[1]!.parentId).toBeUndefined();
    store().reparentLayer("b","a");store().reparentLayer("a","b");expect(store().scene.layers[0]!.parentId).toBeUndefined();
  });
  it("ungroups a transformed group, preserving its children's world placement and ordering",()=>{
    const g=group("g",{rotation:27,scaleX:1.2,scaleY:.8});
    store().hydrateFx({scene:fixture([layer("below"),layer("a","srcShape",{parentId:"g"}),g,layer("above")])});
    const before=layerCorners(store().scene,store().scene.layers[1]!);
    store().ungroupLayer("g");
    expect(store().scene.layers.map(l=>l.id)).toEqual(["below","a","above"]);
    near(layerCorners(store().scene,store().scene.layers[1]!).flat(),before.flat());
  });
  it("retains isolation when ungroup would discard an effect or clipping",()=>{
    store().hydrateFx({scene:fixture([group("g",{clip:1}),layer("a","srcShape",{parentId:"g"})])});
    const before=store().scene;store().ungroupLayer("g");expect(store().scene).toBe(before);
  });
  it("rejects reparenting and grouping that would split an over-depth subtree",()=>{
    const chain=Array.from({length:12},(_,i)=>group(`g${i}`,{},i?`g${i-1}`:undefined));
    const layers=[...chain,group("move"),layer("child","srcShape",{parentId:"move"})];
    expect(canReparent(layers,"move","g11")).toBe(false);
    expect(canReparent(layers,"move","g10")).toBe(true);
    store().hydrateFx({scene:fixture([...chain,layer("leaf","srcShape",{parentId:"g11"})])});
    const before=store().scene;store().selectLayer("leaf");store().groupSelection();
    expect(store().scene).toBe(before);expect(store().past).toHaveLength(0);
  });
  it("duplicates a full subtree and remaps internal masks/targets and mutable animation data",()=>{
    store().hydrateFx({scene:fixture([group("g"),group("n",{},"g"),layer("a","srcShape",{parentId:"n"}),layer("f","grain",{targetLayerId:"a",maskLayerId:"a",keyframes:{amount:[{t:0,v:.2}]}})])});
    store().duplicateLayer("g");
    const copies=store().scene.layers.filter(l=>!["g","n","a","f"].includes(l.id));expect(copies).toHaveLength(4);
    const src=copies.find(l=>l.effectId==="srcShape")!,fx=copies.find(l=>l.effectId==="grain")!;
    expect(fx.targetLayerId).toBe(src.id);expect(fx.maskLayerId).toBe(src.id);
    expect(src.parentId).toBe(copies.find(l=>l.name==="n 2")!.id);
    expect(fx.keyframes!.amount).not.toBe(store().scene.layers.find(l=>l.id==="f")!.keyframes!.amount);
    store().removeLayer(store().selectedLayerId!);expect(store().scene.layers).toHaveLength(4);
    store().undo();expect(store().scene.layers).toHaveLength(8);
  });
  it("cleans external references when deleting a group and restores them with undo",()=>{
    store().hydrateFx({scene:fixture([group("g"),layer("a","srcShape",{parentId:"g"}),layer("f","grain",{maskLayerId:"a"})])});
    store().removeLayer("g");expect(store().scene.layers).toHaveLength(1);expect(store().scene.layers[0]!.maskLayerId).toBeUndefined();
    store().undo();expect(store().scene.layers[2]!.maskLayerId).toBe("a");
  });
  it("orders siblings without moving them across a group boundary",()=>{
    store().hydrateFx({scene:fixture([group("g"),layer("a","srcShape",{parentId:"g"}),layer("outside"),layer("b","srcShape",{parentId:"g"})])});
    store().moveLayer("a",1);expect(compositionPlan(store().scene.layers)[0]!.children.map(n=>n.layer.id)).toEqual(["b","a"]);
    const before=store().scene;store().reorderLayer("a","outside");expect(store().scene).toBe(before);
  });
  it("round-trips hierarchy, placement, group motion, clip, effect targets and locks",()=>{
    const scene=sanitizeScene(fixture([group("g",{clip:1,rotation:26}),layer("a","srcShape",{parentId:"g",locked:true,placement:[1,.2,.3,1,.05,-.1]}),layer("e","ascii",{targetLayerId:"g"})]));
    scene.layers[0]!.keyframes={rotation:[{t:0,v:0},{t:1,v:90}]};
    expect(sceneFromJson(sceneToJson(scene))).toEqual(scene);
  });
});

describe("scene-space selection editing",()=>{
  it("inverts affine placement and maps the same UI points into flipped UV coordinates",()=>{
    const m=affine.around(.3,.6,1.4,.7,47,1000/600),p=affine.point(m,.2,.7);
    near(affine.point(affine.inverse(m),...p),[.2,.7]);
    const u=affine.uv(m),x=.2,y=.3;
    near([u[0]!*x+u[3]!*y+u[6]!,u[1]!*x+u[4]!*y+u[7]!],[p[0],1-p[1]]);
  });
  it("translates children through their parent frame and transforms an ancestor only once",()=>{
    const scene=fixture([group("g",{rotation:42,scaleX:1.7,scaleY:.8}),layer("a","srcShape",{parentId:"g"})]);
    const delta=affine.translate(.1,-.2),changed=transformSelection(scene,["a"],delta);
    const a=layerCorners(scene,scene.layers[1]!),b=layerCorners(changed,changed.layers[1]!);
    a.forEach((p,i)=>near(b[i]!,[p[0]+.1,p[1]-.2]));
    const both=transformSelection(scene,["g","a"],delta);
    expect(both.layers[1]).toBe(scene.layers[1]);
    near(worldPlacement(both.layers,"a",1000/600),affine.multiply(delta,worldPlacement(scene.layers,"a",1000/600)));
  });
  it("aligns and distributes unequal objects in world space",()=>{
    const scene=fixture([layer("a","srcShape",{params:{x:.1,y:.2,width:.1,height:.1}}),layer("b","srcShape",{params:{x:.4,y:.6,width:.2,height:.15}}),layer("c","srcShape",{params:{x:.9,y:.8,width:.1,height:.1}})]);
    const aligned=alignSelection(scene,["a","b","c"],3);
    const tops=aligned.layers.map(l=>selectionBounds(aligned,[l.id])!.y);tops.forEach(y=>expect(y).toBeCloseTo(tops[0]!));
    const distributed=distributeSelection(scene,["a","b","c"],"x"),bounds=distributed.layers.map(l=>selectionBounds(distributed,[l.id])!);
    expect(bounds[1]!.x-bounds[0]!.x-bounds[0]!.w).toBeCloseTo(bounds[2]!.x-bounds[1]!.x-bounds[1]!.w);
    const artboard=alignSelection(scene,["a"],2);expect(selectionBounds(artboard,["a"])!.x+.1).toBeCloseTo(1);
  });
  it("snaps within a screen-space threshold and stays free beyond it",()=>{
    const scene=fixture([layer("a")]),b={x:.21,y:.3,w:.2,h:.2};
    expect(snapTranslation(scene,["a"],b,.086,0,.006,.01).dx).toBeCloseTo(.09);
    expect(snapTranslation(scene,["a"],b,.08,0,.006,.01).dx).toBeCloseTo(.08);
  });
  it("records one undo per gesture and respects a locked ancestor",()=>{
    store().hydrateFx({scene:fixture([group("g"),layer("a","srcShape",{parentId:"g"})])});
    store().selectLayers(["a"]);const base=store().scene;store().beginGesture();
    store().transformLayers(["a"],affine.translate(.1,0),base);store().transformLayers(["a"],affine.translate(.2,0),base);store().endGesture();
    expect(store().past).toHaveLength(1);store().undo();expect(store().scene).toBe(base);
    store().patchLayer("g",{locked:true});const before=store().scene;store().transformLayers(["a"],affine.translate(.3,0));
    expect(parentPlacement(store().scene.layers,"a",1000/600)).toEqual(parentPlacement(before.layers,"a",1000/600));
    expect(store().scene.layers[1]).toBe(before.layers[1]);
    expect(store().scene).toBe(before);
  });
});
