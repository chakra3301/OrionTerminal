import { getOrionRunCheckpoint, upsertChat, type OrionRunCheckpoint } from "@/lib/db";
import { ipc } from "@/lib/ipc";
import { ulid } from "ulid";
import { forgetStream, lastAppChatPrompt, registerStream, useAppChat, type AppChatThread } from "@/store/appChatStore";
import { dispatchAppResume } from "./dispatchSend";

const imageProviderAction = "the image provider request";

export async function getAppRunCheckpoint(app: "xdesign" | "archives", chatId: string) {
  const checkpoint = await getOrionRunCheckpoint(chatId);
  if (app === "xdesign" && checkpoint?.state === "running" && checkpoint.tool_in_flight === imageProviderAction) {
    const recovered = await ipc.xdesignRecoverCanvasImage(chatId, checkpoint.turn_id).catch(() => false);
    if (recovered) return getOrionRunCheckpoint(chatId);
  }
  return checkpoint;
}

export async function persistCurrentAppChat(app: "archives" | "xdesign", threadId: string, createOnly: boolean) {
  const current = useAppChat.getState().threads[app];
  if (current.threadId !== threadId) throw new Error("The conversation changed before it was saved.");
  await persistAppChat(app, current, createOnly);
}

export async function forkAppChat(app: "archives" | "xdesign", messageId: string): Promise<void> {
  const source = useAppChat.getState().threads[app];
  const index = source.messages.findIndex(message => message.id === messageId && message.role === "assistant" &&
    !message.pending && !!message.content.trim());
  if (source.running || index < 0) return;
  const now = Date.now();
  const branch: AppChatThread = {
    threadId: ulid(), title: `${source.title || "Conversation"} · branch`,
    // A branch copies the transcript. Existing tool and generation receipts are owned by the original run.
    messages: source.messages.slice(0, index + 1).filter(message => !message.pending)
      .map(({ role, content, steering, editResult }) => ({ id: ulid(), role, content, steering, editResult })),
    sessionId: null, running: false, activeStreamId: null, pendingAssistantId: null,
    totalCostUsd: 0, error: null, createdAt: now, updatedAt: now,
  };
  await persistAppChat(app, source);
  if (useAppChat.getState().threads[app] !== source) return;
  await persistAppChat(app, branch, true);
  if (useAppChat.getState().threads[app] === source) useAppChat.getState().restoreThread(app, branch);
}

export async function persistAppTurn(app: "archives" | "xdesign", threadId: string, replyId: string): Promise<string> {
  const current = useAppChat.getState().threads[app];
  const prompt = current.messages.at(-2);
  if (current.threadId !== threadId || current.pendingAssistantId !== replyId || prompt?.role !== "user") {
    throw new Error("The conversation changed before the turn was saved.");
  }
  await persistAppChat(app, current);
  if (useAppChat.getState().threads[app].pendingAssistantId !== replyId) {
    throw new Error("The conversation changed before sending.");
  }
  return prompt.id;
}

export function restoreAppRun(app: "archives" | "xdesign", thread: AppChatThread, checkpoint: OrionRunCheckpoint | null): AppChatThread {
  const latestPrompt = lastAppChatPrompt(thread.messages);
  const messages = thread.messages.filter(message => !message.pending);
  const lostReply = messages.length !== thread.messages.length;
  if (!checkpoint || checkpoint.turn_id !== latestPrompt?.id) {
    return lostReply ? { ...thread, messages, sessionId: null, error: "The previous run stopped early. Review your work before continuing." } : thread;
  }
  if (checkpoint.state !== "completed") {
    const canResume = checkpoint.can_resume || (checkpoint.resume_connector === "codex_cli" && (app === "archives" ||
      !!latestPrompt.recoveryCanvas && !latestPrompt.recoveryGeneration));
    if (checkpoint.state === "cancelled" && !checkpoint.tool_in_flight && !canResume && !lostReply) return thread;
    const resumableTurnId = canResume && !checkpoint.tool_in_flight ? checkpoint.turn_id : undefined;
    return {
      ...thread, messages, sessionId: null, resumableTurnId,
      error: checkpoint.tool_in_flight === imageProviderAction
        ? thread.error ?? "The image request stopped before a result was saved. Check the provider before requesting another image."
        : checkpoint.tool_in_flight
        ? `The previous run stopped early. Check the outcome of ${checkpoint.tool_in_flight} before continuing.`
        : resumableTurnId ? thread.error || "Continue the interrupted response from its last saved step."
          : "The previous run stopped early. Review your work before continuing.",
    };
  }
  if (messages.some(message => message.checkpointTurnId === checkpoint.turn_id)) return { ...thread, messages };
  if (!checkpoint.answer) return { ...thread, messages };
  return {
    ...thread, sessionId: null,
    messages: [...messages, {
      id: `recovered-${checkpoint.turn_id}`, role: "assistant", content: checkpoint.answer, checkpointTurnId: checkpoint.turn_id,
    }],
    error: app === "xdesign" && !latestPrompt.recoveryGeneration
      ? "Recovered the previous reply. Check the canvas for any edits from that turn." : null,
  };
}

export async function refreshAppRun(app: "archives" | "xdesign", chatId: string, turnId: string | undefined) {
  if (!turnId) return;
  const checkpoint = await getAppRunCheckpoint(app, chatId).catch(() => null);
  const store = useAppChat.getState();
  const thread = store.threads[app];
  if (thread.running || thread.threadId !== chatId || checkpoint?.turn_id !== turnId) return;
  const latest = lastAppChatPrompt(thread.messages);
  if (latest?.id === turnId) store.restoreThread(app, restoreAppRun(app, thread, checkpoint));
}

export async function steerAppTurn(app: "archives" | "xdesign", chatId: string, text: string) {
  const store = useAppChat.getState();
  if (!store.queueSteering(app, chatId, text)) throw new Error("This run is not ready for another instruction.");
  try {
    await ipc.runtimeSteer(chatId, text);
  } catch (error) {
    const thread = useAppChat.getState().threads[app];
    if (thread.threadId === chatId && thread.unsentSteering === text) return;
    store.rejectSteering(app, chatId, text);
    throw error;
  }
}

export async function resumeAppTurn(
  app: "archives" | "xdesign",
  chatId: string,
  options: Omit<Parameters<typeof dispatchAppResume>[0], "chatId" | "turnId" | "onReady" | "resumeConnector">,
  hooks?: { begin: (replyId: string) => void; validate: () => void },
) {
  const store = useAppChat.getState();
  const { resumableTurnId: turnId, threadId, running } = store.threads[app];
  if (running || threadId !== chatId || !turnId) return;
  registerStream(chatId, app);
  const replyId = store.beginAssistant(app, chatId);
  try {
    hooks?.begin(replyId);
    const checkpoint = await getAppRunCheckpoint(app, chatId);
    const resumeConnector = checkpoint?.turn_id === turnId ? checkpoint.resume_connector : undefined;
    await dispatchAppResume({ ...options, chatId, turnId, resumeConnector, onReady: () => {
      if (useAppChat.getState().threads[app].pendingAssistantId !== replyId) throw new Error("The conversation changed before resuming.");
      hooks?.validate();
    } });
  } catch (error) {
    forgetStream(chatId);
    const current = useAppChat.getState().threads[app];
    if (current.threadId === chatId) store.setError(app, error instanceof Error ? error.message : String(error));
  }
  await refreshAppRun(app, chatId, turnId);
}

export function persistAppChat(app: "archives" | "xdesign", thread: AppChatThread, createOnly = false) {
  return upsertChat({
    id: thread.threadId,
    title: thread.title || thread.messages[0]?.content.slice(0, 80) || (app === "archives" ? "Untitled" : "XDesign chat"),
    messages_json: JSON.stringify(thread.messages),
    searchable_text: thread.messages.map(message => message.content).filter(Boolean).join("\n"),
    session_id: thread.sessionId,
    project_id: null,
    total_cost_usd: thread.totalCostUsd,
    origin: app,
    created_at: thread.createdAt,
    updated_at: thread.updatedAt,
  }, createOnly);
}
