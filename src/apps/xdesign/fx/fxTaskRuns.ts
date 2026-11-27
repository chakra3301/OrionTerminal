import { chatForUiRun } from "@/features/agents/uiActionRuns";

type FxTaskHandler = (name: string, input: Record<string, unknown>, assertActive: () => void) => Promise<unknown>;
const tasks = new Map<string, FxTaskHandler>();

export function bindFxTaskRun(chatId: string, handler: FxTaskHandler): () => void {
  tasks.set(chatId, handler);
  return () => { if (tasks.get(chatId) === handler) tasks.delete(chatId); };
}

export function fxTaskForRun(runId: string | null | undefined): FxTaskHandler | undefined {
  const chatId = chatForUiRun(runId);
  return chatId ? tasks.get(chatId) : undefined;
}
