import { ulid } from "ulid";
import { type createFxStore, useFxStore } from "./fxStore";
import { FX_LIBRARY_EFFECTS, fxEffect, fxLayerEffect, fxLibraryEffect } from "./fxRegistry";
import { FX_BIND_SOURCES, FX_BLEND_MODES, FX_CUSTOM_ID, FX_EVENT_EASES, FX_VERTEX_SRC, defaultParams, type FxLayer, type FxParamSpec, type FxParamValue, type FxScene, type FxVariable } from "./fxModel";
import { canReparent, canTarget, descendants, layerLocked, selectionRoots } from "./fxComposition";
import { sanitizeParam, gradientStops, sanitizeEvents } from "./fxProperties";
import { fxRuntime } from "./fxRuntime";
import { customConfig, readCustomLibrary, saveCustomEffect, type FxCustomConfig, type FxCustomPass } from "./fxCustom";
import { validateFxShader } from "./compositor";
import { affine } from "./fxAffine";
import { selectionBounds } from "./fxSelection";

const success = (data: Record<string, unknown> = {}) => JSON.stringify({ ok: true, ...data });
const failure = (error: unknown) => JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) });
function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}
function finite(value: unknown, label: string, fallback?: number): number {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be a finite number`);
  return value;
}
function text(value: unknown, label: string, fallback?: string): string {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "string" || !value.trim()) throw new Error(`${label} must be a non-empty string`);
  return value.slice(0, 100);
}
function typedValue(p: FxParamSpec, value: unknown): FxParamValue {
  const valid = p.type === "number" ? typeof value === "number" && Number.isFinite(value)
    : p.type === "boolean" ? typeof value === "boolean" || value === 0 || value === 1
    : p.type === "select" ? p.options.some(o => o.value === value)
    : p.type === "color" ? typeof value === "string" && !!fxRuntime.rgba(value)
    : p.type === "vector" ? Array.isArray(value) && value.length === p.default.length && value.every(v => typeof v === "number" && Number.isFinite(v))
    : p.type === "gradient" ? gradientStops(value).length >= 2
    : typeof value === "string" && value.length <= (p.type === "text" ? 100_000 : 20_000_000);
  if (!valid) throw new Error(`Invalid ${p.type} value for '${p.key}'; use describe_effect for its schema`);
  return sanitizeParam(p, value);
}
function checkedParams(specs: FxParamSpec[], raw: unknown): Record<string, FxParamValue> {
  const input = object(raw, "params");
  const out: Record<string, FxParamValue> = {};
  for (const [key, value] of Object.entries(input)) {
    const p = specs.find(p => p.key === key);
    if (!p) throw new Error(`Unknown control '${key}'; use describe_effect`);
    if (key === "code" || key === "shaderConfig") throw new Error("Use preview and commit_preview to change shader code/config");
    out[key] = typedValue(p, value);
  }
  return out;
}
function compact(value: unknown): unknown {
  if (typeof value === "string" && value.length > 4000) return { summary: value.startsWith("data:") ? value.slice(0, value.indexOf(",") + 1) : value.slice(0, 300), characters: value.length, truncated: true };
  if (Array.isArray(value)) return value.map(compact);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, compact(v)]));
  return value;
}
function numericParam(layer: FxLayer, key: unknown) {
  const p = fxLayerEffect(layer)?.params.find(p => p.key === key);
  if (!p || p.type !== "number") throw new Error(`'${String(key)}' is not a numeric param of ${layer.effectId}`);
  return p;
}
function shaderSource(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim() || value.length > 100_000) throw new Error(`${label} must contain 1..100000 characters`);
  return value;
}

function shaderPasses(value: unknown): FxCustomPass[] {
  if (!Array.isArray(value) || !value.length || value.length > 8) throw new Error("passes must contain 1..8 passes");
  return value.map((item, index) => {
    const pass = object(item, `Pass ${index + 1}`);
    const name = text(pass.name, "pass name");
    const resolution = finite(pass.resolution, "resolution", 1);
    if (![.25, .5, .75, 1].includes(resolution)) throw new Error(`Pass '${name}' resolution must be .25, .5, .75 or 1`);
    if (pass.previousFrame !== undefined && typeof pass.previousFrame !== "boolean") throw new Error(`Pass '${name}' previousFrame must be a boolean`);
    return {
      id: `pass${index}`, name, resolution,
      code: shaderSource(pass.glsl, `Pass '${name}' glsl`),
      vertex: pass.vertex === undefined ? FX_VERTEX_SRC : shaderSource(pass.vertex, `Pass '${name}' vertex`),
      previousFrame: pass.previousFrame === true,
    };
  });
}

function compileShader(config: FxCustomConfig, code: string) {
  const passes = config.passes.length ? config.passes : [{ name: "Main", code, vertex: FX_VERTEX_SRC }];
  for (const pass of passes) {
    const error = validateFxShader(pass.code, { controls: config.controls, vertex: pass.vertex });
    if (error) throw new Error(`Pass '${pass.name}': ${error}`);
  }
}



type Preview = { base: FxScene; layer: FxLayer; context: string; created: number };
function variableValue(type: FxVariable["type"], value: unknown): FxParamValue {
  if (type === "number") return finite(value, "value");
  if (type === "vector") { if (!Array.isArray(value) || value.length < 2 || value.length > 4 || !value.every(v => typeof v === "number" && Number.isFinite(v))) throw new Error("Vector needs 2..4 finite values"); return [...value]; }
  if (type === "color" && typeof value === "string" && fxRuntime.rgba(value)) return value;
  if (type === "gradient" && gradientStops(value).length >= 2) return JSON.stringify(gradientStops(value));
  if (["text", "image", "video"].includes(type) && typeof value === "string" && value.length <= (type === "text" ? 100_000 : 20_000_000)) return value;
  throw new Error("Invalid variable type/value");
}

export function createFxToolExecutor(store: ReturnType<typeof createFxStore>, allowLibraryWrites = true) {
  function layerById(id: unknown, editable = true): FxLayer {
    const S = store.getState();
    const layer = S.scene.layers.find(l => l.id === id);
    if (!layer) throw new Error("unknown layerId");
    if (editable && layerLocked(S.scene.layers, layer.id)) throw new Error(`Layer '${layer.name}' is locked; ask the user to unlock it`);
    return layer;
  }

  function resolvedScene(): FxScene {
    const S = store.getState();
    return fxRuntime.resolve(S.scene, S.previewWidth ?? S.scene.width, S.activeVariationId ?? undefined);
  }

  function resolvedLayer(id: unknown): FxLayer {
    layerById(id);
    return resolvedScene().layers.find(l => l.id === id)!;
  }

  function fxSceneSummary(): Record<string, unknown> {
    const S = store.getState();
    return compact({ ...S.scene, resolvedLayers: resolvedScene().layers, selectedLayerIds: S.selectedLayerIds, context: { breakpointId: S.editBreakpointId, variationId: S.activeVariationId, previewWidth: S.previewWidth }, renderOrder: "bottom-to-top" }) as Record<string, unknown>;
  }

  function selectedObjects(input: unknown): FxLayer[] {
    if (!Array.isArray(input) || !input.length || input.length > 256 || new Set(input).size !== input.length) throw new Error("layerIds must contain 1..256 unique layer IDs");
    const layers = input.map(id => layerById(id));
    const roots = selectionRoots(store.getState().scene.layers, input);
    if (roots.length !== layers.length) throw new Error("Select source/generator roots, without scoped effects or both a parent and its child");
    return layers;
  }

  function checkSubtreeLocks(id: string) {
    const layers = store.getState().scene.layers;
    if (layers.some(l => descendants(layers, [id]).has(l.id) && layerLocked(layers, l.id))) throw new Error("This subtree contains locked layers");
  }

  function assertShaderEditContext() {
    const { editBreakpointId, activeVariationId } = store.getState();
    if (editBreakpointId || activeVariationId) throw new Error("Switch to base editing before changing a shader definition. Preview widths can still be set independently.");
  }

  function shaderLayer(raw: unknown, existing?: FxLayer, libraryId?: unknown): FxLayer {
    assertShaderEditContext();
    const layer: FxLayer = existing ? structuredClone(existing) : {
      id: ulid(), effectId: FX_CUSTOM_ID, name: "Custom", opacity: 1, params: defaultParams(fxEffect(FX_CUSTOM_ID)!),
    };
    if (layer.effectId !== FX_CUSTOM_ID) throw new Error("Only a custom shader layer can be replaced");
    if (libraryId !== undefined) {
      const effect = readCustomLibrary().find(item => item.id === libraryId);
      if (!effect) throw new Error("Unknown libraryId; use list_effects to discover reusable shaders");
      layer.name = effect.name;
      layer.params = structuredClone(effect.params);
      compileShader(customConfig(layer), shaderSource(layer.params.code, "Saved glsl"));
      return layer;
    }
    const input = object(raw, "shader");
    if ((input.glsl === undefined) === (input.passes === undefined)) throw new Error("Supply either glsl or passes");
    const previous = customConfig(layer);
    if (input.controls !== undefined) {
      if (!Array.isArray(input.controls) || input.controls.length > 24) throw new Error("controls must be an array of at most 24 typed controls");
      layer.params.shaderConfig = JSON.stringify({ ...previous, controls: input.controls });
    }
    const config = customConfig(layer);
    if (Array.isArray(input.controls)) {
      if (config.controls.length !== input.controls.length) throw new Error("Invalid/duplicate/reserved custom control keys or types");
      for (const control of config.controls) {
        const old = previous.controls.find(p => p.key === control.key && p.type === control.type);
        const value = old ? layer.params[control.key] : undefined;
        try {
          layer.params[control.key] = value === undefined ? control.default : typedValue(control, value);
        } catch {
          layer.params[control.key] = control.default;
        }
      }
      for (const control of previous.controls) {
        if (!config.controls.some(p => p.key === control.key)) delete layer.params[control.key];
      }
    }
    const code = input.passes !== undefined
      ? (config.passes = shaderPasses(input.passes))[0]!.code
      : shaderSource(input.glsl, "glsl");
    if (input.glsl !== undefined && config.passes.length) config.passes[0] = { ...config.passes[0]!, code };
    compileShader(config, code);
    layer.name = text(input.name, "name", layer.name);
    layer.params = {
      ...layer.params,
      ...checkedParams(fxLayerEffect(layer)!.params, input.params ?? {}),
      code, shaderConfig: JSON.stringify(config),
    };
    return layer;
  }

  const previews = new Map<string, Preview>();
  let previewEpoch = 0;
  function clearFxPreviews() { previewEpoch++; previews.clear(); }
  function contextKey() { const S = store.getState(); return JSON.stringify([S.editBreakpointId, S.activeVariationId, S.previewWidth]); }

  function executeFxTool(name: string, input: Record<string, unknown>): string {
    const S = store.getState();
    const read = ["fx_get_scene", "fx_list_effects", "fx_describe_effect", "fx_edit_context"].includes(name);
    if (!read) S.beginGesture();
    try {
      switch (name) {
        case "fx_get_scene": return success(fxSceneSummary());
        case "fx_list_effects": {
          const q = String(input.query ?? "").toLowerCase();
          return success({
            effects: FX_LIBRARY_EFFECTS.filter(e => (!input.category || e.category === input.category) && `${e.id} ${e.label} ${e.description}`.toLowerCase().includes(q)).map(e => ({ id: e.id, name: e.label, category: e.category, description: e.description })),
            reusable: input.category && input.category !== fxEffect(FX_CUSTOM_ID)!.category ? [] : readCustomLibrary()
              .filter(effect => effect.name.toLowerCase().includes(q))
              .map(effect => ({ libraryId: effect.id, name: effect.name, passes: customConfig(effect).passes.length || 1 })),
          });
        }
        case "fx_describe_effect": {
          const layer = input.layerId ? layerById(input.layerId, false) : undefined;
          const spec = layer ? fxLayerEffect(resolvedScene().layers.find(l => l.id === layer.id)!) : fxLibraryEffect(String(input.effectId));
          if (!spec) throw new Error("unknown effectId or layerId");
          const current = layer && resolvedScene().layers.find(l => l.id === layer.id)!;
          const passes = current?.effectId === FX_CUSTOM_ID ? customConfig(current).passes : [];
          const shaderPasses = current?.effectId === FX_CUSTOM_ID
            ? (passes.length ? passes : [{ name: "Main", code: String(current.params.code), vertex: FX_VERTEX_SRC, resolution: 1, previousFrame: false }])
            : [];
          let source;
          if (input.pass !== undefined) {
            const index = finite(input.pass, "pass");
            if (!Number.isInteger(index) || !shaderPasses[index - 1]) throw new Error("pass must address an existing custom pass, starting at 1");
            const pass = shaderPasses[index - 1]!;
            source = { glsl: pass.code, vertex: pass.vertex };
          }
          return success({
            id: spec.id, name: spec.label, category: spec.category, description: spec.description, controls: spec.params,
            values: current ? compact(current.params) : undefined,
            passes: shaderPasses.map(({ name, resolution, previousFrame }) => ({ name, resolution, previousFrame })),
            source,
          });
        }
        case "fx_add_layer": {
          const spec = fxLibraryEffect(String(input.effectId));
          if (!spec) throw new Error(`unknown effectId '${String(input.effectId)}' — use list_effects`);
          if (spec.id === FX_CUSTOM_ID) throw new Error("use fx_add_custom_shader or preview for custom layers");
          const values = checkedParams(spec.params, input.params ?? {});
          const opacity = Math.max(0, Math.min(1, finite(input.opacity, "opacity", 1)));
          if (input.blend !== undefined && !FX_BLEND_MODES.includes(input.blend as never)) throw new Error("Invalid blend mode");
          const target = input.targetLayerId == null ? undefined : layerById(input.targetLayerId);
          if (target && (spec.category !== "effect" || fxLayerEffect(target)?.category === "effect")) throw new Error("targetLayerId must be a source or generator");
          const name = input.name === undefined ? undefined : text(input.name, "name");
          if (S.scene.layers.length >= 256) throw new Error("Scene layer limit reached");
          S.addLayer(spec.id);
          const id = store.getState().selectedLayerId!;
          S.setParams(id, values);
          S.patchLayer(id, { ...(name ? { name } : {}), opacity, blend: input.blend as FxLayer["blend"] ?? spec.defaultBlend, targetLayerId: target?.id });
          return success({ layerId: id, params: values });
        }
        case "fx_add_custom_shader": {
          const layer = shaderLayer(input);
          if (S.scene.layers.length >= 256) throw new Error("Scene layer limit reached");
          S.putCustomLayer(layer);
          return success({ layerId: layer.id, compiled: true, visuallyReviewed: false });
        }
        case "fx_set_params": {
          const layer = resolvedLayer(input.layerId);
          const values = checkedParams(fxLayerEffect(layer)!.params, input.params);
          if (!Object.keys(values).length) throw new Error("no valid params for this effect");
          S.setParams(layer.id, values); return success({ set: values });
        }
        case "fx_patch_layer": {
          const layer = layerById(input.layerId);
          const patch: Partial<FxLayer> = {};
          if (input.name !== undefined) patch.name = text(input.name, "name");
          if (input.opacity !== undefined) patch.opacity = Math.min(1, Math.max(0, finite(input.opacity, "opacity")));
          if (input.blend !== undefined) { if (!FX_BLEND_MODES.includes(input.blend as never)) throw new Error("Invalid blend mode"); patch.blend = input.blend as FxLayer["blend"]; }
          for (const key of ["hidden", "maskInvert"] as const) if (key in input) { if (typeof input[key] !== "boolean") throw new Error(`${key} must be boolean`); patch[key] = input[key]; }
          if ("targetLayerId" in input) {
            if (input.targetLayerId !== null && (!canTarget(S.scene.layers, layer.id, String(input.targetLayerId)) || layerLocked(S.scene.layers, String(input.targetLayerId)))) throw new Error("targetLayerId must be an unlocked source or generator");
            patch.targetLayerId = input.targetLayerId === null ? undefined : String(input.targetLayerId);
          }
          if ("maskLayerId" in input && input.maskLayerId !== null) {
            const mask = layerById(input.maskLayerId, false);
            if (mask.id === layer.id || fxLayerEffect(mask)?.category !== "source") throw new Error("maskLayerId must be another source layer");
          }
          const { hidden, opacity, ...metadata } = patch;
          if (Object.keys(metadata).length) S.patchLayer(layer.id, metadata);
          if (hidden !== undefined || opacity !== undefined) S.patchLayer(layer.id, { ...(hidden !== undefined ? { hidden } : {}), ...(opacity !== undefined ? { opacity } : {}) });
          if ("maskLayerId" in input) S.setMask(layer.id, input.maskLayerId as string | null);
          return success();
        }
        case "fx_set_binding": {
          const layer = resolvedLayer(input.layerId), p = numericParam(layer, input.param);
          if (input.source === null) { S.setBinding(layer.id, p.key, null); return success({ removed: true }); }
          if (!FX_BIND_SOURCES.includes(input.source as never)) throw new Error(`source must be one of ${FX_BIND_SOURCES.join(", ")}`);
          S.setBinding(layer.id, p.key, { source: input.source as typeof FX_BIND_SOURCES[number], amount: Math.min(1, Math.max(-1, finite(input.amount, "amount", .5))), smooth: Math.min(1, Math.max(0, finite(input.smooth, "smooth", .3))) });
          return success();
        }
        case "fx_add_keyframe": {
          const layer = resolvedLayer(input.layerId), p = numericParam(layer, input.param);
          if (input.ease !== undefined && !["linear", "inOut", "hold"].includes(String(input.ease))) throw new Error("Invalid keyframe easing");
          S.addKeyframe(layer.id, p.key, { t: Math.min(1, Math.max(0, finite(input.t, "t"))), v: Math.min(p.max, Math.max(p.min, finite(input.v, "v"))), ease: input.ease as "linear" | "inOut" | "hold" ?? "inOut" });
          return success();
        }
        case "fx_remove_keyframe": {
          const layer = resolvedLayer(input.layerId), p = numericParam(layer, input.param);
          const index = finite(input.index, "index");
          if (!Number.isInteger(index) || index < -1 || (index >= 0 && !layer.keyframes?.[p.key]?.[index])) throw new Error("Invalid keyframe index");
          S.removeKeyframe(layer.id, p.key, index); return success();
        }
        case "fx_set_events": {
          const layer = resolvedLayer(input.layerId), specs = fxLayerEffect(layer)!.params;
          if (!Array.isArray(input.events) || input.events.length > 128) throw new Error("events must be an array of at most 128 clips");
          const raw = input.events.map(value => {
            const e = { ...object(value, "event") };
            e.id ??= ulid();
            if (!Array.isArray(e.channels) || !e.channels.length) throw new Error("Each event needs channels");
            if (e.ease !== undefined && !FX_EVENT_EASES.includes(e.ease as never)) throw new Error("Invalid event easing");
            finite(e.start, "start"); finite(e.duration, "duration");
            for (const key of ["delay", "repeat", "smoothing"]) if (e[key] !== undefined) finite(e[key], key);
            e.channels = e.channels.map(value => {
              const c = object(value, "channel");
              let p: FxParamSpec | undefined = c.key === "$opacity" ? { key: "$opacity", label: "Opacity", type: "number", default: 1, min: 0, max: 1, step: .01 } : specs.find(p => p.key === c.key && !p.hidden);
              if (!p || !["number", "color", "vector", "text", "boolean", "select"].includes(p.type)) throw new Error(`Unsupported event channel '${String(c.key)}'`);
              if (c.mode !== undefined && c.mode !== "add" && c.mode !== "replace") throw new Error("Invalid channel mode");
              if (c.mode === "add") { if (p.type !== "number" && p.type !== "vector") throw new Error("Add mode needs a numeric/vector channel"); p = { ...p, min: -1e6, max: 1e6 }; }
              return { ...c, from: typedValue(p, c.from), to: typedValue(p, c.to) };
            });
            return e;
          });
          const events = sanitizeEvents(raw, specs) ?? [];
          if (events.length !== raw.length) throw new Error("Invalid/duplicate event id, trigger or channel");
          S.setEvents(layer.id, events); return success({ events });
        }
        case "fx_duplicate_layer": {
          const layer = layerById(input.layerId); checkSubtreeLocks(layer.id);
          if (S.scene.layers.length + descendants(S.scene.layers, [layer.id]).size > 256) throw new Error("Scene layer limit reached");
          S.duplicateLayer(layer.id); return success({ layerId: store.getState().selectedLayerId });
        }
        case "fx_remove_layer": { const layer = layerById(input.layerId); checkSubtreeLocks(layer.id); S.removeLayer(layer.id); return success(); }
        case "fx_move_layer": {
          const layer = layerById(input.layerId);
          if (input.direction !== "up" && input.direction !== "down") throw new Error("direction must be up or down");
          S.moveLayer(layer.id, input.direction === "up" ? 1 : -1); return success();
        }
        case "fx_reorder_layer": {
          const layer = layerById(input.layerId), target = layerById(input.targetId);
          if (layer.id === target.id || layer.parentId !== target.parentId || layer.targetLayerId !== target.targetLayerId) throw new Error("Reorder requires two different siblings");
          if (input.position !== "before" && input.position !== "after") throw new Error("position must be before or after");
          S.reorderLayer(layer.id, target.id, input.position); return success();
        }
        case "fx_group_layers": {
          if (input.ungroupId) {
            const group = layerById(input.ungroupId); checkSubtreeLocks(group.id);
            if (group.effectId !== "group") throw new Error("ungroupId must refer to a group");
            S.ungroupLayer(group.id);
            if (store.getState().scene === S.scene) throw new Error("This group's isolation affects rendering; remove its clipping/masks/effects/animation before ungrouping");
            return success();
          }
          const layers = selectedObjects(input.layerIds);
          if (layers.some(l => l.parentId !== layers[0]!.parentId)) throw new Error("Group siblings sharing a parent");
          layers.forEach(l => checkSubtreeLocks(l.id));
          const name = text(input.name, "name", "Group");
          if (S.scene.layers.length >= 256) throw new Error("Scene layer limit reached");
          S.selectLayers(layers.map(l => l.id)); S.groupSelection();
          const id = store.getState().selectedLayerId!;
          if (store.getState().scene === S.scene) {
            S.selectLayers(S.selectedLayerIds);
            throw new Error("Grouping would exceed hierarchy limits");
          }
          S.patchLayer(id, { name }); return success({ layerId: id });
        }
        case "fx_reparent_layer": {
          const layer = layerById(input.layerId);
          if (input.parentId !== null) layerById(input.parentId);
          const parentId = input.parentId === null ? undefined : String(input.parentId);
          if (!canReparent(S.scene.layers, layer.id, parentId)) throw new Error("Invalid group parent, cycle, scoped effect or hierarchy depth");
          checkSubtreeLocks(layer.id); S.reparentLayer(layer.id, parentId); return success();
        }
        case "fx_transform_layers": {
          const layers = selectedObjects(input.layerIds), ids = layers.map(l => l.id);
          layers.forEach(l => checkSubtreeLocks(l.id));
          const bounds = selectionBounds(resolvedScene(), ids);
          if (!bounds) throw new Error("These objects have no transformable bounds");
          const sx = finite(input.scaleX, "scaleX", 1), sy = finite(input.scaleY, "scaleY", sx);
          if (Math.abs(sx) < .001 || Math.abs(sy) < .001 || Math.abs(sx) > 100 || Math.abs(sy) > 100) throw new Error("Scale magnitude must be .001..100");
          const dx = finite(input.x, "x", 0), dy = finite(input.y, "y", 0), rotation = finite(input.rotation, "rotation", 0);
          if (Math.abs(dx) > 100 || Math.abs(dy) > 100 || Math.abs(rotation) > 36000) throw new Error("Transform exceeds editor bounds");
          S.transformLayers(ids, affine.multiply(affine.translate(dx, dy), affine.around(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2, sx, sy, rotation, S.scene.width / S.scene.height)));
          return success();
        }
        case "fx_set_variable": {
          const old = S.scene.variables?.find(v => v.id === input.id);
          if (input.id && !old) throw new Error("Unknown variable id; omit id to create");
          const type = old?.type ?? input.type as FxVariable["type"];
          const value = variableValue(type, input.value);
          const name = text(input.name, "name", old?.name);
          if (old && input.type !== undefined && input.type !== old.type) throw new Error("Variable type cannot change while linked");
          if (!old && (S.scene.variables?.length ?? 0) >= 128) throw new Error("Variable limit reached");
          const id = old?.id ?? ulid();
          if (old) { if (name !== old.name) S.setVariables(S.scene.variables!.map(v => v.id === id ? { ...v, name } : v)); S.setVariableValue(id, value); }
          else S.setVariables([...(S.scene.variables ?? []), { id, name, type, value }]);
          return success({ variableId: id, value });
        }
        case "fx_link_variable": {
          const layer = resolvedLayer(input.layerId), p = fxLayerEffect(layer)?.params.find(p => p.key === input.param && !p.hidden);
          if (!p) throw new Error("Unknown or hidden control");
          if (input.variableId !== null) {
            const variable = S.scene.variables?.find(v => v.id === input.variableId);
            const compatible = variable && p.type === variable.type;
            if (!compatible) throw new Error("Unknown variable or incompatible control type");
            typedValue(p, variable.value);
          }
          S.linkVariable(layer.id, p.key, input.variableId as string | null); return success();
        }
        case "fx_breakpoint": {
          const old = S.scene.breakpoints?.find(b => b.id === input.id);
          if (input.id && !old) throw new Error("Unknown breakpoint id");
          if (input.remove) { if (!old) throw new Error("id required to remove"); S.setBreakpoints(S.scene.breakpoints!.filter(b => b.id !== old.id)); if (S.editBreakpointId === old.id) S.setEditBreakpoint(null); return success(); }
          const name = text(input.name, "name", old?.name);
          const maxWidth = Math.max(1, Math.min(16384, finite(input.maxWidth, "maxWidth", old?.maxWidth)));
          if (!old && (S.scene.breakpoints?.length ?? 0) >= 12) throw new Error("Breakpoint limit reached");
          const id = old?.id ?? ulid(), next = { ...old, id, name, maxWidth, layers: old?.layers ?? {} };
          S.setBreakpoints(old ? S.scene.breakpoints!.map(b => b.id === id ? next : b) : [...S.scene.breakpoints ?? [], next]);
          return success({ breakpointId: id });
        }
        case "fx_variation": {
          if (input.action === "capture") {
            if ((S.scene.variations?.length ?? 0) >= 24) throw new Error("Variation limit reached; remove an unwanted variation before capturing another");
            S.captureVariation(text(input.name, "name")); return success({ variationId: store.getState().activeVariationId });
          }
          const variation = S.scene.variations?.find(v => v.id === input.id);
          if (!variation) throw new Error("Unknown variation id");
          if (input.action === "apply") { if (S.scene.layers.some(l => layerLocked(S.scene.layers, l.id))) throw new Error("Cannot apply a variation over locked layers"); S.applyVariation(variation.id); }
          else if (input.action === "remove") S.removeVariation(variation.id);
          else throw new Error("action must be capture, apply or remove");
          return success();
        }
        case "fx_edit_context": {
          if (input.breakpointId !== undefined && input.breakpointId !== null && !S.scene.breakpoints?.some(b => b.id === input.breakpointId)) throw new Error("Unknown breakpoint id");
          if (input.variationId !== undefined && input.variationId !== null && !S.scene.variations?.some(v => v.id === input.variationId)) throw new Error("Unknown variation id");
          if (input.previewWidth !== undefined && input.previewWidth !== null) finite(input.previewWidth, "previewWidth");
          if ("breakpointId" in input) S.setEditBreakpoint(input.breakpointId as string | null);
          if ("variationId" in input) S.setActiveVariation(input.variationId as string | null);
          if ("previewWidth" in input) S.setPreviewWidth(input.previewWidth as number | null);
          return success({ context: contextKey() });
        }
        case "fx_set_scene": {
          const patch: Partial<FxScene> = {};
          if (input.background !== undefined) { if (typeof input.background !== "string" || !fxRuntime.rgba(input.background)) throw new Error("Invalid background color"); patch.background = input.background; }
          if (input.duration !== undefined) patch.duration = Math.min(120, Math.max(.5, finite(input.duration, "duration")));
          for (const key of ["width", "height"] as const) if (input[key] !== undefined) patch[key] = Math.min(4096, Math.max(16, Math.round(finite(input[key], key))));
          if (input.dpi !== undefined) { if (!["auto", .5, 1, 2].includes(input.dpi as never)) throw new Error("Invalid dpi"); patch.dpi = input.dpi as FxScene["dpi"]; }
          if (input.fps !== undefined) { if (![0, 30, 60].includes(input.fps as never)) throw new Error("Invalid fps"); patch.fps = input.fps as FxScene["fps"]; }
          S.patchScene(patch); return success();
        }
        case "fx_commit_preview": {
          const id = String(input.previewId), preview = previews.get(id);
          if (!preview || Date.now() - preview.created > 600_000) throw new Error("Preview expired; render a fresh preview");
          if (preview.base !== S.scene || preview.context !== contextKey()) throw new Error("Scene/context changed after preview; render again before committing");
          const existing = S.scene.layers.find(l => l.id === preview.layer.id);
          if (existing) layerById(existing.id);
          else if (S.scene.layers.length >= 256) throw new Error("Scene layer limit reached");
          if (input.saveAs !== undefined && !allowLibraryWrites) throw new Error("This task can edit its scene. Save reusable effects from the FX editor.");
          const library = input.saveAs === undefined ? undefined : saveCustomEffect(text(input.saveAs, "saveAs").trim(), preview.layer.params).effect;
          S.putCustomLayer(preview.layer);
          previews.delete(id);
          return success({ layerId: preview.layer.id, previewId: id, libraryId: library?.id, libraryName: library?.name });
        }
        case "fx_preview": throw new Error("Use the asynchronous preview executor");
        default: throw new Error(`unknown tool ${name}`);
      }
    } catch (e) { return failure(e); }
    finally { if (!read) S.endGesture(); }
  }

  async function executeFxToolAsync(name: string, input: Record<string, unknown>, assertActive: () => void = () => {}): Promise<string> {
    assertActive();
    if (name !== "fx_preview") return executeFxTool(name, input);
    try {
      const base = store.getState().scene, context = contextKey(), epoch = previewEpoch;
      const existing = input.layerId ? layerById(input.layerId) : undefined;
      if (input.shader !== undefined && input.libraryId !== undefined) throw new Error("Supply either shader or libraryId");
      const hasCandidate = input.shader !== undefined || input.libraryId !== undefined;
      if (existing && !hasCandidate) throw new Error("layerId is only used when replacing a custom shader");
      const layer = hasCandidate ? shaderLayer(input.shader, existing, input.libraryId) : undefined;
      const authored = layer ? {
        ...base, layers: existing ? base.layers.map(l => l.id === existing.id ? layer : l) : [...base.layers, layer],
      } : base;
      const { previewWidth, activeVariationId } = store.getState();
      const candidate = fxRuntime.resolve(authored, previewWidth ?? authored.width, activeVariationId ?? undefined);
      if (candidate.layers.length > 256) throw new Error("Scene layer limit reached");
      const time = Math.max(0, Math.min(candidate.duration, finite(input.time, "time", Math.min(1.5, candidate.duration))));
      const width = Math.max(64, Math.min(1024, Math.round(finite(input.width, "width", 768))));
      const ratio = Math.min(width / candidate.width, 1024 / candidate.height);
      const mouseX = Math.min(1, Math.max(0, finite(input.mouseX, "mouseX", .5))), mouseY = Math.min(1, Math.max(0, finite(input.mouseY, "mouseY", .5)));
      const hover = Math.min(1, Math.max(0, finite(input.hover, "hover", 0))), scroll = Math.min(1, Math.max(0, finite(input.scroll, "scroll", 0)));
      const { renderFxSnapshot } = await import("./fxExport");
      assertActive();
      const blob = await renderFxSnapshot(candidate, time, Math.max(1, Math.round(candidate.width * ratio)), Math.max(1, Math.round(candidate.height * ratio)), { mouseX, mouseY, hover, scroll, warmupFrames: 24, resolved: true });
      assertActive();
      if (!blob) throw new Error("WebGL2 preview renderer unavailable");
      if (blob.size > 2_000_000) throw new Error("Preview exceeds image limit; try a smaller width");
      const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1]!); reader.onerror = () => reject(new Error("Preview image encoding failed")); reader.readAsDataURL(blob); });
      assertActive();
      if (epoch !== previewEpoch || base !== store.getState().scene || context !== contextKey()) throw new Error("Scene/context changed or request cancelled during preview; render again");
      const previewId = ulid();
      if (layer) { while (previews.size >= 4) previews.delete(previews.keys().next().value!); previews.set(previewId, { base, context, layer, created: Date.now() }); }
      return success({ previewId, committable: !!layer, time, input: { mouseX, mouseY, hover, scroll }, note: "Static sample with 24 warmup frames; inspect motion in the live editor. This has not changed the document.", image: { mimeType: "image/png", data } });
    } catch (e) { return failure(e); }
  }

  return { executeFxTool, executeFxToolAsync, fxSceneSummary, clearFxPreviews };
}

export const { executeFxTool, executeFxToolAsync, fxSceneSummary, clearFxPreviews } = createFxToolExecutor(useFxStore);
