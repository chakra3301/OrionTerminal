import { beforeEach, describe, expect, it } from "vitest";
import { createFxRuntime, createPreviewResolver, fxRuntime } from "./fxRuntime";
import { defaultParams, emptyScene, FX_EVENT_EASES, type FxEvent, type FxScene } from "./fxModel";
import { fxEffect } from "./fxRegistry";
import { sanitizeEvents } from "./fxProperties";
import { sanitizeScene, useFxStore } from "./fxStore";
import { sceneFromJson, sceneToJson } from "./fxExport";
const event=(extra:Partial<FxEvent>={}):FxEvent=>({id:"event",name:"Enter",trigger:"appear",start:0,duration:2,ease:"linear",channels:[{key:"x",from:0,to:1}],...extra});
const scene=(events:FxEvent[]=[]):FxScene=>({...emptyScene(),layers:[{id:"a",effectId:"srcShape",name:"A",opacity:1,params:defaultParams(fxEffect("srcShape")!),events}]});
const store=()=>useFxStore.getState();
beforeEach(()=>store().hydrateFx({scene:scene()}));
describe("typed event playback",()=>{
 it("interpolates number, vector and transparent color channels together",()=>{
  const s=scene([event({channels:[{key:"x",from:0,to:1},{key:"vector",from:[0,2,4],to:[2,4,6]},{key:"color",from:"#0000",to:"#ffffffff"}]})]);
  const v=fxRuntime.motion().tick(s,1,{},0).get("a")!;
  expect(v.x).toBe(.5);expect(v.vector).toEqual([1,3,5]);expect(v.color).toBe("#80808080");
 });
 it("combines ordered offsets on the resolved base and preserves unrelated keys",()=>{
  const s=scene([event({channels:[{key:"x",from:0,to:.4,mode:"add"}]}),event({id:"second",channels:[{key:"x",from:0,to:.2,mode:"add"}]})]);
  const v=fxRuntime.motion().tick(s,2,{},0,new Map([["a",{x:.1,rotation:20}]]));expect(v.get("a")!.x).toBeCloseTo(.7);expect(v.get("a")!.rotation).toBe(20);
 });
 it("reverses hover from its current position without a jump",()=>{
  const s=scene([event({trigger:"hover",duration:1})]),m=fxRuntime.motion();let t=0;
  for(let i=0;i<4;i++)m.tick(s,t+=.1,{hover:1},.1);
  expect(m.tick(s,t,{hover:0},0).get("a")!.x).toBeCloseTo(.4);
  expect(m.tick(s,t+=.1,{hover:0},.1).get("a")!.x).toBeCloseTo(.3);
  for(let i=0;i<5;i++)m.tick(s,t+=.1,{hover:0},.1);
  expect(m.tick(s,t,{hover:0},0).get("a")!.x).toBe(0);
 });
 it("has frame-rate independent continuous input response",()=>{
  const s=scene([event({trigger:"scroll",duration:1,smoothing:.3})]);
  const run=(fps:number)=>{const m=fxRuntime.motion();m.tick(s,0,{scroll:0},0);let v=0;for(let i=1;i<=fps;i++)v=Number(m.tick(s,i/fps,{scroll:1},1/fps).get("a")!.x);return v;};
  expect(run(30)).toBeCloseTo(run(120),9);
 });
 it("honors delay, repeated alternate cycles, reverse, seek and restarted clicks",()=>{
  const s=scene([event({delay:.5,duration:1,repeat:1,alternate:true})]),m=fxRuntime.motion();
  expect(m.tick(s,.25,{},0).get("a")!.x).toBe(0);expect(m.tick(s,1.5,{},0).get("a")!.x).toBe(1);expect(m.tick(s,3,{},0).get("a")!.x).toBe(0);
  expect(m.tick(s,.75,{},0,undefined,true).get("a")!.x).toBe(.25);
  s.layers[0]!.events=[event({trigger:"click",duration:1})];expect(m.tick(s,1,{clicks:0},0).get("a")).toBeUndefined();m.tick(s,2,{clicks:1},0);expect(m.tick(s,2.5,{clicks:1},0).get("a")!.x).toBe(.5);expect(m.tick(s,2.5,{clicks:2},0).get("a")!.x).toBe(0);
 });
 it("all easing functions reach both endpoints and remain finite",()=>{
  for(const ease of FX_EVENT_EASES){expect(fxRuntime.ease(ease,0),ease).toBeCloseTo(0);expect(fxRuntime.ease(ease,1),ease).toBeCloseTo(1);for(let i=0;i<=100;i++)expect(Number.isFinite(fxRuntime.ease(ease,i/100)),ease).toBe(true);}
 });
 it("serialized player factory follows the same value and motion rules",()=>{
  const embedded=Function(`return (${createFxRuntime.toString()})()`)() as typeof fxRuntime;
  const s=scene([event({ease:"inOutBack",channels:[{key:"color",from:"#1234",to:"#feca"}]})]);
  expect(embedded.motion().tick(s,.73,{},0)).toEqual(fxRuntime.motion().tick(s,.73,{},0));
  expect(Array.from(embedded.gradient('[{"offset":0,"color":"#1234"},{"offset":1,"color":"#fff"}]').colors)).toEqual(Array.from(fxRuntime.gradient('[{"offset":0,"color":"#1234"},{"offset":1,"color":"#fff"}]').colors));
 });
 it("sanitizes offsets independently from absolute property ranges",()=>{
  const value=sanitizeEvents([event({channels:[{key:"width",from:-.2,to:.3,mode:"add"}]})],fxEffect("srcShape")!.params);
  expect(value![0]!.channels[0]!.from).toBe(-.2);
 });
});
describe("responsive shared values and presets",()=>{
 it("resolves base then variation then broad-to-narrow breakpoints then variables",()=>{
  const s=scene();s.layers[0]!.variableLinks={color:"ink"};s.variables=[{id:"ink",name:"Ink",type:"color",value:"#111111"}];
  s.variations=[{id:"v",name:"V",layers:{a:{params:{x:.2}}},variables:{ink:"#222222"}}];
  s.breakpoints=[{id:"mobile",name:"Mobile",maxWidth:390,layers:{a:{params:{x:.4}}},variables:{ink:"#444444"}},{id:"tablet",name:"Tablet",maxWidth:768,layers:{a:{params:{x:.3}}},variables:{ink:"#333333"}}];
  expect(fxRuntime.resolve(s,300,"v").layers[0]!.params).toMatchObject({x:.4,color:"#444444"});expect(fxRuntime.resolve(s,600,"v").layers[0]!.params.x).toBe(.3);expect(fxRuntime.resolve(s,1000,"v").layers[0]!.params.x).toBe(.2);expect(s.layers[0]!.params.x).toBe(.5);
 });
 it("keeps breakpoint edits and resets separate from base and preserves them in undo and JSON",()=>{
  store().setBreakpoints([{id:"mobile",name:"Mobile",maxWidth:390,layers:{}}]);store().setEditBreakpoint("mobile");store().setParam("a","x",.25);store().setEvents("a",[event()]);
  expect(store().scene.layers[0]!.params.x).toBe(.5);expect(fxRuntime.resolve(store().scene,300).layers[0]!.params.x).toBe(.25);
  const restored=sceneFromJson(sceneToJson(store().scene))!;expect(restored.breakpoints![0]!.layers.a!.events).toHaveLength(1);
  store().resetParam("a","x");expect(fxRuntime.resolve(store().scene,300).layers[0]!.params.x).toBe(.5);store().undo();expect(fxRuntime.resolve(store().scene,300).layers[0]!.params.x).toBe(.25);
 });
 it("edits variations without mutating base and can apply a preset",()=>{
  store().captureVariation("First");const id=store().activeVariationId!;store().setParam("a","x",.8);expect(store().scene.layers[0]!.params.x).toBe(.5);expect(fxRuntime.resolve(store().scene,1000,id).layers[0]!.params.x).toBe(.8);store().applyVariation(id);expect(store().scene.layers[0]!.params.x).toBe(.8);expect(store().activeVariationId).toBeNull();
 });
 it("duplicates breakpoint content and rejects malformed customization data",()=>{
  store().setBreakpoints([{id:"m",name:"M",maxWidth:390,layers:{a:{params:{x:.2}}}}]);store().duplicateLayer("a");const id=store().selectedLayerId!;expect(store().scene.breakpoints![0]!.layers[id]!.params!.x).toBe(.2);
  const invalid=sanitizeScene({...scene(),variables:[{id:"bad",name:"Bad",type:"color",value:42}],breakpoints:[{id:"bad",name:"Bad",maxWidth:NaN,layers:{}}]});expect(invalid.variables).toBeUndefined();expect(invalid.breakpoints).toBeUndefined();
 });
});

describe("pointer momentum and springs",()=>{
 it("moves Fast Blur with the same momentum at different frame rates", () => {
   for (const fps of [30, 60, 120]) {
     const pointer = fxRuntime.pointer();
     expect(pointer.fastBlur("blur", null, 0, 1, 0)).toEqual([.5, .5]);
     expect(pointer.fastBlur("blur", [.2, .5], 0, 1, 0)).toEqual([.2, .5]);
     let position = [.2, .5];
     for (let step = 0; step < fps / 10; step++) {
       position = pointer.fastBlur("blur", [1, .25], 1 / fps, 1, 0);
     }
     expect(position[0]).toBeCloseTo(1 - .8 * Math.exp(-.8), 9);
     expect(position[1]).toBeCloseTo(.25 + .25 * Math.exp(-.8), 9);
     expect(pointer.fastBlur("blur", [.3, .5], 0, 1, 0)).toEqual(position);
   }
 });
 it("tracks the nearest canvas edge and lets the spring overshoot", () => {
   const pointer = fxRuntime.pointer();
   expect(pointer.outsideCanvas("cube", null, 0, .26, .58)).toEqual([.5, .5]);
   const sweep = Array.from({ length: 60 }, () =>
     pointer.outsideCanvas("cube", [1.4, -.6], 1 / 120, .26, .58),
   );
   expect(Math.max(...sweep.map(([x]) => x!))).toBeCloseTo(1.08, 2);
   expect(Math.min(...sweep.map(([, y]) => y!))).toBeCloseTo(-.08, 2);
   expect(sweep.at(-1)![0]).toBeCloseTo(1, 2);
   expect(sweep.at(-1)![1]).toBeCloseTo(0, 2);
   expect(fxRuntime.usesWindowPointer({ effectId: "custom", params: { trackOutside: 1 } })).toBe(true);
   expect(fxRuntime.usesWindowPointer({ effectId: "custom", params: { trackOutside: 0 } })).toBe(false);
 });
 it("converges identically across frame rates and handles retargeting without jumps",()=>{
 const run=(fps:number)=>{const p=fxRuntime.pointer();p.tick("a",[0,0],0,.7,.6);let v=[0,0];for(let i=0;i<fps;i++)v=p.tick("a",[1,.5],1/fps,.7,.6);return v;};expect(run(30)[0]).toBeCloseTo(run(120)[0]!,9);
 const p=fxRuntime.pointer();p.tick("a",[0,0],0,1,1);const before=p.tick("a",[1,1],.1,1,1);expect(p.tick("a",[-1,-1],0,1,1)).toEqual(before);for(let i=0;i<1000;i++)expect(p.tick("a",[.5,.5],1/60,1,1).every(Number.isFinite)).toBe(true);
 });
 it("prunes removed pointers and preserves immediate tracking",()=>{const p=fxRuntime.pointer();p.tick("a",[0,0],0,1,1);p.prune([]);expect(p.tick("a",[1,1],.1,1,1)).toEqual([1,1]);expect(p.tick("a",[.3,.7],.1)).toEqual([.3,.7]);});
 it("smooths an opted-in pointer across frame rates and holds while paused",()=>{
  const run=(fps:number)=>{
   const pointer=fxRuntime.pointer();
   pointer.tick("trail",[0,0],0,0,0,21);
   let position=[0,0];
   for(let i=0;i<fps/10;i++)position=pointer.tick("trail",[1,0],1/fps,0,0,21);
   expect(pointer.tick("trail",[.5,1],0,0,0,21)).toEqual(position);
   return position[0];
  };
  expect(run(60)).toBeCloseTo(run(120)!,9);
  expect(run(60)).toBeCloseTo(1-Math.exp(-2.1),9);
 });
 it("adds opacity offsets to the layer opacity",()=>{const s=scene([event({channels:[{key:"$opacity",from:0,to:-.3,mode:"add"}]})]);s.layers[0]!.opacity=.7;expect(fxRuntime.motion().tick(s,2,{},0).get("a")!.$opacity).toBeCloseTo(.4);});
});

it("reuses the resolved scene only until an edit, breakpoint or variation changes", () => {
  const resolve = createPreviewResolver();
  const source = scene();
  const original = resolve(source, 1280);
  expect(resolve(source, 1280)).toBe(original);
  const narrower = resolve(source, 640);
  expect(narrower).not.toBe(original);
  const variant = resolve(source, 640, "alt");
  expect(variant).not.toBe(narrower);
  const edited = { ...source, layers: [] };
  expect(resolve(edited, 640, "alt")).toEqual(fxRuntime.resolve(edited, 640, "alt"));
  expect(resolve(edited, 640, "alt").layers).toHaveLength(0);
});
