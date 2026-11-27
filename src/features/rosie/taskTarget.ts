export type TaskTargetChoice = { project: string; board?: string; label: string };

export class AmbiguousTaskTarget extends Error {
  constructor(message: string, readonly choices: TaskTargetChoice[]) {
    super(message);
  }
}
