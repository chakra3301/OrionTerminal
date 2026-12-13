/**
 * Live state for the open FX scene. One scene at a time (mirrors how
 * `useXDesign` holds one design doc); the projects store hydrates/flushes
 * it when switching projects.
 *
 * Undo/redo keeps whole-scene snapshots (scenes are immutable and share
 * structure, so a step costs a few objects). Only document edits record
 * history; selection and playback state never do.
 */

import { create, type StateCreator } from "zustand";
import { createStore } from "zustand/vanilla";
import { ulid } from "ulid";
import {
  emptyScene, FX_BIND_SOURCES, FX_BLEND_MODES,
  defaultParams,
  type FxBinding,
  type FxDoc,
  type FxKeyframe,
  type FxLayer,
  type FxParamValue,
  type FxScene,
  type FxEvent, type FxBreakpoint, type FxVariable, type FxLayerOverride,
} from "./fxModel";
import { sanitizeEvents, sanitizeParam, sanitizeLayerOverride, gradientStops } from "./fxProperties";
import { fxRuntime } from "./fxRuntime";
import { upsertKeyframe } from "./fxTimeline";
import { fxLayerEffect, fxEffect, fxLibraryEffect, FX_EFFECTS } from "./fxRegistry";
import { canTarget, canReparent, descendants, selectionRoots, worldPlacement, parentPlacement, layerPlacement, layerLocked } from "./fxComposition";
import { affine, type FxAffine } from "./fxAffine";
import { preserveContextGeometry } from "./fxContextGeometry";
import { selectionBounds, transformSelection, alignSelection, distributeSelection } from "./fxSelection";
import { GLYPH_PRESETS, GLYPH_RENDER_VERSION, GLYPH_SPRITE_VERSION } from "./fxGlyph";

type ScenePatch = Partial<
  Pick<FxScene, "width" | "height" | "background" | "dpi" | "fps" | "duration">
>;
type LayerPatch = Partial<Pick<FxLayer, "name" | "hidden" | "locked" | "opacity" | "blend" | "maskInvert" | "targetLayerId" | "placement">>;

/** Max undo steps kept per project. */
const HISTORY_LIMIT = 100;
/** Same-target edits closer together than this merge into one undo step. */
const COALESCE_MS = 800;

type FxState = {
  scene: FxScene;
  /** Undo/redo stacks of prior scenes, oldest first. Cleared on hydrate. */
  past: FxScene[];
  future: FxScene[];
  selectedLayerId: string | null;
  selectedLayerIds: string[];
  selectLayers: (ids: string[]) => void;
  toggleLayerSelection: (id: string) => void;
  groupSelection: () => void;
  ungroupLayer: (id: string) => void;
  reparentLayer: (id: string, parentId?: string) => void;
  transformLayers: (ids: string[], delta: FxAffine, base?: FxScene) => void;
  alignLayers: (mode: number) => void;
  distributeLayers: (axis: "x" | "y") => void;
  playing: boolean;
  /** Bumps to restart scene time (re-fires appear bindings). */
  restartNonce: number;
  /** Non-null while the user drags the timeline scrubber (seconds). The
   * viewport pins scene time to it. Transient — never persisted. */
  scrubTime: number | null;
  /** Perf HUD visibility. Transient. */
  showPerf: boolean;
  /** Mic reactivity on. Transient. */
  audioOn: boolean;
  editBreakpointId: string | null;
  activeVariationId: string | null;
  previewWidth: number | null;
  setEditBreakpoint: (id: string | null) => void;
  setPreviewWidth: (width: number | null) => void;
  setActiveVariation: (id: string | null) => void;
  setEvents: (id: string, events: FxEvent[]) => void;
  setBreakpoints: (breakpoints: FxBreakpoint[]) => void;
  setVariables: (variables: FxVariable[]) => void;
  setVariableValue: (id: string, value: FxParamValue) => void;
  linkVariable: (id: string, key: string, variableId: string | null) => void;
  resetBreakpointLayer: (id: string, key?: string) => void;
  captureVariation: (name: string) => void;
  removeVariation: (id: string) => void;
  applyVariation: (id: string) => void;

  addLayer: (effectId: string) => void;
  putCustomLayer: (layer: FxLayer) => void;
  addImageLayer: (filePath: string, name?: string) => void;
  removeLayer: (id: string) => void;
  duplicateLayer: (id: string) => void;
  /** Re-roll every number/color/select param within its legal range
   * (text/image/code untouched) — the exploration dice. */
  randomizeLayer: (id: string) => void;
  resetParam: (id: string, key: string) => void;
  patchLayer: (id: string, patch: LayerPatch) => void;
  setParam: (id: string, key: string, value: FxParamValue) => void;
  setParams: (id: string, params: Record<string, FxParamValue>) => void;
  resetLayer: (id: string) => void;
  /** null removes the binding for that param. */
  setBinding: (id: string, key: string, binding: FxBinding | null) => void;
  restart: () => void;
  setScrub: (t: number | null) => void;
  setShowPerf: (v: boolean) => void;
  setAudioOn: (v: boolean) => void;
  /** Insert/replace a key for a param at normalized t (0..1). */
  addKeyframe: (id: string, key: string, kf: FxKeyframe) => void;
  /** Remove one key by index, or all keys for the param when index is -1. */
  removeKeyframe: (id: string, key: string, index: number) => void;
  setMask: (id: string, maskLayerId: string | null) => void;
  /** dir +1 moves toward the top of the stack (later in render order). */
  moveLayer: (id: string, dir: 1 | -1) => void;
  reorderLayer: (id: string, targetId: string, position?: "before" | "after") => void;
  replaceScene: (scene: FxScene) => void;
  editKeyframe: (id: string, key: string, index: number, patch: Partial<FxKeyframe>) => void;
  selectLayer: (id: string | null) => void;
  setPlaying: (playing: boolean) => void;
  patchScene: (patch: ScenePatch) => void;
  hydrateFx: (doc: FxDoc) => void;
  undo: () => void;
  redo: () => void;
  /** Everything edited between begin and end is one undo step, whatever
   * params it touches or however long the pointer pauses. For drags that
   * write several params (gizmo). Always pair with endGesture. */
  beginGesture: () => void;
  endGesture: () => void;
};

function hslToHex(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Unique layer name within the scene: "Gradient", "Gradient 2", … */
function uniqueLayerName(layers: FxLayer[], base: string): string {
  const names = new Set(layers.map((l) => l.name));
  if (!names.has(base)) return base;
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Drop layers whose effect no longer exists (registry renames/removals),
 * backfill any params added since the doc was saved, and strip bindings
 * that point at params that are gone or non-numeric. */
export function sanitizeScene(scene: FxScene): FxScene {
  const finite=(v:unknown,d:number,min:number,max:number)=>typeof v==="number"&&Number.isFinite(v)?Math.max(min,Math.min(max,v)):d;
  scene=scene&&typeof scene==="object"?scene:emptyScene();
  const usedIds=new Set<string>();
  const layers = (Array.isArray(scene.layers)?scene.layers:[]).slice(0,256)
    .filter((l) => l&&typeof l==="object"&&typeof l.id==="string"&&l.id.length>0&&typeof l.effectId==="string"&&l.params&&typeof l.params==="object"&&!Array.isArray(l.params)&&!!fxLayerEffect(l))
    .map(l=>({...l,id:l.id.slice(0,100)}))
    .filter(l=>{if(usedIds.has(l.id))return false;usedIds.add(l.id);return true;})
    .map((l) => {
      const spec = fxLayerEffect(l)!;
      const numericKey = (key: string) => {
        const p = spec.params.find((q) => q.key === key);
        return p?.type === "number";
      };
      let bindings = l.bindings;
      if (bindings) {
        const valid = Object.entries(bindings).filter(([key,b]) => numericKey(key)&&b&&FX_BIND_SOURCES.includes(b.source)).map(([key,b])=>[key,{source:b.source,amount:finite(b.amount,0,-1,1),smooth:finite(b.smooth,0,0,1)}]);
        bindings = valid.length > 0 ? Object.fromEntries(valid) : undefined;
      }
      let keyframes = l.keyframes;
      if (keyframes) {
        const valid = Object.entries(keyframes)
          .filter(([key, kfs]) => numericKey(key) && Array.isArray(kfs) && kfs.length > 0)
          .map(([key, kfs]) => [key, kfs.slice(0,512).filter(k=>k&&Number.isFinite(k.t)&&Number.isFinite(k.v)).map(k=>({t:finite(k.t,0,0,1),v:sanitizeParam(spec.params.find(p=>p.key===key)!,k.v) as number,...(k.ease?{ease:["linear","hold","inOut"].includes(k.ease)?k.ease:"inOut" as const}:{})})).sort((a,b)=>a.t-b.t).filter((k,i,all)=>!i||k.t!==all[i-1]!.t)] as const);
        keyframes = valid.length > 0 ? Object.fromEntries(valid) : undefined;
      }
      return {
        ...l,
        name:typeof l.name==="string"?l.name.slice(0,200):spec.label,
        opacity:finite(l.opacity,1,0,1), blend:FX_BLEND_MODES.includes(l.blend??"normal")?l.blend:"normal",
        hidden:Boolean(l.hidden),locked:Boolean(l.locked),
        params: { ...defaultParams(spec), ...(spec.legacyParams && l.params.renderVersion === undefined ? {renderVersion:1}:{}), ...(l.effectId === "ascii" && l.params.renderVersion === undefined ? { renderVersion: 1, background: "#03060a" } : {}), ...(l.effectId === "ascii" && Number(l.params.renderVersion ?? 1) < GLYPH_SPRITE_VERSION ? { spriteColumns: 16 } : {}), ...(l.effectId === "ascii" && l.params.preset === undefined ? {
          preset: 0, legacy: 1, cells: 110, ramp: " .:-=+*?#@", colorMode: 0, color: "#39ff88", boost: 1.15,
        } : {}), ...l.params, ...Object.fromEntries(spec.params.filter(p=>l.params[p.key]!==undefined).map(p=>[p.key,sanitizeParam(p,l.params[p.key])])) },
        ...(bindings ? { bindings } : { bindings: undefined }),
        ...(keyframes ? { keyframes } : { keyframes: undefined }),
        events: sanitizeEvents(l.events, spec.params),
      };
    });
  // Masks must point at a still-existing SOURCE layer (and never at self).
  const ids = new Set(layers.map((l) => l.id));
  for (const l of layers) {
    if (l.parentId && !canReparent(layers,l.id,l.parentId)) l.parentId=undefined;
    let p=l.parentId, depth=0;
    const seen=new Set([l.id]);
    while(p) {
      if(seen.has(p) || ++depth>12) {l.parentId=undefined;break;}
      seen.add(p);p=layers.find(n=>n.id===p)?.parentId;
    }
    const m=l.placement;
    if(m && (!Array.isArray(m) || m.length!==6 || m.some(v=>!Number.isFinite(v)||Math.abs(v)>1e6) || Math.abs(m[0]*m[3]-m[1]*m[2])<1e-8)) l.placement=undefined;
  }
  const sane = layers.map((l) => {
    if (l.targetLayerId && !canTarget(layers, l.id, l.targetLayerId)) l = { ...l, targetLayerId: undefined };
    if (l.targetLayerId) l={...l,parentId:layers.find(t=>t.id===l.targetLayerId)?.parentId};
    if (!l.maskLayerId) return l;
    const ok =
      l.maskLayerId !== l.id &&
      ids.has(l.maskLayerId) &&
      fxEffect(layers.find((m) => m.id === l.maskLayerId)!.effectId)?.category ===
        "source";
    return ok ? l : { ...l, maskLayerId: undefined };
  });
  const unique=<T extends {id:string}>(values:T[])=>values.filter((v,i)=>values.findIndex(w=>w.id===v.id)===i);
  const validValue=(v:FxVariable,value:unknown):value is FxParamValue => v.type==="number" ? typeof value==="number"&&Number.isFinite(value) : v.type==="color" ? typeof value==="string"&&!!fxRuntime.rgba(value) : v.type==="gradient" ? typeof value==="string"&&gradientStops(value).length>=2 : (["text","image","video"].includes(v.type)) ? typeof value==="string" : Array.isArray(value)&&value.length>=2&&value.length<=4&&value.every(n=>typeof n==="number"&&Number.isFinite(n));
  const variables=unique((Array.isArray(scene.variables)?scene.variables:[]).slice(0,128).filter(v=>v&&typeof v.id==="string"&&typeof v.name==="string"&&["number","color","text","vector","gradient","image","video"].includes(v.type)&&validValue(v,v.value)).map(v=>({...v,name:v.name.slice(0,100)})));
  const variableValues=(raw:Record<string,FxParamValue>|undefined)=>Object.fromEntries(variables.filter(v=>validValue(v,raw?.[v.id])).map(v=>[v.id,raw![v.id]!]));
  const overrides=(raw:Record<string,FxLayerOverride>)=>Object.fromEntries(sane.filter(l=>raw?.[l.id] && typeof raw[l.id]==="object").map(l=>[l.id,sanitizeLayerOverride(raw[l.id]!,l,fxLayerEffect(l)!.params)]));
  const breakpoints=unique((Array.isArray(scene.breakpoints)?scene.breakpoints:[]).slice(0,12).filter(b=>b&&typeof b.id==="string"&&typeof b.name==="string"&&Number.isFinite(b.maxWidth)&&b.maxWidth>0).map(b=>({...b,name:b.name.slice(0,100),maxWidth:Math.min(16384,b.maxWidth),layers:overrides(b.layers),variables:variableValues(b.variables)})));
  const variations=unique((Array.isArray(scene.variations)?scene.variations:[]).slice(0,24).filter(v=>v&&typeof v.id==="string"&&typeof v.name==="string").map(v=>({...v,name:v.name.slice(0,100),layers:overrides(v.layers),variables:variableValues(v.variables)})));
  for(const l of sane) {
    const specs=fxLayerEffect(l)!.params;
    l.variableLinks=Object.fromEntries(Object.entries(l.variableLinks??{}).filter(([key,id])=>{const p=specs.find(p=>p.key===key),v=variables.find(v=>v.id===id);return p&&v&&p.type===v.type&&(p.type!=="vector"||Array.isArray(v.value)&&p.default.length===v.value.length);}));
  }
  return { ...emptyScene(), ...scene,
    width:Math.round(finite(scene.width,1920,1,16384)),height:Math.round(finite(scene.height,1080,1,16384)),
    duration:finite(scene.duration,8,.1,600),dpi:["auto",.5,1,2].includes(scene.dpi)?scene.dpi:"auto",fps:[0,30,60].includes(scene.fps)?scene.fps:60,
    background:typeof scene.background==="string"&&fxRuntime.rgba(scene.background)?scene.background:"#080b10", layers: sane, variables:variables.length?variables:undefined, breakpoints:breakpoints.length?breakpoints:undefined, variations:variations.length?variations:undefined };
}

/** All property edits use the same base → variation → breakpoint context. */
function contextPatch(s:FxState,id:string,patch:FxLayerOverride):FxScene {
  const merge=(previous:FxLayerOverride|undefined)=>({...previous,...patch,...(patch.params?{params:{...previous?.params,...patch.params}}:{})});
  if(s.editBreakpointId)return {...s.scene,breakpoints:s.scene.breakpoints?.map(b=>{
    if(b.id!==s.editBreakpointId)return b;
    const updated=merge(b.layers[id]);
    if(patch.placement){
      if(s.activeVariationId){updated.placement=b.layers[id]?.placement;updated.placementByVariation={...b.layers[id]?.placementByVariation,[s.activeVariationId]:patch.placement};}
      else updated.placementByVariation=undefined;
    }
    return {...b,layers:{...b.layers,[id]:updated}};
  })};
  if(s.activeVariationId)return {...s.scene,variations:s.scene.variations?.map(v=>v.id===s.activeVariationId?{...v,layers:{...v.layers,[id]:merge(v.layers[id])}}:v)};
  return {...s.scene,layers:s.scene.layers.map(l=>l.id===id?{...l,...merge(l)}:l)};
}
function contextTransforms(s:FxState,changed:FxScene,current:FxScene):FxScene {
  let scene=s.scene;
  for(const l of changed.layers)if(current.layers.find(c=>c.id===l.id)?.placement!==l.placement)scene=contextPatch({...s,scene},l.id,{placement:l.placement});
  return scene;
}

const fxState: StateCreator<FxState> = (set, get) => {
  /** Coalescing bookkeeping. Module state, not store state: nothing renders
   * from it, and it must not trigger subscribers. */
  let lastEdit: { key: string; at: number } | null = null;
  let gesture: { pushed: boolean } | null = null;

  function resetHistoryRuns() {
    lastEdit = null;
    gesture = null;
  }

  /** Snapshot `s.scene` onto the undo stack unless this edit continues a run
   * (open gesture, or same target as the previous edit within COALESCE_MS). */
  function recordHistory(s: FxState, key: string | null): Pick<FxState, "past" | "future"> {
    const now = Date.now();
    let merge: boolean;
    if (gesture) {
      merge = gesture.pushed;
      gesture.pushed = true;
    } else {
      merge = key !== null && lastEdit?.key === key && now - lastEdit.at < COALESCE_MS;
    }
    lastEdit = key === null ? null : { key, at: now };
    if (merge) return { past: s.past, future: [] };
    return { past: [...s.past, s.scene].slice(-HISTORY_LIMIT), future: [] };
  }

  /** `set` for document edits: records history only when the scene really
   * changed. `key` identifies the edit target for coalescing (null = never
   * merge). */
  function edit(key: string | null, fn: (s: FxState) => Partial<FxState> | FxState) {
    set((s) => {
      const out = fn(s);
      if (out === s || !out.scene || out.scene === s.scene) return out;
      return { ...out, ...recordHistory(s, key) };
    });
  }

  function travel(from: "past" | "future") {
    set((s) => {
      const stack = s[from];
      const target = stack[stack.length - 1];
      if (!target) return s;
      lastEdit = null;
      gesture = null;
      const other = from === "past" ? "future" : "past";
      return {
        scene: target,
        [from]: stack.slice(0, -1),
        [other]: [...s[other], s.scene].slice(-HISTORY_LIMIT),
        selectedLayerIds: s.selectedLayerIds.filter(id=>target.layers.some(l=>l.id===id)),
        selectedLayerId: target.layers.some((l) => l.id === s.selectedLayerId)
          ? s.selectedLayerId
          : null,
      } as Partial<FxState>;
    });
  }

  return {
    scene: emptyScene(),
    past: [],
    future: [],
    selectedLayerId: null,
    selectedLayerIds: [],
    playing: true,
    restartNonce: 0,
    scrubTime: null,
    showPerf: false,
    audioOn: false,
    editBreakpointId: null,
    activeVariationId: null,
    previewWidth: null,
    setEditBreakpoint: id => {const b=get().scene.breakpoints?.find(b=>b.id===id);set({editBreakpointId:b?.id??null,previewWidth:b?.maxWidth??null});},
    setPreviewWidth: width => set({previewWidth:width!==null&&Number.isFinite(width)?Math.max(1,Math.min(16384,width)):null}),
    setActiveVariation: id => set({activeVariationId:get().scene.variations?.some(v=>v.id===id)?id:null}),
    setEvents: (id,events) => edit(`events:${id}`,s=> {
      const layer=s.scene.layers.find(l=>l.id===id);if(!layer)return s;
      const values=sanitizeEvents(events,fxLayerEffect(layer)!.params)??[];
      return {scene:contextPatch(s,id,{events:values})};
    }),
    setBreakpoints: breakpoints => edit(null,s=>({scene:sanitizeScene({...s.scene,breakpoints})})),
    setVariables: variables => edit("variables",s=>({scene:sanitizeScene({...s.scene,variables})})),
    setVariableValue: (id,value) => edit(`variable:${id}`,s=>({scene:sanitizeScene(s.editBreakpointId?{...s.scene,breakpoints:s.scene.breakpoints?.map(b=>b.id===s.editBreakpointId?{...b,variables:{...b.variables,[id]:value}}:b)}:s.activeVariationId?{...s.scene,variations:s.scene.variations?.map(v=>v.id===s.activeVariationId?{...v,variables:{...v.variables,[id]:value}}:v)}:{...s.scene,variables:s.scene.variables?.map(v=>v.id===id?{...v,value}:v)})})),
    linkVariable: (id,key,variableId) => edit(null,s=>({scene:{...s.scene,layers:s.scene.layers.map(l=> {
      if(l.id!==id)return l;
      const variableLinks={...l.variableLinks};if(variableId)variableLinks[key]=variableId;else delete variableLinks[key];
      return {...l,variableLinks:Object.keys(variableLinks).length?variableLinks:undefined};
    })}})),
    resetBreakpointLayer: (id,key) => edit(null,s=>({scene:{...s.scene,breakpoints:s.scene.breakpoints?.map(b=>{
      if(b.id!==s.editBreakpointId)return b;
      const layers={...b.layers};
      if(key){const patch={...layers[id]},params={...patch.params};delete params[key];patch.params=params;layers[id]=patch;}else delete layers[id];
      return {...b,layers};
    })}})),
    captureVariation: name => edit(null,s=> {
      const resolved=fxRuntime.resolve(s.scene,s.previewWidth??s.scene.width,s.activeVariationId??undefined),id=ulid();
      const variables=Object.fromEntries((s.scene.variables??[]).map(v=>[v.id,s.scene.breakpoints?.filter(b=>(s.previewWidth??s.scene.width)<=b.maxWidth).sort((a,b)=>a.maxWidth-b.maxWidth).find(b=>b.variables?.[v.id]!==undefined)?.variables?.[v.id]??s.scene.variations?.find(v=>v.id===s.activeVariationId)?.variables?.[v.id]??v.value]));
      return {scene:{...s.scene,variations:[...s.scene.variations??[],{id,name:name.trim()||"Variation",variables,layers:Object.fromEntries(resolved.layers.map(l=>[l.id,{params:structuredClone(l.params),hidden:l.hidden,opacity:l.opacity,placement:l.placement,events:l.events}]))}].slice(-24)},activeVariationId:id};
    }),
    applyVariation: id => edit(null,s=>{const v=s.scene.variations?.find(v=>v.id===id);if(!v)return s;const resolved=fxRuntime.resolve({...s.scene,breakpoints:undefined},s.scene.width,id);return {scene:{...resolved,variables:s.scene.variables?.map(w=>({...w,value:v.variables?.[w.id]??w.value})),breakpoints:s.scene.breakpoints?.map(b=>({...b,layers:Object.fromEntries(Object.entries(b.layers).map(([layerId,p])=>[layerId,{...p,...(p.placementByVariation?.[id]?{placement:p.placementByVariation[id]}:{}),placementByVariation:undefined}]))}))},activeVariationId:null};}),
    removeVariation: id => edit(null,s=>({scene:{...s.scene,variations:s.scene.variations?.filter(v=>v.id!==id)},activeVariationId:s.activeVariationId===id?null:s.activeVariationId})),

    addLayer: (effectId) => {
      const spec = fxLibraryEffect(effectId);
      if (!spec) return;
      const layer: FxLayer = {
        id: ulid(),
        effectId: spec.variantOf ?? effectId,
        name: uniqueLayerName(get().scene.layers, spec.label),
        opacity: 1,
        blend: spec.defaultBlend,
        params: defaultParams(spec),
      };
      edit(null, (s) => ({
        scene: { ...s.scene, layers: [...s.scene.layers, layer] },
        selectedLayerId: layer.id,
        selectedLayerIds: [layer.id],
      }));
    },

    putCustomLayer: (layer) => edit(null, (s) => ({
      scene: { ...s.scene, layers: s.scene.layers.some(item => item.id === layer.id)
        ? s.scene.layers.map(item => item.id === layer.id ? layer : item)
        : [...s.scene.layers, layer] },
      selectedLayerId: layer.id,
      selectedLayerIds: [layer.id],
    })),

    addImageLayer: (filePath, name) => {
      const spec = fxEffect("srcImage");
      if (!spec) return;
      const baseName = name?.trim() || spec.label;
      const layer: FxLayer = {
        id: ulid(),
        effectId: spec.id,
        name: uniqueLayerName(get().scene.layers, baseName),
        opacity: 1,
        params: { ...defaultParams(spec), file: filePath },
      };
      edit(null, (s) => ({
        scene: { ...s.scene, layers: [...s.scene.layers, layer] },
        selectedLayerId: layer.id,
        selectedLayerIds: [layer.id],
      }));
    },

    duplicateLayer: (id) => edit(null, s => {
      const source=s.scene.layers.find(l=>l.id===id); if(!source)return s;
      const tree=descendants(s.scene.layers,[id]);
      const remap=new Map([...tree].map(old=>[old,ulid()]));
      const copies=s.scene.layers.filter(l=>tree.has(l.id)).map(l=>({...l,
        id:remap.get(l.id)!, name:uniqueLayerName(s.scene.layers,l.name),
        parentId:remap.get(l.parentId ?? "") ?? l.parentId,
        targetLayerId:remap.get(l.targetLayerId ?? "") ?? l.targetLayerId,
        maskLayerId:remap.get(l.maskLayerId ?? "") ?? l.maskLayerId,
        placement:l.placement ? [...l.placement] as FxAffine : undefined,
        params:{...l.params},
        bindings:l.bindings ? Object.fromEntries(Object.entries(l.bindings).map(([k,b])=>[k,{...b}])) : undefined,
        keyframes:l.keyframes ? Object.fromEntries(Object.entries(l.keyframes).map(([k,v])=>[k,v.map(f=>({...f}))])) : undefined,
        events:l.events ? structuredClone(l.events).map(e=>({...e,id:ulid()})) : undefined,
        variableLinks:l.variableLinks?{...l.variableLinks}:undefined,
      }));
      const layers=[...s.scene.layers];
      layers.splice(layers.findIndex(l=>l.id===id)+1,0,...copies);
      const selected=remap.get(id)!;
      const copyOverrides=(values:Record<string,FxLayerOverride>)=>({...values,...Object.fromEntries([...remap].filter(([old])=>values[old]).map(([old,next])=>[next,structuredClone(values[old]!)]))});
      return {scene:{...s.scene,layers,breakpoints:s.scene.breakpoints?.map(b=>({...b,layers:copyOverrides(b.layers)})),variations:s.scene.variations?.map(v=>({...v,layers:copyOverrides(v.layers)}))},selectedLayerId:selected,selectedLayerIds:[selected]};
    }),

    randomizeLayer: (id) =>
      edit(null, (s) => {
            const l=fxRuntime.resolve(s.scene,s.previewWidth??s.scene.width,s.activeVariationId??undefined).layers.find(l=>l.id===id);
            if(!l)return s;
            const spec = fxLayerEffect(l);
            if (!spec) return s;
            const params = { ...l.params };
            for (const p of spec.params) {
              if (p.hidden) continue;
              if (p.type === "number") {
                const v = p.min + Math.random() * (p.max - p.min);
                const snapped = Math.round(v / p.step) * p.step;
                params[p.key] = Number(snapped.toFixed(4));
              } else if (p.type === "color") {
                const h = Math.floor(Math.random() * 360);
                const sMax = 60 + Math.random() * 40;
                const lit = 35 + Math.random() * 40;
                params[p.key] = hslToHex(h, sMax, lit);
              } else if (p.type === "select") {
                const o = p.options[Math.floor(Math.random() * p.options.length)];
                if (o) params[p.key] = o.value;
              } else if (p.type === "boolean") {
                params[p.key] = Math.random() < 0.5 ? 0 : 1;
              }
            }
            return {scene:contextPatch(s,id,{params})};
      }),

    resetParam: (id, key) =>
      get().editBreakpointId ? get().resetBreakpointLayer(id,key) : get().activeVariationId ? edit(null,s=>{const v=s.scene.variations?.find(v=>v.id===s.activeVariationId),params={...v?.layers[id]?.params};delete params[key];return {scene:{...s.scene,variations:s.scene.variations?.map(v=>v.id===s.activeVariationId?{...v,layers:{...v.layers,[id]:{...v.layers[id],params}}}:v)}};}) : edit(null, (s) => ({
        scene: {
          ...s.scene,
          layers: s.scene.layers.map((l) => {
            if (l.id !== id) return l;
            const spec = fxLayerEffect(l);
            const p = spec?.params.find((q) => q.key === key);
            if (!p) return l;
            return { ...l, params: { ...l.params, [key]: p.default } };
          }),
        },
      })),

    removeLayer: (id) => edit(null,s=> {
      const removed=descendants(s.scene.layers,[id]);
      const selected=s.selectedLayerIds.filter(i=>!removed.has(i));
      return {scene:sanitizeScene({...s.scene,layers:s.scene.layers.filter(l=>!removed.has(l.id)).map(l=>removed.has(l.maskLayerId ?? "") ? {...l,maskLayerId:undefined,maskInvert:undefined}:l)}),
        selectedLayerIds:selected,selectedLayerId:selected.at(-1) ?? null};
    }),

    patchLayer: (id, patch) =>
      edit(`patchLayer:${id}:${Object.keys(patch).join(",")}`, (s) => (s.editBreakpointId||s.activeVariationId) && Object.keys(patch).every(k=>["hidden","opacity","placement"].includes(k)) ? {
        scene:contextPatch(s,id,patch),
      } : ({
        scene: {
          ...s.scene,
          layers: s.scene.layers.map((l) => (l.id === id ? { ...l, ...patch,
            ...("targetLayerId" in patch && patch.targetLayerId && canTarget(s.scene.layers,id,patch.targetLayerId) ? {parentId:s.scene.layers.find(t=>t.id===patch.targetLayerId)?.parentId} : {}),
            ...("targetLayerId" in patch && patch.targetLayerId && !canTarget(s.scene.layers, id, patch.targetLayerId) ? { targetLayerId: l.targetLayerId } : {}),
          } : l)),
        },
      })),

    setParams: (id, params) => {
      const layer = get().scene.layers.find(l => l.id === id);
      if (!layer) return;
      const specs = fxLayerEffect(layer)!.params;
      const keys = Object.keys(params);
      const discrete = specs.some(p => keys.includes(p.key) && (
        p.type === "select" || p.type === "boolean" || p.type === "image" || p.type === "video"
      ));
      const historyKey = discrete || params.sprite !== undefined ? null : `params:${id}:${keys.join(",")}`;
      const values = Object.fromEntries(Object.entries(params).map(([key, value]) => {
        const spec = specs.find(p => p.key === key);
        return [key, spec ? sanitizeParam(spec, value) : value];
      }));
      if (layer.effectId === "ascii") {
        if (values.sprite) {
          values.preset = 0;
          values.renderVersion ??= GLYPH_RENDER_VERSION;
        } else if (values.preset !== undefined) {
          const preset = GLYPH_PRESETS.find(p => p.value === values.preset);
          if (preset?.value) {
            values.ramp = preset.ramp;
            values.sprite = "";
          }
          values.renderVersion ??= GLYPH_RENDER_VERSION;
        } else if (values.ramp !== undefined) {
          values.preset = 0;
          values.sprite = "";
        }
        if (values.glyphScale !== undefined) values.cells ??= 0;
      }
      edit(historyKey, s => ({ scene: contextPatch(s, id, { params: values }) }));
    },

    resetLayer: id => get().editBreakpointId?get().resetBreakpointLayer(id):get().activeVariationId?edit(null,s=>({scene:{...s.scene,variations:s.scene.variations?.map(v=>{if(v.id!==s.activeVariationId)return v;const layers={...v.layers};delete layers[id];return {...v,layers};})}})):edit(null, s => ({
      scene: { ...s.scene, layers: s.scene.layers.map(l => l.id === id ? { ...l, params: defaultParams(fxLayerEffect(l)!), bindings: undefined, keyframes: undefined, events:undefined,variableLinks:undefined } : l) },
    })),

    setParam: (id, key, value) => get().setParams(id,{[key]:value}),

    setBinding: (id, key, binding) =>
      edit(`binding:${id}:${key}:${binding ? 1 : 0}`, (s) => ({
        scene: {
          ...s.scene,
          layers: s.scene.layers.map((l) => {
            if (l.id !== id) return l;
            const bindings = { ...l.bindings };
            if (binding) bindings[key] = binding;
            else delete bindings[key];
            return {
              ...l,
              bindings: Object.keys(bindings).length > 0 ? bindings : undefined,
            };
          }),
        },
      })),

    restart: () => set((s) => ({ restartNonce: s.restartNonce + 1 })),

    setScrub: (t) => set({ scrubTime: t }),

    setShowPerf: (v) => set({ showPerf: v }),

    setAudioOn: (v) => set({ audioOn: v }),

    addKeyframe: (id, key, kf) =>
      edit(null, (s) => ({
        scene: {
          ...s.scene,
          layers: s.scene.layers.map((l) =>
            l.id === id
              ? {
                  ...l,
                  keyframes: {
                    ...l.keyframes,
                    [key]: upsertKeyframe(l.keyframes?.[key], kf),
                  },
                }
              : l,
          ),
        },
      })),

    removeKeyframe: (id, key, index) =>
      edit(null, (s) => ({
        scene: {
          ...s.scene,
          layers: s.scene.layers.map((l) => {
            if (l.id !== id || !l.keyframes?.[key]) return l;
            const kfs =
              index < 0 ? [] : l.keyframes[key]!.filter((_, i) => i !== index);
            const keyframes = { ...l.keyframes };
            if (kfs.length === 0) delete keyframes[key];
            else keyframes[key] = kfs;
            return {
              ...l,
              keyframes: Object.keys(keyframes).length > 0 ? keyframes : undefined,
            };
          }),
        },
      })),

    setMask: (id, maskLayerId) =>
      edit(null, (s) => ({
        scene: {
          ...s.scene,
          layers: s.scene.layers.map((l) =>
            l.id === id ? { ...l, maskLayerId: maskLayerId ?? undefined } : l,
          ),
        },
      })),

    moveLayer: (id, dir) =>
      edit(null, (s) => {
        const layers = [...s.scene.layers];
        const i = layers.findIndex((l) => l.id === id);
        const layer=layers[i];if(!layer)return s;
        const siblings=layers.filter(l=>l.parentId===layer.parentId && l.targetLayerId===layer.targetLayerId);
        const other=siblings[siblings.findIndex(l=>l.id===id)+dir];if(!other)return s;
        const j=layers.findIndex(l=>l.id===other.id);
        [layers[i],layers[j]]=[layers[j]!,layers[i]!];
        return { scene: { ...s.scene, layers } };
      }),

    selectLayer: (id) => set({ selectedLayerId: id, selectedLayerIds:id?[id]:[] }),
    selectLayers: ids => set(s=> {
      const selected=[...new Set(ids)].filter(id=>s.scene.layers.some(l=>l.id===id));
      return {selectedLayerIds:selected,selectedLayerId:selected.at(-1) ?? null};
    }),
    toggleLayerSelection: id => {
      const s=get(); s.selectLayers(s.selectedLayerIds.includes(id)?s.selectedLayerIds.filter(i=>i!==id):[...s.selectedLayerIds,id]);
    },
    transformLayers: (ids,delta,base) => edit(null,s=>{
      const current=base ?? fxRuntime.resolve(s.scene,s.previewWidth??s.scene.width,s.activeVariationId??undefined);
      const changed=transformSelection(current,ids.filter(id=>!layerLocked(s.scene.layers,id)),delta);
      if(changed===current)return s;
      return {scene:contextTransforms(s,changed,current)};
    }),
    alignLayers: mode => edit(null,s=>{const current=fxRuntime.resolve(s.scene,s.previewWidth??s.scene.width,s.activeVariationId??undefined);return {scene:contextTransforms(s,alignSelection(current,s.selectedLayerIds.filter(id=>!layerLocked(s.scene.layers,id)),mode),current)};}),
    distributeLayers: axis => edit(null,s=>{const current=fxRuntime.resolve(s.scene,s.previewWidth??s.scene.width,s.activeVariationId??undefined);return {scene:contextTransforms(s,distributeSelection(current,s.selectedLayerIds.filter(id=>!layerLocked(s.scene.layers,id)),axis),current)};}),
    groupSelection: () => edit(null,s=> {
      const roots=selectionRoots(s.scene.layers,s.selectedLayerIds).filter(l=>!layerLocked(s.scene.layers,l.id));
      if(!roots.length)return s;
      const ids=new Set(roots.map(l=>l.id)), bounds=selectionBounds(s.scene,[...ids])!;
      const parentId=roots.every(l=>l.parentId===roots[0]!.parentId)?roots[0]!.parentId:undefined;
      const parent=parentId?worldPlacement(s.scene.layers,parentId,s.scene.width/s.scene.height):affine.identity();
      const center=affine.point(affine.inverse(parent),bounds.x+bounds.w/2,bounds.y+bounds.h/2);
      const group:FxLayer={id:ulid(),effectId:"group",name:uniqueLayerName(s.scene.layers,"Group"),opacity:1,parentId,
        params:{...defaultParams(fxEffect("group")!),x:center[0],y:center[1],originX:center[0],originY:center[1],width:bounds.w,height:bounds.h}};
      const layers=s.scene.layers.map(l=> {
        if(!ids.has(l.id))return l;
        return {...l,parentId:group.id,placement:affine.multiply(affine.inverse(parent),affine.multiply(parentPlacement(s.scene.layers,l.id,s.scene.width/s.scene.height),l.placement ?? affine.identity()))};
      });
      layers.splice(Math.max(...roots.map(l=>layers.findIndex(n=>n.id===l.id)))+1,0,group);
      if(!canReparent(layers,group.id,parentId))return s;
      return {scene:sanitizeScene(preserveContextGeometry(s.scene,{...s.scene,layers},[...ids])),selectedLayerId:group.id,selectedLayerIds:[group.id]};
    }),
    ungroupLayer: id => edit(null,s=> {
      const group=s.scene.layers.find(l=>l.id===id && l.effectId==="group");
      if(!group || layerLocked(s.scene.layers,id))return s;
      // Removing isolation would change an effect, blend, mask or clipping result.
      if(group.opacity!==1 || (group.blend && group.blend!=="normal") || group.maskLayerId || group.params.clip || group.bindings || group.keyframes || group.events?.length || s.scene.layers.some(l=>l.targetLayerId===id))return s;
      const contexts=[undefined,...(s.scene.variations??[]).map(v=>v.id)];
      for(const width of [Infinity,...(s.scene.breakpoints??[]).map(b=>b.maxWidth)])for(const variation of contexts){
        const g=fxRuntime.resolve(s.scene,width,variation).layers.find(l=>l.id===id)!;
        if(g.hidden||g.opacity!==1||g.params.clip||g.events?.length)return s;
      }
      const children=s.scene.layers.filter(l=>l.parentId===id && !l.targetLayerId);
      const transform=layerPlacement(group,s.scene.width/s.scene.height);
      const changed=children.map(l=>({...l,parentId:group.parentId,placement:affine.multiply(transform,l.placement ?? affine.identity())}));
      const ids=new Set(children.map(l=>l.id));
      const layers=s.scene.layers.filter(l=>l.id!==id && !ids.has(l.id));
      const at=s.scene.layers.filter(l=>l.id!==id && !ids.has(l.id)).findIndex(l=>s.scene.layers.indexOf(l)>s.scene.layers.indexOf(group));
      layers.splice(at<0?layers.length:at,0,...changed);
      return {scene:sanitizeScene(preserveContextGeometry(s.scene,{...s.scene,layers},[...ids])),selectedLayerIds:[...ids],selectedLayerId:children.at(-1)?.id ?? null};
    }),
    reparentLayer: (id,parentId) => edit(null,s=> {
      if(!canReparent(s.scene.layers,id,parentId) || layerLocked(s.scene.layers,id) || (parentId && layerLocked(s.scene.layers,parentId)))return s;
      const l=s.scene.layers.find(l=>l.id===id)!;
      if(l.parentId===parentId)return s;
      const aspect=s.scene.width/s.scene.height;
      const nextParent=parentId?worldPlacement(s.scene.layers,parentId,aspect):affine.identity();
      const placement=affine.multiply(affine.inverse(nextParent),affine.multiply(parentPlacement(s.scene.layers,id,aspect),l.placement ?? affine.identity()));
      return {scene:sanitizeScene(preserveContextGeometry(s.scene,{...s.scene,layers:s.scene.layers.map(n=>n.id===id?{...n,parentId,placement}:n)},[id]))};
    }),
    reorderLayer: (id, targetId, position) => edit(null, (s) => {
      const from = s.scene.layers.findIndex((l) => l.id === id);
      const to = s.scene.layers.findIndex((l) => l.id === targetId);
      if (from < 0 || to < 0 || from === to) return s;
      if(s.scene.layers[from]!.parentId!==s.scene.layers[to]!.parentId || s.scene.layers[from]!.targetLayerId!==s.scene.layers[to]!.targetLayerId)return s;
      const layers = [...s.scene.layers];
      const [layer] = layers.splice(from, 1);
      // The layer panel displays the render stack in reverse order.
      const insert = position ? layers.findIndex(l => l.id === targetId) + (position === "before" ? 1 : 0) : to;
      layers.splice(insert, 0, layer!);
      if (layers.every((l, i) => l === s.scene.layers[i])) return s;
      return { scene: { ...s.scene, layers } };
    }),

    replaceScene: (scene) => edit(null, () => ({
      scene: sanitizeScene(scene), selectedLayerId: null, selectedLayerIds: [], scrubTime: null,
      restartNonce: get().restartNonce + 1,
    })),

    editKeyframe: (id, key, index, patch) => edit(`key:${id}:${key}:${index}`, (s) => {
      const layer = s.scene.layers.find((l) => l.id === id);
      const old = layer?.keyframes?.[key]?.[index];
      const spec = layer && fxLayerEffect(layer)?.params.find((p) => p.key === key);
      if (!old || spec?.type !== "number") return s;
      const next = { ...old, ...patch };
      if (!Number.isFinite(next.t) || !Number.isFinite(next.v)) return s;
      next.t = Math.min(1, Math.max(0, next.t));
      next.v = Math.min(spec.max, Math.max(spec.min, next.v));
      const keys = upsertKeyframe(layer!.keyframes![key]!.filter((_, i) => i !== index), next);
      return { scene: { ...s.scene, layers: s.scene.layers.map((l) => l.id === id
        ? { ...l, keyframes: { ...l.keyframes, [key]: keys } } : l) } };
    }),

    setPlaying: (playing) => set(playing ? { playing, scrubTime: null } : { playing }),

    patchScene: (patch) =>
      edit(`patchScene:${Object.keys(patch).join(",")}`, (s) => ({
        scene: { ...s.scene, ...patch },
      })),

    hydrateFx: (doc) => {
      resetHistoryRuns();
      set({
        scene: sanitizeScene(doc.scene),
        past: [],
        future: [],
        selectedLayerId: null,
        selectedLayerIds: [],
        playing: true,
        scrubTime: null,
        editBreakpointId:null, activeVariationId:null,previewWidth:null,
      });
    },

    undo: () => travel("past"),
    redo: () => travel("future"),

    beginGesture: () => {
      lastEdit = null;
      gesture = { pushed: false };
    },
    endGesture: () => {
      gesture = null;
      lastEdit = null;
    },
  };
};

export const useFxStore = create(fxState);
export const createFxStore = () => createStore(fxState);

export function snapshotFxDoc(): FxDoc {
  return { scene: useFxStore.getState().scene };
}

/** Fresh scene with a default gradient layer so a new FX project renders
 * something alive immediately (Unicorn does the same). */
export function emptyFxDoc(): FxDoc {
  const scene = emptyScene();
  const spec = FX_EFFECTS.find((s) => s.id === "gradient");
  if (spec) {
    scene.layers.push({
      id: ulid(),
      effectId: spec.id,
      name: spec.label,
      opacity: 1,
      params: defaultParams(spec),
    });
  }
  return { scene };
}
