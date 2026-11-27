import { chatForUiRun } from "@/features/agents/uiActionRuns";

type Handler = (kind: string, payload: Record<string, unknown>, guard: () => void) => Promise<unknown>;
const handlers = new Map<string, Handler>();

export function bindCodeTask(chatId: string, handle: Handler): () => void {
  handlers.set(chatId, handle);
  return () => handlers.delete(chatId);
}

export function codeTaskForRun(runId: string | null | undefined): Handler | undefined {
  const chatId = chatForUiRun(runId);
  return chatId ? handlers.get(chatId) : undefined;
}
