import { deleteAppState, getAppState, getDb, setAppState } from "@/lib/db";
import { serialQueue } from "@/lib/serialQueue";
import { trackXDesignActivity } from "../runtimeActivity";
import { ulid } from "ulid";

export type AssistItem =
  | { kind: "user" | "assistant" | "note" | "steering"; text: string; id?: string; sceneRevision?: string; editResult?: string }
  | { kind: "tool"; label: string; ok: boolean; effect?: "edit" | "preview" };

export type FxThreadKey = `xdesign.fxThread.${string}.${string}`;
export const FX_PROMPT_LIMIT = 20_000;
const TEXT_LIMIT = 24_000;
const THREAD_LIMIT = 300_000;

type Thread = { version: 1; items: AssistItem[]; inProgress: boolean; toolInFlight?: string; runId?: string; branchTitle?: string };
export type FxChatBranch = { id: string; title: string };
const inOrder = serialQueue();
const unsaved = new Map<FxThreadKey, Thread>();
const ulidPattern = /^[0-9A-HJKMNP-TV-Z]{26}$/;

export function fxSceneThread(projectId: string, boardId?: string): FxThreadKey {
  return `xdesign.fxThread.${projectId}.${boardId ? `board.${boardId}` : "scene"}`;
}

export async function listFxChatBranches(scene: FxThreadKey): Promise<FxChatBranch[]> {
  const prefix = `${scene}.branch.`;
  const db = await getDb();
  const rows = await db.select<{ key: string; title: string | null }[]>(
    `SELECT key, CASE WHEN json_valid(value) THEN value ->> '$.branchTitle' END AS title
     FROM app_state WHERE key >= $1 AND key < $2 ORDER BY key`,
    [prefix, `${scene}.branch/`],
  );
  return rows.flatMap(({ key, title }) => {
    const id = key.slice(prefix.length);
    return typeof title === "string" && ulidPattern.test(id) ? [{ id, title }] : [];
  });
}

export async function forkFxChat(scene: FxThreadKey, items: AssistItem[]): Promise<FxChatBranch> {
  const id = ulid();
  const prompt = items.filter(item => item.kind === "user").at(-1);
  const title = (prompt?.kind === "user" && prompt.text.trim().slice(0, 65)) || "Branch";
  await saveFxThread(`${scene}.branch.${id}`, items, false, undefined, undefined, title);
  return { id, title };
}

function isItem(value: unknown): value is AssistItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<AssistItem>;
  if (item.kind === "tool") return typeof item.label === "string" && typeof item.ok === "boolean";
  return (item.kind === "user" || item.kind === "assistant" || item.kind === "note" || item.kind === "steering") &&
    typeof item.text === "string" && (item.editResult === undefined || typeof item.editResult === "string");
}

export function appendAssistItem(items: AssistItem[], item: AssistItem): AssistItem[] {
  const next = [...items, item.kind === "tool" ? { ...item, label: item.label.slice(0, 240) } : { ...item, text: item.text.slice(0, TEXT_LIMIT) }];
  let size = 0;
  let start = next.length;
  while (start > 0 && next.length - start < 500) {
    const entry = next[start - 1]!;
    size += entry.kind === "tool" ? entry.label.length : entry.text.length;
    if (size > THREAD_LIMIT) break;
    start--;
  }
  return next.slice(start);
}

export function loadFxThread(key: FxThreadKey): Promise<{ thread: Thread; unsaved: boolean }> {
  return inOrder(async () => {
    const pending = unsaved.get(key);
    if (pending) return { thread: pending, unsaved: true };
    const stored = await getAppState<Partial<Thread>>(key, true);
    if (!stored) return { thread: { version: 1, items: [], inProgress: false }, unsaved: false };
    if (stored.version !== 1 || !Array.isArray(stored.items) || !stored.items.every(isItem) || typeof stored.inProgress !== "boolean" ||
      (stored.runId !== undefined && (typeof stored.runId !== "string" || !ulidPattern.test(stored.runId))) ||
      (stored.branchTitle !== undefined && (typeof stored.branchTitle !== "string" || stored.branchTitle.length > 65)) ||
      (stored.toolInFlight !== undefined && (typeof stored.toolInFlight !== "string" || stored.toolInFlight.length > 240))) {
      throw new Error("The saved conversation could not be read.");
    }
    return { thread: stored as Thread, unsaved: false };
  });
}

export function saveFxThread(key: FxThreadKey, items: AssistItem[], inProgress: boolean, toolInFlight?: string, runId?: string, branchTitle?: string) {
  const thread: Thread = { version: 1, items, inProgress, ...(runId ? { runId } : {}),
    ...(toolInFlight ? { toolInFlight: toolInFlight.slice(0, 240) } : {}), ...(branchTitle ? { branchTitle } : {}) };
  unsaved.set(key, thread);
  return trackXDesignActivity("fx-thread-save", "Wait for the FX conversation to finish saving before disabling the plugin.", () => inOrder(async () => {
    if (unsaved.get(key) !== thread) return;
    if (!thread.items.length && !thread.inProgress && !thread.branchTitle) await deleteAppState(key);
    else await setAppState(key, thread);
    if (unsaved.get(key) === thread) unsaved.delete(key);
  }));
}

export function forgetProjectFxThreads(projectId: string) {
  for (const key of unsaved.keys()) {
    if (key.startsWith(`xdesign.fxThread.${projectId}.`)) unsaved.delete(key);
  }
}
