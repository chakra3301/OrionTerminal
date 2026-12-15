import { decodeTime } from "ulid";
import { fxCliReceiptMatchesThread, getDb, type OrionRunCheckpoint } from "@/lib/db";
import { currentUiRun } from "@/features/agents/uiActionRuns";

const labels = { orion: "Orion", archives: "Archives", xdesign: "Design Partner", fx: "FX Assist" } as const;

export type FocusedTask = {
  source: "focused";
  surface: keyof typeof labels;
  id: string;
  chatId: string;
  app: string;
  target: string;
  state: string;
  updatedAt: number;
  activeRunId?: string;
  savedConversation?: true;
};

type Receipt = Pick<OrionRunCheckpoint, "turn_id" | "tool_in_flight" | "can_resume"> & {
  state: OrionRunCheckpoint["state"] | "saved";
  partial?: number;
  chat_id: string;
  surface: FocusedTask["surface"];
  target: string | null;
  updated_at: number;
};

export function taskTime(id: string, fallback: number): number {
  try { return decodeTime(id); }
  catch { return fallback; }
}

export function fxTaskScope(key: string) {
  const match = /^xdesign\.fxThread\.([\w-]+)\.(?:scene|board\.([\w-]+))(?:\.branch\.([0-9A-HJKMNP-TV-Z]{26}))?$/.exec(key);
  return match ? { projectId: match[1]!, boardId: match[2], branchId: match[3] } : null;
}

function savedState(receipt: Receipt) {
  if (receipt.tool_in_flight) return "conflict";
  if (receipt.state === "completed") return receipt.partial ? "partial" : "done";
  if (receipt.can_resume) return "resumable";
  return receipt.state === "running" ? "conflict" : receipt.state;
}

export async function listFocusedTasks(): Promise<FocusedTask[]> {
  const db = await getDb();
  const [chats, fx] = await Promise.all([
    db.select<Receipt[]>(`
      SELECT CASE WHEN prompt.type = 'object' THEN prompt.value ->> '$.id' END AS turn_id,
        c.id AS chat_id, COALESCE(run.state, 'saved') AS state, run.tool_in_flight,
        (run.state = 'completed' AND run.resume_json = '{"partial":true}') AS partial,
        c.origin AS surface, COALESCE(projects.name, c.title) AS target, c.updated_at,
        (run.tool_in_flight IS NULL AND run.state <> 'completed' AND (
          run.resume_json IS NOT NULL OR (run.state = 'running' AND CASE WHEN json_valid(run.cli_resume_json) THEN
            c.origin = 'orion' OR (COALESCE(run.cli_resume_json ->> '$.connector', 'codex_cli') = 'codex_cli' AND (
              c.origin = 'archives' OR (c.origin = 'xdesign' AND CASE WHEN prompt.type = 'object' THEN
                prompt.value ->> '$.recoveryCanvas' <> '' AND prompt.value ->> '$.recoveryGeneration' IS NULL ELSE 0 END)
            ))
          ELSE 0 END)
        )) AS can_resume
      FROM chats c
      LEFT JOIN projects ON projects.id = c.project_id
      JOIN json_each(CASE WHEN json_valid(c.messages_json) THEN c.messages_json ELSE '[]' END) prompt ON prompt.key = (
        SELECT message.key
        FROM json_each(CASE WHEN json_valid(c.messages_json) THEN c.messages_json ELSE '[]' END) message
        WHERE CASE WHEN message.type = 'object' THEN (message.value ->> '$.role') = 'user'
          AND COALESCE(message.value ->> '$.steering', 0) = 0 ELSE 0 END
        ORDER BY CAST(message.key AS INTEGER) DESC LIMIT 1
      )
      LEFT JOIN orion_agent_run_checkpoints run ON run.chat_id = c.id AND run.turn_id =
        CASE WHEN prompt.type = 'object' THEN prompt.value ->> '$.id' END
      WHERE c.origin IN ('orion', 'archives', 'xdesign') AND
        CASE WHEN prompt.type = 'object' THEN prompt.value ->> '$.id' IS NOT NULL ELSE 0 END
        AND (run.turn_id IS NOT NULL OR EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(c.messages_json) THEN c.messages_json ELSE '[]' END) reply
          WHERE CAST(reply.key AS INTEGER) > CAST(prompt.key AS INTEGER)
            AND CASE WHEN reply.type = 'object' THEN reply.value ->> '$.role' = 'assistant' ELSE 0 END
        ))
      ORDER BY c.updated_at DESC LIMIT 40`),
    db.select<Receipt[]>(`
      WITH threads AS (
        SELECT run.*, CASE WHEN json_valid(t.value) THEN t.value ELSE '{}' END AS thread
        FROM fx_agent_run_checkpoints run JOIN app_state t ON t.key = run.chat_id
        WHERE t.key GLOB 'xdesign.fxThread.*'
      )
      SELECT turn_id, chat_id, state, (state = 'completed' AND resume_json = '{"partial":true}') AS partial,
        COALESCE(thread ->> '$.toolInFlight', tool_in_flight) AS tool_in_flight,
        'fx' AS surface, 0 AS updated_at, (state <> 'completed' AND (
          resume_json IS NOT NULL OR (state = 'running' AND CASE WHEN json_valid(cli_resume_json) THEN
            cli_resume_json ->> '$.connector' = 'codex_cli' AND ${fxCliReceiptMatchesThread} ELSE 0 END)
        )) AS can_resume,
        (SELECT CASE WHEN item.type = 'object' THEN substr(item.value ->> '$.text', 1, 160) END
          FROM json_each(thread, '$.items') item
          WHERE CASE WHEN item.type = 'object' THEN (item.value ->> '$.kind') = 'user' ELSE 0 END
          ORDER BY CAST(item.key AS INTEGER) DESC LIMIT 1) AS target
      FROM threads
      WHERE (thread ->> '$.version') = 1 AND (
        (thread ->> '$.runId') = turn_id OR ((thread ->> '$.inProgress') = 0 AND (thread ->> '$.runId') IS NULL AND state = 'completed')
      )
      ORDER BY turn_id DESC LIMIT 40`),
  ]);
  return [...chats, ...fx].flatMap(receipt => {
    if (receipt.surface === "fx" && !fxTaskScope(receipt.chat_id)) return [];
    const activeRunId = receipt.state === "running" ? currentUiRun(receipt.chat_id) ?? undefined : undefined;
    return [{
      source: "focused", surface: receipt.surface, id: receipt.turn_id, chatId: receipt.chat_id,
      app: labels[receipt.surface], target: receipt.target?.trim() || `${labels[receipt.surface]} conversation`,
      state: activeRunId ? "running" : savedState(receipt), activeRunId,
      ...(receipt.state === "saved" ? { savedConversation: true as const } : {}),
      updatedAt: receipt.updated_at || taskTime(receipt.turn_id, 0),
    }];
  });
}
