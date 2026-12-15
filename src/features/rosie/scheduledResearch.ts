import { PartialRun } from "@/features/agents/workflowBudget";
import { create } from "zustand";
import { ulid } from "ulid";
import { getDb } from "@/lib/db";
import { log } from "@/lib/log";
import { appRegistry } from "@/plugins/appRegistry";
import { useProvidersStore } from "@/store/providersStore";
import { useModelPrefs } from "@/store/modelPrefsStore";
import { owningProvider } from "@/features/agents/modelSelection";
import { resolveSendFromStores } from "@/features/agents/resolveSend";
import { providerSessionIdentity } from "@/features/agents/dispatchSend";
import { subscriptionFingerprint } from "@/features/agents/taskPreflight";
import type { ArchivesAttachment } from "./archivesResearch";
import type { ScheduledWork, ScheduledWorkRequest } from "./scheduledTaskWork";

const LEASE_MS = 5 * 60_000;
const RECHECK_MS = 30_000;
const MAX_RUNNING = 2;

// Jobs editing the same project share a lease, including scenes on different boards.
const resource = (row: string) => `CASE ${row}.kind
  WHEN 'orion' THEN 'orion:' || COALESCE(CASE WHEN json_valid(${row}.payload_json)
    THEN ${row}.payload_json ->> '$.task.target.projectId' END, 'unknown')
  WHEN 'fx' THEN 'xdesign:' || COALESCE(CASE WHEN json_valid(${row}.payload_json)
    THEN ${row}.payload_json ->> '$.task.target.projectId' END, 'unknown')
  ELSE ${row}.kind END`;

const runningLease = "owner.attempt IS NOT NULL AND owner.lease_until >";
const resourceFree = (now: string) => `NOT EXISTS (
  SELECT 1 FROM rosie_scheduled_research AS owner
  WHERE ${runningLease} ${now} AND (${resource("owner")}) = (${resource("task")})
)`;

export type ScheduledResearch = {
  id: string;
  question: string;
  due_at: number;
  state: "scheduled" | "running" | "paused" | "done" | "failed" | "cancelled" | "partial";
  answer: string;
  attachment_json: string | null;
  kind: "archives" | ScheduledWork["kind"];
  payload_json: string | null;
};
type DueResearch = Pick<ScheduledResearch, "id" | "question" | "due_at" | "kind" | "payload_json"> & { provider_binding: string; chat_id: string };
export const scheduledApp = { archives: "Archives", orion: "Orion", fx: "FX Assist", website: "Website" } as const;

export const useResearchRevision = create(() => ({ revision: 0 }));
const changed = () => useResearchRevision.setState(state => ({ revision: state.revision + 1 }));

function archivesProviderSettings() {
  if (!appRegistry.has("archives")) throw new Error("Enable Archives to schedule its research.");
  const { model } = resolveSendFromStores(useModelPrefs.getState().modelFor("archives"));
  const owner = owningProvider(useProvidersStore.getState().providers, model);
  if (!owner) throw new Error("Choose a connected Archives model first.");
  return { config: [model, providerSessionIdentity(owner)], kind: owner.kind };
}

async function archivesProviderBinding() {
  const { config, kind } = archivesProviderSettings();
  const account = await subscriptionFingerprint(kind);
  return JSON.stringify(account ? [...config, account] : config);
}

export async function scheduleResearch(id: string, chatId: string, question: string, dueAt: number, work?: ScheduledWorkRequest) {
  const prepared = work ? await (await import("./scheduledTaskWork")).prepareScheduledWork(id, work, new AbortController().signal) : undefined;
  const binding = prepared ? "" : await archivesProviderBinding();
  const db = await getDb();
  const result = await db.execute(
    `INSERT INTO rosie_scheduled_research(id, chat_id, question, due_at, provider_binding, kind, payload_json)
     SELECT $1, id, $3, $4, $5, $6, $7 FROM chats WHERE id = $2 AND origin = 'rosie'`,
    [id, chatId, question, dueAt, binding, prepared?.kind ?? "archives", prepared ? JSON.stringify(prepared) : null],
  );
  if (result.rowsAffected !== 1) throw new Error("Rosie couldn’t save this scheduled task.");
  changed();
}

export async function listScheduledResearch(chatId: string): Promise<ScheduledResearch[]> {
  const db = await getDb();
  return db.select(
    `SELECT id, question, due_at,
       CASE WHEN state = 'done' AND json_valid(payload_json) THEN
         CASE WHEN (kind = 'orion' AND payload_json ->> '$.task.state' = 'partial')
                OR (kind = 'website' AND json_type(payload_json, '$.partialReport') = 'text') THEN 'partial'
           ELSE state END ELSE state END AS state,
       answer, attachment_json, kind, payload_json FROM rosie_scheduled_research WHERE chat_id = $1`,
    [chatId],
  );
}

const active = new Map<string, { controller: AbortController; committing: boolean }>();

export async function stopScheduledResearch(task: ScheduledResearch) {
  const db = await getDb();
  const local = active.get(task.id);
  if (local?.committing) throw new Error("Wait for Studio to finish saving this task.");
  local?.controller.abort();
  const result = await db.execute(
    `UPDATE rosie_scheduled_research SET state = CASE WHEN state = 'running' THEN 'paused' ELSE 'cancelled' END,
       answer = CASE WHEN state = 'running' THEN 'Task paused.' ELSE 'Scheduled task cancelled.' END,
       attempt = CASE WHEN state = 'running' THEN attempt END,
       lease_until = CASE WHEN state = 'running' THEN lease_until END
     WHERE id = $1 AND state IN ('scheduled', 'running')`,
    [task.id],
  );
  if (!result.rowsAffected) return;
  changed();
}

export async function retryScheduledResearch(task: ScheduledResearch) {
  const binding = task.kind === "archives" ? await archivesProviderBinding() : "";
  const db = await getDb();
  const result = await db.execute(
    `UPDATE rosie_scheduled_research SET state = 'scheduled', provider_binding = $2, due_at = $3,
       answer = '', attachment_json = NULL
     WHERE id = $1 AND state IN ('failed', 'paused') AND (attempt IS NULL OR lease_until <= $3)`,
    [task.id, binding, Date.now()],
  );
  if (!result.rowsAffected) throw new Error("This task is still stopping or has changed. Wait for it to finish.");
  changed();
}

async function runResearch(task: DueResearch, attempt: string, signal: AbortSignal, isAvailable: () => boolean) {
  let state: ScheduledResearch["state"] = "done";
  let answer: string;
  let attachment: ArchivesAttachment | undefined;
  const db = await getDb();
  const check = () => {
    signal.throwIfAborted();
    if (!isAvailable()) throw new Error("Unlock Studio to continue this task.");
  };
  try {
    check();
    if (task.kind === "archives") {
      const [model, provider, nativeAccount] = JSON.parse(task.provider_binding) as [string, string, string?];
      const checkedBinding = Object.assign(() => {
        check();
        const [currentModel, currentProvider] = archivesProviderSettings().config;
        if (currentModel !== model || currentProvider !== provider) {
          throw new Error("The Archives model changed. Run again to use the current model.");
        }
      }, { nativeAccount });
      checkedBinding();
      const { runArchivesResearch } = await import("./archivesResearch");
      ({ answer, attachment } = await runArchivesResearch(task.question, signal, () => {}, checkedBinding));
    } else {
      const work = JSON.parse(task.payload_json ?? "null") as ScheduledWork | null;
      if (work?.kind !== task.kind) throw new Error("The saved task could not be read.");
      const { runScheduledWork } = await import("./scheduledTaskWork");
      answer = await runScheduledWork(task.id, task.chat_id, work, signal, check, async next => {
        const checkpoint = await db.execute(
          "UPDATE rosie_scheduled_research SET payload_json = $3 WHERE id = $1 AND attempt = $2 AND state = 'running'",
          [task.id, attempt, JSON.stringify(next)],
        );
        if (checkpoint.rowsAffected !== 1) throw new Error("The scheduled attempt is no longer active.");
      }, committing => {
        const run = active.get(task.id);
        if (run) run.committing = committing;
      });
    }
    signal.throwIfAborted();
  } catch (error) {
    // Partial work has a terminal receipt in the payload. Keep the scheduler
    // from offering to retry the completed edits when only a summary was due.
    state = signal.aborted ? "paused" : error instanceof PartialRun && (task.kind === "orion" || task.kind === "website") ? "done" : "failed";
    answer = signal.aborted ? "Studio stopped this task. Run again to continue." : error instanceof Error ? error.message : String(error);
  }
  const result = await db.execute(
    `UPDATE rosie_scheduled_research SET state = $3, answer = $4, attachment_json = $5,
       attempt = NULL, lease_until = NULL
     WHERE id = $1 AND attempt = $2 AND state = 'running'`,
    [task.id, attempt, state, answer, attachment && state === "done" ? JSON.stringify(attachment) : null],
  );
  if (result.rowsAffected) changed();
}

export function startRosieResearchRuntime(isAvailable: () => boolean) {
  let stopped = false;
  let checking = false;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const owned = new Set<AbortController>();

  async function runTask(db: Awaited<ReturnType<typeof getDb>>, task: DueResearch, now: number) {
    if (active.has(task.id) || stopped || !isAvailable()) return;
    const controller = new AbortController();
    const attempt = ulid();
    active.set(task.id, { controller, committing: false });
    owned.add(controller);
    try {
      const claim = await db.execute(
        `UPDATE rosie_scheduled_research AS task SET state = 'running', attempt = $2, lease_until = $3
         WHERE id = $1 AND state = 'scheduled' AND due_at = $4 AND provider_binding = $5
           AND ${resourceFree("$6")}
           AND (SELECT count(*) FROM rosie_scheduled_research AS owner WHERE ${runningLease} $6) < ${MAX_RUNNING}`,
        [task.id, attempt, now + LEASE_MS, task.due_at, task.provider_binding, now],
      );
      if (!claim.rowsAffected) return;
      changed();
      const heartbeat = setInterval(() => {
        void db.execute("UPDATE rosie_scheduled_research SET lease_until = $3 WHERE id = $1 AND attempt = $2 AND state = 'running'",
          [task.id, attempt, Date.now() + LEASE_MS]).then(result => {
          if (!result.rowsAffected) controller.abort();
        }).catch(error => log.warn("Could not renew scheduled task", error));
      }, RECHECK_MS);
      try { await runResearch(task, attempt, controller.signal, isAvailable); }
      finally {
        clearInterval(heartbeat);
        await db.execute(`UPDATE rosie_scheduled_research SET attempt = NULL, lease_until = NULL
          WHERE id = $1 AND attempt = $2 AND state = 'paused'`, [task.id, attempt]);
      }
    } finally {
      active.delete(task.id);
      owned.delete(controller);
      wake();
    }
  }

  async function checkDue() {
    const db = await getDb();
    if (stopped || !isAvailable()) return;
    const now = Date.now();
    const expired = await db.execute(
      `UPDATE rosie_scheduled_research SET state = 'paused', attempt = NULL, lease_until = NULL,
         answer = CASE WHEN state = 'running' THEN 'Task was interrupted. Run again to continue.' ELSE answer END
       WHERE state IN ('running', 'paused') AND lease_until <= $1
         AND id NOT IN (SELECT value FROM json_each($2))`, [now, JSON.stringify([...active.keys()])],
    );
    if (expired.rowsAffected) changed();
    const candidates = active.size < MAX_RUNNING ? await db.select<DueResearch[]>(
      `SELECT id, chat_id, question, due_at, provider_binding, kind, payload_json FROM rosie_scheduled_research AS task
       WHERE task.state = 'scheduled' AND task.due_at <= $1 AND ${resourceFree("$1")}
         AND (SELECT count(*) FROM rosie_scheduled_research AS owner WHERE ${runningLease} $1) < ${MAX_RUNNING}
       ORDER BY due_at, id LIMIT 1`, [now],
    ) : [];
    if (stopped || !isAvailable()) return;
    if (candidates[0] && !active.has(candidates[0].id) && active.size < MAX_RUNNING) {
      void runTask(db, candidates[0], now).catch(error => log.warn("Could not run the scheduled task", error));
    }
    const [next] = await db.select<{ due: number | null; blocked: number | null }[]>(
      `SELECT MIN(CASE WHEN state = 'scheduled' AND due_at > $1 THEN due_at END) AS due,
        MAX(CASE WHEN state IN ('scheduled','running') OR attempt IS NOT NULL THEN 1 ELSE 0 END) AS blocked
       FROM rosie_scheduled_research`, [now],
    );
    if (!stopped && next?.blocked) {
      const remaining = next.due == null ? RECHECK_MS : next.due - Date.now();
      timer = setTimeout(wake, Math.min(RECHECK_MS, Math.max(0, remaining)));
    }
  }

  function wake() {
    if (stopped) return;
    clearTimeout(timer);
    if (checking) { pending = true; return; }
    checking = true;
    void checkDue().catch(error => {
      log.warn("Could not check Rosie’s scheduled tasks", error);
      if (!stopped) timer = setTimeout(wake, RECHECK_MS);
    }).finally(() => {
      checking = false;
      if (pending) { pending = false; wake(); }
    });
  }

  const unsubscribe = useResearchRevision.subscribe(wake);
  window.addEventListener("focus", wake);
  wake();
  return () => {
    stopped = true;
    clearTimeout(timer);
    unsubscribe();
    window.removeEventListener("focus", wake);
    for (const controller of owned) controller.abort();
  };
}
