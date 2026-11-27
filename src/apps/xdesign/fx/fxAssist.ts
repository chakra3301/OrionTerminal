import { checkFxCapabilities } from "./fxCapabilities";
/**
 * FX Assist — an agent that BUILDS effects, not just talks about them.
 * Claude gets a toolbox over the live FX scene (add/patch/remove layers,
 * set params, bindings, keyframes, write custom GLSL) and loops until done.
 * Custom shaders are compiled on arrival; compile errors go back as tool
 * results so the model fixes its own GLSL. Streams through the existing
 * `messages_chat_run` command — no new backend surface.
 */

import { create } from "zustand";
import { ulid } from "ulid";
import { runAgentTurn } from "@/features/agents/agentTurn";
import type { RuntimeMsg } from "@/features/agents/dispatchSend";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { beginXDesignActivity, runXDesignUiAction } from "../runtimeActivity";
import { log } from "@/lib/log";
import { serialQueue } from "@/lib/serialQueue";
import { getOrionRunCheckpoint, type OrionRunCheckpoint } from "@/lib/db";
import { ipc } from "@/lib/ipc";
import { sha256 } from "@/features/repoAnalysis/sourceText";
import { FX_LIBRARY_EFFECTS } from "./fxRegistry";
import { FX_TOOLS } from "./fxAgentTools";
import { clearFxPreviews, executeFxToolAsync, fxSceneSummary } from "./fxAgentActions";
import { bindFxTaskRun } from "./fxTaskRuns";
import { useFxStore } from "./fxStore";
import { appendAssistItem, forkFxChat, FX_PROMPT_LIMIT, fxSceneThread, listFxChatBranches, loadFxThread, saveFxThread,
  type AssistItem, type FxChatBranch, type FxThreadKey } from "./fxAssistThread";
export { FX_TOOLS } from "./fxAgentTools";
export { executeFxTool, executeFxToolAsync } from "./fxAgentActions";

export function fxAssistSystem(scene: ReturnType<typeof fxSceneSummary> | null = fxSceneSummary(), scope = "the open FX project"): string {
  return `You are the FX specialist in Orion Studio's XDesign. Build editable scenes with the editor tools. Rosie is the studio orchestrator; this conversation is scoped to ${scope}. You do not have unlimited memory or access to apps without their tools.

Registry (discover exact controls with orion_fx_describe_effect):
${FX_LIBRARY_EFFECTS.map(s => `- ${s.id} (${s.category}) — ${s.label}`).join("\n")}

Workflow:
1. Call orion_fx_get_scene before editing. Read selection, existing layers, variables, events and current breakpoint/variation. Preserve work outside the request; never clear/rebuild a scene unless asked.
2. Choose a coherent composition from the brief: hierarchy, palette, contrast, typography, motion and negative space. Do not default to neon, random effects, rainbow gradients, excessive bloom or generic decoration. Add pointer/audio response only when it serves the request. Never invent asset paths or pretend to generate images without a real generation tool.
3. Discover effects and their exact typed control schemas. Existing layers may use older versions/custom controls: describe by layerId. Compose sources/generators below stack effects, or target an effect to one object. Render order is bottom-to-top. One successful tool edit is one undo step. Locked objects stay locked.
4. Responsive breakpoints and PNG previews are available in this tool set: use fx_breakpoint, fx_edit_context and fx_preview. Do not report them as unavailable without a specific tool error. Use group/transform/reparent for layout; bindings for continuous input; event clips for hover/click/appear/scroll/mouse motion, repeats and typed channels; numeric timeline keys for loops. Use scene variables for a shared palette and responsive breakpoints/variations for adaptations. Capture a variation before a substantial alternative; restore the user's edit context afterwards.
5. For custom GLSL: call orion_fx_preview with a shader candidate, inspect its returned image, refine, then orion_fx_commit_preview. It compiles and renders offscreen before changing the document. Controls stay editable as u_<key> uniforms. Stale previews must be rendered again. Use a single glsl body or up to eight named passes with independent resolution, optional vertex source and per-pass previous-frame feedback. Use uTex for the previous pass, uSrc for the custom layer’s optional source texture and uHistory when previousFrame is enabled. Shader definitions are authored in base context. If requested, commit with saveAs to create a reusable effect; discover it with list_effects and preview it later by libraryId. Shader body defines vec4 fxMain(vec2 uv), without #version/precision/uniform/main declarations. Available: uTex, uTime, uMouse (normalized), uMouseSpeed, uAudio, uResolution, u_a..u_d, u_colorA/B, fxHash21/fxNoise2/fxFbm/fxSimplex/fxFbmS/fxRidge/fxRotate2. Texture UVs point up; object transforms use top-down scene coordinates.
6. Preview registry compositions too. Sample more than one time or input position for interaction. A PNG is a static sample, not proof of fluid motion. If your connector cannot see images, say that; do not claim visual verification. Tool errors are failures to fix, not completed work. Stop when the brief is satisfied; report what changed, what to try, and any unverified behavior in 1–3 sentences.${scene ? `\n\nScene at start of this turn (live tools remain the authority):\n${JSON.stringify(scene)}` : ""}`;
}

export function toolLabel(name: string, input: Record<string, unknown>): string {
  const labels: Record<string, string> = {
    fx_get_scene: "Read scene", fx_list_effects: "Discover effects", fx_describe_effect: "Read controls",
    fx_add_layer: `Add ${String(input.effectId ?? "layer")}`, fx_add_custom_shader: "Compile shader",
    fx_set_params: "Tune controls", fx_patch_layer: "Adjust layer", fx_set_binding: "Bind input",
    fx_add_keyframe: "Add keyframe", fx_remove_keyframe: "Remove keyframe", fx_set_events: "Edit event clips",
    fx_duplicate_layer: "Duplicate layer", fx_remove_layer: "Remove layer", fx_move_layer: "Reorder layer",
    fx_reorder_layer: "Place layer", fx_group_layers: "Group layers", fx_reparent_layer: "Move into group",
    fx_transform_layers: "Transform objects", fx_set_variable: "Set variable", fx_link_variable: "Link variable",
    fx_breakpoint: "Edit breakpoint", fx_variation: "Edit variation", fx_edit_context: "Choose edit context",
    fx_set_scene: "Scene settings", fx_preview: "Render preview", fx_commit_preview: "Commit preview",
  };
  return labels[name] ?? name;
}

function toolReceipt(name: string, input: Record<string, unknown>, result: Record<string, unknown>, changed = false): AssistItem {
  let label = toolLabel(name, input);
  if (result.ok && name === "fx_preview" && typeof result.time === "number") label += ` · ${result.time.toFixed(2)} s`;
  if (result.ok && name === "fx_commit_preview" && typeof result.libraryName === "string") label += ` · saved ${result.libraryName}`;
  const effect = result.ok === false ? undefined : changed ? "edit" : name === "fx_preview" ? "preview" : undefined;
  return { kind: "tool", label, ok: result.ok !== false, effect };
}

function summarizeFxResult(items: AssistItem[], turnId: string, recovered = false) {
  const promptIndex = items.findIndex(item => item.kind === "user" && item.id === turnId);
  if (promptIndex < 0) return undefined;
  const receipts = items.slice(promptIndex + 1).filter(item => item.kind === "tool");
  const edits = receipts.filter(item => item.effect === "edit").length;
  const previews = receipts.filter(item => item.effect === "preview").length;
  // Older threads lack saved change counts.
  if (recovered && !edits && !previews) return undefined;
  return [
    edits ? `${edits} FX edit${edits === 1 ? "" : "s"} applied and saved.` : "No FX scene changes were saved.",
    previews ? `Rendered ${previews === 1 ? "a preview" : `${previews} previews`}.` : "",
    receipts.some(item => !item.ok) ? "Some tool steps failed. See the tool results above." : "",
  ].filter(Boolean).join(" ");
}

// ── Agent loop + panel store ───────────────────────────────────────────────

let activeRequest: AbortController | null = null;
type FxBuildActivity = {
  scene: FxThreadKey;
  label: string;
  layerIds: string[];
  setting?: string;
  draft?: string;
  stamp: number;
};

function toolBuildActivity(scene: FxThreadKey, name: string, input: Record<string, unknown>, stamp: number): FxBuildActivity {
  const layerIds = typeof input.layerId === "string" ? [input.layerId]
    : Array.isArray(input.layerIds) ? input.layerIds.filter((id): id is string => typeof id === "string").slice(0, 32) : [];
  const setting = input.params && typeof input.params === "object" ? Object.entries(input.params).find(
    ([, value]) => typeof value === "number" || typeof value === "boolean" || (typeof value === "string" && value.startsWith("#"))
  ) : undefined;
  return { scene, label: toolLabel(name, input), layerIds, setting: setting?.join(" "), stamp };
}

type FxAssistState = {
  open: boolean;
  busy: boolean;
  scope: FxThreadKey | null;
  branchId: string | undefined;
  branches: FxChatBranch[];
  branching: boolean;
  loading: boolean;
  error: "load" | "save" | null;
  lastTurnFailed: boolean;
  fabricating: boolean;
  canResume: boolean;
  items: AssistItem[];
  streaming: string;
  build: FxBuildActivity | null;
  steeringReady: boolean;
  queuedSteering: string | null;
  unsentSteering: string | null;
  setOpen: (open: boolean) => void;
  selectThread: (projectId: string | null, boardId?: string) => void;
  openBranch: (branchId?: string) => void;
  forkFrom: (index: number) => Promise<void>;
  retry: () => void;
  send: (prompt: string) => Promise<boolean>;
  resumeSaved: () => Promise<boolean>;
  steer: (text: string) => Promise<boolean>;
  takeUnsentSteering: () => string | null;
  cancel: () => void;
  clear: () => void;
  recordTool: (name: string, input: Record<string, unknown>, result: Record<string, unknown>) => void;
};

export const useFxAssist = create<FxAssistState>((set, get) => {
  let loaded: Promise<void> = Promise.resolve();
  let scopeRevision = 0;
  let saveRevision = 0;
  let toolInFlight: string | undefined;
  let runId: string | undefined;
  let resumeConnector: OrionRunCheckpoint["resume_connector"];
  let scene: FxThreadKey | null = null;
  let branchTitle: string | undefined;
  let branchListRevision = 0;
  const refreshBranches = (base: FxThreadKey) => {
    const revision = ++branchListRevision;
    void listFxChatBranches(base).then(branches => {
      if (scene === base && revision === branchListRevision) set({ branches });
    }).catch(error => log.warn("Could not list FX conversation branches", error));
  };
  const restore = (key: FxThreadKey | null) => {
    const revision = ++scopeRevision;
    toolInFlight = undefined;
    runId = undefined;
    resumeConnector = undefined;
    branchTitle = undefined;
    set({ scope: key, items: [], loading: !!key, error: null, lastTurnFailed: false, canResume: false, busy: false, fabricating: false, streaming: "", build: null,
      steeringReady: false, queuedSteering: null, unsentSteering: null });
    loaded = key ? loadFxThread(key).then(async ({ thread, unsaved }) => {
      const receipt = thread.inProgress && thread.runId ? await getOrionRunCheckpoint(key, "fx") : null;
      if (revision !== scopeRevision) return;
      branchTitle = thread.branchTitle;
      const checkpoint = receipt?.turn_id === thread.runId ? receipt : null;
      if (checkpoint?.state === "completed" && !thread.toolInFlight) {
        const items = checkpoint.answer ? appendAssistItem(thread.items, {
          kind: "assistant", text: checkpoint.answer, id: ulid(), editResult: summarizeFxResult(thread.items, checkpoint.turn_id, true),
        }) : thread.items;
        set({ items, loading: false });
        await persist(false);
        return;
      }
      runId = thread.runId;
      resumeConnector = checkpoint?.resume_connector;
      toolInFlight = thread.toolInFlight || checkpoint?.tool_in_flight || undefined;
      const canResume = !toolInFlight && !!checkpoint?.can_resume;
      const items = thread.inProgress ? appendAssistItem(thread.items, {
        kind: "note", text: toolInFlight
          ? `The previous response was interrupted during ${toolInFlight}. Check its outcome in this scene before continuing.`
          : canResume ? "Continue from the last saved step. Completed edits are in this scene."
            : "The previous response was interrupted. Completed edits are in this scene.",
      }) : thread.items;
      set({ items, loading: false, error: unsaved ? "save" : null, lastTurnFailed: thread.inProgress, canResume });
    }).catch(() => {
      if (revision === scopeRevision) set({ loading: false, error: "load" });
    }) : Promise.resolve();
  };

  const persist = async (inProgress = get().busy): Promise<boolean> => {
    const { scope, items } = get();
    if (!scope) return true;
    const revision = ++saveRevision;
    const binding = scopeRevision;
    try {
      await saveFxThread(scope, items, inProgress || !!toolInFlight || get().canResume, toolInFlight, runId, branchTitle);
      if (binding === scopeRevision && revision === saveRevision) set({ error: null });
      return true;
    } catch {
      if (binding === scopeRevision && revision === saveRevision) set({ error: "save" });
      return false;
    }
  };

  const append = (item: AssistItem) => set(s => ({ items: appendAssistItem(s.items, item) }));

  return {
    open: false,
    busy: false,
    fabricating: false,
    scope: null,
    branchId: undefined,
    branches: [],
    branching: false,
    loading: false,
    error: null,
    lastTurnFailed: false,
    canResume: false,
    items: [],
    streaming: "",
    build: null,
    steeringReady: false,
    queuedSteering: null,
    unsentSteering: null,
    setOpen: (open) => set({ open }),
    selectThread: (projectId, boardId) => {
      const key = projectId ? fxSceneThread(projectId, boardId) : null;
      if (key === scene) return;
      get().cancel();
      activeRequest = null;
      scene = key;
      set({ branchId: undefined, branches: [], branching: false });
      restore(key);
      if (key) refreshBranches(key);
    },
    openBranch: id => {
      const { busy, branchId, branching } = get();
      if (!scene || busy || branching || branchId === id || (id && !/^[0-9A-HJKMNP-TV-Z]{26}$/.test(id))) return;
      set({ branchId: id });
      restore(id ? `${scene}.branch.${id}` : scene);
    },
    forkFrom: async index => {
      const { busy, loading, error, items, branching } = get();
      const reply = items[index];
      if (!scene || busy || loading || error || branching || reply?.kind !== "assistant" || !reply.text.trim()) return;
      const base = scene;
      const revision = scopeRevision;
      set({ branching: true });
      try {
        const branch = await forkFxChat(base, items.slice(0, index + 1)
          .filter(item => item.kind === "user" || item.kind === "assistant" || item.kind === "steering"));
        if (revision !== scopeRevision) return;
        set(s => ({ branches: [...s.branches, branch], branching: false }));
        refreshBranches(base);
        get().openBranch(branch.id);
      } finally {
        if (revision === scopeRevision) set({ branching: false });
      }
    },
    retry: () => {
      if (get().error === "load") restore(get().scope);
      else if (get().error === "save") void persist();
    },
    cancel: () => {
      activeRequest?.abort();
    },
    clear: () => {
      if (get().busy || get().loading || get().branching || get().error === "load") return;
      scopeRevision++;
      toolInFlight = undefined;
      runId = undefined;
      set({ items: [], lastTurnFailed: false, canResume: false });
      void persist(false);
    },
    recordTool: (name, input, result) => {
      const revision = scopeRevision;
      void loaded.then(() => {
        if (revision !== scopeRevision || !get().scope || get().error === "load") return;
        append(toolReceipt(name, input, result));
        void persist();
      });
    },
    send: (prompt) => run(prompt),
    steer: async text => {
      const { scope, steeringReady, queuedSteering } = get();
      const controller = activeRequest;
      if (!scope || !controller || !steeringReady || queuedSteering || !text.trim()) return false;
      set({ queuedSteering: text });
      try {
        await ipc.runtimeSteer(scope, text);
        return true;
      } catch {
        if (activeRequest === controller && get().queuedSteering === text) set({ queuedSteering: null });
        return false;
      }
    },
    takeUnsentSteering: () => {
      const text = get().unsentSteering;
      if (text) set({ unsentSteering: null });
      return text;
    },
    resumeSaved: () => {
      const prompt = get().items.filter(item => item.kind === "user").at(-1);
      return get().canResume && prompt?.kind === "user" && runId ? run(prompt.text, runId) : Promise.resolve(false);
    },
  };

  async function run(prompt: string, resumeTurnId?: string) {
    const revision = scopeRevision;
    await loaded;
    const scope = get().scope;
    const boundScene = scene;
    if (revision !== scopeRevision || !scope || !boundScene || get().busy || get().branching || get().error || !prompt.trim() || prompt.length > FX_PROMPT_LIMIT) return false;
    if (resumeTurnId && (!get().canResume || runId !== resumeTurnId)) return false;
    const controller = new AbortController();
    activeRequest = controller;
    const turnId = resumeTurnId ?? ulid();
    const toolQueue = serialQueue();
    let unbind: (() => void) | undefined;
    let toolSaveError: unknown;
    const endActivity = beginXDesignActivity("fx-assist", "Stop FX Assist before disabling the plugin.");
    const previous = get().items;
    const messages = previous.flatMap<RuntimeMsg>(item => {
      if (item.kind === "steering") return [{ role: "user", content: item.text.slice(0, 4000) }];
      return item.kind === "user" || item.kind === "assistant" ? [{ role: item.kind, content: item.text.slice(0, 4000) }] : [];
    });
    const history = messages.slice(-16);
    history.push({ role: "user", content: prompt });
    const search = new Set(prompt.toLowerCase().match(/[\p{L}\p{N}_-]{4,}/gu) ?? []);
    const earlier = messages.slice(0, -16).map((message, index) => ({
      message, index,
      matches: [...new Set(message.content.toLowerCase().match(/[\p{L}\p{N}_-]{4,}/gu) ?? [])]
        .filter(word => search.has(word)).length,
    })).filter(match => match.matches >= 2).sort((a, b) => b.matches - a.matches || b.index - a.index).slice(0, 3)
      .sort((a, b) => a.index - b.index).map(({ message }) => ({ ...message, content: message.content.slice(0, 1000) }));
    const recentActions = previous.flatMap(item => item.kind === "tool" && item.ok ? [item.label] : []).slice(-12);
    set({ busy: true, streaming: "", lastTurnFailed: false, canResume: false, build: { scene: boundScene, label: "Planning FX…", layerIds: [], stamp: 0 } });
    let buildStep = 0;
    toolInFlight = undefined;
    runId = turnId;
    if (!resumeTurnId) append({ kind: "user", text: prompt, id: turnId });
    let savedReply = false;
    try {
      if (!await persist(true)) {
        if (activeRequest === controller) append({ kind: "note", text: "The conversation needs to be saved before the response can start. Retry the save if prompted, then resend your request." });
        return false;
      }
      controller.signal.throwIfAborted();
      await checkFxCapabilities();
      controller.signal.throwIfAborted();
      const { flushActive, projectKind, useXDProjects } = await import("../projectsStore");
      controller.signal.throwIfAborted();
      const { registry, activeId } = useXDProjects.getState();
      const project = registry.find(project => project.id === activeId);
      const projectName = project?.name ?? "";
      const infinity = project && projectKind(project) === "design" ? await import("../infinity/runtime") : null;
      const boardId = infinity?.currentInfinityFx()?.id;
      if (resumeTurnId && (!activeId || boundScene !== fxSceneThread(activeId, boardId))) {
        throw new Error("Open the original FX scene before resuming this turn.");
      }
      unbind = bindFxTaskRun(scope, (name, input, guard) => toolQueue(async () => {
        const assertActive = () => {
          guard();
          controller.signal.throwIfAborted();
          const projectState = useXDProjects.getState();
          if (activeRequest !== controller || !activeId || projectState.transitioning || projectState.activeId !== activeId ||
            boundScene !== fxSceneThread(activeId, boardId) ||
            (infinity && (!boardId || infinity.currentInfinityFx()?.id !== boardId))) {
            throw new Error("The original FX scene is no longer active.");
          }
          if (toolSaveError) throw toolSaveError;
        };
        return runXDesignUiAction(assertActive, async () => {
          toolInFlight = toolLabel(name, input);
          if (!await persist(true)) {
            toolSaveError = new Error("Save the FX conversation before editing the scene.");
            throw toolSaveError;
          }
          const before = useFxStore.getState().scene;
          const build = toolBuildActivity(boundScene, name, input, ++buildStep);
          const inspection = ["fx_get_scene", "fx_list_effects", "fx_describe_effect"].includes(name);
          set({ build, fabricating: get().fabricating || !inspection });
          try {
            const result = JSON.parse(await executeFxToolAsync(name, input, assertActive)) as Record<string, unknown>;
            if (activeRequest === controller && !controller.signal.aborted) {
              const image = result.image as { data?: unknown; mimeType?: unknown } | undefined;
              const draft = name === "fx_preview" && result.committable && image?.mimeType === "image/png" && typeof image.data === "string"
                ? `data:image/png;base64,${image.data}` : undefined;
              set({ build: {
                ...build,
                label: result.ok === false ? "Reviewing tool result…" : draft ? "Reviewing rendered draft…" : build.label,
                draft,
                layerIds: result.ok === false ? [] : typeof result.layerId === "string" ? [result.layerId] : build.layerIds,
              } });
            }
            const scene = useFxStore.getState().scene;
            if (scene !== before) {
              if (infinity && infinity.currentInfinityFx()?.fx?.scene !== scene && !infinity.syncInfinityFx(scene)) {
                throw new Error("Could not save the edit to the original Infinity board.");
              }
              await flushActive();
            }
            if (activeRequest !== controller) throw new Error("The FX conversation changed during the edit.");
            const priorItems = get().items;
            const label = toolInFlight;
            append(toolReceipt(name, input, result, scene !== before));
            toolInFlight = undefined;
            if (!await persist(true)) {
              toolInFlight = label;
              set({ items: priorItems });
              throw new Error("Could not save the FX tool result. Check the scene before continuing.");
            }
            return result;
          } catch (error) {
            toolSaveError = error;
            throw new Error("The FX tool outcome could not be confirmed on disk.");
          }
        });
      }));
      const text = await runAgentTurn({
        chatId: scope,
        value: useModelPrefs.getState().modelFor("fx"),
        prompt: `Scene at the start of this turn (live tools remain the authority):\n${JSON.stringify(fxSceneSummary())}`
          + (recentActions.length ? `\nRecent actions in this conversation: ${recentActions.join(", ")}.` : "")
          + (earlier.length ? `\nEarlier transcript excerpts for reference only: ${JSON.stringify(earlier)}` : "")
          + `\n\nUser request:\n${prompt}`,
        history,
        memory: { app: "xdesign", text: `${projectName}\n${prompt}` },
        learnFrom: prompt,
        checkpoint: async () => turnId,
        recoveryScope: scope,
        extra: {
          systemAppend: fxAssistSystem(null),
          toolScope: FX_TOOLS.map(t => `mcp__orion__orion_${t.name}`),
        },
      }, {
        signal: controller.signal,
        timeoutMs: 600_000,
        requireResult: true,
        resumeTurnId,
        resumeConnector: resumeTurnId ? resumeConnector : undefined,
        onText: (streaming) => { if (activeRequest === controller) set({ streaming }); },
        onSteeringReady: () => { if (activeRequest === controller) set({ steeringReady: true }); },
        onSteered: (text) => {
          if (activeRequest !== controller) return;
          append({ kind: "steering", text });
          set({ queuedSteering: null });
          void persist(true);
        },
      });
      await toolQueue(async () => {});
      if (toolSaveError) throw toolSaveError;
      if (activeRequest === controller && text) {
        const sceneRevision = await sha256(JSON.stringify(useFxStore.getState().scene));
        if (activeRequest !== controller || revision !== scopeRevision) return false;
        const items = get().items;
        const editResult = summarizeFxResult(items, turnId);
        set({ items: appendAssistItem(items, { kind: "assistant", text, id: ulid(), sceneRevision, editResult }), streaming: "" });
        savedReply = true;
      }
      runId = undefined;
    } catch (e) {
      if (activeRequest !== controller) return false;
      if (!controller.signal.aborted) log.error("fx assist", e);
      const receipt = await getOrionRunCheckpoint(scope, "fx").catch(() => null);
      if (activeRequest !== controller) return false;
      const checkpoint = receipt?.turn_id === turnId ? receipt : null;
      resumeConnector = checkpoint?.resume_connector;
      toolInFlight ||= checkpoint?.tool_in_flight || undefined;
      set({ lastTurnFailed: true, canResume: !toolInFlight && !!checkpoint?.can_resume });
      append({ kind: "note", text: controller.signal.aborted ? "Response stopped." : `⚠ ${String(e)}`,
        editResult: toolInFlight ? undefined : summarizeFxResult(get().items, turnId, true) });
    } finally {
      unbind?.();
      await toolQueue(async () => {});
      if (activeRequest === controller) {
        clearFxPreviews();
        const saved = await persist(false);
        if (!saved) savedReply = false;
        if (activeRequest === controller) {
          activeRequest = null;
          set({ busy: false, fabricating: false, streaming: "", build: null, steeringReady: false, unsentSteering: get().queuedSteering, queuedSteering: null });
        }
      }
      endActivity();
    }
    return savedReply && revision === scopeRevision;
  }
});
