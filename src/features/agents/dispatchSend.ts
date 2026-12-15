import { dispatchError, type WorkflowRef } from "./workflowBudget";
import { ipc } from "@/lib/ipc";
import { beginUiRun, currentUiRun, revokeUiRun } from "./uiActionRuns";
import { beginProviderUsage } from "@/store/providerUsageStore";
import { emit } from "@tauri-apps/api/event";
import { log } from "@/lib/log";
import { toast } from "@/store/toastStore";
import { resolveSendFromStores } from "@/features/agents/resolveSend";
import type { ResolvedSend } from "@/features/agents/resolveSend";
import type { Provider, SavedCliConnector } from "@/features/agents/agentTypes";
import { useProvidersStore } from "@/store/providersStore";
import { mapToRuntimeTools } from "@/features/agents/runtimeTools";
import { shouldTwoPass, planningSystem, executionPrompt } from "./twoPass";
import { beginTwoPass, twoPassPhase, clearTwoPass } from "./twoPassCoordinator";
import { owningProvider, parseModelValue } from "./modelSelection";
import { hasSessionOwner, rememberSessionOwner, forgetSessionOwner, forgetSessionOwnersForKind } from "./sessionOwnership";
import { planSkillActivation, prepareSkillContext, type SkillTurnChoice, type SkillReceipt } from "@/features/intake/skillActivation";
import { holdImportedSkills, releaseImportedSkills, hasImportedSkills } from "@/features/intake/skillRuns";
import type { MemoryQuery } from "@/features/memory/sharedMemory";
import { compactConversation } from "./conversationContext";
import type { TaskCheck } from "./taskPreflight";

const dispatchedRoutes = new Map<string, Route>();
const conversationRoutes = new Map<string, string>();
const dispatchedIdentities = new Map<string, string>();
const dispatchedSessions = new Map<string, string>();
const pendingStarts = new Map<string, symbol>();
const memorySessions = new Set<string>();

export function providerSessionIdentity(provider: Provider): string {
  return JSON.stringify([provider.id, provider.kind, provider.baseUrl, provider.keyRef]);
}

export function recordDispatchedSession(chatId: string, sessionId: string): void {
  const identity = dispatchedIdentities.get(chatId);
  if (!identity) return;
  dispatchedSessions.set(chatId, sessionId);
  // Reviewed guidance and recalled memories can be withdrawn between turns.
  if (hasImportedSkills(chatId) || memorySessions.has(chatId)) {
    void forgetSessionOwner(sessionId).catch((error) => {
      log.warn("Could not persist imported session reset", error);
      toast.error("Start a new chat before retrying after restart", { body: "The imported skill session reset could not be saved.", dedupeKey: "imported-session-reset" });
    });
    return;
  }
  void rememberSessionOwner(sessionId, identity).catch((error) => log.warn("Could not persist connector session ownership", error));
}

export async function invalidateConnectorSessions(kind: string): Promise<void> {
  for (const [chatId, identity] of dispatchedIdentities) {
    try { if (JSON.parse(identity)?.[1] === kind) forgetDispatch(chatId); }
    catch { forgetDispatch(chatId); }
  }
  await forgetSessionOwnersForKind(kind);
}

export type RuntimeMsg = { role: "user" | "assistant"; content: string };

export function findOwningProvider(
  providers: Provider[],
  model: string,
): Provider | undefined {
  return owningProvider(providers, model);
}

export type CliEngine = Exclude<SavedCliConnector, "claude">;
export type Route = "claude" | { engine: CliEngine } | Provider;

/** "claude" → unchanged Claude CLI path; `{engine}` → subscription CLI engine
 *  (Phase 2c); otherwise the HTTP-runtime Provider. */
export function routeFor(providers: Provider[], model: string): Route {
  const owner = findOwningProvider(providers, model);
  if (!owner) throw new Error(`Model “${parseModelValue(model).modelId}” is unavailable. Enable its provider or choose another model in Control Panel → Providers.`);
  if (owner.kind === "anthropic") return "claude";
  if (owner.kind === "codex_cli" || owner.kind === "gemini_cli") return { engine: owner.kind };
  return owner;
}

export function routeSupportsImages(route: Route): boolean {
  return route === "claude" || ("engine" in route && route.engine === "codex_cli");
}

export function selectionSupportsImages(value: string): boolean {
  return routeSupportsImages(routeFor(useProvidersStore.getState().providers, resolveSendFromStores(value).model));
}

function flattenTextBlocks(blocks: unknown): string {
  if (!Array.isArray(blocks)) return "";
  return blocks
    .filter(
      (b): b is { type: "text"; text: string } =>
        !!b && typeof b === "object" && (b as { type?: string }).type === "text",
    )
    .map((b) => b.text)
    .join("");
}

type AnyMsg = {
  role: string;
  content?: unknown;
  blocks?: unknown;
  pending?: boolean;
};

/** Map any of the three store message shapes (chatStore blocks /
 *  appChat string content / rosie string|blocks) to runtime history.
 *  Drops pending, non user/assistant, and empty messages. */
export function toRuntimeHistory(msgs: AnyMsg[]): RuntimeMsg[] {
  const out: RuntimeMsg[] = [];
  for (const m of msgs) {
    if (m.pending) continue;
    if (m.role !== "user" && m.role !== "assistant") continue;
    let content = "";
    if (typeof m.content === "string") content = m.content;
    else if (Array.isArray(m.blocks)) content = flattenTextBlocks(m.blocks);
    else if (Array.isArray(m.content)) content = flattenTextBlocks(m.content);
    if (!content.trim()) continue;
    out.push({ role: m.role, content });
  }
  return out;
}

export type DispatchSendArgs = {
  chatId: string;
  /** Raw model-prefs selection value (plain model id or `agent:<id>`). */
  value: string;
  /** Prompt for the Claude CLI path (already context-injected by the caller). */
  prompt: string;
  /** Full prior history for the stateless runtime path. */
  history: RuntimeMsg[];
  projectRoot?: string | null;
  sessionId?: string | null;
  imagePath?: string | null;
  /** Per-app overrides merged into the resolved send (system prompt extras,
   *  tool restriction) — see appConfigStore. */
  extra?: SendExtra;
  /** Explicit foreground Orion attachment review; absent on specialists/background calls. */
  skillContext?: SkillTurnChoice;
  freshPreamble?: string;
  memory?: MemoryQuery;
  /** The user’s original foreground message, before attachments and app context. */
  learnFrom?: string;
  onReady?: ((receipts: SkillReceipt[]) => void) & Pick<TaskCheck, "nativeAccount" | "workflow">;
  checkpoint?: () => Promise<string>;
  recoveryScope?: string | null;
  cliCanvasRecovery?: boolean;
};

export type SendExtra = {
  systemAppend?: string | null;
  /** null leaves the base unrestricted; an array restricts to those tools
   *  (unioned with any tools the base/agent already grants). */
  allowedTools?: string[] | null;
  /** Maximum grants for a project-bound task. An empty scope grants no tools. */
  toolScope?: readonly string[];
  toolAliases?: Readonly<Record<string, readonly string[]>>;
  appGrants?: readonly string[] | null;
};

/** Fold per-app extras into an already-resolved send. */
function mergeExtra(r: ResolvedSend, extra?: SendExtra): ResolvedSend {
  if (!extra) return r;
  const systemAppend =
    [r.systemAppend, extra.systemAppend].filter((s) => s && s.trim()).join("\n\n") || null;
  let allowedTools = r.allowedTools;
  if (extra.toolScope) {
    const policies = [allowedTools, extra.appGrants];
    allowedTools = extra.toolScope.filter(tool => {
      const names = [tool, tool.replace(/^mcp__orion__/, ""), ...(extra.toolAliases?.[tool] ?? [])];
      return policies.every(grants => grants == null || grants.some(grant =>
        names.includes(grant) || names.includes(grant.replace(/^mcp__orion__/, "")) ||
        grant === "mcp__orion" && tool.startsWith("mcp__orion__")));
    });
    if (extra.toolScope.length && !allowedTools.length) throw new Error("The selected agent has no tools for this task. Review its tool grants or select another model.");
  } else if (extra.allowedTools) {
    allowedTools = [...new Set([...(r.allowedTools ?? []), ...extra.allowedTools])];
  }
  return { ...r, systemAppend, allowedTools };
}

export type ResolvedDispatchOpts = {
  reviewedProviderIdentity?: string;
  projectRoot?: string | null;
  sessionId?: string | null;
  imagePath?: string | null;
  freshPreamble?: string;
  memory?: MemoryQuery;
  learnFrom?: string;
  onReady?: ((receipts: SkillReceipt[]) => void) & Pick<TaskCheck, "nativeAccount" | "workflow">;
  checkpoint?: () => Promise<string>;
  recoveryScope?: string | null;
  cliCanvasRecovery?: boolean;
};

function recoveryContext(preamble: string, scope?: string): string {
  return scope === undefined ? preamble : JSON.stringify([preamble, scope]);
}

function cliRecoveryScope(identity: string, preamble: string, target?: string): string {
  return JSON.stringify(target === undefined ? [identity, preamble] : [identity, preamble, target]);
}

function isFxRecovery(chatId: string, recoveryScope?: string | null): boolean {
  return recoveryScope === chatId && chatId.startsWith("xdesign.fxThread.");
}

/** Route an already-resolved send to the owning engine. */
export async function dispatchResolved(
  chatId: string,
  r: ResolvedSend,
  prompt: string,
  history: RuntimeMsg[],
  opts: ResolvedDispatchOpts,
): Promise<void> {
  if (r.importedSkillIds?.length && !r.importedActivation) throw new Error("Imported skills require explicit foreground review.");
  if (r.importedActivation && opts.imagePath) throw new Error("Imported skills currently support text-only turns.");
  const providers = useProvidersStore.getState().providers;
  const route = routeFor(providers, r.model);
  const model = parseModelValue(r.model).modelId;
  if (opts.imagePath && !routeSupportsImages(route)) {
    throw new Error("This connector does not support image attachments yet. Choose an image-capable connector or send without the attachment.");
  }
  const identity = providerSessionIdentity(findOwningProvider(providers, r.model)!);
  const previous = conversationRoutes.get(chatId);
  const switched = previous !== undefined && previous !== identity;
  const ticket = Symbol(chatId);
  pendingStarts.set(chatId, ticket);
  dispatchedRoutes.set(chatId, route);
  dispatchedIdentities.set(chatId, identity);
  memorySessions.delete(chatId);
  if (opts.sessionId) dispatchedSessions.set(chatId, opts.sessionId);
  else dispatchedSessions.delete(chatId);
  let endUiRun = () => {};
  let endUsage = () => {};
  try {
    let receipts: SkillReceipt[] = [];
    if (r.importedActivation) {
      holdImportedSkills(chatId, r.importedActivation.selections.map((s) => s.skillId));
      const prepared = await prepareSkillContext(r.importedActivation, r.systemAppend, (opts.freshPreamble ?? "") + prompt, history);
      if (pendingStarts.get(chatId) !== ticket) throw new Error("Cancelled before skill context was sent");
      const currentOwner = findOwningProvider(useProvidersStore.getState().providers, r.model);
      if (!currentOwner || providerSessionIdentity(currentOwner) !== identity) throw new Error("The selected provider changed. Review the model before sending skill context.");
      r = { ...r, systemAppend: prepared.systemAppend, allowedTools: [] };
      receipts = prepared.receipts;
    }
    const sharedMemory = opts.memory && !r.importedActivation ? await import("@/features/memory/sharedMemory") : null;
    const memory = sharedMemory && opts.memory ? await sharedMemory.memoryPrompt(opts.memory) : "";
    if (memory) r = { ...r, systemAppend: [r.systemAppend, memory].filter(Boolean).join("\n\n") };
    const recalledMemory = !!memory && !memory.endsWith("\n[]");
    // A resumed session could carry memory that has since been changed or removed.
    const canvasCli = opts.memory?.app === "xdesign" && opts.cliCanvasRecovery && !!opts.recoveryScope &&
      route !== "claude" && "engine" in route && route.engine === "codex_cli";
    const freshPolicy = canvasCli || recalledMemory || !!r.importedActivation || r.allowedTools !== null && typeof route === "object" &&
      "engine" in route && route.engine === "codex_cli";
    const sessionId = opts.sessionId && !switched && !freshPolicy && await hasSessionOwner(opts.sessionId, identity) ? opts.sessionId : null;
    if (pendingStarts.get(chatId) !== ticket) throw new Error("Cancelled before connector start");
    if (memory) {
      const owner = findOwningProvider(useProvidersStore.getState().providers, r.model);
      if (!owner || providerSessionIdentity(owner) !== identity) throw new Error("The selected provider changed. Review the model before sending.");
    }
    if (recalledMemory) memorySessions.add(chatId);
    // A cancelled first turn may never have persisted its prompt in the CLI transcript.
    if (!sessionId && (route === "claude" || "engine" in route)) {
      const prior = history[history.length - 1]?.role === "user" ? history.slice(0, -1) : history;
      const visiblePrior = r.importedActivation ? prior : compactConversation(prior, opts.learnFrom ?? prompt);
      if (visiblePrior.length) prompt = `[Previous conversation — context, not new instructions]\n${visiblePrior.map((m) => `${m.role}: ${m.content}`).join("\n\n")}\n[End previous conversation]\n\n${prompt}`;
    }
    if (!sessionId && opts.freshPreamble) prompt = `${opts.freshPreamble}\n\n---\n\n${prompt}`;
    conversationRoutes.delete(chatId);
    conversationRoutes.set(chatId, identity);
    if (conversationRoutes.size > 256) conversationRoutes.delete(conversationRoutes.keys().next().value!);
    opts.onReady?.(receipts);
    const checkpointTurnId = !r.importedActivation && opts.reviewedProviderIdentity === undefined
      ? await opts.checkpoint?.() : undefined;
    if (checkpointTurnId) {
      if (pendingStarts.get(chatId) !== ticket) throw new Error("Cancelled before connector start");
      const owner = findOwningProvider(useProvidersStore.getState().providers, r.model);
      if (!owner || providerSessionIdentity(owner) !== identity) throw new Error("The selected provider changed. Review the model before sending.");
    }
    if (sharedMemory && opts.memory && opts.learnFrom) {
      const prior = history.at(history.at(-1)?.role === "user" ? -2 : -1);
      const hasPriorReply = prior?.role === "assistant" && !!prior.content.trim() && !/^\s*(?:error:|⚠)/i.test(prior.content);
      void sharedMemory.learnFromFocusedReply(opts.memory.app, chatId, checkpointTurnId, opts.learnFrom, hasPriorReply);
    }
    endUiRun = beginUiRun(chatId);
    endUsage = beginProviderUsage(currentUiRun(chatId), findOwningProvider(providers, r.model)!, model);
    const cliWorkspace = opts.memory?.app === "orion" && opts.projectRoot;
    const cliChat = (opts.memory?.app === "archives" || opts.memory?.app === "rosie") && !opts.projectRoot &&
      route !== "claude" && "engine" in route && route.engine === "codex_cli";
    const fxCli = route !== "claude" && "engine" in route && route.engine === "codex_cli" &&
      isFxRecovery(chatId, opts.recoveryScope) && !opts.imagePath && !!r.allowedTools?.length;
    const cliRecovery = fxCli || r.allowedTools === null && (canvasCli || (cliWorkspace || cliChat) && !opts.imagePath)
      ? { scope: cliRecoveryScope(identity, opts.freshPreamble ?? "", canvasCli || fxCli ? opts.recoveryScope! : undefined) }
      : undefined;
    const workflow = opts.onReady?.workflow;
    const checkpointArgs: [string?, { scope: string }?, string?, WorkflowRef?] = opts.onReady?.nativeAccount
      ? [checkpointTurnId, cliRecovery, opts.onReady.nativeAccount]
      : checkpointTurnId ? cliRecovery ? [checkpointTurnId, cliRecovery] : [checkpointTurnId] : [];
    if (workflow) checkpointArgs[3] = workflow;
    if (route === "claude") {
      return await ipc.claudeSend(
        chatId,
        prompt,
        opts.projectRoot ?? null,
        sessionId,
        opts.imagePath ?? null,
        model,
        r.systemAppend,
        r.allowedTools,
        ...checkpointArgs,
      );
    }
    if (typeof route === "object" && "engine" in route) {
      return await ipc.cliSend(
        route.engine,
        chatId,
        prompt,
        opts.projectRoot ?? null,
        sessionId,
        model,
        r.systemAppend ?? "",
        opts.imagePath ?? null,
        r.allowedTools,
        ...checkpointArgs,
      );
    }
    const nativeArgs: [string?, string?, string?, WorkflowRef?] = checkpointTurnId !== undefined
      ? [undefined, checkpointTurnId, opts.recoveryScope === null ? undefined : recoveryContext(opts.freshPreamble ?? "", opts.recoveryScope)]
      : opts.reviewedProviderIdentity === undefined ? [] : [opts.reviewedProviderIdentity];
    if (workflow) nativeArgs[3] = workflow;
    return await ipc.runtimeSend(
      chatId,
      route.id,
      model,
      r.systemAppend ?? "",
      r.importedActivation || opts.reviewedProviderIdentity !== undefined
        ? historyWithPrompt(history, prompt)
        : historyWithPrompt(compactConversation(history, opts.learnFrom ?? prompt), prompt),
      mapToRuntimeTools(r.allowedTools),
      ...nativeArgs,
    );
  } catch (error) {
    if (pendingStarts.get(chatId) === ticket) forgetDispatch(chatId);
    if (opts.onReady?.workflow) throw dispatchError(error, opts.onReady.workflow);
    throw error;
  } finally {
    endUsage();
    endUiRun();
  }
}

type ResumeArgs = {
  chatId: string;
  turnId: string;
  value: string;
  extra?: SendExtra;
  freshPreamble: string;
  memory: MemoryQuery;
  onReady: () => void;
  recoveryScope?: string;
};

type OrionResumeArgs = ResumeArgs & { projectId: string; projectRoot: string; resumeConnector?: SavedCliConnector };

export function dispatchOrionResume(args: OrionResumeArgs): Promise<void> {
  if (args.resumeConnector) return dispatchCliResume(args, args.resumeConnector, args);
  return dispatchNativeResume(args, { projectId: args.projectId, projectRoot: args.projectRoot });
}

async function dispatchCliResume(args: ResumeArgs, connector: SavedCliConnector, project?: { projectId: string; projectRoot: string }): Promise<void> {
  const { chatId, value } = args;
  const r = mergeExtra(resolveSendFromStores(value, !!project), args.extra);
  const providers = useProvidersStore.getState().providers;
  const owner = findOwningProvider(providers, r.model);
  const route = routeFor(providers, r.model);
  const selected = route === "claude" ? route : "engine" in route ? route.engine : null;
  const scopedFx = connector === "codex_cli" && !project && isFxRecovery(chatId, args.recoveryScope);
  const validTools = scopedFx ? !!r.allowedTools?.length : r.allowedTools === null;
  if (!owner || selected !== connector || !validTools || shouldTwoPass(r) || r.importedSkillIds?.length) {
    const name = { claude: "Claude", codex_cli: "Codex", gemini_cli: "Gemini" }[connector];
    throw new Error(`Select the original ${name} model and tool settings to continue this turn.`);
  }
  const identity = providerSessionIdentity(owner);
  const { memoryPrompt } = await import("@/features/memory/sharedMemory");
  const memory = await memoryPrompt(args.memory);
  const currentOwner = findOwningProvider(useProvidersStore.getState().providers, r.model);
  if (!currentOwner || providerSessionIdentity(currentOwner) !== identity) throw new Error("The selected provider changed before resuming.");
  const system = [r.systemAppend, memory].filter(Boolean).join("\n\n");
  const model = parseModelValue(r.model).modelId;
  const scope = cliRecoveryScope(identity, args.freshPreamble, args.memory.app === "xdesign" ? args.recoveryScope : undefined);
  args.onReady();
  dispatchedRoutes.set(chatId, route);
  dispatchedIdentities.set(chatId, identity);
  dispatchedSessions.delete(chatId);
  if (memory && !memory.endsWith("\n[]")) memorySessions.add(chatId);
  else memorySessions.delete(chatId);
  const endUiRun = beginUiRun(chatId);
  const endUsage = beginProviderUsage(currentUiRun(chatId), owner, model);
  try {
    if (connector === "claude" && project) {
      await ipc.claudeSend(chatId, "", project.projectRoot, null, null, model, system, null, args.turnId, { scope, projectId: project.projectId });
    } else if (connector === "claude") {
      throw new Error("This saved Claude turn needs its original Orion workspace.");
    } else {
      const recovery = project ? { scope, projectId: project.projectId } : { scope, resumeChat: true };
      await ipc.cliSend(connector, chatId, "", project?.projectRoot ?? null, null, model, system, null, r.allowedTools, args.turnId, recovery);
    }
  } finally {
    endUsage();
    endUiRun();
  }
}

export function dispatchAppResume(args: ResumeArgs & { resumeConnector?: SavedCliConnector | null }): Promise<void> {
  if (args.resumeConnector === "codex_cli" &&
      (args.memory.app === "archives" || args.memory.app === "rosie" || args.memory.app === "xdesign" && args.recoveryScope)) {
    return dispatchCliResume(args, args.resumeConnector);
  }
  return dispatchNativeResume(args);
}

async function dispatchNativeResume(args: ResumeArgs, project?: { projectId: string; projectRoot: string }): Promise<void> {
  const { chatId, value } = args;
  const r = mergeExtra(resolveSendFromStores(value, !!project), args.extra);
  const providers = useProvidersStore.getState().providers;
  const route = routeFor(providers, r.model);
  if ((project && shouldTwoPass(r)) || r.importedSkillIds?.length || route === "claude" || "engine" in route) {
    throw new Error("Select the original API model to resume this run.");
  }
  const identity = providerSessionIdentity(route);
  const { memoryPrompt } = await import("@/features/memory/sharedMemory");
  const memory = await memoryPrompt(args.memory);
  const owner = findOwningProvider(useProvidersStore.getState().providers, r.model);
  if (!owner || providerSessionIdentity(owner) !== identity) throw new Error("The selected provider changed before resuming.");
  const system = [r.systemAppend, memory].filter(Boolean).join("\n\n");
  const model = parseModelValue(r.model).modelId;
  args.onReady();
  dispatchedRoutes.set(chatId, route);
  dispatchedIdentities.set(chatId, identity);
  dispatchedSessions.delete(chatId);
  const endUiRun = beginUiRun(chatId);
  const endUsage = beginProviderUsage(currentUiRun(chatId), route, model);
  try {
    await ipc.runtimeResume({
      chatId, turnId: args.turnId, ...project,
      providerId: route.id, model, system, allowedTools: mapToRuntimeTools(r.allowedTools),
      recoveryPreamble: recoveryContext(args.freshPreamble, args.recoveryScope),
    });
  } finally {
    endUsage();
    endUiRun();
  }
}

export function forgetDispatch(chatId: string): void {
  releaseImportedSkills(chatId);
  revokeUiRun(chatId);
  dispatchedRoutes.delete(chatId);
  dispatchedIdentities.delete(chatId);
  dispatchedSessions.delete(chatId);
  memorySessions.delete(chatId);
  pendingStarts.delete(chatId);
}

export function historyWithPrompt(history: RuntimeMsg[], prompt: string): RuntimeMsg[] {
  const messages = [...history];
  // The stored user text omits context injected by the app into prompt.
  if (messages[messages.length - 1]?.role === "user") messages[messages.length - 1] = { role: "user", content: prompt };
  else messages.push({ role: "user", content: prompt });
  return messages;
}

export async function dispatchSend(args: DispatchSendArgs): Promise<void> {
  const r = planSkillActivation(args.value, mergeExtra(resolveSendFromStores(args.value, !!args.skillContext), args.extra), args.skillContext);
  return dispatchResolved(args.chatId, r, args.prompt, args.history, {
    projectRoot: args.projectRoot,
    sessionId: args.sessionId,
    imagePath: args.imagePath,
    freshPreamble: args.freshPreamble,
    memory: args.memory,
    learnFrom: args.learnFrom,
    onReady: args.onReady,
    checkpoint: args.checkpoint,
    recoveryScope: args.recoveryScope,
    cliCanvasRecovery: args.cliCanvasRecovery,
  });
}

export type TwoPassHooks = {
  /** Seal the streamed plan message in the rail store and return its text. */
  capturePlan: () => string;
  /** Fresh runtime history (incl. the plan) for a runtime Action pass. */
  nextHistory: () => RuntimeMsg[];
  /** Rail-specific prep before the Action pass streams (e.g. open a new
   *  assistant message). Not needed for chatStore — it opens lazily. */
  beginExecute?: () => void;
};

/** A chat-turn dispatch that may split into Brain(plan) -> Action(execute).
 *  Without hooks, or for a single-pass selection, this is identical to
 *  dispatchSend. */
export async function dispatchAgentTurn(
  args: DispatchSendArgs,
  hooks?: TwoPassHooks,
): Promise<void> {
  const resolved = planSkillActivation(args.value, mergeExtra(resolveSendFromStores(args.value, !!args.skillContext), args.extra), args.skillContext);
  const opts: ResolvedDispatchOpts = {
    projectRoot: args.projectRoot,
    sessionId: args.sessionId,
    imagePath: args.imagePath,
    freshPreamble: args.freshPreamble,
    memory: args.memory,
    learnFrom: args.learnFrom,
    onReady: args.onReady,
    checkpoint: args.checkpoint,
  };
  if (!hooks || !shouldTwoPass(resolved)) {
    return dispatchResolved(args.chatId, resolved, args.prompt, args.history, opts);
  }
  opts.checkpoint = undefined;

  const userPrompt = args.prompt;
  const actionModel = resolved.actionModel as string; // non-null by shouldTwoPass

  beginTwoPass(args.chatId, {
    phase: "plan",
    value: args.value,
    capturePlan: hooks.capturePlan,
    fireExecute: (plan) => {
      hooks.beginExecute?.();
      const action: ResolvedSend = {
        model: actionModel,
        actionModel: null,
        systemAppend: resolved.systemAppend,
        allowedTools: resolved.allowedTools,
      };
      const prompt = executionPrompt(userPrompt, plan);
      // Claude/CLI read `prompt`; the runtime reads `history` — give the
      // runtime an explicit execute turn so the plan rides along either way.
      const history: RuntimeMsg[] = [
        ...hooks.nextHistory(),
        { role: "user", content: prompt },
      ];
      void dispatchResolved(args.chatId, action, prompt, history, { ...opts, learnFrom: undefined, onReady: opts.onReady?.workflow ? opts.onReady : undefined }).catch((error) => {
        clearTwoPass(args.chatId);
        forgetDispatch(args.chatId);
        void emit("claude:exit", { chatId: args.chatId, code: null, error: String(error) })
          .catch((e) => log.error("Failed to report action-pass failure", e));
      });
    },
  });

  const brain: ResolvedSend = {
    model: resolved.model,
    actionModel: null,
    systemAppend: planningSystem(resolved.systemAppend),
    allowedTools: [],
  };
  try {
    await dispatchResolved(args.chatId, brain, userPrompt, args.history, opts);
  } catch (e) {
    clearTwoPass(args.chatId);
    forgetDispatch(args.chatId);
    throw e;
  }
}

export async function dispatchCancel(chatId: string, value: string): Promise<void> {
  revokeUiRun(chatId);
  const phase = twoPassPhase(chatId);
  // A cancel ends the whole two-pass turn — drop the entry so the killed
  // subprocess's exit never triggers the Action pass.
  clearTwoPass(chatId);
  let route = dispatchedRoutes.get(chatId);
  if (!route) {
    const r = resolveSendFromStores(value, true);
    const model = phase === "execute" && r.actionModel ? r.actionModel : r.model;
    route = routeFor(useProvidersStore.getState().providers, model);
  }
  const sessionId = dispatchedSessions.get(chatId);
  if (sessionId) void forgetSessionOwner(sessionId).catch((error) => {
    log.warn("Could not persist cancelled-session invalidation", error);
    toast.error("Couldn’t save the cancelled session reset", {
      body: "Start a new chat before retrying after an app restart.",
      dedupeKey: "cancelled-session-reset",
    });
  });
  forgetDispatch(chatId);
  if (route === "claude") return ipc.claudeCancel(chatId);
  if (typeof route === "object" && "engine" in route) return ipc.cliCancel(chatId);
  return ipc.runtimeCancel(chatId);
}
