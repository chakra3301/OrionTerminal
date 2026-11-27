import { getDb } from "@/lib/db";

export async function openWorkflowTask<T>(task: { id: string; chatId: string; kind: string }, initial: T) {
  const db = await getDb();
  const key = [task.id, task.chatId, task.kind];
  await db.execute(
    `INSERT INTO agent_workflow_tasks (id, chat_id, kind, checkpoint_json, updated_at)
     SELECT $1, id, $3, $4, $5 FROM chats WHERE id = $2
     ON CONFLICT(id) DO NOTHING`,
    [...key, JSON.stringify(initial), Date.now()],
  );
  const [row] = await db.select<{ revision: number; checkpoint_json: string }[]>(
    "SELECT revision, checkpoint_json FROM agent_workflow_tasks WHERE id = $1 AND chat_id = $2 AND kind = $3",
    key,
  );
  if (!row) throw new Error("The task could not be opened in its original conversation.");

  let revision = row.revision;
  return {
    checkpoint: JSON.parse(row.checkpoint_json) as T,
    async save(next: T) {
      const result = await db.execute(
        `UPDATE agent_workflow_tasks SET revision = revision + 1, checkpoint_json = $4, updated_at = $5
         WHERE id = $1 AND chat_id = $2 AND kind = $3 AND revision = $6`,
        [...key, JSON.stringify(next), Date.now(), revision],
      );
      if (result.rowsAffected !== 1) throw new Error("The saved task changed. Reopen it before continuing.");
      revision++;
    },
  };
}
