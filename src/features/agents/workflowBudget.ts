import type { TaskCheck } from "./taskPreflight";

/** Child chats have independent UI run IDs. Only these parent IDs own the allowance. */
export type WorkflowRef = { id: string; chatId: string };

export function forWorkflow(check: TaskCheck, workflow: WorkflowRef): TaskCheck {
  return Object.assign(() => check(), { nativeAccount: check.nativeAccount, workflow });
}

export class PartialRun extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PartialRun";
  }
}

// Only called on an IPC rejection. Assistant text never sets run state.
export function dispatchError(error: unknown, workflow?: WorkflowRef): Error {
  const message = error instanceof Error ? error.message : String(error);
  if (workflow && message === "The shared workflow model allowance is exhausted.") {
    return new PartialRun("Partial result. " + message);
  }
  return error instanceof Error ? error : new Error(message);
}
