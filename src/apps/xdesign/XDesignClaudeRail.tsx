import { pencilCanvasSnapshot } from "./pencil/legacyCommands";
import { convertFileSrc } from "@tauri-apps/api/core";
import { exportPencil, placePencilAsset, usePencilWorkspace } from "./pencil/runtime";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Sparkles, GripHorizontal, X, Minimize2, Maximize2 } from "lucide-react";
import { ulid } from "ulid";
import { ClaudeChat, type ClaudeChatMessage } from "@/components/ClaudeChat";
import { useAppChat, registerStream, forgetStream } from "@/store/appChatStore";
import { forkAppChat, persistAppChat, persistAppTurn, persistCurrentAppChat, refreshAppRun, resumeAppTurn, steerAppTurn } from "@/features/agents/appChatSessions";
import { useDraggable } from "@/shell/useDraggable";
import { WindowOcclusionContext } from "@/shell/WindowOcclusionContext";
import { useAssistantDrag } from "@/lib/useAssistantDrag";
import { useXDesign } from "@/apps/xdesign/store";
import { scheduleReindex } from "@/lib/embeddingIndexer";
import { ipc } from "@/lib/ipc";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { useProvidersStore } from "@/store/providersStore";
import { useAssetsStore } from "@/store/assetsStore";
import { useToasts } from "@/store/toastStore";
import {
  hasPotentialImageProvider,
  resolveImageModelForProvider,
  getImageModelOverride,
  defaultSize,
  sizeAspect,
  styleImagePrompt,
} from "@/apps/xdesign/imageGen";
import { resolveImageProvider } from "@/apps/xdesign/imageProviderRuntime";
import {
  hasImageSlots,
  extractImageRequests,
  inlineGeneratedImages,
} from "@/apps/xdesign/imageSlots";
import { designTurnModel } from "@/apps/xdesign/designModel";
import { blueprintForLenses, buildBlueprintPrompt, BLUEPRINTS } from "@/apps/xdesign/htmlBlueprints";
import {
  inspectArtifact,
  summarizeIssues,
  buildRepairPrompt,
} from "@/apps/xdesign/artifactGuard";
import { dispatchSend, dispatchCancel, toRuntimeHistory, selectionSupportsImages } from "@/features/agents/dispatchSend";
import { log } from "@/lib/log";
import { COMPOSER_PROMPT, composerVariationsPrompt } from "@/apps/xdesign/claude";
import { useAppConfig, resolveConfig, appFirstTurnPreamble, appAllowedTools } from "@/store/appConfigStore";
import { composeCraftBrief, lensesForBrief } from "@/apps/xdesign/designKnowledge";
import {
  extractHtmlArtifact,
  stripHtmlArtifact,
  buildWebpagePrompt,
  buildDeckPrompt,
  buildMotionPrompt,
  buildRefinePrompt,
  buildElementRefinePrompt,
} from "@/apps/xdesign/htmlArtifact";
import { useHtmlArtifact } from "@/apps/xdesign/htmlArtifactStore";
import { useRailIntent } from "@/apps/xdesign/railIntentStore";
import { MenuButton } from "./EditorMenus";
import { routeDesignPrompt, type GenerationMode, type PartnerContext } from "./designPartnerRouting";
import { addInfinityFx, editInfinityHere, saveInfinityArtifact, useInfinity } from "./infinity/runtime";
import { artifactKind } from "./infinity/model";
import { flushActive, useXDProjects } from "./projectsStore";
import { useFxAssist } from "./fx/fxAssist";
import {
  extractSvg,
  stripSvg,
  svgToDataUrl,
  illustrationBox,
  buildIllustrationPrompt,
} from "@/apps/xdesign/svgIllustration";
import { useDesignSystems } from "@/store/designSystemStore";
import {
  designSystemToPrompt,
  parseDesignSystemReply,
  stripDesignSystemReply,
  buildCritiquePrompt,
  buildApplyBrandPrompt,
  EXTRACT_SYSTEM_PROMPT,
} from "@/apps/xdesign/designSystem";
import { toast } from "@/store/toastStore";
import {
  parseCanvasCommands,
  runCanvasCommands,
  stripCanvasCommands,
} from "@/apps/xdesign/claudeCommands";
import { parseDesignPlans, stripDesignPlan } from "@/apps/xdesign/designPlan";
import { ingestDesignPlans } from "@/apps/xdesign/ingestDesignPlan";
import { prepareDesignPlanMedia } from "./designPlanMedia";
import { useBuildPreview, watchDesignEdits } from "./buildPreviewStore";
import { computeExportBounds, renderPngBytes } from "@/apps/xdesign/exportXD";
import { trackXDesignActivity, xdesignProjectChangeReason } from "@/apps/xdesign/runtimeActivity";
import { bindDesignPartnerRun, designPartnerCanvas, type DesignEditEvent } from "./designPartnerRecovery";
import { capturePhotoPartnerSnapshot, photoPartnerContext, photoPartnerInstructions, photoPartnerMatchesDocument, readPhotoEdit, readPhotoPlan, requirePhotoPartnerContext, stripPhotoEdit, summarizePhotoEdit } from "./photo/designPartnerPhoto";
import { PhotoPlanRejected, runPhotoCommand, runPhotoPlan, usePhotoWorkspace } from "./photo/runtime";
import type { MenuEntry } from "./menuModel";
import {
  claimGenerationApplication,
  completedGeneration,
  decodeGenerationTarget,
  finishGenerationApplication,
  generationApplication,
  generationHtmlDigest,
  rejectPhotoGenerationApplication,
  type GenerationApplication,
  type GenerationTarget,
} from "./designGenerationRecovery";
import "./designPartner.css";

// With the vision loop attaching a render every turn, Claude can SEE all the
// layers — but it still needs each layer's id to target it for update/delete,
// so we list a generous slice (the image carries the visual detail).
const SHAPE_SUMMARY_LIMIT = 40;
// Track which XDesign threads have been persisted at least once during this
// session; bumping the chats badge in Archives is Archives' concern, so we
// keep this local just to avoid duplicate first-writes.
const knownIds = new Set<string>();
const NO_PHOTO_EDIT = "No Photo edits were applied.";

function recordEditResult(chatId: string, replyId: string, result: string) {
  const thread = useAppChat.getState().recordEditResult("xdesign", chatId, replyId, result);
  if (thread) void persistAppChat("xdesign", thread).catch(error => log.warn("Could not save the Design Partner result to chat", error));
}

function canvasEditResult(applied: number, failed: number, unconfirmed: boolean) {
  const finished = applied ? `${applied} canvas edit${applied === 1 ? "" : "s"} applied and saved.`
    : unconfirmed ? "" : "No canvas edits were applied.";
  return [
    finished,
    failed ? `${failed} edit${failed === 1 ? " failed." : "s failed."}` : "",
    unconfirmed ? "Could not confirm an edit. Check the canvas before retrying." : "",
  ].filter(Boolean).join(" ");
}

type Box = { left: number; top: number; w: number; h: number };
type RailUi = { box: Box | null; collapsed: boolean };

// Explicit choices override automatic routing for the next prompt.
type ToolModeId = GenerationMode;
type ArtifactTurn = {
  projectId: string;
  original: string | null;
  generation: Extract<GenerationTarget, { kind: "html" }>;
};
type GenerationDraft = Exclude<GenerationTarget, { kind: "html" }>
  | (Omit<Extract<GenerationTarget, { kind: "html" }>, "priorDigest"> & { original: string | null });

const NEW_PHOTO_PROMPT = /^(?:(?:please|can you|could you)\s+)*(?:generate|create|make|render)\s+(?:me\s+)?an?\s+(?:new\s+)?(?:image|photo|portrait)\s+(?:of|showing|featuring)\s/i;

const PARTNER_PLACEHOLDERS: Record<PartnerContext, string> = {
  design: "Ask for a design, website, image or effect…",
  website: "Describe what to build or change on this page…",
  slides: "Describe what to change in the deck…",
  motion: "Describe what to change in the animation…",
  image: "Describe the image you want to make…",
  fx: "Ask about this FX scene…",
};

const TOOL_MODES: Record<ToolModeId, { label: string; placeholder: string }> = {
  generate: {
    label: "Generate a design",
    placeholder: "Describe a design…",
  },
  variations: {
    label: "3 directions",
    placeholder: "Describe a design to explore…",
  },
  webpage: {
    label: "Build a webpage",
    placeholder: "Describe the page…",
  },
  deck: {
    label: "Build a slide deck",
    placeholder: "Describe the deck…",
  },
  motion: {
    label: "Generate motion",
    placeholder: "Describe the motion…",
  },
  illustrate: {
    label: "Illustrate (vector SVG)",
    placeholder: "Describe the illustration…",
  },
  image: {
    label: "Generate an image",
    placeholder: "Describe the image…",
  },
};

const MIN_W = 300;
const MIN_H = 280;
const RAIL_UI_KEY = "xd-rail-ui";

function loadRailUi(): RailUi {
  try {
    const raw = localStorage.getItem(RAIL_UI_KEY);
    if (raw) {
      const o = JSON.parse(raw) as RailUi;
      if (o) return { box: o.box ?? null, collapsed: !!o.collapsed };
    }
  } catch {
    /* ignore corrupt persisted ui */
  }
  return { box: null, collapsed: false };
}

export function XDesignClaudeRail({ launcher = "floating", photoActive = false }: {
  launcher?: "floating" | "hidden";
  photoActive?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const occluded = useContext(WindowOcclusionContext);
  const [toolMode, setToolMode] = useState<ToolModeId | null>(null);
  const projectId = useXDProjects(s => s.activeId);
  const infinityBoardId = useInfinity(s => s.projectId === projectId ? s.editId ?? s.focusId ?? s.selectedId : null);
  const board = useXDesign(s => s.infinity?.boards.find(b => b.id === infinityBoardId));
  const activePageId = useXDesign(s => s.activePageId);
  const pencilPageId = usePencilWorkspace(s => s.editor?.state.currentPageId);
  const artifactOpen = useHtmlArtifact(s => s.open);
  const currentHtml = useHtmlArtifact(s => board?.artifact?.html ?? s.html);
  const webContext = board?.kind === "web" || (!board && artifactOpen);
  const previewKind = (board?.artifact || webContext) && currentHtml ? artifactKind(currentHtml) : null;
  const photoDocumentId = usePhotoWorkspace(s => photoActive ? s.documentId : null);
  const photoName = useXDesign(s => photoDocumentId ? s.photoDocuments[photoDocumentId]?.name : undefined);
  const activeToolMode = photoActive && toolMode !== "image" ? null : toolMode;
  const context: PartnerContext = photoActive ? "image" : (board?.kind === "fx" || board?.kind === "image" ? board.kind
    : previewKind === "Slides" ? "slides" : previewKind === "Motion" ? "motion"
    : previewKind || webContext ? "website" : "design");
  useEffect(() => { setToolMode(null); }, [photoActive, photoDocumentId]);
  // Floating placement, size, and collapsed state — persisted so the partner
  // stays where you parked it across close/reopen and app restarts. box is in
  // VIEWPORT coords (the floating rail is portaled to <body> with position:
  // fixed) so it can move anywhere in the terminal, not just over the canvas.
  const [ui, setUiState] = useState<RailUi>(loadRailUi);
  const { box, collapsed } = ui;
  const setUi = (patch: Partial<RailUi>) =>
    setUiState((u) => {
      const next = { ...u, ...patch };
      try {
        localStorage.setItem(RAIL_UI_KEY, JSON.stringify(next));
      } catch {
        /* ignore quota */
      }
      return next;
    });
  const setBox = (b: Box) => setUi({ box: b });
  const railRef = useRef<HTMLDivElement>(null);
  const resizeOrigin = useRef<Box | null>(null);

  // Snapshot the rail's current viewport geometry for the move/resize gestures.
  const captureGeometry = (): Box | null => {
    const el = railRef.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, w: r.width, h: r.height };
  };

  const drag = useAssistantDrag(railRef, position => {
    const geometry = collapsed && box ? box : captureGeometry();
    if (geometry) setBox({ ...geometry, ...position });
  });

  const resize = useDraggable({
    onStart: () => {
      const g = captureGeometry();
      resizeOrigin.current = g;
      if (g) setBox(g);
    },
    onDrag: (dx, dy) => {
      const o = resizeOrigin.current;
      if (!o) return;
      setBox({ ...o, w: Math.max(MIN_W, o.w + dx), h: Math.max(MIN_H, o.h + dy) });
    },
  });

  const activeBrand = useDesignSystems((s) => s.active());

  // The active brand contract, compiled to a prompt block — injected into both
  // the canvas-edit system prompt and the ✦ Generate composer so the AI stays
  // on-brand. Empty when no system is active.
  const brandBlock = (): string =>
    activeBrand ? `\n\n${designSystemToPrompt(activeBrand, { withRamps: true })}\n` : "";

  const thread = useAppChat((s) => s.threads.xdesign);
  const xdesignCfg = useAppConfig((s) => s.configs.xdesign);
  const acfg = useMemo(() => resolveConfig("xdesign", xdesignCfg), [xdesignCfg]);
  const appendUser = useAppChat((s) => s.appendUser);
  const beginAssistant = useAppChat((s) => s.beginAssistant);
  const setError = useAppChat((s) => s.setError);
  const newThread = useAppChat((s) => s.newThread);

  const liveReply = useRef<string | null>(null);
  const canvasEdits = useRef<{ replyId: string; applied: number; failed: number; unconfirmed: boolean } | null>(null);
  const [fabricatingReply, setFabricatingReply] = useState<string | null>(null);
  const pencilTurn=useRef<ReturnType<typeof usePencilWorkspace.getState>["editor"]>(null);
  const applyingGeneration = useRef<AbortController | null>(null);
  const [designBusy, setDesignBusy] = useState(false);
  const [savedResult, setSavedResult] = useState<{ replyId: string; state: GenerationApplication | "ready" | "invalid" } | null>(null);
  const generation = completedGeneration(thread.messages);
  const generationReplyId = generation?.reply.id;
  const photoReplyId = generation?.target.kind === "photo" ? generationReplyId : undefined;
  const preparingResult = !!generationReplyId && liveReply.current === generationReplyId && !thread.error;
  const generatingImage = thread.running && decodeGenerationTarget(thread.messages.at(-2)?.recoveryGeneration)?.kind === "raster";
  const editingCanvas = thread.running && !!fabricatingReply && liveReply.current === fabricatingReply;
  const partnerBusy = thread.running || designBusy || preparingResult;

  const watchCanvasTurn = (replyId: string) => (event: DesignEditEvent) => {
    if (liveReply.current !== replyId) return;
    const changes = canvasEdits.current?.replyId === replyId
      ? canvasEdits.current : { replyId, applied: 0, failed: 0, unconfirmed: false };
    canvasEdits.current = changes;
    if (event === "start") setFabricatingReply(replyId);
    else if (event === "unconfirmed") changes.unconfirmed = true;
    else {
      changes.applied += event.applied;
      changes.failed += event.failed;
    }
  };

  useEffect(() => () => applyingGeneration.current?.abort(), []);

  // Whenever the latest assistant message in this thread finishes streaming
  // (pending=false), parse any <canvas-command> blocks and run them. Single
  // pushHistory per batch is handled by runCanvasCommands.
  useEffect(() => {
    const last = thread.messages[thread.messages.length - 1];
    if (!last || last.role !== "assistant" || last.pending || thread.running) return;
    if (liveReply.current !== last.id) return;
    if (thread.messages.at(-2)?.recoveryGeneration) return;
    liveReply.current = null;
    const streamed = canvasEdits.current?.replyId === last.id ? canvasEdits.current : null;
    canvasEdits.current = null;
    const reportCanvas = (applied = 0, failed = 0, unconfirmed = false) => {
      recordEditResult(thread.threadId, last.id, canvasEditResult(
        applied + (streamed?.applied ?? 0), failed + (streamed?.failed ?? 0), unconfirmed || !!streamed?.unconfirmed,
      ));
    };
    if (thread.error) {
      if (streamed) reportCanvas();
      return;
    }
    // An extract-brand reply (one ```xd-designsystem block) becomes a new,
    // active design system; it must take priority over canvas commands.
    const ds = parseDesignSystemReply(last.content, `ds-${ulid()}`);
    if (ds) {
      setDesignBusy(true);
      const systems = useDesignSystems.getState();
      void systems.save(ds).then(() => systems.setActive(ds.id)).then(() => {
        recordEditResult(thread.threadId, last.id, `Saved “${ds.name}” as the active design system.`);
      }).catch(error => {
        recordEditResult(thread.threadId, last.id, "Could not save the design system.");
        toast.error("Design system could not be saved", { body: String(error) });
      }).finally(() => setDesignBusy(false));
      return;
    }
    const cmds = parseCanvasCommands(last.content);
    if (cmds.length === 0) {
      if (streamed) reportCanvas();
      return;
    }
    const opening = thread.messages.at(-2)?.recoveryCanvas;
    setDesignBusy(true);
    void trackXDesignActivity("design-generation", "Wait for Design Partner to save the canvas edits.", async () => {
      const canvas = designPartnerCanvas();
      if (opening && canvas !== opening) throw new Error("The original Design Partner canvas is no longer active.");
      const result = await watchDesignEdits(canvas, cmds, async () => {
        if (!useXDesign.getState().pencilDocument) return runCanvasCommands(cmds);
        const { runPencilCommandsAsync } = await import("./pencil/legacyCommands");
        if (designPartnerCanvas() !== canvas) throw new Error("The original Design Partner canvas is no longer active.");
        return runPencilCommandsAsync(cmds);
      });
      await flushActive();
      return result;
    }).then(({ applied, results }) => {
      if (applied) log.info(`xdesign claude: applied ${applied} canvas command(s)`);
      const errors = results.filter(result => !result.ok);
      reportCanvas(applied, errors.length);
      if (errors.length) toast.error("Some design edits could not be applied", { body: errors.map(result => result.error).join("; ") });
    }).catch(error => {
      reportCanvas(0, 0, true);
      toast.error("Design edits could not be confirmed", { body: String(error) });
    }).finally(() => setDesignBusy(false));
  }, [thread.messages, thread.error, thread.running, thread.threadId]);

  // End history coalescing when the turn finishes (also covers error/cancel,
  // since those flip running off) — manual edits after the reply get normal
  // per-action undo again.
  useEffect(() => {
    if (!thread.running){useXDesign.getState().endHistoryCoalesce();pencilTurn.current?.undo.commitBatch();pencilTurn.current=null;}
  }, [thread.running]);

  // Build a tiny system-side note describing the current XDesign document so
  // the model has context without needing the user to copy-paste anything.
  // We attach it to the first turn of each thread only (same trick the
  // archives flow uses with its system prompt prefix).
  const buildCanvasNote = (): string => {
    if(useXDesign.getState().pencilDocument) return JSON.stringify(pencilCanvasSnapshot());
    const { shapes, selection } = useXDesign.getState();
    if (shapes.length === 0) return "Canvas is empty.";
    const sel = Array.from(selection);
    // Include the layer id so Claude can target shapes via update/delete.
    const summary = shapes
      .slice(0, SHAPE_SUMMARY_LIMIT)
      .map(
        (s) =>
          `${sel.includes(s.id) ? "[sel] " : ""}id=${s.id} ${s.kind} "${s.name}" at ${Math.round(
            s.x,
          )},${Math.round(s.y)} · ${Math.round(s.w)}×${Math.round(s.h)}`,
      )
      .join("\n");
    const extra =
      shapes.length > SHAPE_SUMMARY_LIMIT
        ? `\n…and ${shapes.length - SHAPE_SUMMARY_LIMIT} more layer(s).`
        : "";
    return `Current canvas (${shapes.length} layers, ${selection.size} selected):\n${summary}${extra}`;
  };

  // Debounced persist — mirrors Archives' pattern. project_id stays null so
  // these chats live alongside Archives chats in the Past chats view (and
  // route back to XDesign via openChatById's null-project branch — currently
  // that branch opens Archives; we'll route to xdesign in a follow-up when
  // the per-thread origin column lands).
  useEffect(() => {
    if (thread.messages.length === 0) return;
    const id = setTimeout(() => {
      knownIds.add(thread.threadId);
      void persistAppChat("xdesign", thread);
      scheduleReindex("chat", thread.threadId, () => {
        const cur = useAppChat.getState().threads.xdesign;
        if (!cur || cur.threadId !== thread.threadId) return null;
        const title =
          cur.title ||
          cur.messages[0]?.content.slice(0, 80) ||
          "XDesign chat";
        const body = cur.messages
          .map((m) => m.content)
          .filter(Boolean)
          .join("\n");
        return `${title}\n${body}`;
      });
    }, 600);
    return () => clearTimeout(id);
  }, [thread]);

  // Vision loop: rasterize the whole visible canvas and stash it as a PNG the
  // CLI can attach via `@<path>`, so Claude sees what it's editing instead of
  // working blind off the text layer list. Returns an absolute path, or null
  // when the canvas is empty / the render fails (non-fatal — we just send
  // text-only that turn).
  const captureCanvasSnapshot = async (): Promise<string | null> => {
    try {
      if(useXDesign.getState().pencilDocument){const bytes=await exportPencil("PNG");return await ipc.xdesignSnapshotWrite(Array.from(bytes));}
      const { shapes } = useXDesign.getState();
      // Empty selection set → bounds of every visible shape (full design),
      // not just whatever happens to be selected.
      const bounds = computeExportBounds(shapes, new Set());
      if (!bounds) return null;
      const bytes = await renderPngBytes(bounds);
      if (!bytes) return null;
      return await ipc.xdesignSnapshotWrite(bytes);
    } catch (e) {
      log.warn("xdesign canvas snapshot failed", e);
      return null;
    }
  };

  const beginCanvasTurn = (replyId: string) => {
    liveReply.current = replyId;
    if (useXDesign.getState().pencilDocument) {
      const editor = usePencilWorkspace.getState().editor;
      if (editor) {
        editor.undo.beginBatch("Design partner edits");
        pencilTurn.current = editor;
      }
    } else useXDesign.getState().beginHistoryCoalesce();
  };

  const resume = async () => {
    const prompt = thread.messages.find(message => message.id === thread.resumableTurnId);
    if (!prompt || thread.running || xdesignProjectChangeReason()) return;
    let unbind: (() => void) | undefined;
    try {
      const design = useXDProjects.getState().registry.find(project => project.id === projectId);
      const target = decodeGenerationTarget(prompt.recoveryGeneration);
      if (prompt.recoveryGeneration && !target) throw new Error("This generation has an unreadable destination.");
      if (target?.kind === "raster") return;
      const photo = target?.kind === "photo";
      const canvas = photo ? requirePhotoPartnerContext(prompt.recoveryCanvas).key : designPartnerCanvas();
      if (prompt.recoveryCanvas && prompt.recoveryCanvas !== canvas) throw new Error("Open the original XDesign project and page to resume this run.");
      if (target?.kind === "html") await artifactDestination(target);
      const brief = target?.kind === "design" ? target.brief : undefined;
      const photoRules = photo ? await photoPartnerInstructions() : undefined;
      await resumeAppTurn("xdesign", thread.threadId, {
        value: target && !photo ? bestModel() : useModelPrefs.getState().modelFor("xdesign"),
        freshPreamble: photo || brief !== undefined ? "" : appFirstTurnPreamble("xdesign") + brandBlock(),
        recoveryScope: target ? JSON.stringify([canvas, prompt.recoveryGeneration]) : canvas,
        memory: { app: "xdesign", text: `${design?.name ?? ""}\n${brief ?? prompt.content}` },
        extra: photo ? { toolScope: [], systemAppend: photoRules } : { allowedTools: brief === undefined ? appAllowedTools("xdesign") : [] },
      }, {
        begin: replyId => {
          if (photo) { liveReply.current = replyId; return; }
          unbind = bindDesignPartnerRun(thread.threadId, canvas, target ? undefined : watchCanvasTurn(replyId));
          beginCanvasTurn(replyId);
        },
        validate: () => {
          if (photo) requirePhotoPartnerContext(canvas);
          else if (designPartnerCanvas() !== canvas) throw new Error("The original Design Partner canvas is no longer active.");
        },
      });
    } catch (error) {
      setError("xdesign", error instanceof Error ? error.message : String(error));
    } finally {
      unbind?.();
    }
  };

  // The transcript keeps the brief while the saved model step includes the full prompt.
  const sendTurn = async (visibleText: string, sentText: string, modelOverride?: string, target?: GenerationDraft, canvasChat = false) => {
    const chatId = thread.threadId;
    const photo = target?.kind === "photo" ? requirePhotoPartnerContext() : null;
    const canvas = photo?.key ?? ((target || canvasChat && projectId) ? designPartnerCanvas() : null);
    const validateDestination = () => {
      if (photo) requirePhotoPartnerContext(photo.key);
      else if (canvas && designPartnerCanvas() !== canvas) throw new Error("The original Design Partner canvas is no longer active.");
    };
    const generation = target?.kind === "html"
      ? { kind: target.kind, boardId: target.boardId, refine: target.refine, repaired: target.repaired, priorDigest: await generationHtmlDigest(target.original) }
      : target;
    const savedTarget = generation ? JSON.stringify(generation) : undefined;
    const current = useAppChat.getState().threads.xdesign;
    if (current.threadId !== chatId || current.running || applyingGeneration.current) return false;
    validateDestination();
    appendUser("xdesign", visibleText, canvas ?? undefined, savedTarget);
    registerStream(chatId, "xdesign");
    const replyId = beginAssistant("xdesign", chatId);
    const unbind = canvas && !photo ? bindDesignPartnerRun(chatId, canvas, savedTarget ? undefined : watchCanvasTurn(replyId)) : undefined;
    const turnId = useAppChat.getState().threads.xdesign.messages.at(-2)?.id;
    const designBrief = generation?.kind === "design" ? generation.brief : undefined;
    // Coalesce every canvas edit this turn makes into one undo step, however
    // many apply calls the agent splits it into. Ended when the turn finishes
    // (see the running-watch effect below).
    try {
      if (photo) liveReply.current = replyId;
      else beginCanvasTurn(replyId);
      const design = useXDProjects.getState().registry.find(project => project.id === projectId);
      const note = photo ? `Current Photo document:\n${photo.note}` : buildCanvasNote();
      const selection = modelOverride ?? useModelPrefs.getState().modelFor("xdesign");
      const [snapshotPath, photoRules] = await Promise.all([
        selectionSupportsImages(selection)
          ? photo ? capturePhotoPartnerSnapshot(photo.document.previewPath) : captureCanvasSnapshot()
          : null,
        photo ? photoPartnerInstructions() : undefined,
      ]);
      if (useAppChat.getState().threads.xdesign.pendingAssistantId !== replyId) return false;
      const visionNote = photo
        ? snapshotPath
          ? "\n\nThe attachment is the current Photo composite. Use the layer IDs and selection bounds above to ground your answer."
          : "\n\nThis turn has no Photo attachment. You can still edit an explicitly selected area or layer when the request can be grounded in the metadata. For edits that require seeing the pixels, ask the user to identify the area or retry with an image-capable connector."
        : snapshotPath
        ? "\n\nThe attached image is a render of the CURRENT canvas. Read it to judge layout, spacing, alignment, color, contrast, and overlap before deciding what to change."
        : "\n\nNo image is attached. Use the structured canvas context below; do not claim to have visually inspected it.";
      const prompt = designBrief
        ? `For this turn, compose the editable design plan in the specified format. Existing canvas context is for reference.\n\n${note}${visionNote}\n\n---\n\n${sentText}`
        : `${note}${visionNote}\n\n---\n\n${sentText}`;
      // Pass the snapshot path through to claude_send, which attaches it as a
      // real stream-json image block (NOT an `@path` mention — those get
      // dropped on --resume turns). Null path → plain text-only send.
      await dispatchSend({
        chatId,
        value: selection,
        prompt,
        history: toRuntimeHistory(useAppChat.getState().threads.xdesign.messages),
        projectRoot: null,
        sessionId: photo ? null : thread.sessionId,
        imagePath: snapshotPath,
        freshPreamble: photo || designBrief ? undefined : appFirstTurnPreamble("xdesign") + brandBlock(),
        memory: { app: "xdesign", text: `${design?.name ?? ""}\n${designBrief ?? visibleText}` },
        learnFrom: photo && target?.kind === "photo" && target.repaired ? undefined : visibleText,
        extra: photo ? { toolScope: [], systemAppend: photoRules } : { allowedTools: designBrief ? [] : appAllowedTools("xdesign") },
        recoveryScope: savedTarget ? JSON.stringify([canvas, savedTarget]) : canvas,
        cliCanvasRecovery: !!canvas && canvasChat && !savedTarget,
        checkpoint: () => {
          validateDestination();
          if (target?.kind === "html" && artifactDraft(target.refine, target.boardId).original !== target.original) {
            throw new Error("The preview changed before sending. Start the request from the updated preview.");
          }
          return persistAppTurn("xdesign", chatId, replyId);
        },
      });
      return true;
    } catch (e) {
      log.error("xdesign chat send failed", e);
      forgetStream(chatId);
      if (useAppChat.getState().threads.xdesign.threadId === chatId) {
        setError("xdesign", e instanceof Error ? e.message : String(e));
      }
      await refreshAppRun("xdesign", chatId, turnId);
      return false;
    } finally {
      unbind?.();
    }
  };

  // Arm a tool mode: surface the rail, expand it, and remember which tool the
  // next message routes to.
  const enterMode = (id: ToolModeId) => {
    setOpen(true);
    if (collapsed) setUi({ collapsed: false });
    setToolMode(id);
    requestAnimationFrame(() => railRef.current?.querySelector("textarea")?.focus());
  };

  const handleSend = async (text: string) => {
    const currentThread = useAppChat.getState().threads.xdesign;
    if (currentThread.threadId !== thread.threadId || currentThread.running) return false;
    if (liveReply.current && completedGeneration(currentThread.messages)?.reply.id === liveReply.current && !currentThread.error) return false;
    if (useXDProjects.getState().activeId !== projectId) return false;
    const busy = xdesignProjectChangeReason();
    if (busy) throw new Error("Finish the current XDesign operation before sending another prompt.");
    if (photoActive) {
      const sent = activeToolMode === "image" || NEW_PHOTO_PROMPT.test(text)
        ? await runImage(text)
        : await sendTurn(text, text, undefined, { kind: "photo" });
      if (sent) setToolMode(null);
      return sent;
    }
    const route = activeToolMode ?? routeDesignPrompt(text, context, !!currentHtml, !!useXDesign.getState().infinity);
    if (route === "fx") {
      setToolMode(null);
      return sendToFx(text);
    }
    const sent = route === "chat" ? await sendTurn(text, text, undefined, undefined, true)
      : route === "refine" ? await refineWebpage(text, board?.artifact ? board.id : undefined)
      : await runGeneration[route](text);
    setToolMode(null);
    const latest = useAppChat.getState().threads.xdesign;
    return sent !== false && latest.threadId === thread.threadId && !latest.error;
  };

  const sendToFx = async (text: string) => {
    const infinity = useXDesign.getState().infinity;
    if (!infinity) throw new Error("Open an FX scene or use Infinity to add one to this project.");
    const scenes = infinity.boards.filter(b => b.kind === "fx");
    if (board?.kind !== "fx" && scenes.length > 1) throw new Error("Select the FX scene you want to work on, then send your prompt again.");
    const id = board?.kind === "fx" ? board.id : scenes[0]?.id ?? addInfinityFx();
    const fx = useInfinity.getState();
    if (fx.editId !== id || fx.fxBoardId !== id) await editInfinityHere(id);
    if (useXDProjects.getState().activeId !== projectId || useInfinity.getState().fxBoardId !== id) {
      throw new Error("The active FX scene changed. Select it and retry your prompt.");
    }
    const assist = useFxAssist.getState();
    if (assist.busy) throw new Error("Let FX Assist finish its current response before sending another prompt.");
    assist.setOpen(true);
    setOpen(false);
    return assist.send(text);
  };

  const artifactDraft = (refine = false, boardId?: string): Extract<GenerationDraft, { kind: "html" }> => {
    const store = useHtmlArtifact.getState();
    const original = boardId ? useXDesign.getState().infinity?.boards.find(b => b.id === boardId)?.artifact?.html : store.html;
    if (boardId && !original) throw new Error("The selected preview is no longer available.");
    return { kind: "html", boardId, original: original ?? null, refine, repaired: false };
  };

  const artifactDestination = async (target: Extract<GenerationTarget, { kind: "html" }>): Promise<ArtifactTurn> => {
    const draft = artifactDraft(target.refine, target.boardId);
    const owner = useXDProjects.getState().activeId;
    if (!owner || owner !== useHtmlArtifact.getState().projectId) throw new Error("Open the original project to apply this result.");
    if (await generationHtmlDigest(draft.original) !== target.priorDigest) {
      throw new Error("The preview has changed since the request. This result would replace newer work.");
    }
    return { projectId: owner, original: draft.original, generation: target };
  };

  const bestModel = () => designTurnModel(useModelPrefs.getState().modelFor("xdesign"));

  // ✦ Generate — compose a full design from a brief. Shows a short brief in the
  // transcript but sends the composer prompt; the reply's xd-design block is
  // ingested by the effect above.
  const runGenerate = async (brief: string) => {
    const b = brief.trim() || "a clean, modern landing page";
    const brand = brandBlock();
    const brandNote = brand
      ? `${brand}\nFollow the active brand for any details the brief leaves open. Keep its token names and values where applicable.\n`
      : "";
    await sendTurn(
      `✦ Generate a design — ${b}`,
      `${COMPOSER_PROMPT}${brandNote}\n\n---\n\nBRIEF: ${b}`,
      bestModel(),
      { kind: "design", brief: b },
    );
  };

  // ◈ Extract brand — distill the current canvas into a reusable design
  // system. The vision snapshot sendTurn attaches lets the model read pixels.
  const handleExtractBrand = async () => {
    if (useXDesign.getState().shapes.length === 0) {
      toast.info("Nothing to extract", { body: "The canvas is empty." });
      return;
    }
    await sendTurn(
      "◈ Extract a design system from this canvas",
      EXTRACT_SYSTEM_PROMPT,
      bestModel(),
    );
  };

  // ◉ Critique & refine — vision-based self-critique against the active brand,
  // then targeted fixes. Open Design's "critique" stage as one click.
  const handleCritique = async () => {
    if (useXDesign.getState().shapes.length === 0) {
      toast.info("Nothing to critique", { body: "The canvas is empty." });
      return;
    }
    await sendTurn(
      "◉ Critique & refine",
      buildCritiquePrompt(useDesignSystems.getState().active()),
      bestModel(),
    );
  };

  // ◈ Apply brand — restyle the existing canvas to the active brand contract
  // without changing layout/structure.
  const handleApplyBrand = async () => {
    const brand = useDesignSystems.getState().active();
    if (!brand) {
      toast.info("No active brand", { body: "Pick a design system in the Brand panel." });
      return;
    }
    if (useXDesign.getState().shapes.length === 0) {
      toast.info("Nothing to restyle", { body: "The canvas is empty." });
      return;
    }
    await sendTurn(`◈ Apply brand — ${brand.name}`, buildApplyBrandPrompt(brand), bestModel());
  };

  // ⧉ Variations — generate N distinct directions side-by-side to choose from.
  const runVariations = async (brief: string) => {
    const b = brief.trim() || "a clean, modern landing page";
    const brand = brandBlock();
    const brandNote = brand
      ? `${brand}\nUse the brand contract above as the shared design system across all directions: same color tokens, fonts, type scale, spacing, radii, voice.\n`
      : "";
    const craft = `\n\n${composeCraftBrief(lensesForBrief(b))}\n`;
    await sendTurn(
      `⧉ Generate 3 directions — ${b}`,
      `${composerVariationsPrompt(3)}${brandNote}${craft}\n\n---\n\nBRIEF: ${b}`,
      bestModel(),
      { kind: "design", brief: b },
    );
  };

  // 🌐 Build webpage — generate a real, shippable single-file HTML page from a
  // brief (brand- + craft-aware), rendered live in the sandboxed preview.
  const runWebpage = async (brief: string) => {
    const b = brief.trim() || "a clean, modern landing page";
    const imagesAvailable = hasPotentialImageProvider(useProvidersStore.getState().providers);
    // Lever 2: pick the expert blueprint for the brief; the model fills its
    // named slots instead of free-architecting the page. Core craft only — the
    // blueprint already carries the artifact structure the lens used to hint.
    const blueprint = buildBlueprintPrompt(blueprintForLenses(lensesForBrief(b)));
    await sendTurn(
      `🌐 Build webpage — ${b}`,
      buildWebpagePrompt(
        b,
        useDesignSystems.getState().active(),
        composeCraftBrief(),
        imagesAvailable,
        blueprint,
      ),
      bestModel(),
      artifactDraft(),
    );
  };

  // 🖥️ Build deck — a presentable HTML slide deck (self-contained nav + print-
  // to-PDF CSS) from a brief, via the same artifact pipeline + preview.
  const runDeck = async (brief: string) => {
    const b = brief.trim() || "a concise pitch deck";
    const imagesAvailable = hasPotentialImageProvider(useProvidersStore.getState().providers);
    await sendTurn(
      `🖥️ Build deck — ${b}`,
      buildDeckPrompt(
        b,
        useDesignSystems.getState().active(),
        buildBlueprintPrompt(BLUEPRINTS.deck),
        imagesAvailable,
      ),
      bestModel(),
      artifactDraft(),
    );
  };

  // 🎥 Motion — a self-contained, canvas-based looping motion graphic; plays in
  // the preview and can be recorded to video there.
  const runMotion = async (brief: string) => {
    const b = brief.trim() || "an on-brand looping motion graphic";
    await sendTurn(
      `🎥 Motion — ${b}`,
      buildMotionPrompt(b, useDesignSystems.getState().active()),
      bestModel(),
      artifactDraft(),
    );
  };

  // Open the preview if we already have a page; otherwise arm webpage mode so
  // the user describes it in the chat (no modal).
  const handleWebpageButton = () => {
    if (useHtmlArtifact.getState().html) useHtmlArtifact.getState().openPreview();
    else enterMode("webpage");
  };

  const refineWebpage = async (instruction: string, boardId?: string) => {
    const draft = artifactDraft(true, boardId);
    const cur = draft.original;
    if (!cur) return false;
    const imagesAvailable = hasPotentialImageProvider(useProvidersStore.getState().providers);
    return sendTurn(
      instruction,
      buildRefinePrompt(cur, instruction, useDesignSystems.getState().active(), imagesAvailable),
      bestModel(),
      draft,
    );
  };

  // Element-scoped refine: the preview hands us the selected element's clean
  // outerHTML + an instruction; we ask the model to change only that element
  // and return the full document (so it flows back through the render/guard
  // pipeline → the iframe reloads with the surgical fix applied).
  const refineElement = (elementHtml: string, instruction: string) => {
    const draft = artifactDraft(true);
    const cur = draft.original;
    if (!cur) return;
    const imagesAvailable = hasPotentialImageProvider(useProvidersStore.getState().providers);
    void sendTurn(
      `Refine element — ${instruction}`,
      buildElementRefinePrompt(
        cur,
        elementHtml,
        instruction,
        useDesignSystems.getState().active(),
        imagesAvailable,
      ),
      bestModel(),
      draft,
    ).catch(reportGenerationError);
  };

  // The preview keeps stable callbacks while each call uses the current chat.
  const previewActions = useRef({ enterMode, refineWebpage, refineElement });
  previewActions.current = { enterMode, refineWebpage, refineElement };
  useEffect(() => {
    useHtmlArtifact.getState().setActions({
      builder: () => previewActions.current.enterMode("webpage"),
      refiner: (instruction) => { void previewActions.current.refineWebpage(instruction).catch(reportGenerationError); },
      elementRefiner: (elementHtml, instruction) => previewActions.current.refineElement(elementHtml, instruction),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ◈ Illustrate — generate a vector SVG illustration (brand-colored) and drop
  // it on the canvas as an editable image layer.
  const runIllustrate = async (desc: string) => {
    const d = desc.trim() || "an abstract brand-colored hero graphic";
    await sendTurn(
      `◈ Illustrate — ${d}`,
      buildIllustrationPrompt(d, useDesignSystems.getState().active()),
      bestModel(),
      { kind: "svg" },
    );
  };

  // 🖼️ Generate image — real raster image from a text prompt via the connected
  // ChatGPT subscription, with API-key providers retained as fallback. The
  // result is ingested into Archives and placed as an editable image layer.
  const handleImageButton = async () => {
    const provider = await resolveImageProvider(useProvidersStore.getState().providers);
    if (!provider) {
      toast.info("No image provider", {
        body: "Connect ChatGPT or add an image-capable OpenAI/Google key in Control Panel → Providers.",
      });
      return;
    }
    enterMode("image");
  };

  const runImage = async (desc: string) => {
    const d = desc.trim();
    if (!d) return false;
    const photo = photoActive ? requirePhotoPartnerContext() : null;
    const canvas = photo?.key ?? designPartnerCanvas();
    const validateDestination = () => {
      if (photo) requirePhotoPartnerContext(canvas);
      else if (designPartnerCanvas() !== canvas) throw new Error("The original Design Partner canvas is no longer active.");
    };
    const chatId = thread.threadId;
    const provider = await resolveImageProvider(useProvidersStore.getState().providers);
    if (!provider) {
      throw new Error("Connect ChatGPT or add an image-capable provider in Control Panel → Providers.");
    }
    const current = useAppChat.getState().threads.xdesign;
    if (current.threadId !== chatId || current.running || applyingGeneration.current || xdesignProjectChangeReason()) return false;
    validateDestination();
    const model = resolveImageModelForProvider(provider, getImageModelOverride(provider.id));
    const size = defaultSize();
    const styled = styleImagePrompt(d, useDesignSystems.getState().active());
    const target: GenerationTarget = { kind: "raster", aspect: sizeAspect(size), ...(photo ? { photo: true } : {}) };
    appendUser("xdesign", d, canvas, JSON.stringify(target));
    const replyId = beginAssistant("xdesign", chatId);
    const turnId = useAppChat.getState().threads.xdesign.messages.at(-2)?.id;
    const loadingId = toast.info("Generating image…", {
      durationMs: 0,
      body: `${provider.name} · ${model}`,
    });
    try {
      const answer = await trackXDesignActivity(
        "image-generation",
        "Wait for XDesign image generation to finish before disabling the plugin.",
        async () => {
          const savedTurn = await persistAppTurn("xdesign", chatId, replyId);
          validateDestination();
          return ipc.xdesignGenerateCanvasImage({
            chatId, turnId: savedTurn, providerKind: provider.kind, baseUrl: provider.baseUrl,
            keyRef: provider.keyRef, model, prompt: styled, size,
          });
        },
      );
      if (turnId) void useAssetsStore.getState().acceptDownload(turnId, true)
        .catch(error => log.warn("Could not refresh the saved image in Archives", error));
      const state = useAppChat.getState();
      if (state.threads.xdesign.pendingAssistantId !== replyId) return false;
      // If the page changed, keep the result in chat until the user returns to it.
      if (useXDProjects.getState().activeId === projectId && (photo ? photoPartnerContext()?.key : designPartnerCanvas()) === canvas) liveReply.current = replyId;
      state.appendDelta("xdesign", answer);
      state.finishAssistant("xdesign", null, false, turnId);
      return true;
    } catch (e) {
      if (useAppChat.getState().threads.xdesign.pendingAssistantId === replyId) {
        setError("xdesign", e instanceof Error ? e.message : String(e));
      }
      await refreshAppRun("xdesign", chatId, turnId);
      toast.error("Image generation failed", {
        body: e instanceof Error ? e.message : String(e),
      });
      log.error("xdesign image gen failed", e);
      return false;
    } finally {
      useToasts.getState().dismiss(loadingId);
    }
  };

  const reportGenerationError = (error: unknown) => {
    toast.error("Design Partner couldn’t apply the result", { body: error instanceof Error ? error.message : String(error) });
  };

  const retryPhotoEdit = async (result: NonNullable<typeof generation>, rejection?: string) => {
    const current = useAppChat.getState().threads.xdesign;
    if (current.threadId !== thread.threadId || current.messages.at(-1)?.id !== result.reply.id || current.running) return false;
    if (!photoPartnerMatchesDocument(result.prompt.recoveryCanvas, photoPartnerContext())) {
      throw new Error("Open the original Photo image before retrying this edit.");
    }
    const feedback = rejection
      ? `Photo rejected the previous draft before applying any changes. The tool reported: ${rejection}\nCorrect the complete plan against the tool catalog.`
      : "Plan the edit again from the current Photo composite and layers. The previous attempt may have been interrupted. Account for any work already present.";
    return sendTurn(result.prompt.content, `${result.prompt.content}\n\n${feedback}`, undefined, { kind: "photo", repaired: true });
  };

  const applyGeneration = async (result: NonNullable<typeof generation>) => {
    if (applyingGeneration.current || useAppChat.getState().threads.xdesign.running) return;
    const { prompt, reply, target } = result;
    const photo = target.kind === "photo" || (target.kind === "raster" && target.photo);
    const chatId = thread.threadId;
    const controller = new AbortController();
    applyingGeneration.current = controller;
    setDesignBusy(true);
    const assertDestination = () => {
      controller.signal.throwIfAborted();
      const current = useAppChat.getState().threads.xdesign;
      if (current.threadId !== chatId || current.messages.at(-1)?.id !== reply.id || current.running) {
        throw new Error("Reopen the original Design Partner conversation.");
      }
      if (photo) requirePhotoPartnerContext(prompt.recoveryCanvas);
      else if (designPartnerCanvas() !== prompt.recoveryCanvas) {
        throw new Error("Open the original XDesign project and page to apply this result.");
      }
    };
    try {
      const repair = await trackXDesignActivity("design-generation", "Wait for Design Partner to finish applying the result before switching projects.", async () => {
        assertDestination();
        const artifact = target.kind === "html" ? await artifactDestination(target) : null;
        const content = reply.content;
        // A recovered journal answer may have hit the byte limit mid-artifact.
        if (reply.id === `recovered-${prompt.id}` && new TextEncoder().encode(content).length >= 127_997) {
          setSavedResult({ replyId: reply.id, state: "invalid" });
          throw new Error("The saved reply reached the recovery size limit. Generate a new result to apply it safely.");
        }
        const plans = target.kind === "design" ? parseDesignPlans(content) : null;
        const photoBefore = photo ? requirePhotoPartnerContext(prompt.recoveryCanvas) : null;
        const photoPlan = target.kind === "photo" ? readPhotoPlan(content) : null;
        const legacyEdit = target.kind === "photo" && photoBefore && !photoPlan
          ? readPhotoEdit(content, photoBefore.state) : null;
        const svg = target.kind === "svg" ? extractSvg(content) : null;
        const html = target.kind === "html" ? extractHtmlArtifact(content) : null;
        const image = target.kind === "raster" ? await useAssetsStore.getState().loadAsset(prompt.id) : null;
        if (target.kind === "photo" && !photoPlan && !legacyEdit) {
          recordEditResult(chatId, reply.id, NO_PHOTO_EDIT);
          return;
        }
        if (target.kind === "raster" && (!image || image.kind !== "image" || !image.filePath)) {
          setSavedResult({ replyId: reply.id, state: "invalid" });
          throw new Error("The generated image is no longer in Archives.");
        }
        if (target.kind !== "photo" && !plans?.length && !svg && !html && !image) {
          setSavedResult({ replyId: reply.id, state: "invalid" });
          throw new Error("The model did not return a usable result. Try the same brief again.");
        }

        assertDestination();
        // Keep the complete reply if the model result is larger than the journal's copy.
        await persistAppChat("xdesign", useAppChat.getState().threads.xdesign);
        assertDestination();
        if (!await claimGenerationApplication(chatId, prompt.id)) {
          const state = await generationApplication(chatId, prompt.id);
          setSavedResult({ replyId: reply.id, state: state ?? "invalid" });
          if (!state) throw new Error("Studio could not confirm that the model finished this turn.");
          return;
        }
        // An interrupted application may already have saved work or requested images.
        setSavedResult({ replyId: reply.id, state: "applying" });
        assertDestination();
        let repair: ReturnType<typeof finishArtifact> = undefined;
        let outcome: string | undefined;
        if (photoBefore) {
          if (photoPlan || legacyEdit) {
            if (photoPlan) await runPhotoPlan(photoPlan, assertDestination);
            else if (legacyEdit) await runPhotoCommand(legacyEdit.command, legacyEdit.params, assertDestination);
            const updated = useXDesign.getState().photoDocuments[photoBefore.document.id];
            const photoWorkspace = usePhotoWorkspace.getState();
            const changed = !!updated && updated.version !== photoBefore.document.version;
            const photoAfter = updated && photoWorkspace.stateVersion === updated.version && photoWorkspace.documentId === updated.id
              ? photoWorkspace.state : null;
            await flushActive();
            outcome = summarizePhotoEdit(photoBefore.state, photoAfter, changed);
            if (changed) toast.success("Photo updated", { body: "⌘Z to undo" });
          } else if (image?.filePath) {
            await runPhotoCommand("file.placeEmbedded", { path: image.filePath, name: "Generated image", fit: true }, assertDestination);
            await flushActive();
            outcome = "Generated image added to Photo as an editable layer.";
            toast.success("Image layer added to Photo");
          }
        } else if (target.kind === "design" && plans?.length) {
          const canvas = prompt.recoveryCanvas!;
          useBuildPreview.setState({ design: { owner: controller, canvas, plans, label: "Building layout…" } });
          const { images, warnings } = await prepareDesignPlanMedia(plans, target.brief, controller.signal, undefined, undefined, (draftImages, phase) => {
            if (controller.signal.aborted || useBuildPreview.getState().design?.owner !== controller) return;
            useBuildPreview.setState({ design: { owner: controller, canvas, plans, images: draftImages,
              label: phase === "generating" ? "Generating artwork…" : phase === "loading" ? "Loading artwork…" : "Placing artwork…" } });
          });
          assertDestination();
          ingestDesignPlans(plans, images);
          useBuildPreview.setState({ design: null });
          await flushActive();
          const title = plans.length === 1 ? "Design added to canvas" : `${plans.length} directions added to canvas`;
          outcome = [`${title}.`, ...warnings].join(" ");
          if (warnings.length) toast.info(title, { body: warnings.join(" ") });
          else toast.success(title, { body: "⌘Z to undo" });
        } else if (svg || (target.kind === "raster" && image)) {
          const { w, h } = svg ? illustrationBox(svg, 420) : { w: 420, h: Math.round(420 / (target.kind === "raster" ? target.aspect : 1)) };
          const source = image?.filePath ?? svgToDataUrl(svg!);
          const name = image ? `Generated image.${image.originalName.split(".").at(-1)}` : "Illustration.svg";
          const x = 500 - w / 2, y = 350 - h / 2;
          useBuildPreview.setState({ design: {
            owner: controller, canvas: prompt.recoveryCanvas!, plans: [],
            label: image ? "Placing image…" : "Placing illustration…",
            placement: { image: image ? convertFileSrc(source) : source, name, x, y, width: w, height: h },
          } });
          if (useXDesign.getState().pencilDocument) {
            await placePencilAsset(source, name, x, y, w, h, assertDestination);
          } else {
            useXDesign.getState().addShape({
              kind: "image", x, y, w, h, filePath: source, assetId: image?.id ?? null,
              fill: "transparent", stroke: "transparent", strokeWidth: 0, name: image ? "Generated image" : "Illustration",
            });
          }
          useBuildPreview.setState({ design: null });
          await flushActive();
          outcome = image ? "Generated image added to the canvas." : "Vector illustration added to the canvas.";
          if (image) toast.success("Image placed on canvas");
        } else if (html && artifact) {
          const finalHtml = await renderArtifact(html, controller.signal);
          assertDestination();
          repair = finishArtifact(finalHtml, artifact);
          if (!repair) {
            await flushActive();
            outcome = "Preview updated and saved.";
          }
        }
        if (!repair) {
          await finishGenerationApplication(chatId, prompt.id);
          setSavedResult({ replyId: reply.id, state: "applied" });
          if (outcome) recordEditResult(chatId, reply.id, outcome);
        }
        return repair;
      });
      if (repair) {
        assertDestination();
        applyingGeneration.current = null;
        const started = await sendTurn("Polish & fix the page", repair.prompt, bestModel(), repair.draft);
        if (started) await finishGenerationApplication(chatId, prompt.id);
      }
    } catch (error) {
      if (target.kind === "photo" && error instanceof PhotoPlanRejected) {
        setSavedResult({ replyId: reply.id, state: "rejected" });
        recordEditResult(chatId, reply.id, "Photo rejected the edit. Your image is unchanged.");
        try {
          await rejectPhotoGenerationApplication(chatId, prompt.id);
          if (!target.repaired && !controller.signal.aborted) {
            assertDestination();
            applyingGeneration.current = null;
            if (await retryPhotoEdit(result, error.message)) return;
          }
        } catch (retryError) {
          if (!controller.signal.aborted) reportGenerationError(retryError);
          return;
        }
      }
      if (!(error instanceof PhotoPlanRejected)) {
        recordEditResult(chatId, reply.id, controller.signal.aborted
          ? "Stopped. Check the document for any changes already applied."
          : `Could not confirm the edit. ${error instanceof Error ? error.message : String(error)}`);
      }
      if (!controller.signal.aborted) reportGenerationError(error);
    } finally {
      if (useBuildPreview.getState().design?.owner === controller) useBuildPreview.setState({ design: null });
      if (applyingGeneration.current === controller || !applyingGeneration.current) {
        applyingGeneration.current = null;
        setDesignBusy(false);
      }
    }
  };

  useEffect(() => {
    if (!generation || thread.running) return;
    let active = true;
    void generationApplication(thread.threadId, generation.prompt.id).then(state => {
      if (!active) return;
      setSavedResult({ replyId: generation.reply.id, state: state ?? "ready" });
      if (liveReply.current === generation.reply.id) {
        liveReply.current = null;
        if (state === null && !thread.error && !generation.reply.editResult) void applyGeneration(generation);
      }
    }).catch(error => {
      if (!active) return;
      if (liveReply.current === generation.reply.id) liveReply.current = null;
      setSavedResult({ replyId: generation.reply.id, state: "ready" });
      reportGenerationError(error);
    });
    return () => { active = false; };
    // Generation identity comes from the journal-backed assistant message.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [generationReplyId, thread.running, thread.threadId, thread.error]);

  // Render a produced HTML document into the live preview. When an image
  // provider exists and the page used {{IMG: …}} slots, generate a real raster
  // per slot and inline it as a data: URL (sandboxed srcdoc can't load
  // asset://; data URLs also make the exported file self-contained). Failed /
  // uncovered slots fall back to a gradient so the layout never breaks.
  const renderArtifact = async (doc: string, signal: AbortSignal) => {
    signal.throwIfAborted();
    const provider = await resolveImageProvider(useProvidersStore.getState().providers);
    signal.throwIfAborted();
    const requests = provider ? extractImageRequests(doc) : [];
    if (provider && requests.length > 0) {
      const loadingId = toast.info(
        `Generating ${requests.length} image${requests.length > 1 ? "s" : ""}…`,
        { durationMs: 0, body: provider.name },
      );
      const model = resolveImageModelForProvider(provider, getImageModelOverride(provider.id));
      const brand = useDesignSystems.getState().active();
      const map = new Map<string, string>();
      await Promise.all(
        requests.map(async (desc) => {
          try {
            const { b64, mime } = await trackXDesignActivity(
              "image-generation",
              "Wait for XDesign image generation to finish before disabling the plugin.",
              () => ipc.xdesignImageGen(
                provider.kind,
                provider.baseUrl,
                provider.keyRef,
                model,
                styleImagePrompt(desc, brand),
                defaultSize(),
              ),
            );
            map.set(desc, `data:${mime};base64,${b64}`);
          } catch (e) {
            log.warn("html artifact image slot failed", desc, e);
          }
        }),
      );
      useToasts.getState().dismiss(loadingId);
      log.info(`xdesign claude: ${map.size}/${requests.length} slot image(s) generated`);
      return inlineGeneratedImages(doc, map);
    }
    return hasImageSlots(doc) ? inlineGeneratedImages(doc, new Map()) : doc;
  };

  // Inspect the final document and give the model one chance to fix it.
  const finishArtifact = (finalHtml: string, target: ArtifactTurn): { prompt: string; draft: GenerationDraft } | undefined => {
    const { projectId, original, generation: { boardId, refine, repaired } } = target;
    const artifactStore = useHtmlArtifact.getState();
    if (artifactStore.projectId !== projectId || useXDProjects.getState().activeId !== projectId) {
      throw new Error("The owning project changed. The original response remains in chat.");
    }
    if (artifactDraft(refine, boardId).original !== original) {
      throw new Error("The preview has changed since the request. This result would replace newer work.");
    }
    const issues = inspectArtifact(finalHtml, { prior: original, isRefine: refine });
    if (issues.length > 0 && !repaired) {
      toast.info("Polishing the page…", { body: summarizeIssues(issues) });
      return {
        prompt: buildRepairPrompt(issues, finalHtml),
        draft: { kind: "html", boardId, original, refine, repaired: true },
      };
    }
    if (issues.length > 0) toast.warning("Page may need a tweak", { body: summarizeIssues(issues) });
    const title = finalHtml.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim();
    const saved = boardId ? saveInfinityArtifact(projectId, boardId, finalHtml)
      : artifactStore.setArtifact(finalHtml, title || undefined, projectId);
    if (!saved) throw new Error("The preview could not be updated.");
  };

  const handleCancel = () => {
    if (applyingGeneration.current) {
      applyingGeneration.current.abort();
      return;
    }
    void dispatchCancel(thread.threadId, useModelPrefs.getState().modelFor("xdesign"));
  };

  const chatMessages: ClaudeChatMessage[] = useMemo(
    () =>
      thread.messages.map((m) => {
        let content = m.steering ? `Steering · ${m.content}` : m.content;
        if (m.role === "assistant") {
          content = stripPhotoEdit(stripSvg(stripHtmlArtifact(
            stripDesignSystemReply(stripDesignPlan(stripCanvasCommands(m.content))),
          )));
        }
        const legacyPhotoResult = m.id === photoReplyId && savedResult?.replyId === m.id && savedResult.state === "applied"
          ? /<photo-(?:plan|edit)>/i.test(m.content) ? "Photo edit applied." : NO_PHOTO_EDIT
          : undefined;
        const editResult = m.editResult ?? legacyPhotoResult;
        return { id: m.id, role: m.role, content, pending: m.pending, editResult };
      }),
    [thread.messages, savedResult, photoReplyId],
  );

  const runGeneration: Record<ToolModeId, (brief: string) => Promise<void | boolean>> = {
    generate: runGenerate, variations: runVariations, webpage: runWebpage,
    deck: runDeck, motion: runMotion, illustrate: runIllustrate, image: runImage,
  };

  const actions: MenuEntry[] = photoActive ? [{ label: "Generate an image layer", run: () => enterMode("image") }] : [
    ...(Object.keys(TOOL_MODES) as ToolModeId[]).map((id) => ({ label: TOOL_MODES[id].label, run: () => enterMode(id) })),
    ...(currentHtml ? [{ label: "Open preview", run: () => {
      const target = board?.artifact ? board : useXDesign.getState().infinity?.boards.find(b => b.kind === "web");
      if (target) void editInfinityHere(target.id).catch(error => toast.error("Preview could not open", { body: String(error) }));
      else useHtmlArtifact.getState().openPreview();
    } }] : []),
    "-",
    { label: "Critique & refine", run: () => void handleCritique() },
    { label: "Apply brand", run: () => void handleApplyBrand() },
    { label: "Extract brand", run: () => void handleExtractBrand() },
  ];

  // External triggers (side tool rail, project-start picker) request a flow via
  // the intent store; we surface the rail and dispatch to the matching handler.
  const intentSeq = useRailIntent((s) => s.seq);
  useEffect(() => {
    const { mode, consume } = useRailIntent.getState();
    if (!mode) return;
    consume();
    setOpen(true);
    if (collapsed) setUi({ collapsed: false });
    if (photoActive) {
      setToolMode(mode === "image" ? "image" : null);
      return;
    }
    switch (mode) {
      case "open":
        break;
      case "webpage":
        handleWebpageButton();
        break;
      case "image":
        handleImageButton();
        break;
      case "critique":
        void handleCritique();
        break;
      case "applyBrand":
        void handleApplyBrand();
        break;
      case "extractBrand":
        void handleExtractBrand();
        break;
      default:
        enterMode(mode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intentSeq]);

  if (occluded) return null;
  if (!open) {
    if (launcher === "hidden") return null;
    return (
      <button
        type="button"
        className="xd-claude-fab ui-button"
        onClick={() => setOpen(true)}
        title={`${acfg.name} (⌘L)`}
      >
        <Sparkles size={14} />
        <span>Ask {acfg.name}</span>
      </button>
    );
  }

  const railStyle = box ? {
    left: box.left,
    top: box.top,
    right: "auto",
    bottom: "auto",
    ...(!collapsed && { width: box.w, height: box.h }),
  } : undefined;
  const railTitle = photoName ? `${acfg.name} · ${photoName}` : acfg.name;

  const rail = (
    <div
      className={`xd-claude-rail floating${collapsed ? " collapsed" : ""}`}
      ref={railRef}
      style={railStyle}
    >
      <header className="xd-claude-rail-head">
        <div className="xd-rail-windowbar">
          <div className="xd-rail-grip xd-assistant-grip" role="group" aria-label={`Move ${acfg.name}`} {...drag}>
            <GripHorizontal size={15} aria-hidden="true" />
            <strong title={railTitle}>{railTitle}</strong>
          </div>
          {!collapsed && (
            <div>
              <MenuButton label="Tools" className="xd-rail-tools" align="end" items={actions} disabled={partnerBusy} />
            </div>
          )}
          <button
            type="button"
            className="xd-rail-button"
            onClick={() => setUi({ collapsed: !collapsed, box: collapsed ? box : captureGeometry() ?? box })}
            aria-label={collapsed ? "Expand" : "Collapse"}
            title={collapsed ? "Expand" : "Collapse"}
          >
            {collapsed ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
          </button>
          <button
            type="button"
            className="xd-rail-button"
            onClick={() => setOpen(false)}
            aria-label="Hide design partner"
            title="Hide design partner"
          >
            <X size={14} />
          </button>
        </div>
      </header>
      {!collapsed && (
        <div className="xd-claude-rail-body">
          {activeToolMode && (
            <div className="xd-tool-mode-bar">
              <span role="status">{photoActive ? "Generate an image layer" : TOOL_MODES[activeToolMode].label}</span>
              <button
                type="button"
                className="xd-tool-mode-clear"
                onClick={() => setToolMode(null)}
                aria-label="Cancel tool"
              >
                <X size={12} />
              </button>
            </div>
          )}
          {thread.error && <p className="xd-rail-error" role="status">{thread.error}</p>}
          {!partnerBusy && generation && savedResult && savedResult.state !== "applied" && savedResult.replyId === generation.reply.id &&
            generation.reply.editResult !== NO_PHOTO_EDIT && (savedResult.state !== "invalid" || !generation.reply.editResult) && (
            <div className="ot-agent-notice ot-agent-resume">
              {savedResult.state === "ready" && <button type="button" onClick={() => void applyGeneration(generation)}>Apply saved result</button>}
              {savedResult.state === "applying" && !generation.reply.editResult && <div role="status">{generation.target.kind === "photo"
                ? "Photo could not confirm this edit. Review the image before retrying."
                : "Placement was interrupted. Check the original canvas or preview before generating again."}</div>}
              {savedResult.state === "rejected" && !generation.reply.editResult && <div role="status">Photo rejected the edit. Your image is unchanged.</div>}
              {photoActive && generation.target.kind === "photo" && (savedResult.state === "applying" || savedResult.state === "rejected")
                && photoPartnerMatchesDocument(generation.prompt.recoveryCanvas, photoPartnerContext()) && (
                  <button type="button" onClick={() => void retryPhotoEdit(generation).catch(reportGenerationError)}>Retry Photo edit</button>
                )}
              {savedResult.state === "invalid" && <div role="status">There is no complete result to apply. Generate a new result to continue.</div>}
            </div>
          )}
          <ClaudeChat
            appId="xdesign"
            compactRail
            name={acfg.name}
            subtitle={acfg.subtitle}
            accentColor={acfg.accentColor}
            systemPrompt={acfg.systemPrompt}
            openingLine={
              !photoActive && !activeToolMode && thread.messages.length === 0 && acfg.openingLineEnabled
                ? acfg.openingLine
                : undefined
            }
            suggestionChips={!photoActive && !activeToolMode && acfg.chipsEnabled ? acfg.chips : []}
            placeholder={
              activeToolMode
                ? TOOL_MODES[activeToolMode].placeholder
                : photoActive ? "Ask about this image or describe an edit…" : PARTNER_PLACEHOLDERS[context]
            }
            messages={chatMessages}
            running={partnerBusy}
            fabricating={designBusy || preparingResult || generatingImage || editingCanvas}
            sessionScope={JSON.stringify([thread.threadId, projectId, context, infinityBoardId, pencilPageId ?? activePageId, photoDocumentId, activeToolMode])}
            sessionOwnerId={thread.threadId}
            persistFollowUpChat={createOnly => persistCurrentAppChat("xdesign", thread.threadId, createOnly)}
            turnError={thread.error}
            composerAccessory={() => (thread.error || thread.resumableTurnId) && <div className="ot-agent-notice ot-agent-resume">
              {thread.error && <div role="status">{thread.error}</div>}
              {thread.resumableTurnId && <button type="button" onClick={() => void resume()}>Resume saved run</button>}
            </div>}
            cost={thread.totalCostUsd}
            onSend={handleSend}
            onSteer={thread.steeringReady && !thread.queuedSteering ? text => steerAppTurn("xdesign", thread.threadId, text) : undefined}
            queuedSteering={thread.queuedSteering}
            unsentSteering={thread.unsentSteering}
            clearUnsentSteering={() => useAppChat.getState().clearUnsentSteering("xdesign", thread.threadId)}
            onCancel={generatingImage || (designBusy && !applyingGeneration.current) ? undefined : handleCancel}
            onNewChat={() => { if (!partnerBusy) newThread("xdesign"); }}
            onFork={messageId => forkAppChat("xdesign", messageId)}
          />
        </div>
      )}
      {!collapsed && (
        <div
          className="xd-claude-resize"
          onMouseDown={resize.onMouseDown}
          title="Drag to resize"
        />
      )}
    </div>
  );

  return createPortal(rail, document.body);
}
