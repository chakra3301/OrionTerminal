import { FX_BLEND_MODES, FX_BIND_SOURCES, FX_EVENT_EASES } from "./fxModel";

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const str = { type: "string" };
const num = { type: "number" };
const nullableId = { type: ["string", "null"] };
const ids = { type: "array", items: str, minItems: 1, maxItems: 256 };
const params = { type: "object", description: "Exact control keys and typed values from describe_effect. Numbers clamp to the editor range." };
const fragment = { ...str, description: "GLSL ES 3.00 body defining vec4 fxMain(vec2 uv); no #version, precision, uniforms or main. uTime, uMouse, uResolution, uTex, uSrc, uHistory and fxNoise2/fxFbm/fxSimplex/fxRotate2 are available." };
const shader = obj({
  name: str,
  glsl: fragment,
  passes: { type: "array", minItems: 1, maxItems: 8, description: "Passes in render order. Supply either passes or glsl.", items: obj({
    name: str,
    glsl: fragment,
    vertex: { ...str, description: "Optional full GLSL ES 3.00 vertex shader with location 0 vec2 aPos and out vec2 vUv." },
    resolution: { type: "number", enum: [0.25, 0.5, 0.75, 1] },
    previousFrame: { type: "boolean", description: "Store this pass's previous output in uHistory." },
  }, ["name", "glsl"]) },
  controls: { type: "array", maxItems: 24, items: { type: "object" }, description: "Optional editable FxParamSpec controls: key, label, type (number/color/boolean/vector/select/gradient), default, min/max/step or options. Shader uniforms use u_<key>." },
  params,
}, ["name"]);
const event = obj({ id: str, name: str, trigger: { type: "string", enum: ["time", "appear", "hover", "scroll", "mouseX", "mouseY", "click"] }, start: num, duration: num, delay: num, repeat: { ...num, description: "-1 loops indefinitely" }, alternate: { type: "boolean" }, reverse: { type: "boolean" }, disabled: { type: "boolean" }, smoothing: num, ease: { type: "string", enum: [...FX_EVENT_EASES] }, channels: { type: "array", minItems: 1, maxItems: 64, items: obj({ key: str, from: {}, to: {}, mode: { type: "string", enum: ["replace", "add"] } }, ["key", "from", "to"]) } }, ["name", "trigger", "start", "duration", "channels"]);

export const FX_TOOLS = [
  { name: "fx_get_scene", description: "Read authored and resolved scene, selection, edit context, layer IDs, controls, bindings, events, variables and variations. Large media strings are summarized; use describe_effect for schemas.", input_schema: obj({}) },
  { name: "fx_list_effects", description: "Discover available effects by name/description or category. Returns registry IDs and saved reusable shaders with libraryId.", input_schema: obj({ query: str, category: { type: "string", enum: ["source", "generator", "effect"] } }) },
  { name: "fx_describe_effect", description: "Read exact typed controls, defaults, limits and options. Supply effectId for a new layer or layerId for its current version/custom controls. Set pass to a 1-based index to read that custom pass’s full GLSL.", input_schema: obj({ effectId: str, layerId: str, pass: { type: "integer", minimum: 1, maximum: 8 } }) },
  { name: "fx_add_layer", description: "Add an editable registry layer at the top. Render order is bottom→top. targetLayerId scopes an effect to one source/generator.", input_schema: obj({ effectId: str, name: str, params, blend: { type: "string", enum: [...FX_BLEND_MODES] }, opacity: num, targetLayerId: nullableId }, ["effectId"]) },
  { name: "fx_add_custom_shader", description: "Compile and add a custom shader. Prefer preview then commit_preview so you can inspect it before editing the document.", input_schema: shader },
  { name: "fx_set_params", description: "Set typed controls atomically. Shader code/config changes require preview and commit_preview. Respects the current breakpoint/variation.", input_schema: obj({ layerId: str, params }, ["layerId", "params"]) },
  { name: "fx_patch_layer", description: "Adjust layer metadata in one undo step; null clears a mask/target. Masks must be source layers. Locked layers must be unlocked by the user.", input_schema: obj({ layerId: str, name: str, opacity: num, blend: { type: "string", enum: [...FX_BLEND_MODES] }, hidden: { type: "boolean" }, maskLayerId: nullableId, maskInvert: { type: "boolean" }, targetLayerId: nullableId }, ["layerId"]) },
  { name: "fx_set_binding", description: "Bind a numeric control to live input. Amount -1..1, smooth 0..1. source:null removes it.", input_schema: obj({ layerId: str, param: str, source: { type: ["string", "null"], enum: [...FX_BIND_SOURCES, null] }, amount: num, smooth: num }, ["layerId", "param", "source"]) },
  { name: "fx_add_keyframe", description: "Insert/replace a numeric timeline key. t:0..1 across the loop. v clamps to the control range.", input_schema: obj({ layerId: str, param: str, t: num, v: num, ease: { type: "string", enum: ["linear", "inOut", "hold"] } }, ["layerId", "param", "t", "v"]) },
  { name: "fx_remove_keyframe", description: "Remove a timeline key by index, or index:-1 to clear this control's keys.", input_schema: obj({ layerId: str, param: str, index: { type: "integer", minimum: -1 } }, ["layerId", "param", "index"]) },
  { name: "fx_set_events", description: "Replace this layer's event clips (read existing events first). Supports hover/click/appear/time, scroll and cursor, typed channels and $opacity. Seconds for time/appear/hover/click; 0..1 for scroll/mouseX/mouseY. Empty array clears.", input_schema: obj({ layerId: str, events: { type: "array", maxItems: 128, items: event } }, ["layerId", "events"]) },
  { name: "fx_duplicate_layer", description: "Duplicate an editable layer/group, including children and event clips.", input_schema: obj({ layerId: str }, ["layerId"]) },
  { name: "fx_remove_layer", description: "Delete a layer and its dependent subtree. Read the scene first.", input_schema: obj({ layerId: str }, ["layerId"]) },
  { name: "fx_move_layer", description: "Move one sibling position up/toward top or down/toward bottom.", input_schema: obj({ layerId: str, direction: { type: "string", enum: ["up", "down"] } }, ["layerId", "direction"]) },
  { name: "fx_reorder_layer", description: "Place a layer before/above or after/below a sibling in the visible layer list. Different groups require reparent_layer first.", input_schema: obj({ layerId: str, targetId: str, position: { type: "string", enum: ["before", "after"] } }, ["layerId", "targetId", "position"]) },
  { name: "fx_group_layers", description: "Group unlocked source/generator layers sharing a parent; returns group ID. Use ungroupId instead to dissolve a group while preserving placements.", input_schema: obj({ layerIds: ids, ungroupId: str, name: str }) },
  { name: "fx_reparent_layer", description: "Move a layer into a group, or parentId:null to the root, preserving its world placement.", input_schema: obj({ layerId: str, parentId: nullableId }, ["layerId", "parentId"]) },
  { name: "fx_transform_layers", description: "Translate, rotate and scale source/generator objects as a selection. x/y are normalized scene deltas (y increases down); rotation in degrees, scale factors around the selection center.", input_schema: obj({ layerIds: ids, x: num, y: num, rotation: num, scaleX: num, scaleY: num }, ["layerIds"]) },
  { name: "fx_set_variable", description: "Create/update a reusable scene variable (id optional on create). value is typed; context overrides apply on update. Use link_variable to drive controls.", input_schema: obj({ id: str, name: str, type: { type: "string", enum: ["number", "color", "text", "vector", "gradient", "image", "video"] }, value: {} }, ["value"]) },
  { name: "fx_link_variable", description: "Link a compatible scene variable to a layer control, or variableId:null to unlink.", input_schema: obj({ layerId: str, param: str, variableId: nullableId }, ["layerId", "param", "variableId"]) },
  { name: "fx_breakpoint", description: "Create/update a responsive breakpoint (id optional); then use edit_context and normal editing tools to author overrides. remove:true deletes it.", input_schema: obj({ id: str, name: str, maxWidth: num, remove: { type: "boolean" } }) },
  { name: "fx_variation", description: "Capture a named scene variation, apply a variation to the base, or remove one. Use edit_context to edit a variation without applying it.", input_schema: obj({ action: { type: "string", enum: ["capture", "apply", "remove"] }, name: str, id: str }, ["action"]) },
  { name: "fx_edit_context", description: "Choose breakpoint/variation for subsequent edits and previews. Null selects base. Always restore the user's context when finished. previewWidth changes only the viewport.", input_schema: obj({ breakpointId: nullableId, variationId: nullableId, previewWidth: { type: ["number", "null"] } }) },
  { name: "fx_set_scene", description: "Set scene size, background, loop duration and quality.", input_schema: obj({ background: str, duration: num, width: num, height: num, dpi: { enum: ["auto", 0.5, 1, 2] }, fps: { enum: [0, 30, 60] } }) },
  { name: "fx_preview", description: "Render a PNG without editing the document. Use shader to write a custom candidate or libraryId to reuse a saved shader. Optional layerId replaces an existing custom layer. Inspect image then commit_preview. Shader edits require base context. Returns previewId and real image content on vision-capable connectors. time seconds and mouse/hover/scroll simulate interaction. A static sample does not prove animation quality.", input_schema: obj({ shader, libraryId: str, layerId: str, time: num, mouseX: num, mouseY: num, hover: num, scroll: num, width: num }) },
  { name: "fx_commit_preview", description: "Commit a successfully rendered custom-shader candidate as an editable layer in one undo step. Optional saveAs names a reusable copy in the shader library. Rejects stale previews after any scene/context change. Preview IDs expire on cancel, clear, project change and after ten minutes.", input_schema: obj({ previewId: str, saveAs: str }, ["previewId"]) },
];
