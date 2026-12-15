import { PartialRun } from "./workflowBudget";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { dispatchSend, dispatchAppResume, dispatchCancel, forgetDispatch, type DispatchSendArgs } from "./dispatchSend";
import { AssistantTextAccumulator, type AssistantTextEvent } from "./assistantText";
import { log } from "@/lib/log";
import { ipc } from "@/lib/ipc";
import type { SavedCliConnector } from "./agentTypes";

type Event = AssistantTextEvent & {
  is_error?: boolean;
  errors?: string[];
  saved_answer?: string;
  partial?: boolean;
  text?: string;
};

export function runAgentTurn(
  args: DispatchSendArgs,
  options: { signal?: AbortSignal; onText?: (text: string) => void; onSteeringReady?: () => void; onSteered?: (text: string) => void;
    timeoutMs?: number; requireResult?: boolean; resumeTurnId?: string; resumeConnector?: SavedCliConnector | null } = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let started = false;
    let output = "";
    const textStream = new AssistantTextAccumulator();
    let resultError = "";
    let sawResult = false;
    let partial: PartialRun | undefined;
    const unlisteners: UnlistenFn[] = [];
    const keep = (u: UnlistenFn) => { if (settled) u(); else unlisteners.push(u); };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      unlisteners.forEach((u) => u());
      forgetDispatch(args.chatId);
      if (error) reject(error);
      else resolve(output);
    };
    const stop = (message: string) => {
      if (started) void dispatchCancel(args.chatId, args.value).catch((e) => log.warn("Agent cancellation failed", e));
      finish(new Error(message));
    };
    const abort = () => stop("Cancelled");
    const timer = setTimeout(() => stop("The selected connector timed out. Progress already applied is kept."), options.timeoutMs ?? 180_000);
    if (options.signal?.aborted) { abort(); return; }
    options.signal?.addEventListener("abort", abort, { once: true });

    const events = listen<{ chatId: string; event: Event }>("claude:event", ({ payload }) => {
      if (settled || payload.chatId !== args.chatId) return;
      try {
        if (payload.event.type === "runtime_ready") options.onSteeringReady?.();
        if (payload.event.type === "steering" && typeof payload.event.text === "string") options.onSteered?.(payload.event.text);
        const text = textStream.accept(payload.event);
        if (text !== null) {
          output = text;
          options.onText?.(output);
        }
      } catch (error) { stop(String(error)); return; }
      if (payload.event.type === "result") {
        sawResult = true;
        if (payload.event.partial === true) {
          partial = new PartialRun(payload.event.saved_answer || output || "Partial result. Review progress before continuing.");
        }
        if (options.resumeTurnId && !output && typeof payload.event.saved_answer === "string") output = payload.event.saved_answer;
        if (payload.event.is_error) resultError = payload.event.errors?.join("\n") || "The selected model failed.";
      }
    }).then(keep);
    const exits = listen<{ chatId: string; code: number | null; error: string | null }>("claude:exit", ({ payload }) => {
      if (settled || payload.chatId !== args.chatId) return;
      const error = payload.error || resultError || (payload.code !== null && payload.code !== 0 ? `Connector exited with code ${payload.code}` : "") ||
        (options.requireResult && (!sawResult || payload.code !== 0) ? "The model exited before confirming the reply." : "");
      finish(error ? new Error(error) : partial);
    }).then(keep);
    void Promise.all([events, exits]).then(async () => {
      if (settled) return;
      if (options.resumeTurnId) {
        if (!args.memory) throw new Error("The saved turn is missing its app context.");
        return await dispatchAppResume({ ...args, turnId: options.resumeTurnId, memory: args.memory,
          resumeConnector: options.resumeConnector,
          recoveryScope: args.recoveryScope ?? undefined, freshPreamble: args.freshPreamble ?? "",
          onReady: () => {
            if (settled) throw new Error("Cancelled before restoring the saved turn.");
            started = true;
          },
        });
      }
      const projectRoot = args.projectRoot ?? await ipc.analysisWorkDir();
      if (settled) return;
      started = true;
      await dispatchSend({ ...args, projectRoot });
    }).catch((e) => finish(e instanceof Error ? e : new Error(String(e))));
  });
}
