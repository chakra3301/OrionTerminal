import { ulid } from "ulid";
import { getOrionRunCheckpoint, upsertChat, type OrionRunCheckpoint } from "@/lib/db";
import { log } from "@/lib/log";
import { useChatStore, type Chat } from "@/store/chatStore";

export function lastOrionPrompt(chat: Chat) {
  return chat.messages.filter(message => message.role === "user" && !message.steering).at(-1);
}

function interruption(checkpoint: OrionRunCheckpoint): Chat["interrupted"] {
  if (checkpoint.state === "completed") return undefined;
  const canResume = !!(checkpoint.can_resume || checkpoint.resume_connector) && !checkpoint.tool_in_flight;
  if (checkpoint.state === "cancelled" && !checkpoint.tool_in_flight && !canResume) return undefined;
  return {
    toolsFinished: checkpoint.tools_finished,
    toolInFlight: checkpoint.tool_in_flight,
    ...(canResume ? { resumeTurnId: checkpoint.turn_id } : {}),
    ...(canResume && checkpoint.resume_connector ? { resumeConnector: checkpoint.resume_connector } : {}),
  };
}

export async function refreshOrionInterruption(chatId: string, turnId: string): Promise<void> {
  const checkpoint = await getOrionRunCheckpoint(chatId);
  const { active, pendingAssistantId, running } = useChatStore.getState();
  if (active?.id !== chatId || lastOrionPrompt(active)?.id !== turnId || checkpoint?.turn_id !== turnId) return;
  // Leave the active stream alone if the user has already retried this step.
  if (running || pendingAssistantId) return;
  useChatStore.setState({ active: { ...active, interrupted: interruption(checkpoint) } });
}

export function restoreRun(chat: Chat, checkpoint: OrionRunCheckpoint | null): Chat {
  const prompt = lastOrionPrompt(chat);
  const messages = chat.messages.map(message => message.pending ? { ...message, pending: false } : message);
  if (!checkpoint || checkpoint.turn_id !== prompt?.id) {
    const interrupted = chat.messages.some(message => message.pending);
    return { ...chat, messages, ...(interrupted ? { sessionId: null, interrupted: { toolsFinished: 0, toolInFlight: null } } : {}) };
  }
  if (messages.some(message => message.checkpointTurnId === checkpoint.turn_id)) return { ...chat, messages };
  if (checkpoint.state === "completed") {
    const last = messages.at(-1);
    if (checkpoint.answer && last?.role === "assistant" && last.blocks.every(block => block.type === "text")) {
      messages[messages.length - 1] = {
        ...last, checkpointTurnId: checkpoint.turn_id,
        blocks: [{ type: "text", text: checkpoint.answer }],
      };
    } else if (checkpoint.answer) {
      messages.push({
        id: `recovered-${checkpoint.turn_id}`,
        checkpointTurnId: checkpoint.turn_id,
        role: "assistant",
        blocks: [{ type: "text", text: checkpoint.answer }],
        createdAt: chat.updatedAt,
      });
    }
    return { ...chat, messages, interrupted: undefined };
  }
  return {
    ...chat,
    messages,
    sessionId: null,
    interrupted: interruption(checkpoint),
  };
}

let opening = 0;
export async function openOrionChat(chat: Chat): Promise<void> {
  const ticket = ++opening;
  const previous = useChatStore.getState().active;
  const checkpoint = await getOrionRunCheckpoint(chat.id).catch(error => {
    log.warn("Orion run checkpoint unavailable", error);
    return null;
  });
  const current = useChatStore.getState();
  if (ticket !== opening || current.running || current.active !== previous) return;
  current.setActive(restoreRun(chat, checkpoint));
}

export function persistOrionChat(chat: Chat, createOnly = false): Promise<void> {
  return upsertChat({
    id: chat.id,
    title: chat.title,
    messages_json: JSON.stringify(chat.messages),
    searchable_text: chat.messages.flatMap(message =>
      message.blocks.flatMap(block => block.type === "text" ? [block.text] : []),
    ).join("\n"),
    session_id: chat.sessionId,
    project_id: chat.projectId,
    total_cost_usd: chat.totalCostUsd,
    origin: "orion",
    created_at: chat.createdAt,
    updated_at: chat.updatedAt,
  }, createOnly);
}

export async function forkOrionChat(messageId: string): Promise<void> {
  const { active, running } = useChatStore.getState();
  if (!active || running) return;
  const index = active.messages.findIndex(message => message.id === messageId && message.role === "assistant" && !message.pending);
  if (index < 0) return;
  const now = Date.now();
  const fork: Chat = {
    ...active,
    id: ulid(),
    title: `${active.title} · branch`,
    sessionId: null,
    totalCostUsd: 0,
    interrupted: undefined,
    messages: active.messages.slice(0, index + 1).map(message => ({ ...message, checkpointTurnId: undefined })),
    createdAt: now,
    updatedAt: now,
  };
  await persistOrionChat(active);
  if (useChatStore.getState().active !== active || useChatStore.getState().running) return;
  await persistOrionChat(fork);
  if (useChatStore.getState().active === active && !useChatStore.getState().running) {
    useChatStore.getState().setActive(fork);
  }
}
