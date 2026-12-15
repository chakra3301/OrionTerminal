import type { CodeTask } from "./codeTask";
import type { ScheduledResearch } from "./scheduledResearch";

type Check = CodeTask["checks"][number];

export function latestChecks(value: unknown): Check[] | undefined {
  if (!Array.isArray(value)) return;
  const latest = new Map<string, Check>();
  for (const item of value) {
    if (typeof item?.script !== "string" || !item.script.trim() || item.script.length > 128
      || typeof item.passed !== "boolean" || !(item.exitCode === null || Number.isSafeInteger(item.exitCode))
      || item.passed !== (item.exitCode === 0)) return;
    latest.delete(item.script);
    latest.set(item.script, { script: item.script, passed: item.passed, exitCode: item.exitCode });
  }
  return [...latest.values()];
}

export function checkDetail(
  task: Pick<CodeTask, "checks" | "pendingWrite" | "checksInvalidated"> | null,
  changed = false,
): string {
  if (changed || task?.pendingWrite || task?.checksInvalidated) return "Needs review";
  const checks = latestChecks(task?.checks);
  if (!checks) return "Checks unavailable";
  if (!checks.length) return "No checks run";
  const failed = checks.filter(check => !check.passed);
  const count = checks.length;
  if (!failed.length) return `${count} ${count === 1 ? "check" : "checks"} passed`;
  const last = failed.at(-1)!;
  const summary = count === 1 ? "1 check failed" : `${failed.length} of ${count} checks failed`;
  return `${summary} · ${last.script} ${last.exitCode === null ? "stopped" : "exited " + last.exitCode}`;
}

/** A schedule can outlive a payload format. Don't attach another task's evidence or file actions. */
export function scheduledCodeTask(row: Pick<ScheduledResearch, "kind" | "id" | "payload_json">): CodeTask | null {
  if (row.kind !== "orion" || !row.payload_json) return null;
  try {
    const work = JSON.parse(row.payload_json) as { kind?: unknown; task?: CodeTask } | null;
    const task = work?.task;
    if (work?.kind !== "orion" || !task || task.id !== row.id || !Array.isArray(task.files)
      || !task.files.every(path => typeof path === "string" && path.length > 0)
      || typeof task.target?.projectId !== "string" || typeof task.target.rootPath !== "string"
      || (task.pendingWrite != null && typeof task.pendingWrite !== "string")
      || (task.researchReport != null && typeof task.researchReport !== "string")) return null;
    if (task.archives && (typeof task.archives.question !== "string" || !Array.isArray(task.archives.sources)
      || !task.archives.sources.every(ref => typeof ref?.title === "string" && typeof ref.id === "string"
        && Number.isInteger(ref.citation) && ["note", "asset", "board"].includes(ref.kind)))) return null;
    if (task.targetChoices && (!Array.isArray(task.targetChoices)
      || !task.targetChoices.every(choice => typeof choice?.project === "string" && typeof choice.label === "string"))) return null;
    return task;
  } catch { return null; }
}

export function codeProgress(task: CodeTask) {
  const files = task.files.length ? "Saved files in " + (task.target?.projectName ?? task.request.project) + " · " + task.files.slice(0, 32).join(", ")
    : "No saved files were confirmed for this task.";
  return [files, "Saved revision · " + checkDetail(task)].join("\n");
}
