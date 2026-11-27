import { sha256 } from "@/features/repoAnalysis/sourceText";
import type { WorkVersion } from "@/features/memory/sharedMemory";
import type { ArchivesAttachment } from "./archivesResearch";
import type { CodeTask } from "./codeTask";
import type { ScheduledResearch } from "./scheduledResearch";
import type { ScheduledWork } from "./scheduledTaskWork";
import type { WebsiteResult } from "./websiteWorkflow";

const isHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

export type FocusedWorkMessage = {
  id?: string;
  role?: string;
  kind?: string;
  content?: unknown;
  text?: string;
  blocks?: unknown[];
  pending?: boolean;
  interrupted?: boolean;
  planning?: boolean;
  steering?: boolean;
  sceneRevision?: string;
};

export function focusedWorkDecision(messages: FocusedWorkMessage[], decisionId: string) {
  const index = messages.findIndex(message => message?.id === decisionId && (message.role ?? message.kind) === "user" && !message.steering);
  if (index < 1) return;
  const decision = messages[index]!;
  const result = messages[index - 1];
  if ((result?.role ?? result?.kind) !== "assistant" || !result?.id || result.pending || result.interrupted || result.planning) return;
  const text = decision.text ?? (typeof decision.content === "string" ? decision.content : decision.blocks?.flatMap(block => {
    if (block && typeof block === "object" && "type" in block && block.type === "text" && "text" in block && typeof block.text === "string") return [block.text];
    return [];
  }).join(""));
  if (!text) return;
  return { result, text };
}

export async function focusedWorkVersion(scope: "orion" | "archives" | "xdesign", result: FocusedWorkMessage): Promise<WorkVersion | undefined> {
  const content = result.blocks ?? result.content ?? result.text;
  if (!result.id || !(Array.isArray(content) ? content.length : typeof content === "string" && !!content.trim())) return;
  return { scope, artifactId: result.id, revision: await sha256(JSON.stringify([content, result.sceneRevision])) };
}

export async function archivesWorkVersion(id: string, answer: string, attachment?: ArchivesAttachment): Promise<WorkVersion> {
  return { scope: "archives", artifactId: id, revision: await sha256(JSON.stringify([answer, attachment])) };
}

export async function codeWorkVersion(task: Pick<CodeTask, "id" | "files" | "fileVersions">): Promise<WorkVersion | undefined> {
  if (!task.files.length || !task.files.every(path => Object.hasOwn(task.fileVersions ?? {}, path) && isHash(task.fileVersions?.[path]))) return;
  const files = task.files.slice().sort().map(path => [path, task.fileVersions![path]]);
  return { scope: "orion", artifactId: task.id, revision: await sha256(JSON.stringify(files)) };
}

export function websiteWorkVersion(website?: WebsiteResult): WorkVersion | undefined {
  const site = website?.artifacts?.find(artifact => artifact.kind === "site");
  if (site && isHash(site.revision)) return { artifactId: site.id, revision: site.revision };
}

export async function scheduledWorkVersion(task: ScheduledResearch): Promise<WorkVersion | undefined> {
  if (task.state !== "done") return;
  try {
    if (task.kind === "archives") {
      const attachment = task.attachment_json ? JSON.parse(task.attachment_json) as ArchivesAttachment : undefined;
      return await archivesWorkVersion(task.id, task.answer, attachment ?? undefined);
    }
    if (!task.payload_json) return;
    const work: ScheduledWork = JSON.parse(task.payload_json);
    if (work?.kind !== task.kind) return;
    if (work.kind === "orion" && work.task.id === task.id) return await codeWorkVersion(work.task);
    if (work.kind === "fx" && work.task.id === task.id && isHash(work.revision)) {
      return { scope: "xdesign", artifactId: task.id, revision: work.revision };
    }
    if (work.kind === "website") return websiteWorkVersion(work.result);
  } catch {
    // A prior or damaged checkpoint cannot serve as a source of reusable feedback.
  }
}
