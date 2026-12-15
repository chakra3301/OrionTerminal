import { forWorkflow, PartialRun } from "@/features/agents/workflowBudget";
import { codeProgress } from "./checkEvidence";
import { create } from "zustand";
import { ulid } from "ulid";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { appAllowedTools, appFirstTurnPreamble } from "@/store/appConfigStore";
import { dispatchSend, dispatchCancel, dispatchAppResume, toRuntimeHistory } from "@/features/agents/dispatchSend";
import { fxTaskIntent, FX_TASK_HELP } from "./fxTaskIntent";
import type { FxTask } from "./fxTask";
import { archivesIntent, ARCHIVES_HELP } from "./archivesIntent";
import type { ArchivesAttachment, ArchivesTask } from "./archivesResearch";
import { empTaskIntent, EMP_TASK_EXAMPLE, EMP_TASK_HELP } from "./empTaskIntent";
import { EMP_APP_ID, empTaskMessage, restoreEmpTask, type EmpTask } from "./empTask";
import { publishEmpContext } from "./empContext";
import { codeTaskIntent, CODE_TASK_HELP, RESEARCH_CODE_EXAMPLE } from "./codeTaskIntent";
import type { CodeTask } from "./codeTask";
import { websiteBrief, websiteRevisionBrief } from "./websiteIntent";
import type { WebsiteBuild, WebsiteResult } from "./websiteWorkflow";
import type { RevisionTarget, WebsiteRevision } from "./websiteRevision";
import { log } from "@/lib/log";
import { ipc } from "@/lib/ipc";
import { upsertChat, getChatById, getOrionRunCheckpoint, listAllChats, getAppState, setAppState, deleteAppState, type OrionRunCheckpoint } from "@/lib/db";
import type { WikiSource } from "./archivesWiki";
import { rosieConversationContext } from "./recentContext";
import { serialQueue } from "@/lib/serialQueue";
import { scheduledResearchIntent, SCHEDULE_RESEARCH_HELP } from "./scheduledResearchIntent";
import { listScheduledResearch, scheduleResearch } from "./scheduledResearch";
import { taskPresentation } from "./taskPresentation";
import { archivesWorkVersion, codeWorkVersion, scheduledWorkVersion, websiteWorkVersion } from "./workVersion";
import type { WorkVersion } from "@/features/memory/sharedMemory";
import { AmbiguousTaskTarget } from "./taskTarget";
import type { openWorkflowTask } from "@/features/agents/workflowTasks";
import type { Tab as BrowserTab } from "@/apps/browser/browserSession";
import { browserCommand } from "./slashCommands";

/** Claude Code stream-json content blocks. The subprocess emits these
 * inside `assistant` events; `user` events carry matching tool_result
 * blocks. Identical to the shape `chatStore` already uses for Orion's
 * Orix47 rail. */
export type RosieContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown }
  | { type: string; [k: string]: unknown };

/** UI-friendly message shape. Assistant messages may stream — `content`
 * is replaced with a full snapshot on every `assistant` event from the
 * subprocess. User messages stay as plain text. */
export type RosieMessage = {
  id: string;
  role: "user" | "assistant";
  content: string | RosieContentBlock[];
  /** UI-only flag: assistant is mid-stream. */
  pending?: boolean;
  interrupted?: boolean;
  partial?: boolean;
  steering?: boolean;
  website?: WebsiteResult;
  websiteBuild?: WebsiteBuild;
  revision?: WebsiteRevision;
  fxTask?: FxTask;
  codeTask?: CodeTask;
  archivesTask?: ArchivesTask;
  scheduledResearch?: true;
  empTask?: EmpTask;
  wikiSources?: WikiSource[];
  workVersion?: WorkVersion;
  taskTiming?: { startedAt: number; finishedAt?: number };
};

/** Inline tool-use chip the UI renders alongside the assistant text. */
export type ToolCall = {
  id: string;
  name: string;
  input: unknown;
  result?: unknown;
  state: "running" | "ok" | "error";
};

type ArchivesTarget = { attachment: ArchivesAttachment; destination: "website" | "code" };

type RosieState = {
  open: boolean;
  /** Stable id for the whole conversation (multiple turns). Used as the
   * primary key in the `chats` table so we upsert into the same row across
   * turns instead of accumulating rows. */
  threadId: string;
  /** Auto-derived title — first user message, truncated. */
  title: string;
  messages: RosieMessage[];
  /** Tool calls indexed by tool_use id; rendered as chips in the UI. */
  toolCalls: Record<string, ToolCall>;
  running: boolean;
  resumableTurnId: string | null;
  error: string | null;
  /** Recent stderr lines from the claude subprocess. Surfaced in the UI as
   * a diagnostic dropdown so silent failures aren't truly silent. Capped
   * at 50 lines; oldest dropped first. */
  stderrLines: string[];
  /** Cost the subprocess reports per turn (subscription users see 0). */
  totalCostUsd: number;
  /** Timestamp the conversation was first opened — used as created_at in DB. */
  createdAt: number;
  /** Updated per turn — used for sort order. */
  updatedAt: number;
  /** Active chat id used for runtime events and cancellation. */
  activeStreamId: string | null;
  /** Wall-clock ms when the current turn began — drives the elapsed timer
   * on the background task chip. Null when idle. */
  turnStartedAt: number | null;

  /** Text the input component should adopt on next render (e.g. populated
   * by the voice transcriber). Consumed by the input's effect and cleared
   * after — store is the SSOT, input local state is downstream. */
  pendingInput: string | null;
  /** TTS toggle — when true, R.O.S.I.E speaks each completed assistant turn
   * aloud via the browser's SpeechSynthesis API. Persisted across launches
   * via app_state below. */
  ttsEnabled: boolean;

  /** Whether the floating 3D companion is on screen. Default true ("always
   * visible"); flung off-screen → false until summoned again. Session-only —
   * a relaunch brings her back. */
  companionVisible: boolean;

  revisionTarget: RevisionTarget | null;
  archivesTarget: ArchivesTarget | null;
  specialistCommitting: boolean;
  selectRevisionTarget: (target: RevisionTarget | null) => void;
  selectArchivesTarget: (target: ArchivesTarget | null) => void;
  resumeWebsite: (id: string) => Promise<void>;
  resumeRevision: (id: string) => Promise<void>;
  resumeFxTask: (id: string, choice?: number) => Promise<void>;
  resumeCodeTask: (id: string, choice?: number) => Promise<void>;
  resumeArchivesTask: (id: string) => Promise<void>;
  actOnEmpTask: (id: string, action: "check" | "stop" | "resume") => Promise<void>;
  openPanel: () => void;
  closePanel: () => void;
  togglePanel: () => void;
  spawnCompanion: () => void;
  dismissCompanion: () => void;
  newConversation: () => void;
  forkConversation: (messageId: string) => Promise<void>;
  send: (text: string, browserTab?: BrowserTab) => Promise<void>;
  resumeSavedRun: () => Promise<void>;
  steeringReady: boolean;
  queuedSteering: string | null;
  steer: (text: string) => Promise<boolean>;
  cancel: () => void;
  setTtsEnabled: (v: boolean) => void;
  /** Replace store state with a thread loaded from DB. Used to resume the
   * last R.O.S.I.E conversation on app boot or to switch between past chats. */
  loadThread: (threadId: string) => Promise<boolean>;
  /** Restore the chat that was active when the user last used Rosie. */
  restoreActiveThread: () => Promise<void>;
  /** Inject text into the panel's input field (without sending). Used by
   * the voice flow + any future "fill from elsewhere" entry points. */
  setPendingInput: (text: string | null) => void;
};

const SYSTEM_PROMPT = [
  "You are R.O.S.I.E (Recursive Oracle: Sentient Interface Entity), Orion Studio's central organizer and cross-app collaborator.",
  "Archives 47 holds notes, journals, projects, media and mood boards. Orion is the code editor and terminal. XDesign contains design, image and FX workspaces. Installed apps such as EMP have their own capabilities and authority; inspect exposed tools rather than assuming access.",
  "Start cross-app work with orion_get_context, then retrieve relevant archive/project information. Use the supplied Archives Wiki excerpts when they answer the user's question, and open individual sources when their detail is needed. Use orion_recent_activity for recent events, not as a substitute for reading their source. Recent messages, saved records and retrieved evidence provide continuity. Distinguish user preferences from guesses and never claim to remember information you did not retrieve.",
  "Use /browse with a brief to run a browser task. A leading URL opens a tab in Rosie’s space. Otherwise Rosie uses the selected tab. Use /browse --visual to include screenshots of the visible page.",
  "Use available app tools to act. The orion_fx_* tools can discover controls, build editable layers, transform/group objects, author events, variables, breakpoints and variations, and render previews. For custom FX shaders, preview, inspect the actual image, refine and commit the preview. Inspect the active project/selection before changing it. Preserve existing work and respect locked objects. If you change a breakpoint or variation, restore the user's context.",
  "For a website or other multi-app request, carry one coherent brief across copy, design, assets, FX and implementation. Keep artifact IDs/paths and source attribution so outputs can be reused in another app. Use a real image generation capability when exposed; do not invent assets or claim generation without it. Use existing filesystem/code tools for implementation and verify the result. Make deliberate typography, palette, spacing and motion choices; avoid generic decoration or unrequested neon.",
  `For an explicit EMP delegation, the user can send ${EMP_TASK_EXAMPLE}. The EMP task card tracks a linked chat and supports Stop, checking progress, and Resume. Shared context includes statuses for linked EMP tasks in the current Rosie chat. Ordinary chat cannot independently start EMP work.`,
  "App assistants have separate conversations and model preferences. Rosie’s website workflow starts when the user says Build a website or uses /website followed by a brief. The user can revise a linked Rosie website from its result or with /revise. For a saved FX project, the user can delegate directly to FX Assist with /fx \"Project name\": followed by a brief, or /fx \"Project name\" / \"Board name\": followed by a brief for an Infinity board. Use /code with a quoted Orion project name, a colon, and the coding brief to delegate to Orion. Ordinary chat has the listed tools and does not start general app delegation. Opening an app does not delegate work.",
  `To research Archives and update an existing Orion project in a single task, use ${RESEARCH_CODE_EXAMPLE}.`,
  "Style: concise, friendly and direct. Take action on authorized non-destructive work. Report what changed, what was verified and any remaining limitation.",
].join("\n");

function freshThreadState(): Pick<
  RosieState,
  | "threadId"
  | "title"
  | "messages"
  | "toolCalls"
  | "running"
  | "resumableTurnId"
  | "error"
  | "stderrLines"
  | "totalCostUsd"
  | "createdAt"
  | "updatedAt"
  | "activeStreamId"
  | "turnStartedAt"
  | "steeringReady"
  | "queuedSteering"
> {
  const now = Date.now();
  return {
    threadId: ulid(),
    title: "",
    messages: [],
    toolCalls: {},
    running: false,
    resumableTurnId: null,
    error: null,
    stderrLines: [],
    totalCostUsd: 0,
    createdAt: now,
    updatedAt: now,
    activeStreamId: null,
    turnStartedAt: null,
    steeringReady: false,
    queuedSteering: null,
  };
}

/** Human label for what R.O.S.I.E is doing right now, derived from store
 * state. Used by the background task chip + in-panel status. */
export function currentActivity(s: RosieState): string {
  if (!s.running) return "idle";
  // A running tool wins — show which one.
  const runningTool = Object.values(s.toolCalls).find(
    (t) => t.state === "running",
  );
  if (runningTool) {
    const pretty = runningTool.name.replace(/^mcp__[^_]+__/, "");
    return `running ${pretty}`;
  }
  // Pending assistant with text yet? → responding, else thinking.
  const pending = s.messages.find((m) => m.pending);
  if (pending) {
    if (pending.empTask) return pending.empTask.state === "stopping" ? "stopping EMP…" : "working with EMP…";
    if (pending.fxTask) return "editing FX…";
    if (pending.codeTask) return "working in Orion…";
    if (pending.archivesTask) return "researching Archives…";
    if (pending.websiteBuild) return "building the website…";
    if (pending.scheduledResearch) return "scheduling research…";
    const hasText =
      typeof pending.content === "string"
        ? pending.content.length > 0
        : pending.content.some((b) => b.type === "text");
    return hasText ? "responding…" : "thinking…";
  }
  return "working…";
}

let specialistRun: AbortController | null = null;
let empRun: { id: string; stop: () => void } | null = null;
let stopChatRun: (() => void) | null = null;
let threadLoad = 0;
const saveThreadSelection = serialQueue();

function rememberActiveThread(id: string): Promise<void> {
  return saveThreadSelection(() => setAppState("rosie.activeThread", id))
    .catch(error => log.warn("Could not save Rosie’s active conversation", error));
}

export const useRosie = create<RosieState>((set, get) => ({
  open: false,
  pendingInput: null,
  ttsEnabled: false,
  companionVisible: true,
  ...freshThreadState(),

  revisionTarget: null,
  archivesTarget: null,
  specialistCommitting: false,
  selectRevisionTarget: (revisionTarget) => set(revisionTarget ? { revisionTarget, archivesTarget: null } : { revisionTarget }),
  selectArchivesTarget: (archivesTarget) => set(archivesTarget ? { archivesTarget, revisionTarget: null } : { archivesTarget }),
  resumeWebsite: async (id) => {
    const build = get().messages.find(message => message.id === id)?.websiteBuild;
    if (get().running || specialistRun || !build || !["paused", "failed"].includes(build.state)) return;
    await runWebsiteTurn(id, build);
  },
  resumeRevision: async (id) => {
    const revision = get().messages.find(message => message.id === id)?.revision;
    if (get().running || specialistRun || !revision || revision.state === "done" || revision.state === "partial") return;
    await runRevisionTurn(id, revision);
  },

  resumeFxTask: async (id, choice) => {
    const task = get().messages.find(message => message.id === id)?.fxTask;
    if (get().running || specialistRun || !task || (task.state !== "paused" && task.state !== "failed")) return;
    const selected = choice === undefined ? undefined : task.targetChoices?.[choice];
    if (task.targetChoices?.length && !selected) return;
    await runFxTaskTurn(selected ? { ...task, request: { ...task.request, project: selected.project, board: selected.board } } : task);
  },

  resumeCodeTask: async (id, choice) => {
    const task = get().messages.find(message => message.id === id)?.codeTask;
    if (get().running || specialistRun || !task || task.pendingWrite || (task.state !== "paused" && task.state !== "failed")) return;
    const selected = choice === undefined ? undefined : task.targetChoices?.[choice];
    if (task.targetChoices?.length && !selected) return;
    await runCodeTaskTurn(selected ? { ...task, request: { ...task.request, project: selected.project } } : task);
  },
  resumeArchivesTask: async (id) => {
    const task = get().messages.find(message => message.id === id)?.archivesTask;
    if (get().running || specialistRun || !task || (task.state !== "paused" && task.state !== "failed")) return;
    await runArchivesTurn(task);
  },
  actOnEmpTask: async (id, action) => {
    if (action === "stop" && empRun?.id === id) { empRun.stop(); return; }
    const task = get().messages.find(message => message.id === id)?.empTask;
    if (get().running || specialistRun || !task?.threadId) return;
    if (action === "resume" && (!task.canResume || task.state !== "stopped")) return;
    if (action !== "resume" && !["disconnected", "needs-input", "idle"].includes(task.state)) return;
    await runEmpTurn(task, action);
  },

  openPanel: () => set({ open: true }),
  closePanel: () => set({ open: false }),
  togglePanel: () => set((s) => ({ open: !s.open })),
  spawnCompanion: () => set({ companionVisible: true }),
  dismissCompanion: () => set({ companionVisible: false }),
  setPendingInput: (pendingInput) => set({ pendingInput }),
  setTtsEnabled: (ttsEnabled) => {
    set({ ttsEnabled });
    if (!ttsEnabled) {
      // Cut off any in-flight speech immediately on disable.
      void import("@/lib/voiceSpeak").then((m) => m.stopSpeaking());
    }
    // Persist the toggle so it sticks across launches.
    void import("@/lib/db").then((m) =>
      m.setAppState("rosie.ttsEnabled", ttsEnabled),
    );
  },

  newConversation: () => {
    if (get().running || specialistRun) return;
    threadLoad++;
    set({ ...freshThreadState(), revisionTarget: null, archivesTarget: null });
    void rememberActiveThread("");
  },

  forkConversation: async messageId => {
    const source = get();
    if (source.running || specialistRun) return;
    const index = source.messages.findIndex(message => message.id === messageId && message.role === "assistant" &&
      !message.pending && !message.interrupted && !!buildSearchableText([message]).trim());
    if (index < 0) return;
    const branch = { ...freshThreadState(), title: `${source.title || "Conversation"} · branch`,
      messages: source.messages.slice(0, index + 1).filter(message => !message.pending && !message.interrupted)
        .map((message): RosieMessage => ({ id: ulid(), role: message.role, content: buildSearchableText([message]) })),
    };
    const ticket = ++threadLoad;
    try {
      await persistThread(true);
      if (ticket !== threadLoad || get().running) return;
      await saveThreadSnapshot(branch, true);
      if (ticket !== threadLoad || get().running) return;
      set({ ...branch, revisionTarget: null, archivesTarget: null, pendingInput: null });
      await rememberActiveThread(branch.threadId);
    } catch (error) {
      if (ticket === threadLoad) set({ error: error instanceof Error ? error.message : String(error) });
    }
  },

  send: async (text: string, browserTab?: BrowserTab) => {
    const value = text.trim();
    if (!value || get().running || specialistRun) return;
    threadLoad++;
    const archivesTarget = get().archivesTarget;
    const codeRequest = codeTaskIntent(value);
    const brief = websiteBrief(value);
    if (!browserTab && archivesTarget?.destination === "website" && !brief) {
      set({ error: "Start your website brief with /website, or remove the Archives attachment." });
      return;
    }
    if (!browserTab && archivesTarget?.destination === "code" && (!codeRequest || codeRequest === "invalid")) {
      set({ error: CODE_TASK_HELP });
      return;
    }
    const userMsg: RosieMessage = {
      id: ulid(),
      role: "user",
      content: value,
    };
    const pendingId = ulid();
    const pinned = get().revisionTarget;
    const scheduled = !archivesTarget && !pinned ? scheduledResearchIntent(value) : null;
    if (scheduled !== null) {
      set(state => ({
        messages: [...state.messages, userMsg, {
          id: pendingId, role: "assistant", content: scheduled === "invalid" ? SCHEDULE_RESEARCH_HELP : "",
          ...(scheduled === "invalid" ? {} : { scheduledResearch: true as const }),
        }],
        title: state.title || value.slice(0, 80),
        updatedAt: Date.now(),
        running: true,
        error: null,
      }));
      try {
        await persistThread(true);
        if (scheduled !== "invalid") await scheduleResearch(pendingId, get().threadId, scheduled.question, scheduled.dueAt, scheduled.work);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        patchTaskMessage(pendingId, { content: reason });
        set({ error: reason });
        await persistThread();
      } finally {
        set({ running: false });
      }
      return;
    }
    const revisionBrief = pinned ? (websiteRevisionBrief(value) ?? value) : websiteRevisionBrief(value);
    const targets = new Map<string, RevisionTarget>();
    if (revisionBrief !== null && !pinned) {
      for (const { website } of get().messages) {
        if (website?.siteId && website.designId) targets.set(website.siteId, { ...website, siteId: website.siteId, designId: website.designId });
      }
    }
    const matched = [...targets.values()].filter(target => {
      const name = target.title.split(" — ")[0]?.trim().toLowerCase();
      return name && revisionBrief?.toLowerCase().includes(name);
    });
    const available = matched.length ? matched : [...targets.values()];
    const target = pinned ?? (available.length === 1 ? available[0] : null);
    set((s) => ({
      messages: [
        ...s.messages,
        userMsg,
        { id: pendingId, role: "assistant", content: "", pending: true },
      ],
      // First user message becomes the conversation title (capped). Later
      // turns don't overwrite it.
      title: s.title || value.slice(0, 80),
      error: null,
      resumableTurnId: null,
      archivesTarget: browserTab ? s.archivesTarget : null,
    }));
    const browserBrief = browserCommand(value);
    if (browserBrief !== null) {
      const controller = new AbortController();
      specialistRun = controller;
      set({ running: true, turnStartedAt: Date.now() });
      try {
        await persistThread(true);
        const { runBrowserTask } = await import("@/apps/browser/browserAgent");
        const result = await runBrowserTask(browserBrief, {
          tab: browserTab, signal: controller.signal, onOpen: () => set({ open: false }),
        });
        const sources = result.sources.map(source => source.url).join("\n");
        patchTaskMessage(pendingId, { content: [result.answer, sources].filter(Boolean).join("\n\n"), pending: false });
      } catch (error) {
        patchTaskMessage(pendingId, { content: error instanceof Error ? error.message : String(error), pending: false });
      } finally {
        try { await persistThread(); }
        finally {
          if (specialistRun === controller) specialistRun = null;
          set({ running: false, turnStartedAt: null });
        }
      }
      return;
    }
    const empRequest = empTaskIntent(value);
    if (empRequest !== null) {
      if (empRequest === "invalid") {
        patchTaskMessage(pendingId, { content: [{ type: "text", text: EMP_TASK_HELP }], pending: false });
        await persistThread();
      } else {
        await runEmpTurn({ id: pendingId, request: empRequest, state: "preparing", turn: 1 }, "start");
      }
      return;
    }
    const question = codeRequest && codeRequest !== "invalid" && codeRequest.research ? null : archivesIntent(value);
    if (question !== null) {
      if (!question) {
        patchTaskMessage(pendingId, { content: [{ type: "text", text: ARCHIVES_HELP }], pending: false });
        await persistThread();
      } else {
        await runArchivesTurn({ id: pendingId, question, state: "running" });
      }
      return;
    }
    const fxRequest = fxTaskIntent(value);
    if (fxRequest !== null) {
      if (fxRequest === "invalid") {
        patchTaskMessage(pendingId, { content: [{ type: "text", text: FX_TASK_HELP }], pending: false });
        await persistThread();
      } else {
        await runFxTaskTurn({ id: pendingId, request: fxRequest, model: useModelPrefs.getState().modelFor("fx"), state: "running" });
      }
      return;
    }
    if (codeRequest !== null) {
      if (codeRequest === "invalid") {
        patchTaskMessage(pendingId, { content: [{ type: "text", text: /^\/research-code/i.test(value) ? RESEARCH_CODE_EXAMPLE : CODE_TASK_HELP }], pending: false });
        await persistThread();
      } else {
        await runCodeTaskTurn({ id: pendingId, request: codeRequest, model: useModelPrefs.getState().modelFor("orion"),
          state: "running", files: [], checks: [], archives: archivesTarget?.attachment });
      }
      return;
    }
    if (revisionBrief !== null) {
      if (!target || !revisionBrief) {
        const content = !revisionBrief ? "Describe what you want to change." :
          targets.size ? "Click Revise website under the project you want to update." :
          "Build a website with Rosie first, or open its original Rosie chat.";
        patchTaskMessage(pendingId, { content: [{ type: "text", text: content }], pending: false });
        await persistThread();
        return;
      }
      set({ revisionTarget: null });
      await runRevisionTurn(pendingId, { id: pendingId, target, brief: revisionBrief, state: "running" });
      return;
    }
    if (brief !== null) await runWebsiteTurn(pendingId, { brief, archives: archivesTarget?.attachment, state: "running" });
    else await runSubprocessTurn(pendingId, value);
  },

  resumeSavedRun: async () => {
    const { messages, running, resumableTurnId } = get();
    const replyIndex = messages.findIndex(message => message.id === resumableTurnId);
    const prompt = messages[rosiePromptIndex(messages, replyIndex)];
    const reply = messages[replyIndex];
    if (running || specialistRun || !resumableTurnId || reply?.id !== resumableTurnId ||
        prompt?.role !== "user" || typeof prompt.content !== "string") return;
    threadLoad++;
    await runSubprocessTurn(reply.id, prompt.content, true);
  },

  steer: async text => {
    const { activeStreamId, steeringReady, queuedSteering } = get();
    if (!activeStreamId || !steeringReady || queuedSteering || !text.trim()) return false;
    set({ queuedSteering: text });
    try {
      await ipc.runtimeSteer(activeStreamId, text);
      return true;
    } catch (error) {
      if (get().queuedSteering === text) set({ queuedSteering: null, error: error instanceof Error ? error.message : String(error) });
      return false;
    }
  },

  cancel: () => {
    if (empRun) { empRun.stop(); return; }
    if (specialistRun) { if (!get().specialistCommitting) specialistRun.abort(); return; }
    stopChatRun?.();
  },

  loadThread: async (threadId: string) => {
    if (get().running || specialistRun) return false;
    const load = ++threadLoad;
    try {
      const row = await getChatById(threadId);
      if (!row || row.origin !== "rosie" || load !== threadLoad || get().running || specialistRun) return false;
      let messages: RosieMessage[] = [];
      try {
        const parsed = JSON.parse(row.messages_json);
        if (Array.isArray(parsed)) messages = parsed as RosieMessage[];
      } catch {
        messages = [];
      }
      messages = messages.map(message => message.websiteBuild?.state === "running" ? {
        ...message,
        pending: false,
        websiteBuild: { ...message.websiteBuild, state: "paused" },
        content: [{ type: "text", text: "Studio closed during this website build. Resume to continue from the last saved step." }],
      } : message.empTask ? restoreEmpMessage(message, message.empTask) :
        message.archivesTask?.state === "running" ? {
        ...message,
        pending: false,
        archivesTask: { ...message.archivesTask, state: "paused" },
        content: [{ type: "text", text: "Studio closed during this research. Resume to search Archives again." }],
      } : message.codeTask?.state === "running" ? {
        ...message,
        pending: false,
        codeTask: { ...message.codeTask, state: "paused" },
        content: [{ type: "text", text: message.codeTask.pendingWrite
          ? `Studio closed while saving ${message.codeTask.pendingWrite}. Inspect the file in Orion before starting another task.`
          : "Studio closed during this coding task. Resume to continue from the last saved step." }],
      } : message.fxTask?.state === "running" ? {
        ...message,
        pending: false,
        fxTask: { ...message.fxTask, state: "paused" },
        content: [{ type: "text", text: "Studio closed during this FX task. Resume to continue from the saved draft." }],
      } : message.revision?.state === "running" ? {
        ...message,
        pending: false,
        revision: { ...message.revision, state: "paused" },
        content: [{ type: "text", text: "Studio closed during this revision. Resume to continue from the saved step." }],
      } : message);
      const checkpoint = messages.some(message => message.pending || message.interrupted)
        ? await readRosieCheckpoint(threadId) : null;
      if (load !== threadLoad || get().running || specialistRun) return false;
      let recovered: { turnId: string; user: string; assistant: string } | undefined;
      let repaired = false;
      messages = messages.map((message, index) => {
        if (message.role !== "assistant" || (!message.pending && !message.interrupted)) return message;
        const receipt = checkpoint?.turn_id === message.id ? checkpoint : null;
        if (receipt?.state === "completed") {
          repaired = true;
          const prompt = messages[rosiePromptIndex(messages, index)];
          if (prompt?.role === "user" && typeof prompt.content === "string") {
            recovered = { turnId: message.id, user: prompt.content, assistant: receipt.answer };
          }
          return { ...message, content: receipt.answer, pending: false, interrupted: false, partial: !!receipt.partial };
        }
        if (!message.pending) return message;
        repaired = true;
        return { ...message, content: interruptedChatMessage(receipt), pending: false, interrupted: true };
      });
      // Website task blocks include their status and detail. Older chat
      // blocks only expose the original tool call.
      const toolCalls: Record<string, ToolCall> = {};
      for (const m of messages) {
        if (m.role !== "assistant" || typeof m.content === "string") continue;
        for (const b of m.content) {
          if (b.type === "tool_use") {
            const tu = b as Pick<ToolCall, "id" | "name" | "input"> & Partial<Pick<ToolCall, "state" | "result">>;
            toolCalls[tu.id] = {
              id: tu.id,
              name: tu.name,
              input: tu.input,
              state: m.websiteBuild ? tu.state ?? "ok" : "ok",
              result: m.websiteBuild ? tu.result : undefined,
            };
          }
        }
      }
      set({
        threadId: row.id,
        revisionTarget: null,
        archivesTarget: null,
        title: row.title,
        messages,
        toolCalls,
        running: false,
        resumableTurnId: checkpoint && rosieCanResume(checkpoint) &&
          messages.filter(message => message.role === "assistant" && !message.scheduledResearch).at(-1)?.id === checkpoint.turn_id
          ? checkpoint.turn_id : null,
        error: null,
        stderrLines: [],
        totalCostUsd: row.total_cost_usd,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        activeStreamId: null,
        turnStartedAt: null,
        steeringReady: false,
        queuedSteering: null,
      });
      await rememberActiveThread(row.id);
      if (repaired) {
        if (recovered) await saveWikiChat(threadId, recovered.turnId, recovered.user, recovered.assistant);
        if (load === threadLoad && get().threadId === threadId) await persistThread();
      }
      return true;
    } catch (e) {
      log.warn("loadThread failed", e);
      return false;
    }
  },

  restoreActiveThread: async () => {
    const load = threadLoad;
    try {
      const active = await getAppState<string>("rosie.activeThread");
      if (active === "" || load !== threadLoad) return;
      if (active) {
        if (await get().loadThread(active) || load + 1 !== threadLoad) return;
      }
      const fallbackLoad = threadLoad;
      const [latest] = await listAllChats(1, "rosie");
      if (latest && fallbackLoad === threadLoad) await get().loadThread(latest.id);
    } catch (e) {
      log.warn("Could not restore Rosie’s conversation", e);
    }
  },
}));

useRosie.subscribe((state, previous) => {
  if (state.messages !== previous.messages &&
      (state.messages.some(message => message.empTask) || previous.messages.some(message => message.empTask))) {
    publishEmpContext(state.messages.map(message => message.empTask));
  }
});

/** Per-turn accumulator of assistant message segments, keyed by claude's
 * message id. Each `assistant` event is a distinct message in the agentic loop
 * (thinking+tool, then more tool, then the final text). We KEEP every segment
 * so the whole process stays visible, instead of the last message replacing
 * the rest. Reset at the start of each turn. */
let turnSegments: Array<{ id: string; blocks: RosieContentBlock[] }> = [];

function patchTaskMessage(id: string, patch: Partial<RosieMessage>) {
  const now = Date.now();
  useRosie.setState(state => ({
    messages: state.messages.map(message => {
      if (message.id !== id) return message;
      const next = { ...message, ...patch };
      if (taskPresentation(next)) {
        const startedAt = state.turnStartedAt ?? message.taskTiming?.startedAt ?? now;
        next.taskTiming = { startedAt, finishedAt: next.pending ? undefined : now };
      }
      return next;
    }),
    updatedAt: now,
  }));
}

function restoreEmpMessage(message: RosieMessage, saved: EmpTask): RosieMessage {
  const task = restoreEmpTask(saved);
  return task === saved ? { ...message, pending: false } : {
    ...message, empTask: task, pending: false, content: [{ type: "text", text: empTaskMessage(task) }],
  };
}

async function runEmpTurn(initial: EmpTask, action: "start" | "check" | "stop" | "resume") {
  const controller = new AbortController();
  specialistRun = controller;
  let wantsStop = action === "stop";
  empRun = { id: initial.id, stop: () => { wantsStop = true; } };
  useRosie.setState({ running: true, specialistCommitting: false, turnStartedAt: Date.now(), stderrLines: [], error: null });
  let task = initial;
  let client: Awaited<ReturnType<typeof import("./empTask").openEmpTasks>> | undefined;
  const update = async (patch: Partial<EmpTask>, detail?: string, save = true) => {
    task = { ...task, ...patch };
    const pending = ["preparing", "starting", "running", "stopping"].includes(task.state);
    const text = [empTaskMessage(task), detail].filter(Boolean).join("\n\n");
    patchTaskMessage(task.id, { empTask: task, pending, content: [{ type: "text", text }] });
    if (save) await persistThread(true);
  };
  try {
    const [{ appRegistry }, { ipc }, { empBrokerApi, openEmpTasks, followEmpTask }] = await Promise.all([
      import("@/plugins/appRegistry"), import("@/lib/ipc"), import("./empTask"),
    ]);
    if (!appRegistry.has(EMP_APP_ID)) throw new Error("Add or enable EMP in Control Panel → Plugins, then send the brief again.");
    if (action === "start") await update({ state: "preparing" });
    client = await openEmpTasks(empBrokerApi(ipc));
    const sharedMemory = () => import("@/features/memory/sharedMemory").then(({ memoryPrompt }) =>
      memoryPrompt({ app: "emp", text: `${task.request.project}\n${task.request.brief}` }));
    if (action === "start") {
      const target = await client.resolve(task.request);
      const root = await ipc.readDirTree(target.cwd, 0);
      if (!root.is_dir) throw new Error("The EMP project folder is unavailable. Check its location in EMP.");
      const memory = await sharedMemory();
      if (wantsStop) {
        await update({ state: "failed" }, "Stopped before EMP opened a chat.");
        return;
      }
      await update({ state: "starting" });
      const thread = await client.start(task, target, memory);
      if (!thread?.id) throw new Error("EMP returned no chat ID.");
      await update({ threadId: thread.id, threadTitle: thread.title, state: "running" });
    }
    if (!task.threadId) return;
    if (action === "resume") {
      const memory = await sharedMemory();
      const previous = await client.readTurn({ ...task, threadId: task.threadId });
      const live = await client.live(task.threadId);
      if (!previous.ours || live?.owner === "terminal" || live?.status === "running" || live?.status === "needs-input" || live?.queued.length) {
        await update({ state: "taken-over", canResume: false });
        return;
      }
      if (wantsStop) return;
      await update({ state: "running", turn: task.turn + 1, stopAcknowledged: false, canResume: false, result: undefined });
      await client.resume({ ...task, threadId: task.threadId! }, memory);
    } else if (action !== "start") {
      await update({ state: "running" });
    }
    await followEmpTask(client, { ...task, threadId: task.threadId! }, () => wantsStop, update);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const state = task.threadId ? "disconnected" : task.state === "starting" ? "unlinked" : "failed";
    try { await update({ state }, detail.slice(0, 600)); } catch {
      useRosie.setState({ error: "Studio could not save this EMP task." });
    }
  } finally {
    client?.close();
    empRun = null;
    specialistRun = null;
    useRosie.setState({ running: false, turnStartedAt: null });
  }
}

async function runArchivesTurn(initial: ArchivesTask) {
  const controller = new AbortController();
  specialistRun = controller;
  useRosie.setState({ running: true, specialistCommitting: false, turnStartedAt: Date.now(), stderrLines: [], error: null });
  let task: ArchivesTask = { ...initial, state: "running" };
  const update = (text: string, pending = false) => patchTaskMessage(task.id, {
    pending, content: [{ type: "text", text }], archivesTask: task,
  });
  try {
    update("Searching Archives for notes, media, and mood boards…", true);
    await persistThread(true);
    const { runArchivesResearch } = await import("./archivesResearch");
    controller.signal.throwIfAborted();
    const { taskPreflight } = await import("@/features/agents/taskPreflight");
    const guard = await taskPreflight({
      surface: "archives", scope: () => [appFirstTurnPreamble("archives"), "research-v1:no-tools"],
      prior: task.binding, signal: controller.signal,
    });
    task = { ...task, binding: guard.binding };
    update("Searching Archives for notes, media, and mood boards…", true);
    await persistThread(true);
    const { answer, attachment } = await runArchivesResearch(task.question, controller.signal, () =>
      update("The Archives specialist is reviewing the matched sources…", true), guard.check);
    task = { ...task, state: "done", attachment };
    update(answer);
    patchTaskMessage(task.id, { workVersion: await archivesWorkVersion(task.id, answer, attachment) });
    await persistThread(true);
  } catch (error) {
    const stopped = controller.signal.aborted;
    task = { ...task, state: stopped ? "paused" : "failed", attachment: undefined };
    update(stopped ? "Archives research paused. Resume to search again." : error instanceof Error ? error.message : String(error));
    try { await persistThread(true); } catch {
      useRosie.setState({ error: "Studio could not save this Archives task." });
    }
  } finally {
    if (specialistRun === controller) specialistRun = null;
    useRosie.setState({ running: false, turnStartedAt: null });
  }
}

async function runCodeTaskTurn(initial: CodeTask) {
  const controller = new AbortController();
  specialistRun = controller;
  useRosie.setState({ running: true, specialistCommitting: false, turnStartedAt: Date.now(), stderrLines: [], error: null });
  let task: CodeTask = { ...initial, state: "running", targetChoices: undefined };
  const workflow = { id: initial.id, chatId: useRosie.getState().threadId };
  let journal: Awaited<ReturnType<typeof openWorkflowTask<CodeWorkflowCheckpoint>>> | undefined;
  let report: string | undefined;
  const update = (text: string, pending: boolean) => patchTaskMessage(task.id, {
    pending, content: [{ type: "text", text }], codeTask: task,
  });
  try {
    update("Opening the named Orion project…", true);
    await persistThread(true);
    const { resolveCodeTaskTarget, runCodeTask } = await import("./codeTask");
    controller.signal.throwIfAborted();
    const target = task.target ?? await resolveCodeTaskTarget(task.request);
    task = { ...task, target };
    if (task.request.research) {
      const { openWorkflowTask } = await import("@/features/agents/workflowTasks");
      journal = await openWorkflowTask({ ...workflow, kind: "archives-code" }, { task });
      const saved = journal.checkpoint;
      if (saved.task.id !== task.id || saved.task.target?.projectId !== target.projectId || saved.task.target.rootPath !== target.rootPath) {
        throw new Error("Reopen the original Orion workspace to continue this task.");
      }
      task = { ...saved.task, state: "running" };
      report = saved.report;
      if (task.pendingWrite) throw new Error(`Studio closed while saving ${task.pendingWrite}. Inspect the file in Orion before starting another task.`);
      if (report !== undefined) {
        task = { ...task, state: saved.task.state === "partial" ? "partial" : "done" };
        update(report, false);
        patchTaskMessage(task.id, { workVersion: await codeWorkVersion(task) });
        await persistThread(true);
        return;
      }
    }
    const { taskPreflight } = await import("@/features/agents/taskPreflight");
    const guard = await taskPreflight({
      surface: "orion", expectedSelection: task.model, signal: controller.signal, prior: task.binding, projectRoot: target.rootPath,
      scope: () => [target.projectId, appFirstTurnPreamble("orion"), appAllowedTools("orion"), "delegated-code-v1"],
    });
    task = { ...task, binding: guard.binding };
    const question = task.request.research;
    if (journal && !task.archives && question) {
      const { runArchivesResearch } = await import("./archivesResearch");
      const research = await taskPreflight({
        surface: "archives", scope: () => [appFirstTurnPreamble("archives"), "research-v1:no-tools"],
        prior: task.researchBinding, signal: controller.signal,
      });
      task = { ...task, researchBinding: research.binding };
      await journal.save({ task });
      update(`Searching Archives for sources for ${target.projectName}…`, true);
      await persistThread(true);
      const { answer, attachment } = await runArchivesResearch(question, controller.signal, () => {
        update(`Archives is reviewing sources for ${target.projectName}…`, true);
      }, forWorkflow(research.check, workflow));
      if (!attachment?.sources.length) throw new Error(answer);
      task = { ...task, archives: attachment, researchReport: answer };
      await journal.save({ task });
    }
    update(`Orion’s coding agent is working in ${target.projectName}…`, true);
    await persistThread(true);
    controller.signal.throwIfAborted();
    report = await runCodeTask({ ...task, target }, controller.signal, async (patch, status) => {
      task = { ...task, ...patch };
      await journal?.save({ task });
      update(status, true);
      await persistThread(true);
    }, journal ? forWorkflow(guard.check, workflow) : guard.check, !!journal);
    task = { ...task, state: "done" };
    await journal?.save({ task, report });
    update(report, false);
    patchTaskMessage(task.id, { workVersion: await codeWorkVersion(task) });
    await persistThread(true);
  } catch (error) {
    const stopped = controller.signal.aborted;
    const partial = error instanceof PartialRun && !stopped && !task.pendingWrite;
    task = { ...task, state: stopped ? "paused" : partial ? "partial" : "failed", targetChoices: error instanceof AmbiguousTaskTarget ? error.choices : undefined };
    const detail = stopped ? "Coding task paused. Saved files stay in the project. Resume when you’re ready." :
      partial ? [error.message, codeProgress(task), "Review unfinished work before starting another task."].join("\n\n") :
      error instanceof Error ? error.message : String(error);
    update(detail, false);
    try {
      if (partial) {
        await journal?.save({ task, report: detail });
        patchTaskMessage(task.id, { workVersion: await codeWorkVersion(task) });
      }
      await persistThread(true);
    } catch {
      useRosie.setState({ error: "Studio could not save this coding task’s progress." });
    }
  } finally {
    specialistRun = null;
    useRosie.setState({ running: false, specialistCommitting: false, turnStartedAt: null });
  }
}

type CodeWorkflowCheckpoint = { task: CodeTask; report?: string };

async function runFxTaskTurn(initial: FxTask) {
  const controller = new AbortController();
  specialistRun = controller;
  useRosie.setState({ running: true, specialistCommitting: false, turnStartedAt: Date.now(), stderrLines: [], error: null });
  let task: FxTask = { ...initial, state: "running", targetChoices: undefined };

  const update = (text: string, pending: boolean) => patchTaskMessage(task.id, {
    pending, content: [{ type: "text", text }], fxTask: task,
  });
  try {
    update("Opening the named FX scene…", true);
    await persistThread(true);
    const { resolveFxTaskTarget, runFxTask, fxTaskKey } = await import("./fxTask");
    controller.signal.throwIfAborted();
    const target = task.target ?? await resolveFxTaskTarget(task.request);
    task = { ...task, target };
    const { taskPreflight } = await import("@/features/agents/taskPreflight");
    const guard = await taskPreflight({
      surface: "fx", expectedSelection: task.model, signal: controller.signal, prior: task.binding,
      scope: () => [target.projectId, target.boardId, "delegated-fx-v1"],
    });
    task = { ...task, binding: guard.binding };
    update("Preparing the FX Assist draft…", true);
    await persistThread(true);
    const result = await runFxTask({ ...task, target }, controller.signal,
      status => update(status, true),
      () => useRosie.setState({ specialistCommitting: true }), guard.check);
    task = { ...task, state: "done" };
    update(result.answer, false);
    patchTaskMessage(task.id, { workVersion: { scope: "xdesign", artifactId: task.id, revision: result.revision } });
    await persistThread(true);
    await deleteAppState(fxTaskKey(task.id)).catch(error => log.warn("Could not remove completed FX task draft", error));
  } catch (error) {
    const stopped = controller.signal.aborted;
    task = { ...task, state: stopped ? "paused" : error instanceof Error && error.name === "FxTaskConflict" ? "conflict" : "failed",
      targetChoices: error instanceof AmbiguousTaskTarget ? error.choices : undefined };
    update(stopped ? "FX task paused. Resume to continue from the saved draft." :
      error instanceof Error ? error.message : String(error), false);
    try { await persistThread(true); } catch {
      useRosie.setState({ error: "Studio could not save this FX task’s progress." });
    }
  } finally {
    specialistRun = null;
    useRosie.setState({ running: false, specialistCommitting: false, turnStartedAt: null });
  }
}

async function runRevisionTurn(messageId: string, initial: WebsiteRevision) {
  const controller = new AbortController();
  specialistRun = controller;
  useRosie.setState({ running: true, specialistCommitting: false, turnStartedAt: Date.now(), stderrLines: [], error: null });
  let revision: WebsiteRevision = { ...initial, state: "running" };

  const update = (text: string, pending: boolean, website?: WebsiteResult) => patchTaskMessage(messageId, {
    pending, content: [{ type: "text", text }], revision, website,
  });
  try {
    update("Opening the existing website and XDesign project.", true);
    await persistThread(true);
    const { runWebsiteRevision } = await import("./websiteRevision");
    controller.signal.throwIfAborted();
    const { summary, result } = await runWebsiteRevision(revision, controller.signal, async (patch, status) => {
      revision = { ...revision, ...patch };
      update(status, true);
      await persistThread(true);
    }, () => useRosie.setState({ specialistCommitting: true }), useRosie.getState().threadId);
    revision = { ...revision, state: "done", previewBefore: revision.id };
    update(summary, false, result);
    await persistThread(true);
  } catch (error) {
    const stopped = controller.signal.aborted;
    revision = { ...revision, state: stopped ? "paused" : error instanceof PartialRun ? "partial" : "failed" };
    update(stopped ? "Revision paused. Resume to continue from the saved step." :
      error instanceof PartialRun ? error.message + " The website revision is unfinished. No new revision was applied." :
      error instanceof Error ? error.message : String(error), false);
    try { await persistThread(true); } catch {
      useRosie.setState({ error: "Studio could not save this revision’s progress." });
    }
  } finally {
    specialistRun = null;
    useRosie.setState({ running: false, specialistCommitting: false, turnStartedAt: null });
  }
}

async function runWebsiteTurn(pendingId: string, build: WebsiteBuild) {
  if (!build.brief) {
    patchTaskMessage(pendingId, { content: "Add a brief after /website to start the build.", pending: false });
    await persistThread();
    return;
  }
  const controller = new AbortController();
  specialistRun = controller;
  const { threadId: chatId } = useRosie.getState();
  useRosie.setState({ running: true, specialistCommitting: false, turnStartedAt: Date.now(), stderrLines: [], error: null });
  const blocks: RosieContentBlock[] = [];
  patchTaskMessage(pendingId, { websiteBuild: { ...build, state: "running" }, pending: true, content: "Opening the website build…" });
  let state: WebsiteBuild["state"] = "done";
  try {
    await persistThread(true);
    const { runWebsiteWorkflow } = await import("./websiteWorkflow");
    controller.signal.throwIfAborted();
    const answer = await runWebsiteWorkflow({ id: pendingId, chatId, build }, controller.signal, (stage, status, detail) => {
      const id = `${pendingId}-${stage}`;
      const call: ToolCall = { id, name: stage, input: {}, state: status, result: detail };
      const index = blocks.findIndex(block => block.type === "tool_use" && block.id === id);
      const block = { type: "tool_use", ...call };
      if (index < 0) blocks.push(block);
      else blocks[index] = block;
      useRosie.setState(prior => ({ toolCalls: { ...prior.toolCalls, [id]: call } }));
      patchTaskMessage(pendingId, { content: [...blocks] });
    }, async site => {
      patchTaskMessage(pendingId, { website: site });
      if (!site.siteId) await persistThread(true);
    }, specialistCommitting => useRosie.setState({ specialistCommitting }));
    blocks.push({ type: "text", text: answer });
  } catch (error) {
    state = controller.signal.aborted ? "paused" : error instanceof PartialRun ? "partial" : "failed";
    blocks.push({ type: "text", text: controller.signal.aborted
      ? "Website build paused. Resume to continue from the last saved step."
      : error instanceof Error ? error.message : String(error) });
  } finally {
    patchTaskMessage(pendingId, { content: [...blocks], pending: false, websiteBuild: { ...build, state } });
    useRosie.setState({ updatedAt: Date.now() });
    try { await persistThread(true); } catch {
      useRosie.setState({ error: "Studio could not save the website’s chat message. Reopen this chat to recover the last saved step." });
    } finally {
      specialistRun = null;
      useRosie.setState({ running: false, specialistCommitting: false, turnStartedAt: null });
    }
  }
}

async function readRosieCheckpoint(threadId: string): Promise<OrionRunCheckpoint | null> {
  try { return await getOrionRunCheckpoint(threadId); }
  catch (error) { log.warn("Could not read Rosie’s saved run", error); return null; }
}

function rosieCanResume(receipt: OrionRunCheckpoint | null) {
  return !!receipt && !receipt.tool_in_flight && (receipt.can_resume || receipt.resume_connector === "codex_cli");
}

function interruptedChatMessage(receipt: OrionRunCheckpoint | null, reason = "The previous reply was interrupted."): string {
  if (receipt?.tool_in_flight) return `${reason} Check the outcome of ${receipt.tool_in_flight} before continuing.`;
  if (receipt?.tools_finished) {
    const count = receipt.tools_finished;
    const summary = `${count} tool ${count === 1 ? "step was" : "steps were"} recorded.`;
    return `${reason} ${summary}${rosieCanResume(receipt) ? "" : " Review any changes before continuing."}`;
  }
  return reason;
}

async function saveWikiChat(threadId: string, turnId: string, user: string, assistant: string): Promise<void> {
  try {
    const { recordWikiChat } = await import("./wikiTopics");
    await recordWikiChat({ threadId, turnId, user, assistant });
  } catch (error) {
    log.warn("Could not save the Wiki chat input", error);
  }
}

async function runSubprocessTurn(pendingMessageId: string, userText: string, resume = false): Promise<void> {
  const { threadId: chatId, messages } = useRosie.getState();
  const value = useModelPrefs.getState().modelFor("rosie");
  turnSegments = [];
  useRosie.setState({ running: true, resumableTurnId: null, error: null, activeStreamId: chatId, stderrLines: [], turnStartedAt: Date.now() });
  if (resume) patchTaskMessage(pendingMessageId, { pending: true, interrupted: false, content: "" });

  const unlisten: UnlistenFn[] = [];
  let stopped = "";
  let confirmed = false;
  let resultError = "";
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let dispatched = false;
  let steeringSaves = Promise.resolve();
  const stop = (reason: string) => {
    if (stopped) return;
    stopped = reason;
    if (dispatched) void dispatchCancel(chatId, value).catch(error => log.warn("Could not stop Rosie’s run", error));
  };
  stopChatRun = () => stop("Response stopped.");
  const armWatchdog = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => stop("Rosie stopped after 180 seconds without a response."), 180_000);
  };
  try {
    // Commit the prompt and the assistant slot before any connector can act.
    await persistThread(true);
    if (stopped) throw new Error(stopped);
    const promptIndex = rosiePromptIndex(messages, messages.findIndex(message => message.id === pendingMessageId));
    const earlier = messages.slice(0, promptIndex).filter(message => !message.interrupted);
    const previous = messages[promptIndex - 1];
    const decision = messages[promptIndex];
    const results = earlier.some(message => message.scheduledResearch)
      ? await listScheduledResearch(chatId).catch(error => { log.warn("Could not read scheduled task results", error); return []; })
      : [];
    const completed = new Map(results.filter(task => task.state === "done").map(task => [task.id, task]));
    const reviewedSchedule = previous?.scheduledResearch ? completed.get(previous.id) : undefined;
    const reviewedArtifact = previous?.workVersion ?? websiteWorkVersion(previous?.website) ??
      (reviewedSchedule && await scheduledWorkVersion(reviewedSchedule));
    if (reviewedArtifact && decision?.role === "user" && previous?.role === "assistant") {
      const { learnFromMessage } = await import("@/features/memory/sharedMemory");
      await learnFromMessage("rosie", userText, true, { ...reviewedArtifact, chatId, messageId: previous.id, decisionId: decision.id });
    }
    for (const [index, message] of earlier.entries()) {
      if (message.scheduledResearch) earlier[index] = { ...message, content: completed.get(message.id)?.answer ?? "" };
    }
    const prior = toRuntimeHistory(earlier);
    const { history, previousRequest, recall } = rosieConversationContext(prior, userText);
    let wiki = await import("./wikiTopics").then(({ compiledWikiContext }) => compiledWikiContext(userText, previousRequest))
      .catch(error => { log.warn("Could not read Wiki topics", error); return null; });
    if (!wiki?.prompt) {
      wiki = await import("./archivesWiki").then(({ wikiContext }) => wikiContext(userText, previousRequest))
        .catch(error => { log.warn("Could not read Wiki notes", error); return null; });
    }
    type Exit = { chatId: string; code: number | null; error: string | null };
    let onExit!: (exit: Exit) => void;
    const exited = new Promise<Exit>(resolve => { onExit = resolve; });
    unlisten.push(await listen<{ chatId: string; event: RosieEvent }>("claude:event", ({ payload }) => {
      if (payload.chatId !== chatId) return;
      if (!stopped) armWatchdog();
      const event = payload.event;
      if (event.type === "runtime_ready" && !stopped) useRosie.setState({ steeringReady: true });
      if (event.type === "steering" && typeof event.text === "string") {
        const text = event.text;
        useRosie.setState(state => {
          const index = state.messages.findIndex(message => message.id === pendingMessageId);
          if (index < 0) return state;
          const steering: RosieMessage = { id: ulid(), role: "user", content: text, steering: true };
          return { queuedSteering: null, messages: [...state.messages.slice(0, index), steering, ...state.messages.slice(index)] };
        });
        steeringSaves = steeringSaves.then(() => persistThread());
      }
      if (event.type === "result") {
        confirmed = event.checkpoint_turn_id === pendingMessageId && event.is_error !== true;
        if (confirmed && event.partial === true) patchTaskMessage(pendingMessageId, { partial: true });
        if (event.is_error === true) resultError = "The selected model failed.";
      }
      handleEvent(pendingMessageId, event);
    }));
    unlisten.push(await listen<Exit>("claude:exit", ({ payload }) => {
      if (payload.chatId === chatId) onExit(payload);
    }));
    if (stopped) throw new Error(stopped);
    armWatchdog();
    const systemAppend = [recall, wiki?.prompt].filter(Boolean).join("\n\n");
    const request = {
      chatId,
      value,
      freshPreamble: SYSTEM_PROMPT,
      extra: systemAppend ? { systemAppend } : undefined,
      memory: { app: "rosie" as const, text: userText },
    };
    if (resume) {
      const receipt = await readRosieCheckpoint(chatId);
      if (receipt?.turn_id !== pendingMessageId || !rosieCanResume(receipt)) {
        throw new Error("This Rosie turn no longer has a saved step to continue.");
      }
      await dispatchAppResume({
        ...request,
        turnId: pendingMessageId,
        resumeConnector: receipt.resume_connector,
        onReady: () => {
          if (stopped) throw new Error(stopped);
          dispatched = true;
        },
      });
    } else {
      dispatched = true;
      await dispatchSend({
        ...request,
        prompt: userText,
        history,
        onReady: wiki?.sources.length ? () => patchTaskMessage(pendingMessageId, { wikiSources: wiki.sources }) : undefined,
        learnFrom: reviewedArtifact ? undefined : userText,
        checkpoint: async () => {
          await persistThread(true);
          if (stopped) throw new Error(stopped);
          return pendingMessageId;
        },
      });
    }
    const exit = await exited;
    clearTimeout(watchdog);
    await steeringSaves;
    if (!confirmed) throw new Error(stopped || exit.error || resultError || "The model exited before confirming the reply.");
    const message = useRosie.getState().messages.find(item => item.id === pendingMessageId);
    let answer = extractSpeakableText(message?.content);
    if (!answer && resume) {
      const receipt = await readRosieCheckpoint(chatId);
      if (receipt?.turn_id === pendingMessageId) answer = receipt.answer;
      if (answer) patchTaskMessage(pendingMessageId, { content: answer });
    }
    patchTaskMessage(pendingMessageId, { pending: false });
    await persistThread(true);
    await saveWikiChat(chatId, pendingMessageId, userText, answer);
    if (!stopped && answer && useRosie.getState().ttsEnabled) {
      void import("@/lib/voiceSpeak").then(module => module.speak(answer));
    }
  } catch (error) {
    await steeringSaves;
    const receipt = await readRosieCheckpoint(chatId);
    const current = receipt?.turn_id === pendingMessageId ? receipt : null;
    if (current?.state === "completed") {
      // The native result can commit before the renderer receives its final event.
      patchTaskMessage(pendingMessageId, { content: current.answer, pending: false, partial: !!current.partial });
    } else {
      const reason = stopped || (error instanceof Error ? error.message : String(error));
      patchTaskMessage(pendingMessageId, { content: interruptedChatMessage(current, reason), pending: false, interrupted: true });
      useRosie.setState({ error: reason, resumableTurnId: rosieCanResume(current) ? pendingMessageId : null });
    }
    await persistThread();
    if (current?.state === "completed") await saveWikiChat(chatId, pendingMessageId, userText, current.answer);
  } finally {
    clearTimeout(watchdog);
    unlisten.forEach(remove => remove());
    stopChatRun = null;
    useRosie.setState(state => ({ running: false, activeStreamId: null, turnStartedAt: null, steeringReady: false,
      queuedSteering: null, ...(state.queuedSteering ? { pendingInput: state.queuedSteering } : {}),
    }));
  }
}

function rosiePromptIndex(messages: RosieMessage[], replyIndex: number) {
  let index = replyIndex - 1;
  while (messages[index]?.steering) index--;
  return index;
}

/** stream-json event union (only the variants we care about). */
type RosieEvent =
  | { type: "system"; subtype?: string; session_id?: string }
  | { type: "assistant"; message?: { content?: RosieContentBlock[] } }
  | { type: "user"; message?: { content?: RosieUserBlock[] } }
  | {
      type: "result";
      total_cost_usd?: number;
      session_id?: string;
      is_error?: boolean;
      checkpoint_turn_id?: string;
      partial?: boolean;
    }
  | { type: "stderr"; text?: string }
  | { type: string; [k: string]: unknown };

type RosieUserBlock =
  | {
      type: "tool_result";
      tool_use_id: string;
      content: unknown;
      is_error?: boolean;
    }
  | { type: string; [k: string]: unknown };

function handleEvent(pendingId: string, ev: RosieEvent): void {
  const store = useRosie;
  const t = ev.type;

  if (t === "assistant") {
    const msg = (ev as { message?: { id?: string; content?: RosieContentBlock[] } }).message;
    if (msg && Array.isArray(msg.content)) {
      const blocks = msg.content;
      // Accumulate by message id so the FULL turn stays visible — each
      // assistant message in the agentic loop (thinking → tool → text → more
      // tool → final answer) is a segment we keep, not a replacement of the
      // previous. (Same id arriving again replaces just that segment.)
      const segId = msg.id ?? ulid();
      const idx = turnSegments.findIndex((seg) => seg.id === segId);
      if (idx >= 0) turnSegments[idx] = { id: segId, blocks };
      else turnSegments.push({ id: segId, blocks });
      const flat = turnSegments.flatMap((seg) => seg.blocks);

      const newCalls: Record<string, ToolCall> = {};
      for (const b of blocks) {
        if (b.type === "tool_use") {
          const tu = b as {
            id: string;
            name: string;
            input: unknown;
          };
          newCalls[tu.id] = {
            id: tu.id,
            name: tu.name,
            input: tu.input,
            state: "running",
          };
        }
      }
      store.setState((s) => ({
        messages: s.messages.map((m) =>
          m.id === pendingId ? { ...m, content: flat } : m,
        ),
        toolCalls: { ...s.toolCalls, ...newCalls },
      }));
    }
    return;
  }

  if (t === "user") {
    const msg = (ev as { message?: { content?: RosieUserBlock[] } }).message;
    if (msg && Array.isArray(msg.content)) {
      for (const b of msg.content) {
        if (b.type !== "tool_result") continue;
        const tr = b as Extract<RosieUserBlock, { type: "tool_result" }>;
        store.setState((s) => {
          const prev = s.toolCalls[tr.tool_use_id];
          if (!prev) return s;
          return {
            toolCalls: {
              ...s.toolCalls,
              [tr.tool_use_id]: {
                ...prev,
                result: tr.content,
                state: tr.is_error ? "error" : "ok",
              },
            },
          };
        });
      }
    }
    return;
  }

  if (t === "result") {
    const cost = (ev as { total_cost_usd?: number }).total_cost_usd;
    if (typeof cost === "number") {
      store.setState((s) => ({ totalCostUsd: s.totalCostUsd + cost }));
    }
    // The `claude:exit` event handles `running` cleanup — `result` just
    // confirms the turn ended cleanly.
    return;
  }

  if (t === "stderr") {
    const text = (ev as { text?: string }).text;
    if (text) {
      log.warn("[core stderr]", text);
      store.setState((s) => ({
        stderrLines: [...s.stderrLines, text].slice(-50),
      }));
    }
    return;
  }
}

/** Pull just the assistant's spoken text out of a message's content,
 * skipping tool_use / thinking blocks. Used by the TTS hook so the
 * synthesizer doesn't read out tool JSON or internal reasoning. */
export function extractSpeakableText(
  content: string | RosieContentBlock[] | undefined,
): string {
  if (!content) return "";
  if (typeof content === "string") return content;
  const parts: string[] = [];
  for (const b of content) {
    if (b.type === "text") {
      const t = (b as { text?: string }).text;
      if (t) parts.push(t);
    }
  }
  return parts.join(" ").trim();
}

/** Build the FTS5-friendly searchable text by concatenating user text and
 * assistant text blocks. Tool blocks are skipped — they don't help search. */
function buildSearchableText(messages: RosieMessage[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (typeof m.content === "string") {
      parts.push(m.content);
    } else {
      for (const b of m.content) {
        if (b.type === "text") parts.push((b as { text: string }).text);
      }
    }
  }
  return parts.filter(Boolean).join("\n");
}

/** Upsert the current R.O.S.I.E thread into `chats` with origin='rosie'. No-op
 * if the conversation has no user messages yet (fresh thread on first
 * open). Idempotent — same threadId always points to the same row. */
export function ensureRosieChatSaved(createOnly: boolean): Promise<void> {
  return persistThread(true, createOnly);
}

async function persistThread(required = false, createOnly = false): Promise<void> {
  try {
    const s = useRosie.getState();
    if (await saveThreadSnapshot(s, createOnly) && useRosie.getState().threadId === s.threadId) await rememberActiveThread(s.threadId);
  } catch (e) {
    log.warn("core persist failed", e);
    if (required) throw e;
  }
}

async function saveThreadSnapshot(s: Pick<RosieState, "messages" | "threadId" | "title" | "totalCostUsd" | "createdAt" | "updatedAt">, createOnly: boolean) {
  if (!s.messages.some(m => m.role === "user" && typeof m.content === "string" && m.content.trim())) return false;
  await upsertChat({
    id: s.threadId,
    title: s.title || "Untitled",
    messages_json: JSON.stringify(s.messages),
    searchable_text: buildSearchableText(s.messages),
    session_id: null,
    project_id: null,
    total_cost_usd: s.totalCostUsd,
    origin: "rosie",
    created_at: s.createdAt,
    updated_at: s.updatedAt,
  }, createOnly);
  return true;
}
